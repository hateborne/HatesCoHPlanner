import { serverById } from '../../data/servers.ts';
import { SKIN_VARIANTS } from './skinvariants.ts';

/**
 * In-game UI skins. Colors are the client's own (Game/src/UI/uiUtil.h + setupUIColors in
 * uiUtilMenu.c), stored as CSS rgba() strings. Texture variants use the V_ / P_ prefixes the
 * client uses for the villain and Praetorian skins.
 */

export type SkinName = 'hero' | 'villain' | 'praetorian';

/** One element state's colors (setElemColors: base, frame, fill, text, text2, highlight). */
export interface ElementColors {
  base: string;
  frame: string;
  fill: string;
  text: string;
  text2: string;
  highlight: string;
}

/** One UI skin (hero, villain or Praetorian): the colours the screens use and the texture prefix. */
export interface Skin {
  name: SkinName;
  prefix: '' | 'v_' | 'p_';
  standard: ElementColors;
  selected: ElementColors;
  unselectable: ElementColors;
  title: [string, string]; // heading gradient (top, bottom)
  heading: [string, string]; // set headings: setHeadingFontFromSkin(1) (uiUtilMenu.c)
  description: string; // level-up description text (uiLevelPower.c gTextAttr)
  poolDescription: string; // pool picker description text (uiPowers.c gSmallTextAttr)
  poolHeading: string; // drawMenuHeader bottom color ("POOL POWERS")
  menuBorder: string;
  button: [string, string]; // the planner's own buttons (.info-button): gradient top, bottom (also the glow)
  setFill: string; // PowerSetFrame's PSET_FRAME_CLR fill (uiPowers.c: 0000ff44 / ff000044 / 00000066)
  // planner: hover boxes and the enhancement picker in the set frames' colour as seen on screen (the
  // skin's background_skyline_normal averaged over the overview's panels, x 0.467 for the panels'
  // 0x00000088, then setFill over it; the hero and villain skies are even, the Praetorian one a
  // gradient)
  panel: string;
  panelBorder: string; // planner: those boxes' outline
  select: [string, string]; // planner: drop-down lists' gradient (top, bottom; the bottom also fills their options)
  orb: OrbColors; // planner: the overview's level strip
}

/** The overview's level orbs (a planner extra): ring and filled colour for slot and power levels. */
export interface OrbColors {
  slotRing: string;
  slotFill: string;
  pickRing: string;
  pickFill: string;
}

/** 0xRRGGBBAA -> CSS rgba(). */
export function rgba(c: number): string {
  const r = (c >>> 24) & 0xff;
  const g = (c >>> 16) & 0xff;
  const b = (c >>> 8) & 0xff;
  const a = (c & 0xff) / 255;
  return `rgba(${r},${g},${b},${Number(a.toFixed(3))})`;
}

const CLR_WHITE = 0xffffffff;
const CLR_HIGH_N = 0xffffff88;
const CLR_GREY = 0xa0a0a0ff;
const DARK_GREY = 0x444444ff;

const grey: ElementColors = {
  base: rgba(0x1e1e1eff),
  frame: rgba(0x444444ff),
  fill: rgba(0x6e6e6e68),
  text: rgba(CLR_WHITE),
  text2: rgba(0x8fa1b8ff),
  highlight: rgba(0xffffff22),
};

export const SKINS: Record<SkinName, Skin> = {
  hero: {
    name: 'hero',
    prefix: '',
    standard: {
      base: rgba(0x0061d9ff),
      frame: rgba(0x4f94ffff),
      fill: rgba(0x0061d968),
      text: rgba(CLR_WHITE),
      text2: rgba(0x90e2fcff),
      highlight: rgba(CLR_HIGH_N),
    },
    selected: {
      base: rgba(0x00d919ff),
      frame: rgba(0x00d919ff),
      fill: rgba(0x00d91968),
      text: rgba(CLR_WHITE),
      text2: rgba(0x88ffaaff),
      highlight: rgba(CLR_HIGH_N),
    },
    unselectable: grey,
    title: ['#ffff00', '#ffa500'],
    heading: ['#ffff00', '#ffa500'],
    description: '#48ff48',
    poolDescription: '#00ff00',
    poolHeading: '#88b6ff',
    menuBorder: rgba(0x4f94ffff),
    button: ['#1f6dff', '#0a3fb5'],
    setFill: 'rgba(0,0,255,0.153)',
    panel: 'rgba(1,5,63,0.97)',
    panelBorder: '#3a55d6',
    select: ['#0c2a6e', '#04102e'],
    orb: { slotRing: '#4f94ff', slotFill: '#0b3d9a', pickRing: '#ffd200', pickFill: '#6b5400' },
  },
  villain: {
    name: 'villain',
    prefix: 'v_',
    standard: {
      base: rgba(0x580008ff),
      frame: rgba(CLR_WHITE),
      fill: rgba(0x58000868),
      text: rgba(CLR_WHITE),
      text2: rgba(0xfce290ff),
      highlight: rgba(CLR_HIGH_N),
    },
    selected: {
      base: rgba(0xa00008ff),
      frame: rgba(0xfca91aff),
      fill: rgba(0xa0000868),
      text: rgba(CLR_WHITE),
      text2: rgba(0xff88aaff),
      highlight: rgba(CLR_HIGH_N),
    },
    unselectable: grey,
    title: ['#ffff00', '#ffa500'],
    heading: ['#ffff00', '#ffa500'],
    description: '#48ff48',
    poolDescription: '#ff8800',
    poolHeading: '#aaaaaa',
    menuBorder: rgba(0xff944fff),
    // the skin's own bar colours: selected meat over standard meat
    button: [rgba(0xa00008ff), rgba(0x580008ff)],
    setFill: 'rgba(255,0,0,0.153)',
    panel: 'rgba(47,0,0,0.97)',
    panelBorder: rgba(0xff944fff),
    select: [rgba(0x580008ff), '#240003'],
    orb: { slotRing: rgba(0xff944fff), slotFill: rgba(0x580008ff), pickRing: '#ffd200', pickFill: '#6b5400' },
  },
  praetorian: {
    name: 'praetorian',
    prefix: 'p_',
    standard: {
      base: rgba(0x424242ff),
      frame: rgba(CLR_WHITE),
      fill: rgba(0x151515ff),
      text: rgba(CLR_WHITE),
      text2: rgba(CLR_WHITE),
      highlight: rgba(0xffffff88),
    },
    selected: {
      base: rgba(0x989898ff),
      frame: rgba(0xe0ff00ff),
      fill: rgba(DARK_GREY),
      text: rgba(CLR_WHITE),
      text2: rgba(CLR_WHITE),
      highlight: rgba(0xffffff88),
    },
    unselectable: { ...grey, text2: rgba(0x8fa1b8ff) },
    title: ['#ffffff', '#c8c8c8'],
    heading: ['#ffffff', '#ffffff'],
    description: '#e8cc4c',
    poolDescription: '#e8cc4c',
    poolHeading: '#ffffff',
    menuBorder: rgba(CLR_GREY),
    // the skin's own bar colours: selected meat over standard meat
    button: [rgba(0x989898ff), rgba(0x424242ff)],
    setFill: 'rgba(0,0,0,0.4)',
    panel: 'rgba(63,55,34,0.97)', // the upper third: its gold sky shows most behind the sets' frames
    panelBorder: rgba(CLR_GREY),
    select: [rgba(0x424242ff), '#1a1a1a'],
    orb: { slotRing: rgba(CLR_GREY), slotFill: rgba(0x424242ff), pickRing: '#e8cc4c', pickFill: '#5a4c10' },
  },
};

export const CLR_SHADOW = rgba(0x0000007a);
export const CLR_HIGH = rgba(0xffffff88); // CLR_HIGH: the meat highlight strips
export const CLR_CBLOW = rgba(0x00000093);
export const CLR_CRDS = rgba(0x000000bf);
export const CLR_DESCRIPTION = rgba(0x48ff48ff);

/**
 * URL of an exported UI texture, e.g. ui('creation/common/checkbar/checkbar_meat_base_mid', skin).
 *
 * With a villain or Praetorian skin this ports addAtlasTex (textureatlas.c): the "v_" / "p_" +
 * file name variant is used whenever the client ships one, else the plain texture.
 *
 * @param path Texture path under gui/, without extension.
 * @param skin The current skin; omit for skin-independent textures.
 * @return The asset URL.
 */
export function ui(path: string, skin?: Skin): string {
  let p = path.toLowerCase();
  if (skin?.prefix) {
    const i = p.lastIndexOf('/');
    const alt = `${p.slice(0, i + 1)}${skin.prefix}${p.slice(i + 1)}`;
    if (SKIN_VARIANTS.has(alt)) p = alt;
  }
  const big = p.includes('/backgrounds/');
  return `${import.meta.env.BASE_URL}assets/ui/${p}.${big ? 'webp' : 'png'}`;
}

/**
 * URL of an icon.
 *
 * Homecoming's icons are in assets/icons/. Another server keeps its own copy of every icon it shows
 * (public/assets/<server>/, pipeline plan_icon_overlay), and its data names them "<server>:<name>".
 * A prefix that names no server the site carries is read as part of a shared name.
 *
 * @param kind The icon folder: powers | enh | at | origin.
 * @param name The icon name from the game data.
 * @return The asset URL.
 */
export function icon(kind: 'powers' | 'enh' | 'at' | 'origin' | 'salvage', name: string): string {
  const base = import.meta.env.BASE_URL;
  const colon = name.indexOf(':');
  const own = colon > 0 ? serverById(name.slice(0, colon)) : undefined;
  if (own) return `${base}assets/${own.id}/icons/${kind}/${name.slice(colon + 1).toLowerCase()}.png`;
  return `${base}assets/icons/${kind}/${name.toLowerCase()}.png`;
}
