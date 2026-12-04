/** The menu bar pill (drawMenuBar) and the standard info button (drawStdButton). */
import { useState, type CSSProperties } from 'react';
import { FONTS, getDevPx, S, SY, snap, textWidth, vx, vy } from '../../skin/metrics.ts';
import { CLR_HIGH, CLR_SHADOW, ui, type Skin } from '../../skin/skin.ts';
import { pressKeys } from '../../press.ts';
import { play } from '../../sound.ts';
import { GameText, useFontsReady } from '../GameText.tsx';
import { Sprite } from '../Sprite.tsx';
import { useStage } from '../Stage.tsx';

/** brightenColor (uiUtilMenu.c) on an rgba() string. */
function brightenRgba(c: string, amt: number): string {
  return c.replace(
    /rgba?\((\d+),(\d+),(\d+)/,
    (_, r, g, b) => `rgba(${Math.min(255, +r + amt)},${Math.min(255, +g + amt)},${Math.min(255, +b + amt)}`,
  );
}

/** The props of MenuBar. */
interface MenuBarProps {
  skin: Skin; // the skin its colours and textures come from
  x: number; // center x (stage px)
  y: number; // center y (stage px)
  w: number; // width (stage px; the client's FRAME_WIDTH * sx)
  scale?: number; // draw scale (screenScale; default S)
  text: string; // its label
  onClick?: () => void; // called on a click (after the select sound)
  onHover?: (on: boolean) => void; // called with true when the pointer enters it and false when it leaves
}

/**
 * drawMenuBar -> drawMenuBarSquished (uiUtilMenu.c:859): the full-width pill at the top of the
 * third panel ("Choose from new pool power set", isOn = TRUE so always in the selected colors).
 * L / MID / R frame (white border) and meat pieces over a w-wide box centered on (x, y);
 * brightened by 45 under the mouse and drawn at 0.9 scale while pressed; game_12 x 1.1 text
 * centered with its baseline at y + 6 x scale, colored white -> selected.text.
 */
export function MenuBar({ skin, x, y, w: wIn, scale: scaleIn = S, text, onClick, onHover }: MenuBarProps) {
  useFontsReady();
  const [hover, setHover] = useState(false);
  const [down, setDown] = useState(false);
  const pressed = hover && down;
  const scale = pressed ? scaleIn * 0.9 : scaleIn;
  const w = pressed ? wIn * 0.9 : wIn;
  const c = skin.selected;
  const base = hover && !pressed ? brightenRgba(c.base, 45) : c.base;
  const tt = skin.name === 'hero' ? '' : '_tintable';
  const directory = 'creation/common/checkbar';
  const under = skin.name === 'praetorian';
  // snapped columns: left, end of L meat, start of R meat, right; frames abut at L/R frame edges
  const left = snap(x - w / 2);
  const right = snap(x + w / 2);
  // an x in stage px as a device-pixel-snapped offset from the button's left edge
  const rx = (value: number) => snap(value) - left;
  const top = snap(y - 15 * scale);
  // a y in stage px as a device-pixel-snapped offset from the button's top edge
  const ry = (value: number) => snap(value) - top;
  const m0 = rx(x - w / 2 + 20 * scale);
  const m1 = rx(x + w / 2 - 20 * scale);
  const f0 = rx(x - w / 2 + 22 * scale);
  const f1 = rx(x + w / 2 - 22 * scale);
  const W = right - left;
  const fH = ry(y + 15 * scale);
  // a click: plays the select sound, then calls onClick
  const press = () => {
    play('powerselect2');
    onClick?.();
  };
  // phones, as CheckBar: each meat group runs under the next, the cap meat grows two device px
  // top and bottom (under the frame's border), and the end frames' border rows run under the
  // middle frame, so no joint shows a dark line or sliver
  const phone = useStage().phone;
  const ov = phone ? Math.max(2 * getDevPx(), snap(2 * scale)) : 0;
  const band = snap(2 * scale);
  /**
   * The middle frame's top and bottom border rows over [l, r), a bridge under an end frame (phones).
   *
   * @param key Key prefix, unique per bridge.
   * @param l Left edge, relative to the button.
   * @param r Right edge, relative to the button.
   * @return The two border-row layers.
   */
  const frameBridge = (key: string, l: number, r: number) =>
    // keyed by place, not by offset: at a height no taller than the band both rows sit at 0
    [0, fH - band].map((t, row) => (
      <div
        key={`${key}${row}`}
        className="abs"
        style={{ left: l, top: t, width: r - l, height: band, overflow: 'hidden', zIndex: 5 }}
      >
        <Sprite
          source={ui(`${directory}/checkbar_frame_lg_selected_mid${tt}`, skin)}
          x={0}
          y={-t}
          w={r - l}
          h={fH}
          tint="#ffffff"
        />
      </div>
    ));
  /**
   * A meat group (base, highlight, shadow, Praetorian underlight) between two snapped columns.
   *
   * @param part Which piece of the button: the left cap, the middle or the right cap.
   * @param l Left edge, relative to the button.
   * @param r Right edge, relative to the button.
   * @return The layer for that piece.
   */
  const meat = (part: 'l' | 'mid' | 'r', l: number, r: number) => {
    const h = part === 'mid' ? 32 * scale : 24 * scale;
    const grow = phone && part !== 'mid' ? 2 * getDevPx() : 0;
    const t = ry(y - h / 2) - grow;
    const hh = ry(y + h / 2) - ry(y - h / 2) + 2 * grow;
    const uT = part === 'mid' ? ry(y - 12 * scale) - t : 0;
    const uH = part === 'mid' ? ry(y + 12 * scale) - ry(y - 12 * scale) : hh;
    return (
      <div className="abs" style={{ left: l, top: t, width: r - l, height: hh, isolation: 'isolate' }}>
        <Sprite
          source={ui(`${directory}/checkbar_meat_base_${part}`, skin)}
          x={0}
          y={0}
          w={r - l}
          h={hh}
          z={0}
          tint={base}
        />
        <Sprite
          source={ui(`${directory}/checkbar_meat_highlight_${part}`, skin)}
          x={0}
          y={0}
          w={r - l}
          h={hh}
          z={1}
          tint={CLR_HIGH}
        />
        <Sprite
          source={ui(`${directory}/checkbar_meat_shadow_${part}`, skin)}
          x={0}
          y={0}
          w={r - l}
          h={hh}
          z={2}
          tint={CLR_SHADOW}
        />
        {under ? (
          <Sprite
            source={ui(`${directory}/checkbar_meat_base_underlight_${part}`, skin)}
            x={0}
            y={uT}
            w={r - l}
            h={uH}
            z={3}
          />
        ) : null}
      </div>
    );
  };
  return (
    <div
      className="abs"
      onMouseEnter={() => {
        setHover(true);
        onHover?.(true);
      }}
      onMouseLeave={() => {
        setHover(false);
        setDown(false);
        onHover?.(false);
      }}
      onMouseDown={() => setDown(true)}
      onMouseUp={() => setDown(false)}
      onClick={press}
      {...pressKeys(press, undefined, text)}
      style={{ left, top, width: W, height: fH, cursor: 'pointer', zIndex: 12 }}
    >
      {meat('l', 0, m0 + ov)}
      {meat('mid', m0, m1 + ov)}
      {meat('r', m1, W)}
      {ov ? frameBridge('bl', f0, f0 + ov) : null}
      {ov ? frameBridge('br', f1 - ov, f1) : null}
      <Sprite
        source={ui(`${directory}/checkbar_frame_lg_selected_l${tt}`, skin)}
        x={0}
        y={0}
        w={f0}
        h={fH}
        z={5}
        tint="#ffffff"
      />
      <Sprite
        source={ui(`${directory}/checkbar_frame_lg_selected_mid${tt}`, skin)}
        x={f0}
        y={0}
        w={f1 - f0}
        h={fH}
        z={6}
        tint="#ffffff"
      />
      <Sprite
        source={ui(`${directory}/checkbar_frame_lg_selected_r${tt}`, skin)}
        x={f1}
        y={0}
        w={W - f1}
        h={fH}
        z={5}
        tint="#ffffff"
      />
      <GameText
        font="game_12"
        scale={scale * 1.1}
        x={x - left}
        y={y - top + 6 * scale}
        align="center"
        colors={['#ffffff', c.text]}
        text={text}
        z={7}
      />
    </div>
  );
}

/** CLR_BTN_HERO / VILLAIN / ROGUE after drawStdButton's brightenColor(-20). */
function stdButtonColor(skin?: Skin): [number, number, number] {
  if (skin?.name === 'villain') return [0xeb, 0x0e, 0x0e];
  if (skin?.name === 'praetorian') return [0x3a, 0x3a, 0x3a];
  return [0x16, 0x63, 0xeb];
}

/** The props of InfoButton. */
interface InfoButtonProps {
  x: number; // center x (stage px)
  y: number; // center y (stage px)
  text: string; // its label
  onClick?: () => void; // called on a click
  disabled?: boolean; // drawn dimmed and not clickable
  skin?: Skin; // the skin whose color it takes (none: the hero blue)
  w?: number; // its width in stage px (default: the level screens' 120 virtual px)
  h?: number; // its height in stage px (default: the level screens' 30 virtual px)
  pulse?: boolean; // pulses like the options window's Apply Now while changes wait on it
}

/**
 * drawStdButton (uiUtil.c:134): GenericButton L/MID/R pieces (24x46 caps, dropshadow, shadow and
 * meat tinted by the skin color, white highlight) scaled to drawnH/46, centered on (x, y), with
 * game_12 text at s centered in white at 75% (100% on hover, 27% locked; shrunk to fit drawnW - 5).
 * Defaults are the level screens' 120x30 virtual buttons.
 */
export function InfoButton({ x, y, text, onClick, disabled, skin, w = vx(120), h = vy(30), pulse }: InfoButtonProps) {
  useFontsReady();
  const pulsing = !!pulse && !disabled;
  // the pulse keeps to the clock (the client reads it each frame): the animation starts where this second is
  const [pulseDelay] = useState(() => `${-(Date.now() % 1000)}ms`);
  const [hover, setHover] = useState(false);
  const [down, setDown] = useState(false);
  const lit = hover && !disabled;
  const press = lit && down ? 0.95 : 1;
  const drawnH = Math.min(h, 46 * SY) * press;
  const scale = drawnH / 46;
  const drawnW = Math.max(w * press, 48 * scale);
  const [r, g, b] = stdButtonColor(skin);
  const a = disabled ? 0x88 / 255 : lit ? 0xdf / 255 : 1;
  const color = `rgba(${r},${g},${b},${a})`;
  const drop = disabled ? 'rgba(0,0,0,0.533)' : lit ? 'rgba(255,255,255,1)' : 'rgba(0,0,0,1)';
  const textA = disabled ? 0x44 / 255 : lit ? 1 : 0xbf / 255;
  const textScale =
    Math.min(
      S,
      textWidth(FONTS.game_12, FONTS.game_12.size * S, text) > w - 5
        ? (S * (w - 5)) / textWidth(FONTS.game_12, FONTS.game_12.size * S, text)
        : S,
    ) * press;
  const directory = 'hud/common/select_buttons/genericbutton';
  const pressState = lit && down ? 'press' : 'rest';
  const cap = 24 * scale;
  // the button's thirds: left cap, middle, right cap (left edge and width, stage px)
  const thirds: ['l' | 'mid' | 'r', number, number][] = [
    ['l', 0, cap],
    ['mid', cap, Math.max(0, drawnW - 2 * cap)],
    ['r', drawnW - cap, cap],
  ];
  /**
   * One kind of the generic button's sprites (drop shadow, meat, shadow or highlight), for each third.
   *
   * @param kind The sprites' kind.
   * @param z Their stacking order.
   * @param tint Their tint (none: as drawn).
   * @return The three sprites.
   */
  const sprites = (kind: 'dropshadow' | 'meat' | 'shadow' | 'highlight', z: number, tint?: string) =>
    thirds.map(([side, px0, pw]) => (
      <Sprite
        key={`${kind}:${side}`}
        source={ui(`${directory}_${pressState}_${side}_${kind}`, skin)}
        x={px0}
        y={0}
        w={pw}
        h={drawnH}
        z={z}
        tint={tint}
      />
    ));
  // the layer that holds the pulse's tinted or untinted meat and shadow (over the drop shadows, under the highlights)
  const layer: CSSProperties = {
    left: 0,
    top: 0,
    width: drawnW,
    height: drawnH,
    zIndex: 1,
    animationDelay: pulseDelay,
  };
  return (
    <div
      className="abs"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => {
        setHover(false);
        setDown(false);
      }}
      onMouseDown={() => setDown(true)}
      onMouseUp={() => setDown(false)}
      onClick={disabled ? undefined : onClick}
      {...pressKeys(disabled ? undefined : onClick, undefined, text)}
      style={{
        left: x - drawnW / 2,
        top: y - drawnH / 2,
        width: drawnW,
        height: drawnH,
        cursor: disabled || !onClick ? 'default' : 'pointer',
        zIndex: 12,
      }}
    >
      {sprites('dropshadow', 0, drop)}
      {pulsing ? (
        <>
          {/* the Apply Now pulse (uiOptions.c): the skin colour runs to white and back, then to black
              and back, each second. Toward white the tint's c + (255 - c)k is the untinted art laid
              over the tinted at k; toward black c(1 + s) is the tinted art's brightness. */}
          <div className="abs pulse-dark" style={layer}>
            {sprites('meat', 1, color)}
            {sprites('shadow', 2, color)}
          </div>
          <div className="abs pulse-light" style={layer}>
            {sprites('meat', 1, `rgba(255,255,255,${a})`)}
            {sprites('shadow', 2, `rgba(255,255,255,${a})`)}
          </div>
        </>
      ) : (
        <>
          {sprites('meat', 1, color)}
          {sprites('shadow', 2, color)}
        </>
      )}
      {sprites('highlight', 2)}
      <GameText
        font="game_12"
        scale={textScale}
        x={drawnW / 2}
        y={drawnH / 2}
        centerY
        align="center"
        colors={[`rgba(255,255,255,${textA})`, `rgba(255,255,255,${textA})`]}
        text={text}
        z={3}
      />
    </div>
  );
}
