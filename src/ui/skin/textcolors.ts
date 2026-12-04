/**
 * The text colours the planner writes in, as the set finder's priority colour picker offers them:
 * the skins' title and heading gradients and the set rarities' gradients first, then each plain
 * colour once. A gradient is written "top>bottom" ("#ffff00>#ffa500") or "left|right" (a set
 * rarity's), a plain colour "#rrggbb".
 */
import type { CSSProperties } from 'react';
import { ATTENTION, BAD, CHOSEN, ISSUE, MUTED_TEXT, NOTE_TEXT, PLAIN_TEXT, RARITY_COLORS } from './palette.ts';
import { SKINS } from './skin.ts';

// the totals' gains (TotalsPanel's GOOD) and the set finder's soft-cap purple (Diff's AT_SOFT_CAP)
const GAIN_TEXT = '#5cff5c';
const SOFT_CAP_TEXT = '#d2a8ff';

/** @return A CSS colour ("#abc", "#aabbcc", "rgba(r,g,b,a)") as "#rrggbb" (alpha dropped), or null. */
function hex(color: string): string | null {
  const c = color.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) return `#${[...c.slice(1)].map((d) => d + d).join('')}`;
  const m = /^rgba?\((\d+),(\d+),(\d+)/.exec(c.replace(/\s/g, ''));
  return m ? `#${[m[1], m[2], m[3]].map((n) => (+n!).toString(16).padStart(2, '0')).join('')}` : null;
}

/** @return The picker's colours: the skins' and set rarities' gradients, then the plain text colours, each once. */
function collect(): string[] {
  const gradients: string[] = [];
  const plain: (string | null)[] = ['#ffffff', hex(PLAIN_TEXT), hex(MUTED_TEXT), hex(ATTENTION), hex(CHOSEN)];
  plain.push(GAIN_TEXT, hex(BAD), hex(ISSUE), SOFT_CAP_TEXT, hex(NOTE_TEXT));
  for (const skin of Object.values(SKINS)) {
    for (const [top, bottom] of [skin.title, skin.heading]) {
      const a = hex(top);
      const b = hex(bottom);
      if (a && b) (a === b ? plain : gradients).push(a === b ? a : `${a}>${b}`);
    }
    plain.push(hex(skin.standard.text2), hex(skin.selected.text2), hex(skin.description));
    plain.push(hex(skin.poolDescription), hex(skin.poolHeading));
  }
  for (const c of Object.values(RARITY_COLORS))
    if (typeof c === 'string') plain.push(hex(c));
    else gradients.push(`${hex(c[0])}|${hex(c[1])}`);
  return [...new Set([...gradients, ...plain].filter((c): c is string => !!c))];
}

// the colours the picker offers, in its order
export const TEXT_COLORS: readonly string[] = collect();

/** @return A text colour's two ends ("#a>#b" top to bottom, "#a|#b" left to right; a plain one twice) and its CSS gradient (null for a plain one). */
function ends(color: string): { from: string; to: string; gradient: string | null } {
  const across = color.includes('|');
  const [from, to] = color.split(/[>|]/) as [string, string | undefined];
  return { from, to: to ?? from, gradient: to ? `linear-gradient(${across ? '90deg, ' : ''}${from}, ${to})` : null };
}

/** @return A text colour as a CSS background: the colour, or its gradient. */
export function colorFill(color: string): string {
  return ends(color).gradient ?? color;
}

/** @return A box's glow in a text colour (a gradient's two ends): a near and a far blur outside it. */
export function boxGlow(color: string): string {
  const { from, to } = ends(color);
  return `0 0 6px 1px ${from}, 0 0 12px 2px ${to}`;
}

/**
 * The style that writes text in a picked colour: a gradient is painted through the letters
 * (background-clip). A glow is drawn apart, as blurred copies behind the text (TotalsRow's labelGlow).
 *
 * @param color The colour ("#rrggbb", "#top>#bottom" or "#left|#right").
 * @return The style for the text's own element.
 */
export function textColorStyle(color: string): CSSProperties {
  const { from, gradient } = ends(color);
  if (!gradient) return { color: from };
  return {
    backgroundImage: gradient,
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    color: 'transparent',
  };
}
