import type { PowerSet } from '../data/types.ts';
import type { BuildEntry } from '../engine/rules.ts';

/** The entries of one power set, listed under one heading in a panel (the slot screen's and the overview's). */
export interface PowerSetGroup {
  powerSet: PowerSet | null; // the set, or null for the entries of no set ("Other")
  title: string; // the heading's text
  entries: BuildEntry[]; // the set's entries, in the panel's order
}
