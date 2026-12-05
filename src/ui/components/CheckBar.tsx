import { useState } from 'react';
import { fitScale, FONTS, getDevPx, S, snap } from '../skin/metrics.ts';
import { CLR_CBLOW, CLR_CRDS, CLR_SHADOW, ui, type ElementColors, type Skin, type SkinName } from '../skin/skin.ts';
import { longPress, pressKeys, touchPress } from '../press.ts';
import { play } from '../sound.ts';
import { GameText, useFontsReady } from './GameText.tsx';
import { Sprite } from './Sprite.tsx';
import { useStage } from './Stage.tsx';
import type { Point } from '../stagelayout.ts';

/** How a check bar is coloured: normal, chosen, or grayed out (cannot be picked). */
export type BarState = 'standard' | 'selected' | 'unselectable';

/** The props of CheckBar: where it sits on the stage, what it says, how it looks and what it does. */
interface CheckBarProps {
  skin: Skin;
  x: number; // check box center (stage px), like drawCheckBarEx's x
  y: number; // bar vertical center
  w: number; // bar width from x (stage px; the client passes 240*sx etc.)
  scale?: number; // the client's draw scale (screenScale = s by default)
  text: string;
  state: BarState;
  down?: boolean; // checked (owned / chosen)
  icon?: string; // power icon in a power ring instead of the check box
  halfText?: boolean; // title_9 label, no fit, no hover growth (uiLevelSpec)
  hitPad?: number; // extra touch room above and below the bar (stage px), not drawn
  isPower?: boolean; // drawCheckBarEx isPower: a power ring (and hole) in place of the check box
  noBox?: boolean; // no check box: drawMenuBar's rounded left cap, label centered
  clickSounds?: string[]; // played on a click (default: the level-up screens' powerselect2)
  hoverSounds?: boolean; // the character creator's N_MouseEnter / N_MouseExit (drawHybridBar)
  onClick?: () => void;
  // planner extra: an 'unselectable' bar that still takes a click, to fix it (the overview's rule
  // breaks)
  fixable?: boolean;
  onRightClick?: () => void; // planner extra: right-click undoes (e.g. removes a slot placed at this level)
  onLongPress?: (pt: Point) => void; // phones: press and hold (window px), in place of hovering
  onHover?: (on: boolean, anchor?: DOMRect) => void; // anchor: the bar's outline (window px) when the pointer enters
  title?: string;
  testId?: string; // data-testid for the browser tests (e2e/)
  glow?: boolean; // planner extra: the bar lit half again as bright with its skin's glow around its shape (the set finder's picked powers)
}

const CHECKBOX_W = 38;
// the picked bar's glow by skin: its colour, and the tight and wide shadows' radii (before the bar's
// scale, ~1.46 on the overview: 3px and 9px there); the villain's red is brighter and wider, to
// stand out on red bars
const PICK_GLOW: Record<SkinName, { color: string; near: number; far: number }> = {
  hero: { color: 'rgb(40, 110, 255)', near: 2, far: 6 }, // sapphire
  villain: { color: 'rgb(255, 40, 40)', near: 2.75, far: 9.5 },
  praetorian: { color: 'rgb(255, 165, 0)', near: 2, far: 6 }, // amber
};

/**
 * The CSS filter of a picked bar: half again as bright, with its skin's tight and wide glow.
 *
 * @param skin The skin the bar is drawn in.
 * @param s The bar's scale.
 * @return The filter.
 */
function pickGlow(skin: SkinName, s: number): string {
  const { color, near, far } = PICK_GLOW[skin];
  return `brightness(1.5) drop-shadow(0 0 ${near * s}px ${color}) drop-shadow(0 0 ${far * s}px ${color})`;
}

/** brightenColor(c, 60) from uiUtilMenu.c. */
function brighten(c: string, amt: number): string {
  return c.replace(
    /rgba?\((\d+),(\d+),(\d+)/,
    (_, r, g, b) => `rgba(${Math.min(255, +r + amt)},${Math.min(255, +g + amt)},${Math.min(255, +b + amt)}`,
  );
}

/**
 * The in-game check bar, a direct port of drawCheckBarEx (uiUtilMenu.c:694-850): tinted frame
 * and meat strips, the round check box (or a power ring with an icon), and the title_12 label
 * at x + 24s with its baseline at y + 5s, shrunk to fit w - 33s.
 *
 * Every piece edge is snapped to a device pixel and neighbours share the same snapped edge, the
 * way the client's quads tile: abutting pieces at a fractional position would be anti-aliased
 * twice by the browser and leave a light or dark 1px seam where they meet.
 *
 * With `noBox` the bar is drawMenuBarSquished's instead (uiUtilMenu.c:859): L / MID / R frame and
 * meat over the same box, no check box, the label centered.
 */
export function CheckBar(props: CheckBarProps) {
  const {
    skin,
    x,
    y,
    w,
    scale = S,
    text,
    state,
    down,
    icon,
    halfText,
    hitPad = 0,
    isPower,
    noBox,
    clickSounds,
    hoverSounds,
    onClick,
    fixable,
    onRightClick,
    onLongPress,
    onHover,
    title,
    testId,
    glow,
  } = props;
  useFontsReady();
  const { phone } = useStage();
  const [hover, setHover] = useState(false);
  const selectable = (state !== 'unselectable' || !!fixable) && !!onClick;
  const chosen = down || state === 'selected';
  const colors: ElementColors = state === 'unselectable' ? skin.unselectable : chosen ? skin.selected : skin.standard;
  const lit = hover && selectable;
  const base = lit ? brighten(colors.base, 60) : colors.base;
  const textTop = lit ? brighten(colors.text, 60) : colors.text;
  const s = lit && !halfText ? scale + 0.1 : scale; // the client adds an absolute 0.1
  const selectedPrefix = chosen && state !== 'unselectable' ? 'selected_' : '';
  // drawCheckBarEx: the hero skin uses the colored frame textures, the others the _tintable ones
  const tt = skin.name === 'hero' ? '' : '_tintable';
  // the Praetorian skin lays a gold underlight over the meat of every non-gray bar
  const under = skin.name === 'praetorian' && state !== 'unselectable';
  const directory = 'creation/common/checkbar';

  // The hover/click box (BuildCBox(x, y - frameL.h*s/2, w, frameL.h*s)) widened to include the
  // bulb; everything else is placed relative to its snapped corner.
  const boxLeft = snap(x - 22 * s);
  const boxTop = snap(y - 19 * s);
  // an x in stage px as a device-pixel-snapped offset from the box's left edge
  const rx = (value: number) => snap(value) - boxLeft;
  // a y in stage px as a device-pixel-snapped offset from the box's top edge
  const ry = (value: number) => snap(value) - boxTop;

  // shared snapped column edges: [left end, end of the left cap, start of the right cap, right end]
  const capW = noBox ? 20 * s : 0;
  const xL = noBox ? x - 22 * s : x;
  const xMiddle0 = rx(xL + capW);
  const xMiddle1 = rx(noBox ? x + w - 20 * s : x + w - 22 * s);
  const xEnd = rx(noBox ? x + w : x + w - 2 * s);
  const frameR0 = rx(x + w - 22 * s);
  // drawMenuBarSquished lays its frame MID 2px over the L and R frames; abutting them instead
  // keeps the partly transparent border rows from doubling up in those 2px
  const frameMiddle0 = noBox ? rx(xL + 22 * s) : rx(x);
  const frameMiddle1 = frameR0;
  // Phones: at their zooms Chrome can fit a stretched piece's image a device pixel inside its box,
  // so pieces that merely abut leave a faint dark 1px line at the joint (which bars show it
  // depends on the phone and the bar's width). There each meat group runs two texels (at this
  // scale, on whole device pixels) under the group drawn after it. The frames' soft inner edge
  // would darken where two frame pieces overlap, so only the middle frame's solid border rows
  // (the outer two of its three texels, top and bottom) run under the end frames.
  const ov = phone ? Math.max(2 * getDevPx(), snap(2 * s)) : 0;
  const band = snap(2 * s);
  /** The middle frame's top and bottom border rows over [l, r) (a bridge under an end frame). */
  const frameBridge = (key: string, l: number, r: number) =>
    // keyed by place, not by offset: at a height no taller than the band both rows sit at 0
    [0, fH - band].map((top, row) => (
      <div
        key={`${key}${row}`}
        className="layer"
        style={{ left: l, top: fTop + top, width: r - l, height: band, overflow: 'hidden', zIndex: 3 }}
      >
        <Sprite
          source={ui(`${directory}/checkbar_frame_lg_${selectedPrefix}mid${tt}`, skin)}
          x={0}
          y={-top}
          w={r - l}
          h={fH}
          tint={colors.frame}
        />
      </div>
    ));

  let label = null;
  if (noBox) {
    const fit = Math.min(s, fitScale(FONTS.title_12, text, w - 2 * 22 * s));
    label = (
      <GameText
        font="title_12"
        scale={fit}
        x={(x - 22 * s + x + w) / 2}
        y={y + 5 * s}
        align="center"
        colors={[textTop, colors.text2]}
        text={text}
        z={9}
      />
    );
  } else if (halfText) {
    label = (
      <GameText
        font="title_9"
        scale={s}
        x={x + (CHECKBOX_W / 2) * s}
        y={y}
        colors={[textTop, colors.text2]}
        text={text}
        z={9}
      />
    );
  } else {
    const fit = Math.min(s, fitScale(FONTS.title_12, text, w - 1.5 * 22 * s));
    label = (
      <GameText
        font="title_12"
        scale={fit}
        x={x + (CHECKBOX_W / 2 + 5) * s}
        y={y + 5 * s}
        colors={[textTop, colors.text2]}
        text={text}
        z={9}
      />
    );
  }

  /**
   * A meat group (base, highlight, shadow, Praetorian underlight) between two snapped columns.
   *
   * @param part Which piece of the bar: the left cap, the middle or the right cap.
   * @param l Left edge, relative to the box.
   * @param r Right edge, relative to the box.
   * @return The layer, or null when the columns leave no width.
   */
  const meat = (part: 'l' | 'mid' | 'r', l: number, r: number) => {
    const h = part === 'mid' ? 32 * s : 24 * s;
    // phones: the end caps' meat runs to its box's top and bottom edge, which the browser draws
    // part see-through, leaving a black sliver under the frame's border where a cap begins; there
    // the cap meat grows two device px each way, under the frame's border
    const grow = phone && part !== 'mid' ? 2 * getDevPx() : 0;
    const t = ry(y - h / 2) - grow;
    const hh = ry(y + h / 2) - ry(y - h / 2) + 2 * grow;
    const partW = r - l;
    if (partW <= 0) return null;
    const uT = part === 'mid' ? ry(y - 12 * s) - t : 0;
    const uH = part === 'mid' ? ry(y + 12 * s) - ry(y - 12 * s) : hh;
    return (
      <div className="layer" style={{ left: l, top: t, width: partW, height: hh, zIndex: 0, isolation: 'isolate' }}>
        <Sprite
          source={ui(`${directory}/checkbar_meat_base_${part}`, skin)}
          x={0}
          y={0}
          w={partW}
          h={hh}
          z={0}
          tint={base}
        />
        <Sprite
          source={ui(`${directory}/checkbar_meat_highlight_${part}`, skin)}
          x={0}
          y={0}
          w={partW}
          h={hh}
          z={1}
          tint={colors.highlight}
        />
        <Sprite
          source={ui(`${directory}/checkbar_meat_shadow_${part}`, skin)}
          x={0}
          y={0}
          w={partW}
          h={hh}
          z={2}
          tint={CLR_SHADOW}
        />
        {under ? (
          <Sprite
            source={ui(`${directory}/checkbar_meat_base_underlight_${part}`, skin)}
            x={0}
            y={uT}
            w={partW}
            h={uH}
            z={3}
          />
        ) : null}
      </div>
    );
  };
  const fTop = ry(y - 15 * s);
  const fH = ry(y + 15 * s) - fTop;
  const press = selectable
    ? () => {
        for (const snd of clickSounds ?? ['powerselect2']) play(snd);
        onClick?.();
      }
    : undefined;

  return (
    <div
      className={`checkbar${selectable ? '' : ' gray'}`}
      style={{
        left: boxLeft,
        top: boxTop - hitPad,
        width: snap(x + w) - boxLeft,
        height: snap(y + 19 * s) - boxTop + 2 * hitPad,
        // the glow follows the drawn bar's own outline (a box around it would not line up)
        filter: glow ? pickGlow(skin.name, s) : undefined,
      }}
      {...pressKeys(press, onRightClick, text)}
      {...longPress(onLongPress)}
      onMouseEnter={(ev) => {
        setHover(true);
        if (hoverSounds && selectable && !chosen) play('n_mouseenter');
        onHover?.(true, ev.currentTarget.getBoundingClientRect());
      }}
      onMouseLeave={() => {
        setHover(false);
        if (hoverSounds && selectable && !chosen) play('n_mouseexit', { noInterrupt: true });
        onHover?.(false);
      }}
      onClick={press}
      onContextMenu={
        onRightClick
          ? (e) => {
              e.preventDefault();
              // a long touch on Android arrives as a contextmenu: it is not a right-click
              if (!touchPress()) onRightClick();
            }
          : undefined
      }
      title={title}
      data-testid={testId}
      data-glow={glow ? '' : undefined}
    >
      <div className="layer" style={{ left: 0, top: hitPad, width: 0, height: 0 }}>
        {noBox ? (
          <Sprite
            source={ui(`${directory}/checkbar_frame_lg_${selectedPrefix}l${tt}`, skin)}
            x={rx(xL)}
            y={fTop}
            w={rx(xL + 22 * s) - rx(xL)}
            h={fH}
            z={5}
            tint={colors.frame}
          />
        ) : (
          <Sprite
            source={ui(`${directory}/checkbar_frame_lg_${selectedPrefix}l_bulb${tt}`, skin)}
            x={rx(x - 22 * s)}
            y={ry(y - 19 * s)}
            w={rx(x + 16 * s) - rx(x - 22 * s)}
            h={ry(y + 19 * s) - ry(y - 19 * s)}
            z={5}
            tint={colors.frame}
          />
        )}
        <Sprite
          source={ui(`${directory}/checkbar_frame_lg_${selectedPrefix}mid${tt}`, skin)}
          x={frameMiddle0}
          y={fTop}
          w={frameMiddle1 - frameMiddle0}
          h={fH}
          z={3}
          tint={colors.frame}
        />
        {ov ? frameBridge('br', frameMiddle1, frameMiddle1 + ov) : null}
        {ov && noBox ? frameBridge('bl', frameMiddle0 - ov, frameMiddle0) : null}
        <Sprite
          source={ui(`${directory}/checkbar_frame_lg_${selectedPrefix}r${tt}`, skin)}
          x={frameR0}
          y={fTop}
          w={rx(x + w) - frameR0}
          h={fH}
          z={4}
          tint={colors.frame}
        />
        {/* meat: the mid strips and each cap are composited as isolated groups that meet on one
            snapped column, so the translucent highlight/shadow strips never double up */}
        {noBox ? meat('l', rx(xL), xMiddle0 + ov) : null}
        {meat('mid', noBox ? xMiddle0 : rx(x), xMiddle1 + ov)}
        {meat('r', xMiddle1, xEnd)}
        {noBox ? null : (
          <div className="layer" style={{ left: rx(x), top: ry(y), width: 0, height: 0 }}>
            <CheckBox
              skin={skin}
              isPower={isPower}
              colors={colors}
              base={base}
              scale={lit ? scale + 0.1 : scale}
              down={!!down}
              gray={state === 'unselectable'}
              icon={icon}
            />
          </div>
        )}
        <div className="layer" style={{ left: -boxLeft, top: -boxTop, width: 0, height: 0 }}>
          {label}
        </div>
      </div>
    </div>
  );
}

/** The props of OnSwitch. */
interface OnSwitchProps {
  skin: Skin; // the current skin
  on: boolean; // whether it is switched on
  size: number; // its width and height (stage px)
  gray?: boolean; // drawn greyed out, as a bar that can't be chosen draws its box (a switch that does nothing: the pet pane's powers that move no stat)
}

/**
 * The planner's round on/off switch (the overview's totals switch, the picker's level box), drawn
 * to fill a `size` square: the skin's own check box (CheckBox), its orb lit while on. Pointer
 * events pass through, so the parent takes the clicks.
 */
export function OnSwitch({ skin, on, size, gray = false }: OnSwitchProps) {
  const colors = gray ? skin.unselectable : on ? skin.selected : skin.standard;
  return (
    <span style={{ position: 'absolute', left: size / 2, top: size / 2, width: 0, height: 0, pointerEvents: 'none' }}>
      <CheckBox skin={skin} colors={colors} base={colors.base} scale={size / 32} down={on && !gray} gray={gray} />
    </span>
  );
}

/** The props of SwitchBox. */
interface SwitchBoxProps {
  skin: Skin; // the current skin
  on: boolean; // whether it is ticked
  size: number; // its width and height (stage px)
  onChange: () => void; // called when it is ticked or unticked
  testId?: string; // data-testid for the browser tests (e2e/)
}

/**
 * A checkbox drawn as OnSwitch: the real checkbox (keys, screen readers, the label's clicks) lies
 * see-through over the switch, and keyboard focus rings the switch in the menu border's color.
 */
export function SwitchBox({ skin, on, size, onChange, testId }: SwitchBoxProps) {
  return (
    <span
      className="switch-box"
      style={{
        position: 'relative',
        display: 'inline-block',
        width: size,
        height: size,
        flex: 'none',
        borderRadius: size / 2,
      }}
    >
      <OnSwitch skin={skin} on={on} size={size} />
      <input
        type="checkbox"
        data-testid={testId}
        checked={on}
        onChange={onChange}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: size,
          height: size,
          margin: 0,
          opacity: 0,
          cursor: 'pointer',
        }}
      />
    </span>
  );
}

/** The props of CheckBox. */
interface CheckBoxProps {
  skin: Skin; // the current skin
  isPower?: boolean; // draw the power ring and hole around the icon (drawCheckBox's isPower)
  colors: ElementColors; // the bar state's colors (its highlight tints the box)
  base: string; // the tint of the box's base and rings
  scale: number; // the draw scale (the box is 32 x scale)
  down: boolean; // drawn checked: the check mark, and the highlight turns green (white on the Praetorian skin)
  gray: boolean; // drawn greyed out (a bar that can't be chosen)
  icon?: string; // the sprite source of an icon drawn in place of the box
}

/**
 * drawCheckBox: the round box at the bar's left end, or a power ring holding an icon. Drawn
 * centred on its parent's origin.
 */
function CheckBox({ skin, isPower, colors, base, scale, down, gray, icon }: CheckBoxProps) {
  const directory = 'creation/common/checkbox';
  const praet = skin.name === 'praetorian';
  const size = 32 * scale;
  const o = -size / 2;
  // an icon is drawn on its own (the bar's bulb frame rings it); only isPower adds the power ring
  // and hole (drawCheckBox, uiUtilMenu.c:612-645 -- the slot screens pass isPower 0)
  const iconSprite = icon ? (
    <Sprite source={icon} x={-16 * scale} y={-16 * scale} w={32 * scale} h={32 * scale} z={10} />
  ) : null;
  if (isPower) {
    const ring = 38 * scale;
    const hole = 64 * scale * 0.5;
    return (
      <>
        <Sprite
          source={ui(
            !gray
              ? 'creation/enhancements/enhnctray_ringhole_highlight'
              : praet
                ? 'creation/enhancements/p_enhnctray_ringhole_disable'
                : 'creation/enhancements/enhnctray_ringhole',
            praet ? undefined : skin,
          )}
          x={-hole / 2}
          y={-hole / 2}
          w={hole}
          h={hole}
          z={6}
          tint={gray ? 'rgba(204,204,204,1)' : undefined}
        />
        {iconSprite}
        <Sprite
          source={ui('hud/tray/tray_ring_power', skin)}
          x={-ring / 2}
          y={-ring / 2}
          w={ring}
          h={ring}
          z={9}
          tint={praet && !gray ? 'rgba(255,231,0,1)' : base}
        />
      </>
    );
  }
  if (icon) return iconSprite;
  // CLR_HIGH_SELECT (a4f042bf) when checked, 0xffffffbf on the Praetorian skin
  const high = down && !gray ? (praet ? 'rgba(255,255,255,0.75)' : 'rgba(164,240,66,0.75)') : colors.highlight;
  return (
    <>
      <Sprite
        source={ui(`${directory}/checkbox_base`, skin)}
        x={o - 0.05 * size}
        y={o - 0.05 * size}
        w={size * 1.1}
        h={size * 1.1}
        z={6}
        tint={base}
      />
      <Sprite
        source={ui(`${directory}/checkbox_base_shadow`, skin)}
        x={o}
        y={o}
        w={size}
        h={size}
        z={7}
        tint={CLR_CBLOW}
      />
      <Sprite
        source={ui(`${directory}/checkbox_base_highlight`, skin)}
        x={o}
        y={o}
        w={size}
        h={size}
        z={8}
        tint={high}
      />
      <Sprite
        source={ui(`${directory}/checkbox_ring_dropshadow`, skin)}
        x={o}
        y={o}
        w={size}
        h={size}
        z={11}
        tint={CLR_CRDS}
      />
      <Sprite source={ui(`${directory}/checkbox_ring`, skin)} x={o} y={o} w={size} h={size} z={12} tint={base} />
      <Sprite
        source={ui(`${directory}/checkbox_ring_shadow`, skin)}
        x={o}
        y={o}
        w={size}
        h={size}
        z={13}
        tint={CLR_SHADOW}
      />
      <Sprite
        source={ui(`${directory}/checkbox_ring_highlight`, skin)}
        x={o}
        y={o}
        w={size}
        h={size}
        z={14}
        tint={high}
      />
      {praet && !gray ? (
        <Sprite source={ui(`${directory}/checkbox_base_underlight`, skin)} x={o} y={o} w={size} h={size} z={15} />
      ) : null}
      {down ? (
        <Sprite source={ui(`${directory}/checkedbox_checkmark`, skin)} x={o} y={o} w={size} h={size} z={16} />
      ) : (
        <>
          <Sprite
            source={ui('creation/enhancements/enhnctray_ringhole', skin)}
            x={(-64 * 0.25 * scale) / 2}
            y={(-64 * 0.25 * scale) / 2}
            w={64 * 0.25 * scale}
            h={64 * 0.25 * scale}
            z={9}
            tint={base}
          />
          <Sprite
            source={ui(`${directory}/checkbox_base_fill`, skin)}
            x={o}
            y={o}
            w={size}
            h={size}
            z={10}
            tint={colors.fill}
          />
        </>
      )}
    </>
  );
}
