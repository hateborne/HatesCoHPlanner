/** The screens' texts: help text clean-up, the description box, set headings and fading text. */
import { FONTS, REF_SCREEN_SCALE, S, textWidth, vx, vy } from '../../skin/metrics.ts';
import { ui, type Skin } from '../../skin/skin.ts';
import { GameText, useFontsReady } from '../GameText.tsx';
import { phoneDescription, phoneGeometry } from '../Phone.tsx';
import { Sprite } from '../Sprite.tsx';
import { smf } from '../../smf.tsx';
import { useStage } from '../Stage.tsx';
import { MenuFrame } from './Frames.tsx';

/** Game help text uses a little markup (<br>, <color ...>, <b>): keep line breaks, drop the rest. */
export function gameText(s: string | undefined): string {
  if (!s) return '';
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** The props of DescriptionBox. */
interface DescriptionBoxProps {
  x?: number; // its left edge, in stage px (default: the phone's or the desktop's help frame)
  y?: number; // its top edge (same default)
  w?: number; // its width (same default)
  h?: number; // its height (same default)
  iconSource?: string; // the sprite source of the icon drawn on the ring (none: no icon)
  text?: string; // the description, as SMF text
  color?: string; // the text color (default: the skin's description color, else 48ff48)
  textScale?: number; // the text size relative to the client's (default 1)
  skin?: Skin; // the skin whose frame, ring and text color it uses
}

/**
 * The bottom help frame (85, 600, 865x90 virtual) with powers_description_iconring (72x72 at s)
 * centered at (85, 645) and the description as SMF game_12 text (no outline) at (125, 615),
 * line height round(1.255 x px). `color` is 48ff48 on the level-up screen, 00ff00 on the pool
 * picker (which also draws it at 1.05s).
 */
export function DescriptionBox(props: DescriptionBoxProps) {
  const stage = useStage();
  const d = stage.phone ? phoneDescription(phoneGeometry(stage)) : { x: vx(85), y: vy(600), w: vx(865), h: vy(90) };
  const { x = d.x, y = d.y, w = d.w, h = d.h, iconSource, text, textScale = 1, skin } = props;
  const color = props.color ?? skin?.description ?? '#48ff48';
  const px = FONTS.smf_12.size * S * textScale;
  // phones: a smaller ring, so it fits in the margin it straddles
  const k = stage.phone ? 0.7 : 1;
  const ring = 72 * S * k;
  return (
    <>
      <MenuFrame x={x} y={y} w={w} h={h} skin={skin} />
      <Sprite
        source={ui(`creation/powers/powers_description_iconring`, skin)}
        x={x - ring / 2}
        y={y + h / 2 - ring / 2}
        w={ring}
        h={ring}
        z={3}
      />
      {iconSource ? (
        <Sprite source={iconSource} x={x - 16 * S * k} y={y + h / 2 - 16 * S * k} w={32 * S * k} h={32 * S * k} z={4} />
      ) : null}
      <div
        className="abs scroll-y"
        style={{
          left: stage.phone ? x + ring / 2 + 8 : vx(125),
          top: stage.phone ? y + 10 : vy(615) - px * 0.15,
          width: stage.phone ? w - ring / 2 - 20 : vx(815),
          height: stage.phone ? h - 20 : y + h - vy(615),
          color,
          fontFamily: "'Montreal'",
          fontSize: px,
          lineHeight: `${Math.round(1.255 * px)}px`,
        }}
      >
        {smf(text)}
      </div>
    </>
  );
}

/** The props of SetTitle. */
interface SetTitleProps {
  x: number; // its left edge in stage px (when centered: the left edge of the `width` it is centered in)
  y: number; // the top of its text box
  text: string; // the heading
  center?: boolean; // center it within `width` (needs `width`)
  width?: number; // the width it is centered within
  size?: number; // the em in stage px (default: the level-up screens' 1.2s)
  skin?: Skin; // the skin whose heading colors it uses (none: yellow to orange)
}

/**
 * Yellow set heading (setHeadingFontFromSkin: title_12, CLR_YELLOW -> CLR_ORANGE).
 * `size` is the em in stage px (the level-up screens use 1.2s, i.e. 14.4 x S); `y` is the
 * TOP of the text box for layout convenience, `center` centers within `width`.
 */
export function SetTitle({ x, y, text, center, width, size = 12 * 1.2 * S, skin }: SetTitleProps) {
  useFontsReady();
  const scale = size / FONTS.title_12.size;
  return (
    <div className="abs" style={{ left: 0, top: 0, width: 0, height: 0 }}>
      <GameText
        font="title_12"
        scale={scale}
        x={center && width ? x + width / 2 : x}
        y={y + size * 0.9}
        align={center ? 'center' : 'left'}
        colors={skin?.heading ?? ['#ffff00', '#ffa500']}
        text={text}
      />
    </div>
  );
}

// game_18 is a dynamic font: each glyph advances by its 18px advance (plus the outline's 1px)
// times the draw scale, so at this size the letters spread out. Measured on the reference
// screenshot: about 3.25 base px wider per glyph than the font's own advance.
const FADE_SPACING = 3.25;

/** The props of FadingText. */
interface FadingTextProps {
  x: number; // the text's center x, in stage px
  y: number; // the text's baseline y
  text: string; // the words
  color: string; // the text's color
  base: number; // the per-call factor before screenScale (1.5 on the slot screen)
  maxWidth?: number; // optional cap (stage px) for narrow layouts; the text shrinks to fit
}

/**
 * fadingText (uiFx.c): game_18 text centered on x with its baseline at y, fading in and out as
 * sin(pi t) over its 30-tick (1s) life while its scale grows by 0.01 per tick (+0.3 in all).
 * Mount it with a fresh key to replay it.
 *
 * The caller's scale is base * screenScale, and the client's text pass multiplies it by the
 * screen scale a second time (only x and y are virtual), so the text grows with the square of
 * the resolution. It is sized here for the 3840x2160 reference screens, where "No slots to
 * assign!" is about two thirds of the screen wide and the +0.3 adds about 7%.
 */
export function FadingText({ x, y, text, color, base, maxWidth }: FadingTextProps) {
  useFontsReady();
  const ft = base * REF_SCREEN_SCALE; // the client's FadingText.scale at the start
  const grow = (ft + 0.3) / ft;
  let scale = ft * S; // drawn at ft * screenScale device px = ft * S stage px
  if (maxWidth) {
    const w =
      textWidth(FONTS.game_18, FONTS.game_18.size * scale * grow, text) + FADE_SPACING * scale * grow * text.length;
    if (w > maxWidth) scale *= maxWidth / w;
  }
  return (
    <div
      className="abs"
      style={{
        left: x,
        top: y,
        width: 0,
        height: 0,
        zIndex: 50,
        pointerEvents: 'none',
        transformOrigin: '0 0',
        animation: 'fadingtext 1s linear forwards, fadinggrow 1s linear forwards',
        ['--grow' as string]: grow,
      }}
    >
      <GameText
        font="game_18"
        scale={scale}
        x={0}
        y={0}
        align="center"
        colors={[color, color]}
        text={text}
        spacing={FADE_SPACING * scale}
      />
    </div>
  );
}
