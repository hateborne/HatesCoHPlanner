/** The overview's geometry: its panels' places and sizes, and each panel's row geometry (desktop and phone). */
import { S, SX, vs, vx } from '../../skin/metrics.ts';

export const COLUMNS = [
  { x: 33, w: 480, column: 0 },
  { x: 523, w: 480, column: 1 },
  { x: 1013, w: 480, column: 2 },
];
export const TOP = 170;
export const H = 875;
const POWER_SPEC_H = 65; // uiLevelSpec.c row height (virtual)
const SPEC_W = 36; // ring spacing (virtual, x s)
// EnhncTray_Ring at scale .5, 12% smaller here than on the slot screen so a full row of six
// reads as separate rings
const RING = vs(35) * 0.88;
// ring spacing shrunk with the rings, so they sit edge to edge like the slot screen's
const RING_STEP = SPEC_W * S * 0.88;
const SWITCH = 30; // the floating on/off button
// phones: finger-sized rings, switches and level orbs, and the rows spaced to hold them
const PHONE_RING = 56;
const PHONE_RING_STEP = 58;
const PHONE_SWITCH = 48;
const PHONE_ROW = 104;
// phones: the rings hang below the bar's center (so its name sits centered in the bar), not over it
const PHONE_RING_DY = 38;
// phones: the Totals tab's text, a little larger than the desktop panel's
export const TOTALS_ZOOM = 1.15;
// phones: the patch-move changes bar between the panel and Back / Next
export const NOTES_BAR = 56;
// width of the Origin / Alignment (and Continue) buttons at the top
export const OA_W = vx(150);
// desktop: the build's name ends this far short of the Origin / Alignment button
export const TITLE_GAP = 12;

/** One panel's row geometry, in px relative to its scroll viewport (as AddEnhancementSlot's). */
export interface OverviewGeometry {
  barCx: number;
  barW: number;
  ringX: number;
  ring: number; // slot ring size
  ringStep: number; // slot ring spacing
  ringDy: number; // the rings' center below the bar's center
  sw: number; // the on/off switch's size
  boxW: number;
  start: number;
  row: number;
  unit: number;
  phone: boolean;
}

/**
 * @param width The panel's scroll viewport width.
 * @param unit Virtual-y to stage px for the in-row offsets.
 * @param phone Finger-sized rings and switches, with the first ring as clear of the icon as on the desktop.
 */
export function overviewGeometry(width: number, unit: number, phone = false): OverviewGeometry {
  const barCx = 62; // the level tag sits in the margin left of the icon
  const sw = phone ? PHONE_SWITCH : SWITCH;
  const barW = width - barCx - 2 * sw - 6;
  const ring = phone ? PHONE_RING : RING;
  const ringStep = phone ? PHONE_RING_STEP : RING_STEP;
  const ringX = phone ? barCx + 48 - ringStep : barCx - 2 * SX;
  return {
    barCx,
    barW,
    ringX,
    ring,
    ringStep,
    ringDy: phone ? PHONE_RING_DY : 20 * S,
    sw,
    boxW: barW - 10 * SX,
    start: phone ? -10 * unit : -19 * unit,
    row: phone ? PHONE_ROW : POWER_SPEC_H * unit,
    unit,
    phone,
  };
}
