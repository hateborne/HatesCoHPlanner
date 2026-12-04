import { memo, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../data/gamedata.ts';
import type { RecipeData } from '../../data/recipes.ts';
import { boostPog, enhLevelLabel, setRarity, type SetRarity } from '../../engine/enhance.ts';
import {
  itemSearch,
  shoppingList,
  type ShopItem,
  type ShoppingList,
  type ShopRow,
  type ShopSet,
} from '../../engine/finder/shopping.ts';
import { shopItems, useFinder } from '../../state/finder.ts';
import { CheckBar } from '../components/CheckBar.tsx';
import { SlotRing } from '../components/Chrome.tsx';
import { TitleText } from '../components/GameText.tsx';
import { rarityStyle } from '../components/PowerTooltip.tsx';
import { listenCopy } from '../copyenh.ts';
import { pressText, useHover } from '../hover.ts';
import { icon, type Skin } from '../skin/skin.ts';
import { BoostIcon } from './EnhancementPicker.tsx';
import { MUTED_TEXT, PLAIN_TEXT } from '../skin/palette.ts';

// the game's last level (0-based): a crafted piece's level number is drawn as it is there
const LAST_LEVEL = 49;
// recipe and salvage rarity -> the colour its set rarity is written in (1, common, stays white)
const RARITY_KIND: Record<number, SetRarity['kind']> = { 2: 'uncommon', 3: 'rare', 4: 'veryRare' };

const NO_ITEMS: ShopItem[] = [];

/** Where this game version's recipes stand: in, on their way, none on the site, or a download that failed. */
export type RecipesState = 'ready' | 'loading' | 'missing' | 'failed';

/**
 * The shopping list as the finder's state has it now.
 *
 * The stored list and the recipes are used only when they are this game data's: for the moment
 * after another build opens, the store still holds the last server's list and the last version's
 * recipes.
 *
 * @param gd Game data.
 * @return The sets, the rows still needed and the auction house search lines; where this game
 *   version's recipes stand, and the recipes themselves once they are in (`data`).
 */
export function useShoppingList(gd: GameData): { list: ShoppingList; recipes: RecipesState; data: RecipeData | null } {
  const { shop, shopFor, kept, shopOwned, settled, recipes, recipesFor, missing, failed } = useFinder(
    useShallow((s) => ({
      shop: s.shop,
      shopFor: s.shopFor,
      kept: s.kept,
      shopOwned: s.shopOwned,
      settled: s.settled,
      recipes: s.recipes,
      recipesFor: s.recipesFor,
      missing: s.recipesMissing,
      failed: s.recipesFailed,
    })),
  );
  const versionId = gd.core.manifest.dataVersion;
  const mine = shopFor === gd.serverId ? shop : NO_ITEMS;
  const fit = recipes && recipes.dataVersion === versionId ? recipes : null;
  const items = useMemo(() => shopItems({ shop: mine, kept, shopOwned, settled }), [mine, kept, shopOwned, settled]);
  const list = useMemo(() => shoppingList(gd, fit, items), [gd, fit, items]);
  // not asked for yet (the list has only just shown, or another version's are held) reads as on their way
  const state: RecipesState = fit
    ? 'ready'
    : recipesFor === versionId && missing
      ? 'missing'
      : failed === versionId
        ? 'failed'
        : 'loading';
  return { list, recipes: state, data: fit };
}

/**
 * Say which enhancement of the list the pointer is over, or that it left it (hover.ts: `shop`).
 *
 * @param on The enhancement and its 0-based level, or null when the pointer leaves it.
 */
function hoverShop(on: { boost: number; level: number | null } | null): void {
  useHover.setState((h) => (on ? { shop: on } : h.shop ? { shop: null } : h));
}

/**
 * While the list shows: the copy keys (Ctrl+C, Cmd+C) with the pointer over an enhancement copy
 * the auction house search for that enhancement alone (itemSearch; listenCopy hears the keys).
 *
 * @param gd Game data.
 * @param recipes The game version's recipes, once in.
 * @param onCopied Told the enhancement's name when its search was copied.
 */
function useCopyHovered(gd: GameData, recipes: RecipeData | null, onCopied: (name: string) => void): void {
  useEffect(() => {
    // the enhancement the last answer was for: named once its text is on the clipboard
    let name = '';
    return listenCopy(
      () => {
        // (only while the pointer is still on one: a ring taken away under a resting pointer, by
        // Clear list from the keyboard, leaves no mouseleave behind)
        const over = document.querySelector('[data-shop-hover]:hover') ? useHover.getState().shop : null;
        const text = over ? itemSearch(gd, recipes, over).join('\n') : '';
        if (!over || !text) return null;
        name = gd.powerById.get(over.boost)?.dn ?? 'this enhancement';
        return { text };
      },
      (ok) => (ok ? onCopied(name) : undefined),
    );
  }, [gd, recipes, onCopied]);
  // the list closes with no mouseleave: nothing is left to copy (apart from the effect above, so
  // the recipes arriving under a resting pointer do not forget what it rests on)
  useEffect(() => () => hoverShop(null), []);
}

/** The props of SetBar. */
interface SetBarProps {
  gd: GameData; // the game data
  skin: Skin; // the skin of the set's bar
  group: ShopSet; // the set and its pieces on the list
  phone: boolean; // the phone layout: larger rows, with the bar filling the width
  width: number; // the room the row has (stage px)
}

/**
 * One set on the list, drawn like a power on the build overview: a bar with the set's name, then
 * its pieces. Clicking the bar marks every piece owned (or none, when all are); clicking a piece
 * marks that one. A set with one piece has it in the bar's ring. An owned piece is greyed out. Phones have no hover text: a long press names an
 * enhancement and says what a tap does.
 */
const SetBar = memo(function SetBar({ gd, skin, group, phone, width }: SetBarProps) {
  const setOwned = useFinder((s) => s.setOwned);
  const all = group.boosts.every((p) => p.item.owned);
  const scale = phone ? 1.3 : 1.2;
  const barH = Math.round(38 * scale) + 10;
  const ring = phone ? 50 : 46;
  const step = ring + 6;
  const barX = Math.round(22 * scale) + 4; // the check box's center
  const barW = phone ? width - barX - 12 : 400;
  // a set with one piece on the list: the piece's ring takes the place of the bar's check box, as a
  // click on either does the same
  const single = group.boosts.length === 1;
  const ringsX = single ? barX - step / 2 : phone ? 4 : barX + barW + 26;
  const ringsY = single ? (barH - step) / 2 : phone ? barH : (barH - step) / 2;
  const perRow = Math.max(1, Math.floor((width - ringsX) / step));
  // what a hint calls a press of the bar or of an enhancement
  const press = phone ? 'tap' : 'click';
  const barHint = all
    ? `You have all of these: ${press} to mark them as still needed`
    : `${phone ? 'Tap' : 'Click'} to mark every piece as owned`;
  const rows = Math.ceil(group.boosts.length / perRow);
  const height = (phone && !single ? barH + rows * step : Math.max(barH, ringsY + rows * step)) + 8;
  return (
    <div data-testid={`shop:set:${group.boostSet.id}`} style={{ position: 'relative', height }}>
      <CheckBar
        testId={`shop:bar:${group.boostSet.id}`}
        skin={skin}
        x={barX}
        y={barH / 2}
        w={barW}
        scale={scale}
        text={group.boostSet.dn}
        state="standard"
        down={all}
        title={barHint}
        onLongPress={phone ? pressText(barHint) : undefined}
        onClick={() =>
          setOwned(
            group.boosts.map((p) => p.index),
            /*owned=*/ !all,
          )
        }
      />
      {group.boosts.map((shopBoost, i) => {
        const does = shopBoost.item.owned
          ? `owned: ${press} to mark it as still needed`
          : `${press} to mark it as owned`;
        const hint = `${shopBoost.boost.dn} (${does})`;
        return (
          // a box of no size around the ring, to grey out an owned piece without moving it
          <div
            key={shopBoost.index}
            data-shop-hover
            className="abs"
            style={{
              left: 0,
              top: 0,
              width: 0,
              height: 0,
              // a lone piece sits in the bar's ring: drawn over the bar's own check box, whose
              // layers go up to z 16 (CheckBox)
              zIndex: single ? 20 : undefined,
              opacity: shopBoost.item.owned ? 0.35 : 1,
              filter: shopBoost.item.owned ? 'grayscale(1)' : undefined,
            }}
          >
            <SlotRing
              testId={`shop:boost:${shopBoost.index}`}
              skin={skin}
              x={ringsX + (i % perRow) * step + step / 2}
              y={ringsY + Math.floor(i / perRow) * step + step / 2}
              size={ring}
              enhIcon={icon('enh', shopBoost.boost.icon)}
              frames={shopBoost.boost.bf}
              pog={boostPog(gd, shopBoost.boost)}
              level={enhLevelLabel(
                gd,
                shopBoost.boost,
                { boost: shopBoost.boost.id, ioLevel: shopBoost.item.level ?? undefined },
                LAST_LEVEL,
              )}
              title={hint}
              onLongPress={phone ? pressText(hint) : undefined}
              // phones have no hover and no copy keys
              onHover={
                phone
                  ? undefined
                  : (on) => hoverShop(on ? { boost: shopBoost.boost.id, level: shopBoost.item.level } : null)
              }
              onClick={() => setOwned([shopBoost.index], /*owned=*/ !shopBoost.item.owned)}
            />
          </div>
        );
      })}
    </div>
  );
}, sameBar);

/**
 * Whether a set's bar would draw the same: the list is put together anew on every change, so its
 * groups are new objects each time, and a mark on one enhancement would otherwise draw every bar
 * (up to 600 rings) again.
 *
 * @param a The bar's last props.
 * @param b Its next props.
 * @return True when nothing it draws from differs.
 */
function sameBar(a: SetBarProps, b: SetBarProps): boolean {
  if (a.gd !== b.gd || a.skin !== b.skin || a.phone !== b.phone || a.width !== b.width) return false;
  const x = a.group;
  const y = b.group;
  if (x.boostSet !== y.boostSet || x.boosts.length !== y.boosts.length) return false;
  return x.boosts.every((p, i) => {
    const q = y.boosts[i]!;
    return p.index === q.index && p.boost === q.boost && p.item.owned === q.item.owned && p.item.level === q.item.level;
  });
}

/** The props of ShopSets. */
interface ShopSetsProps {
  gd: GameData; // the game data
  skin: Skin; // the skin of the set bars
  list: ShoppingList; // the shopping list whose sets are drawn
  phone: boolean; // the phone layout
  width: number; // the room the bars have (stage px)
  recipes: RecipeData | null; // the game version's recipes, once in (useShoppingList's `data`); null before
}

/**
 * The sets on the list, one bar each. It also hears the copy keys for the enhancement under the
 * pointer, here or among the rows of what is needed (useCopyHovered), and says what was copied.
 */
export function ShopSets({ gd, skin, list, phone, width, recipes }: ShopSetsProps) {
  // the enhancement whose search was just copied: said for two seconds
  const [copied, setCopied] = useState<string | null>(null);
  useCopyHovered(gd, recipes, setCopied);
  useEffect(() => {
    if (copied === null) return;
    const t = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  if (!list.sets.length) {
    return (
      <div className="description-text" data-testid="shop:empty">
        Nothing is on the shopping list. The pieces of the swaps you keep show here, and stay once those swaps are
        applied.
      </div>
    );
  }
  return (
    <div data-testid="shop:sets">
      {list.sets.map((g) => (
        <SetBar key={g.boostSet.id} gd={gd} skin={skin} group={g} phone={phone} width={width} />
      ))}
      {list.unknown ? (
        <div className="body-text" style={{ color: MUTED_TEXT, fontSize: phone ? 16 : 13 }}>
          {list.unknown} {list.unknown === 1 ? 'item is' : 'items are'} not shown: this game version has no such set
          piece.
        </div>
      ) : null}
      {copied !== null ? (
        <div
          className="body-text"
          data-testid="shop:copied"
          role="status"
          style={{ color: PLAIN_TEXT, fontSize: 16, marginTop: 6 }}
        >
          Copied the auction house search for {copied}.
        </div>
      ) : null}
    </div>
  );
}

/** The props of NeedRow. */
interface NeedRowProps {
  gd: GameData; // the game data, for the enhancement's icon and its set's rarity
  row: ShopRow; // the thing to get
  phone: boolean; // the phone layout: a larger row, with no copy-key hover
  recipe: boolean; // the row is a recipe: its set's round icon alone, without the frame a crafted enhancement has
}

/** One thing to get: its icon, how many and its name in its rarity's colour. */
function NeedRow({ gd, row, phone, recipe }: NeedRowProps) {
  const size = phone ? 36 : 30;
  // a recipe or a salvage item has its own rarity; an enhancement to buy has its set's
  const boostSet = row.boost ? gd.boostSetOf.get(row.boost.id)?.boostSet : undefined;
  const kind = RARITY_KIND[row.rarity];
  const colorStyle = kind
    ? rarityStyle({ kind, name: '' })
    : row.rarity
      ? { color: '#fff' }
      : { color: '#fff', ...rarityStyle(boostSet ? setRarity(boostSet) : undefined) };
  const over =
    row.boost && !phone
      ? { boost: row.boost.id, level: row.level !== undefined ? row.level - 1 : (row.slottedLevel ?? null) }
      : null;
  return (
    <div
      data-testid={`shop:row:${row.key}`}
      data-shop-hover={over ? true : undefined}
      // a recipe's or an enhancement's row is that enhancement for the copy keys (a recipe's level is shown 1-based)
      onMouseEnter={over ? () => hoverShop(over) : undefined}
      onMouseLeave={over ? () => hoverShop(null) : undefined}
      style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: size + 4 }}
    >
      <div style={{ width: size, height: size, flexShrink: 0 }}>
        {row.boost && recipe ? (
          <img src={icon('enh', row.boost.icon)} width={size} height={size} alt="" />
        ) : row.boost ? (
          <BoostIcon gd={gd} boost={row.boost} size={size} />
        ) : row.icon ? (
          <img src={icon('salvage', row.icon)} width={size} height={size} alt="" />
        ) : null}
      </div>
      <div style={{ minWidth: 0 }}>
        <span style={{ color: '#fff' }}>{row.count}x</span> <span style={colorStyle}>{row.name}</span>
        {row.level !== undefined ? <span style={{ color: MUTED_TEXT }}> level {row.level}</span> : null}
      </div>
    </div>
  );
}

/** The props of SearchLine. */
interface SearchLineProps {
  line: string; // the search text shown and copied
  testId: string; // the data-testid of the line (its copy button adds ":copy")
}

/** A line to paste into the auction house's search, with the button that copies it. */
function SearchLine({ line, testId }: SearchLineProps) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const t = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(t);
  }, [state]);
  // copies the line to the clipboard and shows "Copied" (or "Select it" when that fails) for two seconds
  const copy = () => {
    // no clipboard (an old browser, a page without permission): the line can still be selected by hand
    if (!navigator.clipboard) return setState('failed');
    navigator.clipboard.writeText(line).then(
      () => setState('copied'),
      () => setState('failed'),
    );
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
      <div
        data-testid={testId}
        style={{
          flex: 1,
          minWidth: 0,
          userSelect: 'text',
          overflowWrap: 'anywhere',
          border: '1px solid #35507a',
          borderRadius: 8,
          padding: '4px 8px',
          color: '#fff',
          background: 'rgba(0,0,0,0.35)',
        }}
      >
        {line}
      </div>
      <button
        className="info-button"
        data-testid={`${testId}:copy`}
        aria-label={`Copy this search: ${line}`}
        style={{ position: 'static', flexShrink: 0, width: 96 }}
        onClick={copy}
      >
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Select it' : 'Copy'}
      </button>
    </div>
  );
}

/** The props of ShopNeeds. */
interface ShopNeedsProps {
  gd: GameData; // the game data
  list: ShoppingList; // the shopping list whose needs are drawn
  phone: boolean; // the phone layout: larger text, and no search lines
  recipes: RecipesState; // where this game version's recipes stand (useShoppingList)
}

/**
 * What is still needed: recipes, their salvage added up, and enhancements no recipe makes; then,
 * on desktop, the same as search lines for the auction house (a phone can't paste into the game).
 */
export function ShopNeeds({ gd, list, phone, recipes }: ShopNeedsProps) {
  const text: CSSProperties = { fontSize: phone ? 19 : 16, color: PLAIN_TEXT };
  const small: CSSProperties = { fontSize: phone ? 16 : 13, color: MUTED_TEXT };
  // a section heading; the first one has no space above it
  const heading = (t: string, first = false) => (
    <TitleText style={{ fontSize: 18, marginTop: first ? 0 : 14, marginBottom: 4 }}>{t}</TitleText>
  );
  if (!list.sets.length) return null;
  if (recipes === 'loading') return <div className="description-text">Loading the recipes...</div>;
  /**
   * A titled list of needed items, one row each.
   *
   * @param title The section's heading.
   * @param id The section's id (`recipes`, `salvage` or `buy`), used for the test id and to tell recipes.
   * @param items The rows to list.
   * @param first Whether this is the first section shown (no space above its heading).
   * @return The section, or null when there are no items.
   */
  const rows = (title: string, id: string, items: ShopRow[], first: boolean): ReactNode =>
    items.length ? (
      <div data-testid={`shop:${id}`}>
        {heading(title, first)}
        {items.map((r) => (
          <NeedRow key={r.key} gd={gd} row={r} phone={phone} recipe={id === 'recipes'} />
        ))}
      </div>
    ) : null;
  /**
   * A titled list of auction house search lines, each with a copy button.
   *
   * @param title The list's caption.
   * @param id The list's id, used in the test ids.
   * @param items The search lines.
   * @return The list, or null when there are no lines.
   */
  const lines = (title: string, id: string, items: string[]): ReactNode =>
    items.length ? (
      <div>
        <div style={{ ...small, margin: '6px 0 2px' }}>{title}</div>
        {items.map((l, i) => (
          <SearchLine key={`${i}:${l}`} line={l} testId={`shop:line:${id}:${i}`} />
        ))}
      </div>
    ) : null;
  const nothing = !list.recipes.length && !list.buy.length;
  return (
    <div className="body-text" style={text}>
      {recipes === 'ready' ? null : (
        <div data-testid="shop:norecipes" style={{ ...small, marginBottom: 8 }}>
          {recipes === 'missing' ? 'This game version has no recipe list' : "The recipes couldn't be loaded"}, so every
          piece is listed as an enhancement.
        </div>
      )}
      {nothing ? <div data-testid="shop:done">You have everything on the list.</div> : null}
      {rows('Recipes', 'recipes', list.recipes, /*first=*/ true)}
      {rows('Salvage', 'salvage', list.salvage, /*first=*/ false)}
      {rows('Enhancements', 'buy', list.buy, /*first=*/ !list.recipes.length)}
      {nothing || phone ? null : (
        <div data-testid="shop:lines">
          {heading('Auction house searches')}
          {lines('Recipes', 'recipes', list.lines.recipes)}
          {lines('Salvage', 'salvage', list.lines.salvage)}
          {lines('Enhancements', 'buy', list.lines.buy)}
        </div>
      )}
    </div>
  );
}
