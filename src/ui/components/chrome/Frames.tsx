/** The frames drawn around panels and sets: MenuFrame, PowerSetFrame and FlatFrame. */
import type { CSSProperties, ReactNode } from 'react';
import { S, snap } from '../../skin/metrics.ts';
import { ui, type Skin } from '../../skin/skin.ts';
import { Sprite } from '../Sprite.tsx';

/** The props of MenuFrame. */
interface MenuFrameProps {
  x: number; // its left edge, in stage px
  y: number; // its top edge
  w: number; // its width
  h: number; // its height
  r25?: boolean; // the larger corner pieces (the 25r set, 29 px) in place of the 12r set (16 px)
  outer?: boolean; // no fill behind it (a transparent background)
  children?: ReactNode; // what is drawn inside the frame, in its own coordinates
  style?: CSSProperties; // extra style on the frame's box (its background replaces the default fill)
  skin?: Skin; // the skin whose frame textures it uses (none: the default skin's)
}

/**
 * drawMenuFrame: 16px corner pieces and 4px pipes, which the client never upscales, over a
 * 0x00000088 fill. Hero frames use the blue textures; villain/Praetorian use their V_/P_ sets.
 */
export function MenuFrame({ x: x0, y: y0, w: w0, h: h0, r25, outer, children, style, skin }: MenuFrameProps) {
  // device-aligned box so the corner and pipe pieces tile cleanly
  const x = snap(x0);
  const y = snap(y0);
  const w = snap(x0 + w0) - x;
  const h = snap(y0 + h0) - y;
  const c = r25 ? 29 : 16;
  const directory = 'creation/common/frame/frame_blue_4px';
  const r = r25 ? '25r' : '12r';
  const background = outer ? 'transparent' : 'rgba(0,0,0,0.533)';
  return (
    <div
      className="abs"
      style={{ left: x, top: y, width: w, height: h, ...style, background: undefined, border: undefined }}
    >
      <div
        className="abs"
        style={{
          left: 2,
          top: 2,
          right: 2,
          bottom: 2,
          background: style?.background ?? background,
          borderRadius: c / 2,
        }}
      />
      <Sprite source={ui(`${directory}/frame_blue_4px_${r}_ul`, skin)} x={0} y={0} w={c} h={c} />
      <Sprite source={ui(`${directory}/frame_blue_4px_${r}_ur`, skin)} x={w - c} y={0} w={c} h={c} />
      <Sprite source={ui(`${directory}/frame_blue_4px_${r}_ll`, skin)} x={0} y={h - c} w={c} h={c} />
      <Sprite source={ui(`${directory}/frame_blue_4px_${r}_lr`, skin)} x={w - c} y={h - c} w={c} h={c} />
      <Sprite source={ui(`${directory}/frame_blue_4px_horiz`, skin)} x={c} y={0} w={Math.max(0, w - 2 * c)} h={4} />
      <Sprite source={ui(`${directory}/frame_blue_4px_horiz`, skin)} x={c} y={h - 4} w={Math.max(0, w - 2 * c)} h={4} />
      <Sprite source={ui(`${directory}/frame_blue_4px_vert`, skin)} x={0} y={c} w={4} h={Math.max(0, h - 2 * c)} />
      <Sprite source={ui(`${directory}/frame_blue_4px_vert`, skin)} x={w - 4} y={c} w={4} h={Math.max(0, h - 2 * c)} />
      {children}
    </div>
  );
}

/** The props of PowerSetFrame. */
interface PowerSetFrameProps {
  x: number; // its left edge, in stage px
  y: number; // its top edge
  w: number; // its width
  h: number; // its height (drawn at 0 or more)
  skin: Skin; // the skin whose fill it uses
}

/**
 * drawFrame(PIX2, R6, ...) -- the small inner frame around a set's bars (uiPowers.c / uiLevelSpec.c):
 * a 2px 0xffffffaa border with radius 6 over PSET_FRAME_CLR (0000ff44 / ff000044 / 00000066).
 * The border measures dark grey on the user's screenshots, so it is drawn with those colors.
 */
export function PowerSetFrame({ x, y, w, h, skin }: PowerSetFrameProps) {
  return (
    <div
      className="abs"
      style={{
        left: x,
        top: y,
        width: w,
        height: Math.max(0, h),
        border: `${2 * S}px solid #3a3a3e`,
        borderTopColor: '#4d4d50',
        borderRadius: 6 * S,
        background: skin.setFill,
        boxSizing: 'border-box',
      }}
    />
  );
}

/** The props of FlatFrame. */
interface FlatFrameProps {
  x: number; // its left edge, in stage px
  y: number; // its top edge
  w: number; // its width
  h: number; // its height
  scale: number; // the draw scale of its corners and pipes
  border: string; // the tint of its corners and pipes
  back: string; // the fill color inside it
  size?: number; // the frame texture's border size in px (default 3)
  radius?: number; // the corner radius in px (default 10)
  z?: number; // its z-index
}

/**
 * drawFlatFrame -> drawFrameStyleColor (uiUtilGame.c) for kFrameStyle_Flat with every part: the
 * (radius + size)-px corner textures and pipes scaled by `scale` and tinted with `border`, over a
 * `back` fill. When the box is shorter (or narrower) than two corners,
 * the corners shrink to fit -- which is what turns small R10 frames into capsules.
 */
export function FlatFrame({
  x,
  y,
  w: frameW,
  h: frameH,
  scale,
  border,
  back,
  size = 3,
  radius = 10,
  z,
}: FlatFrameProps) {
  const w = radius + size;
  const xScale = frameW < w * 2 * scale ? frameW / (w * 2) : scale;
  const yScale = frameH < w * 2 * scale ? frameH / (w * 2) : scale;
  const cleft = x + w * xScale;
  const cright = x + frameW - w * xScale;
  const ctop = y + w * yScale;
  const cbottom = y + frameH - w * yScale;
  const middleW = frameW - 2 * w * xScale;
  const middleH = frameH - 2 * w * yScale;
  const directory = `hud/common/frame/frame_flat_${size}px`;
  /**
   * One rounded corner sprite of the flat frame.
   *
   * @param c Which corner: upper or lower, left or right.
   * @param l Left edge of the corner, in stage px.
   * @param t Top edge of the corner, in stage px.
   * @return The corner sprite.
   */
  const corner = (c: 'ul' | 'ur' | 'll' | 'lr', l: number, t: number) => (
    <Sprite
      source={ui(`${directory}/frame_flat_${size}px_${radius}r_${c}`)}
      x={l}
      y={t}
      w={w * xScale}
      h={w * yScale}
      z={z}
      tint={border}
    />
  );
  // The client fills the inside with background-corner textures plus four strips and a center
  // quad; one rounded box under the border pieces gives the same shape without the hairline
  // seams that abutting pieces leave at fractional positions.
  const inset = size / 2;
  return (
    <>
      <div
        className="abs"
        style={{
          left: x + inset * xScale,
          top: y + inset * yScale,
          width: frameW - 2 * inset * xScale,
          height: frameH - 2 * inset * yScale,
          background: back,
          borderRadius: `${(w - inset) * xScale}px / ${(w - inset) * yScale}px`,
          zIndex: z,
        }}
      />
      <Sprite
        source={ui(`${directory}/frame_flat_${size}px_horiz`)}
        x={cleft}
        y={y}
        w={Math.max(0, middleW)}
        h={4 * yScale}
        z={z}
        tint={border}
      />
      <Sprite
        source={ui(`${directory}/frame_flat_${size}px_horiz`)}
        x={cleft}
        y={cbottom + (w - size) * yScale}
        w={Math.max(0, middleW)}
        h={4 * yScale}
        z={z}
        tint={border}
      />
      <Sprite
        source={ui(`${directory}/frame_flat_${size}px_vert`)}
        x={x}
        y={ctop}
        w={4 * xScale}
        h={Math.max(0, middleH)}
        z={z}
        tint={border}
      />
      <Sprite
        source={ui(`${directory}/frame_flat_${size}px_vert`)}
        x={cright + (w - size) * xScale}
        y={ctop}
        w={4 * xScale}
        h={Math.max(0, middleH)}
        z={z}
        tint={border}
      />
      {corner('ul', x, y)}
      {corner('ur', cright, y)}
      {corner('ll', x, cbottom)}
      {corner('lr', cright, cbottom)}
    </>
  );
}
