/**
 * The copy keys over an enhancement: Ctrl+C (Cmd+C) with the pointer on one copies what getting
 * that one enhancement takes, its recipe and that recipe's salvage, as the set finder's shopping
 * list would write it for that piece alone (itemSearch). The build overview's slots use it
 * (useCopyHoveredSlot), and the shopping list itself (listenCopy).
 */
import { useEffect } from 'react';
import type { GameData } from '../data/gamedata.ts';
import { loadRecipes, type RecipeData } from '../data/recipes.ts';
import { dataRoot, serverById } from '../data/servers.ts';
import type { SlottedEnh } from '../engine/build.ts';
import { itemSearch } from '../engine/finder/shopping.ts';
import { useStore } from '../state/store.ts';
import { useHover } from './hover.ts';

// each server and game version's recipes, asked for once; a download that failed is forgotten, so
// the next slot pointed at asks again
const asked = new Map<string, Promise<RecipeData | null>>();
// the recipes that have arrived (null: the site has none for that version)
const arrived = new Map<string, RecipeData | null>();

/** @return What names a game data's recipes here: its server and its version. */
const keyOf = (gd: GameData): string => `${gd.serverId}|${gd.core.manifest.dataVersion}`;

/**
 * The recipes of a game data's version, downloaded the first time they are asked for.
 *
 * @param gd Game data.
 * @return The recipes; null when the site has none for that version.
 * @raise Error when the download fails (it is then asked for again next time).
 */
function recipesOf(gd: GameData): Promise<RecipeData | null> {
  const key = keyOf(gd);
  let p = asked.get(key);
  if (!p) {
    const server = serverById(gd.serverId);
    p = (
      server
        ? loadRecipes(dataRoot(server, import.meta.env.BASE_URL), gd.core.manifest.dataVersion)
        : Promise.resolve(null)
    ).then(
      (r) => {
        // only an approximate version has none: for any other the answer was not the site's (a
        // network's filter), so this copy goes without and the next one asks again
        if (!r && !gd.core.manifest.approximate) {
          asked.delete(key);
          return r;
        }
        arrived.set(key, r);
        return r;
      },
      (e: unknown) => {
        asked.delete(key);
        throw e;
      },
    );
    asked.set(key, p);
  }
  return p;
}

/**
 * What the copy keys put on the clipboard for a slotted enhancement.
 *
 * @param gd Game data.
 * @param recipes The game version's recipes; null when there are none.
 * @param enh The enhancement as it is slotted.
 * @return The auction house search for it, a line or (for a long recipe) two; empty for an
 *   enhancement that is in no set.
 */
export function slotSearch(gd: GameData, recipes: RecipeData | null, enh: SlottedEnh): string {
  return itemSearch(gd, recipes, { boost: enh.boost, level: enh.ioLevel ?? null }).join('\n');
}

/** What a screen has to copy right now: the text, or the text once something it waits for is in. */
export type CopyAnswer = { text: string } | { later: Promise<string> };

// the input types the player types text into (a check box, a radio button or a button holds none)
const TEXT_INPUTS = new Set(['text', 'search', 'number', 'email', 'url', 'tel', 'password']);

/** @return Whether the browser's own copy has something to do: selected text, or a text box in use. */
function browsersOwn(): boolean {
  const element = document.activeElement;
  return (
    (element instanceof HTMLInputElement && TEXT_INPUTS.has(element.type)) ||
    element instanceof HTMLTextAreaElement ||
    !!window.getSelection()?.toString()
  );
}

/**
 * Hear the copy keys for a screen, until the returned function is called.
 *
 * 1. The browser's `copy` event is answered with the text itself, which needs no clipboard
 *    permission. Text that is not ready yet (`later`) is written to the clipboard when it is.
 * 2. A browser that sends no `copy` event with nothing selected still sends the key press: when
 *    Ctrl+C (Cmd+C) was pressed and no `copy` event came with it, the text is written to the
 *    clipboard directly.
 * 3. Selected text, or a text box the player is typing in, is left to the browser, and so is a
 *    press the screen has nothing for (`answer` gives null).
 *
 * @param answer What to copy now, asked at each press; null when the pointer is on nothing of the screen's.
 * @param done Told how each copy of the screen's ended: true once the text is on the clipboard,
 *   false when it could not be put there (an empty text is nothing to copy, and is not told).
 * @return Stops hearing.
 */
export function listenCopy(answer: () => CopyAnswer | null, done: (ok: boolean) => void): () => void {
  // whether the browser's copy event came with the last key press
  let heard = false;
  /** Put a text on the clipboard outside a copy event. */
  const write = (text: Promise<string>) => {
    text
      .then((t) => {
        if (!t) return;
        if (!navigator.clipboard) throw new Error('no clipboard');
        return navigator.clipboard.writeText(t).then(() => done(/*ok=*/ true));
      })
      .catch(() => done(/*ok=*/ false));
  };
  // the browser's copy event: puts the screen's answer on the clipboard, unless the browser's own copy applies
  const onCopy = (e: ClipboardEvent) => {
    heard = true;
    if (!e.clipboardData || browsersOwn()) return;
    const a = answer();
    if (!a) return;
    e.preventDefault();
    if ('later' in a) return write(a.later);
    e.clipboardData.setData('text/plain', a.text);
    done(/*ok=*/ true);
  };
  // the copy keys, for browsers that send no copy event: copies the screen's answer after a tick
  const onKey = (e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== 'c' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    heard = false;
    // the copy event, where the browser sends one, comes before this runs
    window.setTimeout(() => {
      if (heard || browsersOwn()) return;
      const a = answer();
      if (a) write('later' in a ? a.later : Promise.resolve(a.text));
    }, 0);
  };
  document.addEventListener('copy', onCopy);
  document.addEventListener('keydown', onKey);
  return () => {
    document.removeEventListener('copy', onCopy);
    document.removeEventListener('keydown', onKey);
  };
}

/**
 * While a screen shows: the copy keys copy the search for the slotted enhancement under the
 * pointer (hover.ts: `ringTooltip`).
 *
 * The recipes are asked for when a filled slot is pointed at (also one the pointer already rests
 * on as the screen starts hearing), so they are there by the time the keys are pressed; keys
 * pressed sooner copy when the recipes arrive. An enhancement of no set has nothing to list and
 * keeps the browser's own copy. A copy that fails (the recipes did not download, the browser
 * refused the clipboard) is said in the planner's red notice.
 *
 * @param gd Game data (none: nothing is heard).
 * @param on Whether to hear the keys now.
 */
export function useCopyHoveredSlot(gd: GameData | null, on: boolean): void {
  useEffect(() => {
    if (!gd || !on) return;
    // starts the recipes' download for this game version (a failure is only logged)
    const load = () => void recipesOf(gd).catch((e: unknown) => console.warn('the recipes did not load', e));
    if (useHover.getState().ringTooltip) load();
    const unsubscribe = useHover.subscribe((h, was) => {
      if (h.ringTooltip && !was.ringTooltip) load();
    });
    // the recipe search for the hovered slotted enhancement: now if the recipes are here, else when they arrive
    const answer = (): CopyAnswer | null => {
      const tooltip = useHover.getState().ringTooltip;
      const enh = tooltip?.entry.slots[tooltip.slot]?.enh;
      // only a set's piece has a recipe list
      if (!enh || !gd.boostSetOf.has(enh.boost)) return null;
      const key = keyOf(gd);
      if (arrived.has(key)) return { text: slotSearch(gd, arrived.get(key) ?? null, enh) };
      return { later: recipesOf(gd).then((recipes) => slotSearch(gd, recipes, enh)) };
    };
    const stopListening = listenCopy(answer, (ok) => {
      if (!ok) useStore.getState().notify("Couldn't copy that enhancement's recipe list. Try again in a moment.");
    });
    return () => {
      unsubscribe();
      stopListening();
    };
  }, [gd, on]);
}
