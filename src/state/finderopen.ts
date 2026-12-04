/**
 * Whether the set finder's pane is open. Kept apart from the finder's own state (finder.ts) so the
 * screens that only show its button don't pull the finder's engine into the page's first download:
 * the pane and everything behind it load when it is first opened (App.tsx).
 */
import { create } from 'zustand';
import type { PowerPick } from '../engine/finder/query.ts';

/** The panel's open flag, whether it is drawn yet, and the powers being picked on the overview for it. */
interface FinderOpen {
  panelOpen: boolean; // the panel was asked for
  panelDrawn: boolean; // the panel is drawn over the overview (not yet while its code downloads)
  picking: boolean; // the pane is out of the way while the player clicks the powers to consider on the overview
  chosenPowers: PowerPick[]; // the powers picked, kept until the search is reset or the page reloads
  pickingDone: boolean; // Done was pressed: the pane takes `chosenPowers` as its search's powers when it is back
  // the sets whose other placements show in the lists ("Show N other placements"): kept while the
  // panel is open, whichever phone tab shows and while powers are picked
  unfolded: number[];
}

export const useFinderOpen = create<FinderOpen>(() => ({
  panelOpen: false,
  panelDrawn: false,
  picking: false,
  chosenPowers: [],
  pickingDone: false,
  unfolded: [],
}));

/**
 * Say whether the panel is drawn (App.tsx: once its code has arrived, until it closes).
 *
 * @param panelDrawn Whether it is drawn.
 */
export function setPanelDrawn(panelDrawn: boolean): void {
  useFinderOpen.setState({ panelDrawn });
}

/** Open the set finder's pane. */
export function openSetFinder(): void {
  useFinderOpen.setState({ panelOpen: true });
}

/** Close the set finder's pane; its search and kept swaps stay until the build changes, the powers picked until a reset. */
export function closeSetFinder(): void {
  useFinderOpen.setState({ panelOpen: false, picking: false, pickingDone: false, unfolded: [] });
}

/**
 * Show a set's other placements in the lists, or hide them.
 *
 * @param setId The set's id.
 */
export function toggleUnfolded(setId: number): void {
  const { unfolded } = useFinderOpen.getState();
  useFinderOpen.setState({
    unfolded: unfolded.includes(setId) ? unfolded.filter((x) => x !== setId) : [...unfolded, setId],
  });
}

/**
 * Put the pane out of the way so the player can click the powers to consider on the overview.
 *
 * @param chosenPowers The powers the search is kept to already.
 */
export function startPickingPowers(chosenPowers: readonly PowerPick[]): void {
  useFinderOpen.setState({ picking: true, chosenPowers: [...chosenPowers] });
}

/** Done: bring the pane back, kept to the powers picked (none picked: every power again). */
export function finishPicking(): void {
  useFinderOpen.setState({ picking: false, pickingDone: true });
}

/** Pick a power, or let a picked one go. */
export function toggleChosenPower(p: PowerPick): void {
  const { chosenPowers } = useFinderOpen.getState();
  const has = chosenPowers.some((x) => x.key === p.key && x.power === p.power);
  useFinderOpen.setState({
    chosenPowers: has ? chosenPowers.filter((x) => !(x.key === p.key && x.power === p.power)) : [...chosenPowers, p],
  });
}
