import { useEffect } from 'react';
import { create } from 'zustand';
import type { BoostSet, Power, PowerSet } from '../data/types.ts';
import type { PetCard } from '../engine/petcards.ts';
import type { BoostSetBonusLine } from '../engine/boostsetbonus.ts';
import type { BuildEntry } from '../engine/rules.ts';
import type { Point } from './stagelayout.ts';

/**
 * Pointer-hover state, kept out of the main store and out of each screen's own state on purpose:
 * a hover only re-renders the small pieces that subscribe to it (a description box, one glow, one
 * level orb, the tooltip), never the whole screen.
 */
export interface HoverState {
  // power / set under the pointer (the green description boxes) and its bar (window px)
  description: { power?: Power; powerSet?: PowerSet; anchor?: DOMRect } | null;
  // power bar under the pointer (tooltip), and the bar itself (window px)
  tooltip: { entry: BuildEntry; x: number; y: number; anchor?: DOMRect } | null;
  ringTooltip: { entry: BuildEntry; slot: number; x: number; y: number } | null; // filled slot ring under the pointer
  blink: number | null; // 0-based level whose orb blinks (the hovered pick or slot was taken then)
  orb: number | null; // 0-based level of the hovered orb (lights that level's pick / slots)
  press: PressTooltip | null; // phones: what a long press is showing (they have no hover)
  swap: string | null; // set finder: the result row under the pointer (its id), whose gains and losses show
  // pet pane: the pet power under the pointer (its power info shows), the point (stage px) and its
  // name (window px)
  petPower: { card: PetCard; power: Power; x: number; y: number; anchor?: DOMRect } | null;
  // enhancement picker: the set name under the pointer, its bonuses as they stand for the power
  // (boostSetBonusLines), the point (stage px)
  boostSetTooltip: { boostSet: BoostSet; lines: BoostSetBonusLine[]; x: number; y: number } | null;
  // set finder's shopping list: the enhancement under the pointer (its id, its 0-based level),
  // which the copy keys copy the search for
  shop: { boost: number; level: number | null } | null;
  // set finder's gains and losses: the piece under the pointer that a swap takes out or puts in,
  // given as a power with the slots it would have then (the enhancement tooltip), and the point (stage px)
  finderEnh: { entry: BuildEntry; slot: number; x: number; y: number } | null;
  capWarning: boolean; // the totals' recharge cap warning is under the pointer (its tooltip shows)
}

/**
 * Phones: the tooltip a long press opened, at the press point (window px). A power shows its
 * description, slot details and detailed numbers (with any rule it breaks); a filled slot its
 * enhancement; a pet's power in the pet pane its power info; a set's name in the enhancement
 * picker the set's bonuses as they stand for the power (boostSetBonusLines); anything else its help
 * text.
 */
export type PressTooltip = Point &
  (
    | { kind: 'power'; entry: BuildEntry; notes: string[] }
    | { kind: 'enh'; entry: BuildEntry; slot: number }
    | { kind: 'text'; text: string }
    | { kind: 'petPower'; card: PetCard; power: Power }
    | { kind: 'set'; boostSet: BoostSet; lines: BoostSetBonusLine[] }
  );

const EMPTY: HoverState = {
  description: null,
  tooltip: null,
  ringTooltip: null,
  blink: null,
  orb: null,
  press: null,
  swap: null,
  petPower: null,
  boostSetTooltip: null,
  shop: null,
  finderEnh: null,
  capWarning: false,
};

export const useHover = create<HoverState>(() => EMPTY);

/** Forget every hover (a screen opened or closed, or the build changed under the pointer). */
export function clearHover(): void {
  useHover.setState(EMPTY);
}

/** Start a screen with no hover left over from the previous one, and leave none behind. */
export function useFreshHover(): void {
  useEffect(() => {
    clearHover();
    return clearHover;
  }, []);
}

/**
 * Phones: a long-press handler that shows a help text (for longPress and the chrome's onLongPress).
 *
 * @param text The text to show; a line break starts a new line.
 * @return The handler, given the press point in window px.
 */
export function pressText(text: string): (pt: { x: number; y: number }) => void {
  return (pt) => useHover.setState({ press: { kind: 'text', text, ...pt } });
}

/**
 * Describe a power while it is hovered (null: the pointer left it). Stable, so it never re-renders a list.
 *
 * @param power The power, or null.
 * @param anchor Its bar (window px), which the tooltip keeps clear of.
 */
export function hoverPower(power: Power | null, anchor?: DOMRect): void {
  useHover.setState({ description: power ? { power, anchor } : null });
}
