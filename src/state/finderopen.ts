/**
 * Whether the set finder's pane is open. Kept apart from the finder's own state (finder.ts) so the
 * screens that only show its button don't pull the finder's engine into the page's first download:
 * the pane and everything behind it load when it is first opened (App.tsx).
 */
import { create } from 'zustand';
import type { PowerPick } from '../engine/finder/query.ts';

/** The pane's open flag, and the powers being picked on the overview for it. */
interface FinderOpen {
  panelOpen: boolean; // the pane shows
  picking: boolean; // the pane is out of the way while the player clicks the powers to consider on the overview
  chosenPowers: PowerPick[]; // the powers picked so far
}

export const useFinderOpen = create<FinderOpen>(() => ({ panelOpen: false, picking: false, chosenPowers: [] }));

/** Open the set finder's pane. */
export function openSetFinder(): void {
  useFinderOpen.setState({ panelOpen: true });
}

/** Close the set finder's pane; its search and kept swaps stay until the build changes. */
export function closeSetFinder(): void {
  useFinderOpen.setState({ panelOpen: false, picking: false, chosenPowers: [] });
}

/**
 * Put the pane out of the way so the player can click the powers to consider on the overview.
 *
 * @param chosenPowers The powers the search is kept to already.
 */
export function startPickingPowers(chosenPowers: readonly PowerPick[]): void {
  useFinderOpen.setState({ picking: true, chosenPowers: [...chosenPowers] });
}

/** Bring the pane back; what was chosen stays in `chosenPowers` for the pane to take. */
export function stopChoosingPowers(): void {
  useFinderOpen.setState({ picking: false });
}

/** Pick a power, or let a picked one go. */
export function toggleChosenPower(p: PowerPick): void {
  const { chosenPowers } = useFinderOpen.getState();
  const has = chosenPowers.some((x) => x.key === p.key && x.power === p.power);
  useFinderOpen.setState({
    chosenPowers: has ? chosenPowers.filter((x) => !(x.key === p.key && x.power === p.power)) : [...chosenPowers, p],
  });
}
