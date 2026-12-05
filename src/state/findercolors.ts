/** The set finder's priority colours: the colour of each priority row's lines in the gains and losses, and their glow. */
import { create } from 'zustand';
import { MAX_GOALS } from '../engine/finder/query.ts';
import { LOCAL_STORAGE, tryStorage } from '../io/storage.ts';

// where the colours and each row's glow are kept (browser settings, like the other switches)
export const PRIORITY_COLORS_KEY = 'hcp.finderColors';
export const PRIORITY_GLOW_KEY = 'hcp.finderGlow';
// each row's colour until the player picks one: the hero title's gold, the gains' green, the losses' red
export const DEFAULT_PRIORITY_COLORS: readonly string[] = ['#ffff00>#ffa500', '#5cff5c', '#ff5a5a'];

// a stored colour as the picker writes it (TEXT_COLORS): "#rrggbb", "#top>#bottom" or "#left|#right"
const TEXT_COLOR = /^#[0-9a-f]{6}([>|]#[0-9a-f]{6})?$/;

/** The priority colours and their glow, with their setters. */
interface PriorityColors {
  colors: string[]; // one a priority row: "#rrggbb", or a gradient (TEXT_COLORS)
  glows: boolean[]; // one a priority row: its lines' labels glow in their colour
  preview: { row: number; color: string } | null; // a colour under the pointer in a row's picker: shown, not kept
  setColor: (row: number, color: string) => void;
  setGlow: (row: number, on: boolean) => void;
  setPreview: (preview: { row: number; color: string } | null) => void;
  reset: () => void; // every row back to its default colour, no glow
}

/** @return The stored list under a key, or an empty one. */
function readList(key: string): unknown[] {
  const stored = tryStorage(LOCAL_STORAGE, (s) => JSON.parse(s.getItem(key) ?? '[]') as unknown, [] as unknown);
  return Array.isArray(stored) ? stored : [];
}

/** @return The stored colours, a row's default where one is missing or not a colour. */
function readColors(): string[] {
  const list = readList(PRIORITY_COLORS_KEY);
  return Array.from({ length: MAX_GOALS }, (_, i) => {
    const c: unknown = list[i];
    return typeof c === 'string' && TEXT_COLOR.test(c) ? c : DEFAULT_PRIORITY_COLORS[i]!;
  });
}

/** @return The stored glow of each row (off where missing). */
function readGlows(): boolean[] {
  const list = readList(PRIORITY_GLOW_KEY);
  return Array.from({ length: MAX_GOALS }, (_, i) => list[i] === true);
}

/** @return Each row's colour as shown: the one under the pointer in its picker, else its own. */
export function shownColors(c: Pick<PriorityColors, 'colors' | 'preview'>): string[] {
  const { colors, preview } = c;
  return preview ? colors.map((color, i) => (i === preview.row ? preview.color : color)) : colors;
}

// the priority colours, kept in the browser
export const usePriorityColors = create<PriorityColors>((set, get) => ({
  colors: readColors(),
  glows: readGlows(),
  preview: null,
  setColor: (row, color) => {
    const colors = get().colors.map((c, i) => (i === row ? color : c));
    tryStorage(LOCAL_STORAGE, (s) => s.setItem(PRIORITY_COLORS_KEY, JSON.stringify(colors)), undefined);
    set({ colors, preview: null });
  },
  setGlow: (row, on) => {
    const glows = get().glows.map((g, i) => (i === row ? on : g));
    tryStorage(LOCAL_STORAGE, (s) => s.setItem(PRIORITY_GLOW_KEY, JSON.stringify(glows)), undefined);
    set({ glows });
  },
  setPreview: (preview) => set({ preview }),
  reset: () => {
    tryStorage(
      LOCAL_STORAGE,
      (s) => {
        s.removeItem(PRIORITY_COLORS_KEY);
        s.removeItem(PRIORITY_GLOW_KEY);
      },
      undefined,
    );
    set({ colors: [...DEFAULT_PRIORITY_COLORS], glows: Array.from({ length: MAX_GOALS }, () => false), preview: null });
  },
}));
