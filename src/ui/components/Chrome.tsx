/**
 * Shared front-end chrome, each ported from its client drawing function (uiUtilMenu.c unless
 * noted) with sizes from the source: positions in virtual 1024x768 units (vx/vy), sprites and
 * text at the uniform screen scale S.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { FONTS, getDevPx, ITALIC_DEG, REF_SCREEN_SCALE, S, snap, SY, textWidth, vs, vx, vy } from '../skin/metrics.ts';
import { CLR_HIGH, CLR_SHADOW, icon as iconUrl, ui, type Skin } from '../skin/skin.ts';
import type { EnhLevelLabel, EnhLevelTone } from '../../engine/enhance.ts';
import { longPress, pressKeys, touchPress } from '../press.ts';
import { play } from '../sound.ts';
import { GameText, useFontsReady } from './GameText.tsx';
import { PHONE_NEXT_SCALE, PHONE_NEXT_X, phoneDescription, phoneGeometry } from './Phone.tsx';
import { Sprite } from './Sprite.tsx';
import { smf } from '../smf.tsx';
import { wrapTitle } from '../titlelines.ts';
import { useStage } from './Stage.tsx';

const TITLE_SCALE = 1.5;
// phones: the title bar ends this far from the right edge, clear of the menu button
const PHONE_TITLE_END = 72;

/** Renaming from the title bar: clicking its dot or the bar opens a text field in the title's place. */
export interface TitleEdit {
  value: string; // the name as typed (the bar shows it in capitals)
  maxLength: number;
  label: string; // hover text and accessible name of the clickable dot and title
  onCommit: (value: string) => void; // Enter or leaving the field; Escape keeps the old name
}

/** A second title the bar swaps with its own every TITLE_ALT_MS (a warning, in its own colours). */
export interface TitleAlt {
  text: string;
  colors: [string, string]; // the text's top and bottom colours
}

// how long each of the two titles shows (TitleAlt)
const TITLE_ALT_MS = 1500;

/**
 * @return Desktop: the stage x where a one-line title's bar ends once open (TitleBar's x + the
 *   title's width + its 45s right cap), for what sits beside it.
 * @param text The title.
 */
export function titleBarEnd(text: string): number {
  const f = FONTS.title_18;
  return vx(10) + textWidth(f, f.size * TITLE_SCALE * S, text) + 45 * S;
}

/**
 * drawMenuTitle(10*sx, 30*sy, s): glowing dot, black bar with pipes and right cap that slides
 * open by 30s per frame, and the title_18 x 1.5 title starting on top of the dot.
 *
 * Planner additions for a build's name on the overview: on desktop, a title whose bar would reach
 * `limit` wraps onto two lines at half size, which fit the bar's height; with `edit`, the dot and
 * the bar open a text field to rename the build in place; with `alt`, the title alternates with
 * another, the bar sized for the wider of the two.
 *
 * @param props.reserve Phones: stage px kept free at the right besides the menu button (the
 *   overview's level-log button).
 * @param props.limit Desktop: stage x the bar must end before (the overview's Origin / Alignment
 *   button); undefined lets it run as wide as its title.
 * @param props.edit Makes the title renamable in place.
 * @param props.alt A second title to alternate with (the overview's INVALID POWER SETS).
 */
export function TitleBar({
  skin,
  text,
  scale: scaleIn,
  reserve = 0,
  limit,
  edit,
  alt,
}: {
  skin: Skin;
  text: string;
  scale?: number;
  reserve?: number;
  limit?: number;
  edit?: TitleEdit;
  alt?: TitleAlt;
}) {
  useFontsReady();
  const stage = useStage();
  const [draft, setDraft] = useState<string | null>(null); // the field's text while renaming
  const [altShown, setAltShown] = useState(false); // `alt` is the title showing now
  const altText = alt?.text;
  useEffect(() => {
    setAltShown(false);
    if (altText === undefined) return;
    const t = window.setInterval(() => setAltShown((v) => !v), TITLE_ALT_MS);
    return () => window.clearInterval(t);
  }, [altText]);
  const shown = alt && altShown ? alt.text : text;
  // both titles, so the scale and the bar keep their size while they swap
  const titles = alt ? [text, alt.text] : [text];
  const x = stage.phone ? 10 : vx(10);
  const f = FONTS.title_18;
  // phones: shrunk to end before the menu button at the top right (and `reserve` more stage px)
  const phoneEnd = stage.w - PHONE_TITLE_END - reserve;
  // the largest scale at which the longest title still ends before phoneEnd
  const fitPhone = () => Math.min(...titles.map((t) => (phoneEnd - x) / (textWidth(f, f.size * TITLE_SCALE, t) + 45)));
  const s = scaleIn ?? (stage.phone ? Math.min(S * 0.8, fitPhone()) : S);
  const y = stage.phone ? phoneGeometry(stage).titleY : vy(30);
  const em = f.size * TITLE_SCALE * s;
  const end = stage.phone ? phoneEnd : limit;
  // desktop: past `limit`, two lines at half size (2 x em/2 fits the bar's 30s height); the top
  // line keeps the words that fit the single line, the rest wraps under it
  const avail = !stage.phone && end !== undefined ? end - x - 45 * s : Infinity;
  /** @return A title's two lines (null when it fits one) and its drawn width. */
  const measure = (title: string) => {
    const oneLineW = textWidth(f, em, title);
    let two = oneLineW > avail ? wrapTitle(title, (t) => textWidth(f, em, t) <= avail) : null;
    // only a name of mostly wide letters leaves a second line too long: then both lines fill up
    if (two && textWidth(f, em / 2, two[1]) > avail) two = wrapTitle(title, (t) => textWidth(f, em / 2, t) <= avail);
    return { two, w: two ? Math.max(textWidth(f, em / 2, two[0]), textWidth(f, em / 2, two[1])) : oneLineW };
  };
  const lines = measure(shown).two;
  const titleW = Math.max(...titles.map((t) => measure(t).w));
  // renaming opens the bar to its full width, so the field has room
  const fullW = draft !== null && end !== undefined ? Math.max(titleW + 45 * s, end - x) : titleW + 45 * s;
  const [shownW, setShownW] = useState(45 * s);
  // the bar slides open for a new title; a resize (which re-measures the title) just resizes it
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (opened.current === text) {
      setShownW(fullW);
      return;
    }
    opened.current = text;
    setShownW(45 * s);
    let w = 45 * s;
    const t = window.setInterval(() => {
      w = Math.min(fullW, w + 30 * s);
      setShownW(w);
      if (w >= fullW) window.clearInterval(t);
    }, 1000 / 30);
    return () => window.clearInterval(t);
  }, [text, fullW, s]);
  const directory = 'creation/common/titlebar';
  const praet = skin.name === 'praetorian';
  const own: [string, string] = praet ? ['#e6daa4', '#e6daa4'] : ['#ffff00', '#ffa500'];
  const colors = alt && altShown ? alt.colors : own;
  return (
    <div className="abs" style={{ left: 0, top: 0, width: 0, height: 0, zIndex: 30 }}>
      {/* drawMenuTitle's black: a white_tex rectangle from the dot (Praetorian: the screen edge) plus
          the frame_blue_background UR / LR corners stretched over each other (a square end), all
          ending 7 short of the cap's right edge -- inside the cap, never past it */}
      <div
        className="abs"
        style={{
          left: praet ? 0 : x + 24.5 * s,
          top: y - 15 * s,
          width: Math.max(0, praet ? x + shownW - 7 * s : shownW - 31.5 * s),
          height: 30 * s,
          background: '#000',
        }}
      />
      <Sprite
        source={ui(`${directory}/titlebar_frame_horiz`, skin)}
        x={x + 23.5 * s}
        y={y - 19 * s}
        w={Math.max(0, shownW - 45 * s)}
        h={4 * s}
        z={2}
      />
      <Sprite
        source={ui(`${directory}/titlebar_frame_horiz`, skin)}
        x={x + 23.5 * s}
        y={y + 15 * s}
        w={Math.max(0, shownW - 45 * s)}
        h={4 * s}
        z={2}
      />
      <Sprite
        source={ui(`${directory}/titlebar_frame_cap_r`, skin)}
        x={x + shownW - 22 * s}
        y={y - 19 * s}
        w={22 * s}
        h={38 * s}
        z={3}
      />
      {!praet ? (
        <>
          <Sprite
            source={ui(`${directory}/titlebar_dot_glow`, skin)}
            x={x - (1.25 * 47 * s - 47 * s) / 2}
            y={y - (1.25 * 47 * s) / 2}
            w={1.25 * 47 * s}
            h={1.25 * 47 * s}
            z={3}
            tint="rgba(255,255,255,0.53)"
            style={{ animation: 'dotpulse 2.09s ease-in-out infinite' }}
          />
          <Sprite source={ui(`${directory}/titlebar_dot`, skin)} x={x} y={y - 23 * s} w={47 * s} h={47 * s} z={4} />
        </>
      ) : null}
      {draft !== null && edit ? (
        <TitleField
          left={x + 13.5 * s}
          baseline={y + 13.5 * s}
          width={Math.max(0, x + fullW - 22 * s - (x + 13.5 * s))}
          em={em}
          color={own[0]}
          edit={edit}
          draft={draft}
          setDraft={setDraft}
        />
      ) : (
        <>
          {/* text clipped to (x + 13.5s, shownW - 72s) while the bar animates open */}
          <div
            className="abs"
            style={{
              left: x + 13.5 * s,
              top: y - 40 * s,
              width: shownW < fullW ? Math.max(0, shownW - 72 * s) : titleW + 40,
              height: 80 * s,
              overflow: 'hidden',
              zIndex: 6,
              pointerEvents: 'none',
            }}
          >
            {lines ? (
              // two half-size lines centred on the bar, one em/2 apart
              lines.map((ln, i) => (
                <GameText
                  key={i}
                  font="title_18"
                  scale={(TITLE_SCALE * s) / 2}
                  x={0}
                  y={40 * s + (f.cap * em) / 4 + (i - 0.5) * (em / 2)}
                  colors={colors}
                  text={ln}
                />
              ))
            ) : (
              <GameText
                font="title_18"
                scale={TITLE_SCALE * s}
                x={0}
                y={40 * s + 13.5 * s}
                colors={colors}
                text={shown}
              />
            )}
          </div>
          {edit ? (
            // the dot and the bar rename (Praetorian titles have no dot: the bar alone does)
            <div
              className="abs"
              title={edit.label}
              onClick={() => setDraft(edit.value)}
              {...pressKeys(() => setDraft(edit.value), undefined, edit.label)}
              style={{
                left: x,
                top: y - 23 * s,
                width: Math.max(47 * s, shownW),
                height: 46 * s,
                cursor: 'pointer',
                zIndex: 7,
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

/**
 * The title bar's rename field: the title's font and size over the open bar. Enter or leaving it
 * keeps the new name, Escape the old one.
 *
 * @param props.left Stage x the text starts at (where the title's text starts).
 * @param props.baseline Stage y of the title's baseline.
 * @param props.width Stage px the field may take.
 * @param props.em The title's font size in stage px.
 * @param props.color Text colour (the title's top gradient colour).
 */
function TitleField({
  left,
  baseline,
  width,
  em,
  color,
  edit,
  draft,
  setDraft,
}: {
  left: number;
  baseline: number;
  width: number;
  em: number;
  color: string;
  edit: TitleEdit;
  draft: string;
  setDraft: (value: string | null) => void;
}) {
  const f = FONTS.title_18;
  const d = useStage().devPx;
  const done = useRef(false); // Enter / Escape already ended it (the blur that follows must not commit again)
  // ends the edit once: commits the draft when `keep` and it changed, then closes the field
  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    if (keep && draft.trim() !== edit.value.trim()) edit.onCommit(draft.trim());
    setDraft(null);
  };
  // the same line box as GameText, so the text stays where the title was
  const baseOff = (em - (f.ascent + f.descent) * em) / 2 + f.ascent * em;
  return (
    <input
      className="abs"
      autoFocus
      value={draft}
      maxLength={edit.maxLength}
      aria-label={edit.label}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          // ends here: not a popup for the Escape stack to close
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      }}
      style={{
        left,
        top: baseline - baseOff,
        width,
        height: em,
        lineHeight: `${em}px`,
        padding: 0,
        border: 'none',
        outline: 'none',
        background: 'transparent',
        color,
        caretColor: color,
        fontFamily: f.family,
        fontSize: em,
        letterSpacing: d,
        textTransform: 'uppercase',
        textShadow: `${d}px 0 0 #000, -${d}px 0 0 #000, 0 ${d}px 0 #000, 0 -${d}px 0 #000`,
        transform: `skewX(-${ITALIC_DEG}deg)`,
        transformOrigin: `0 ${baseOff}px`,
        zIndex: 7,
      }}
    />
  );
}

/**
 * drawMenuFrame: 16px corner pieces and 4px pipes, which the client never upscales, over a
 * 0x00000088 fill. Hero frames use the blue textures; villain/Praetorian use their V_/P_ sets.
 */
export function MenuFrame({
  x: x0,
  y: y0,
  w: w0,
  h: h0,
  r25,
  outer,
  children,
  style,
  skin,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  r25?: boolean;
  outer?: boolean;
  children?: ReactNode;
  style?: CSSProperties;
  skin?: Skin;
}) {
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

/**
 * drawNextButton: 64x64 arrow, 216x36 fade tail and 64x36 after-image at scale s, label in
 * game_12 x 1.5 (Montreal-DemiBold, outlined) at x + 37s (left) or right-aligned to x - 32s,
 * baseline y + 7s. Called at (40*sx, 740*sy) and (980*sx, 740*sy).
 */
export function NextButton({
  skin,
  direction,
  text,
  locked,
  glow,
  onClick,
  y: yIn,
  scale: scaleIn,
}: {
  skin: Skin;
  direction: 'left' | 'right';
  text: string;
  locked?: boolean;
  glow?: boolean;
  onClick?: () => void;
  y?: number;
  scale?: number;
}) {
  useFontsReady();
  const [hover, setHover] = useState(false);
  const stage = useStage();
  const s = scaleIn ?? (stage.phone ? PHONE_NEXT_SCALE : S);
  const y = yIn ?? (stage.phone ? phoneGeometry(stage).nextY : vy(740));
  const x =
    direction === 'left' ? (stage.phone ? PHONE_NEXT_X : vx(40)) : stage.phone ? stage.w - PHONE_NEXT_X : vx(980);
  const d = direction === 'left' ? 'l' : 'r';
  const l = locked ? 'locked_' : '';
  const nb = 'creation/common/nextbuttons';
  const lit = hover && !locked;
  const praet = skin.name === 'praetorian';
  const colors: [string, string] = locked
    ? ['#ffffff', '#aaaaaa']
    : lit
      ? ['#ffffff', skin.name === 'villain' ? '#ff4444' : praet ? '#ffffff' : '#8888ff']
      : praet
        ? ['#e6daa4', '#e6daa4']
        : ['#ffff00', '#ffa500'];
  const textScale = 1.5 * s;
  const textW = textWidth(FONTS.game_12, FONTS.game_12.size * textScale, text);
  const arrowScale = lit ? 1.1 * s : s;
  const arrow = 64 * arrowScale;
  const boxL = direction === 'left' ? x - 32 * s : x - 216 * s;
  const glowTint = skin.name === 'hero' ? 'rgb(122,255,116)' : 'rgb(255,255,122)';
  // phones: the glow kit joined into one image, so the pulsing glow has no joints to seam
  const glowMiddle = Math.max(0, Math.round((textW - 20 * s) / s));
  const strip = useGlowStrip(
    stage.phone && glow && !locked ? glowMiddle : -1,
    skin.name === 'hero' ? [122, 255, 116] : [255, 255, 122],
  );
  const press = locked
    ? undefined
    : () => {
        play(direction === 'left' ? 'back' : 'next');
        onClick?.();
      };
  return (
    <div
      className="abs"
      style={{
        left: boxL,
        top: y - 32 * s,
        width: 248 * s,
        height: 64 * s,
        cursor: locked ? 'default' : 'pointer',
        zIndex: 20,
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={press}
      {...pressKeys(press, undefined, text)}
    >
      <div className="abs" style={{ left: -boxL, top: -(y - 32 * s), width: 0, height: 0 }}>
        {direction === 'left' ? (
          <>
            <Sprite source={ui(`${nb}/next_${l}fade_tail_l`, skin)} x={x} y={y - 18 * s} w={216 * s} h={36 * s} z={0} />
            <Sprite
              source={ui(`${nb}/next_${l}fade_afterimage_l`, skin)}
              x={x}
              y={y - 18 * s}
              w={64 * s}
              h={36 * s}
              z={1}
            />
          </>
        ) : (
          <>
            <Sprite
              source={ui(`${nb}/next_${l}fade_tail_r`, skin)}
              x={x - 216 * s}
              y={y - 18 * s}
              w={216 * s}
              h={36 * s}
              z={0}
            />
            <Sprite
              source={ui(`${nb}/next_${l}fade_afterimage_r`, skin)}
              x={x - 64 * s}
              y={y - 18 * s}
              w={64 * s}
              h={36 * s}
              z={1}
            />
            {glow && !locked ? (
              // one group whose alpha pulses 170 +/- 30 (timer += TIMESTEP * .1, a 2.09s sine);
              // the three pieces only fade, they never scale, so their joins stay closed
              <div
                className="abs"
                style={{
                  left: 0,
                  top: 0,
                  width: 0,
                  height: 0,
                  zIndex: 1,
                  animation: 'glowpulse 2.094s linear infinite',
                }}
              >
                {strip ? (
                  <Sprite
                    source={strip}
                    x={x - (textW + (20 + 32) * s)}
                    y={y - 28 * s}
                    w={(70 + glowMiddle) * s}
                    h={56 * s}
                  />
                ) : (
                  <>
                    <Sprite
                      source={ui(`${nb}/next_glowkit_l`)}
                      x={x - (textW + (20 + 32) * s)}
                      y={y - 28 * s}
                      w={35 * s}
                      h={56 * s}
                      tint={glowTint}
                    />
                    <Sprite
                      source={ui(`${nb}/next_glowkit_mid`)}
                      x={x + 35 * s - (textW + (20 + 32) * s)}
                      y={y - 28 * s}
                      w={Math.max(0, textW - 20 * s)}
                      h={56 * s}
                      tint={glowTint}
                    />
                    <Sprite
                      source={ui(`${nb}/next_glowkit_r`)}
                      x={x + 35 * s - (32 + 40) * s}
                      y={y - 28 * s}
                      w={35 * s}
                      h={56 * s}
                      tint={glowTint}
                    />
                  </>
                )}
              </div>
            ) : null}
          </>
        )}
        <Sprite
          source={ui(`${nb}/next_${lit ? '' : l}button_${d}${lit ? '_glow' : ''}`, skin)}
          x={x - arrow / 2}
          y={y - arrow / 2}
          w={arrow}
          h={arrow}
          z={2}
        />
        {direction === 'left' ? (
          <GameText font="game_12" scale={textScale} x={x + 37 * s} y={y + 7 * s} colors={colors} text={text} z={3} />
        ) : (
          <GameText
            font="game_12"
            scale={textScale}
            x={x - 32 * s}
            y={y + 7 * s}
            align="right"
            colors={colors}
            text={text}
            z={3}
          />
        )}
      </div>
    </div>
  );
}

// joined glow strips: (middle texels, tint) -> object URL, or the pending build
const glowStrips = new Map<string, string>();
const glowPending = new Map<string, Promise<void>>();

/** @return A UI texture loaded as an image (null when it can't load). */
function loadImage(source: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = source;
  });
}

/**
 * Join the Next button's glow kit (35-texel left end, the 2-texel middle stretched to `middle`
 * texels, 35-texel right end) into one texture, tinted like display_sprite (rgb x tint / 255).
 *
 * @param middle The middle's width in texels.
 * @param tint The glow color.
 */
function buildGlowStrip(middle: number, tint: readonly [number, number, number]): Promise<void> {
  const key = `${middle}|${tint.join(',')}`;
  let p = glowPending.get(key);
  if (p) return p;
  const nb = 'creation/common/nextbuttons';
  p = Promise.all(['l', 'mid', 'r'].map((part) => loadImage(ui(`${nb}/next_glowkit_${part}`)))).then(([l, m, r]) => {
    if (!l || !m || !r) return;
    const c = document.createElement('canvas');
    c.width = 70 + middle;
    c.height = 56;
    const canvas2d = c.getContext('2d');
    if (!canvas2d) return;
    canvas2d.drawImage(l, 0, 0, 35, 56);
    if (middle > 0) canvas2d.drawImage(m, 35, 0, middle, 56);
    canvas2d.drawImage(r, 35 + middle, 0, 35, 56);
    const d = canvas2d.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) {
      d.data[i] = (d.data[i]! * tint[0]) / 255;
      d.data[i + 1] = (d.data[i + 1]! * tint[1]) / 255;
      d.data[i + 2] = (d.data[i + 2]! * tint[2]) / 255;
    }
    canvas2d.putImageData(d, 0, 0);
    return new Promise<void>((done) =>
      c.toBlob((blob) => {
        if (blob) glowStrips.set(key, URL.createObjectURL(blob));
        done();
      }),
    );
  });
  glowPending.set(key, p);
  return p;
}

/**
 * @param middle The glow's middle width in texels, or -1 for no joined strip (desktop, no glow).
 * @param tint The glow color.
 * @return The joined glow texture once built (the caller re-renders when it arrives).
 */
function useGlowStrip(middle: number, tint: readonly [number, number, number]): string | undefined {
  const key = middle >= 0 ? `${middle}|${tint.join(',')}` : '';
  const ready = key ? glowStrips.get(key) : undefined;
  const [, force] = useState(0);
  useEffect(() => {
    if (!key || ready) return;
    let alive = true;
    void buildGlowStrip(middle, tint).then(() => {
      if (alive) force((n) => n + 1);
    });
    return () => {
      alive = false;
    };
    // middle and tint are folded into key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);
  return ready;
}

/** brightenColor (uiUtilMenu.c) on an rgba() string. */
function brightenRgba(c: string, amt: number): string {
  return c.replace(
    /rgba?\((\d+),(\d+),(\d+)/,
    (_, r, g, b) => `rgba(${Math.min(255, +r + amt)},${Math.min(255, +g + amt)},${Math.min(255, +b + amt)}`,
  );
}

/**
 * drawMenuBar -> drawMenuBarSquished (uiUtilMenu.c:859): the full-width pill at the top of the
 * third panel ("Choose from new pool power set", isOn = TRUE so always in the selected colors).
 * L / MID / R frame (white border) and meat pieces over a w-wide box centered on (x, y);
 * brightened by 45 under the mouse and drawn at 0.9 scale while pressed; game_12 x 1.1 text
 * centered with its baseline at y + 6 x scale, colored white -> selected.text.
 *
 * @param props.x Center x (stage px).
 * @param props.y Center y (stage px).
 * @param props.w Width (stage px; the client's FRAME_WIDTH * sx).
 * @param props.scale Draw scale (screenScale).
 */
export function MenuBar({
  skin,
  x,
  y,
  w: wIn,
  scale: scaleIn = S,
  text,
  onClick,
  onHover,
}: {
  skin: Skin;
  x: number;
  y: number;
  w: number;
  scale?: number;
  text: string;
  onClick?: () => void;
  onHover?: (on: boolean) => void;
}) {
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

/**
 * drawStdButton (uiUtil.c:134): GenericButton L/MID/R pieces (24x46 caps, dropshadow, shadow and
 * meat tinted by the skin color, white highlight) scaled to drawnH/46, centered on (x, y), with
 * game_12 text at s centered in white at 75% (100% on hover, 27% locked; shrunk to fit drawnW - 5).
 * Defaults are the level screens' 120x30 virtual buttons.
 */
export function InfoButton({
  x,
  y,
  text,
  onClick,
  disabled,
  skin,
  w = vx(120),
  h = vy(30),
}: {
  x: number;
  y: number;
  text: string;
  onClick?: () => void;
  disabled?: boolean;
  skin?: Skin;
  w?: number;
  h?: number;
}) {
  useFontsReady();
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
  /**
   * One third of the generic button (drop shadow, meat, shadow and highlight sprites) in its press state.
   *
   * @param side Which third: left cap, middle or right cap.
   * @param px0 Left edge of the third, in stage px.
   * @param pw Width of the third, in stage px.
   * @return The sprites for that third.
   */
  const part = (side: 'l' | 'mid' | 'r', px0: number, pw: number) => (
    <>
      <Sprite
        source={ui(`${directory}_${pressState}_${side}_dropshadow`, skin)}
        x={px0}
        y={0}
        w={pw}
        h={drawnH}
        z={0}
        tint={drop}
      />
      <Sprite
        source={ui(`${directory}_${pressState}_${side}_meat`, skin)}
        x={px0}
        y={0}
        w={pw}
        h={drawnH}
        z={1}
        tint={color}
      />
      <Sprite
        source={ui(`${directory}_${pressState}_${side}_shadow`, skin)}
        x={px0}
        y={0}
        w={pw}
        h={drawnH}
        z={2}
        tint={color}
      />
      <Sprite source={ui(`${directory}_${pressState}_${side}_highlight`, skin)} x={px0} y={0} w={pw} h={drawnH} z={2} />
    </>
  );
  const cap = 24 * scale;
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
      {part('l', 0, cap)}
      {part('mid', cap, Math.max(0, drawnW - 2 * cap))}
      {part('r', drawnW - cap, cap)}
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

/**
 * The bottom help frame (85, 600, 865x90 virtual) with powers_description_iconring (72x72 at s)
 * centered at (85, 645) and the description as SMF game_12 text (no outline) at (125, 615),
 * line height round(1.255 x px). `color` is 48ff48 on the level-up screen, 00ff00 on the pool
 * picker (which also draws it at 1.05s).
 */
export function DescriptionBox(props: {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  iconSource?: string;
  text?: string;
  color?: string;
  textScale?: number;
  skin?: Skin;
}) {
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

/**
 * Yellow set heading (setHeadingFontFromSkin: title_12, CLR_YELLOW -> CLR_ORANGE).
 * `size` is the em in stage px (the level-up screens use 1.2s, i.e. 14.4 x S); `y` is the
 * TOP of the text box for layout convenience, `center` centers within `width`.
 */
export function SetTitle({
  x,
  y,
  text,
  center,
  width,
  size = 12 * 1.2 * S,
  skin,
}: {
  x: number;
  y: number;
  text: string;
  center?: boolean;
  width?: number;
  size?: number;
  skin?: Skin;
}) {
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

/**
 * drawFrame(PIX2, R6, ...) -- the small inner frame around a set's bars (uiPowers.c / uiLevelSpec.c):
 * a 2px 0xffffffaa border with radius 6 over PSET_FRAME_CLR (0000ff44 / ff000044 / 00000066).
 * The border measures dark grey on the user's screenshots, so it is drawn with those colors.
 */
export function PowerSetFrame({ x, y, w, h, skin }: { x: number; y: number; w: number; h: number; skin: Skin }) {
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
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  border: string;
  back: string;
  size?: number;
  radius?: number;
  z?: number;
}) {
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

/** "Slots Available: N": game_12 at s in red (slots left) or green (done), centered in a flat frame. */
export function SlotsAvailable({
  count,
  x = vx(412),
  y = vy(695),
  w = vx(200),
  h = vy(30),
}: {
  count: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}) {
  useFontsReady();
  const color = count > 0 ? '#ff0000' : '#00ff00';
  return (
    <>
      <FlatFrame x={x} y={y} w={w} h={h} scale={S} border={color} back="#000" />
      <GameText
        font="game_12"
        scale={S}
        x={x + w / 2}
        y={y + h / 2}
        centerY
        align="center"
        colors={[color, color]}
        text={`Slots Available: ${Math.max(0, count)}`}
        z={2}
      />
    </>
  );
}

/**
 * A respec screen's counter (uiReSpec.c respec_powerCounter / respec_specCounter): a flat frame,
 * red with red text until the screen is complete, then green with a white first line. The game
 * draws it 45 tall at y 705; here it sits just above the planner's bottom switches.
 *
 * @param lines The game_12 lines, top first (the slot screen's single line, or the power screen's two).
 * @param done The screen is complete (green; the top line reads "Click 'Next' to Continue").
 */
export function RespecCounter({
  lines,
  done,
  x = vx(412),
  y = vy(691),
  w = vx(200),
  h = vy(38),
}: {
  lines: string[];
  done: boolean;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}) {
  useFontsReady();
  const color = done ? '#00ff00' : '#ff0000';
  const rows = lines.length === 1 ? [0.5] : [0.3, 0.72];
  return (
    <>
      <FlatFrame x={x} y={y} w={w} h={h} scale={S} border={color} back="#000" />
      {lines.map((t, i) => (
        <GameText
          key={i}
          font="game_12"
          scale={S}
          x={x + w / 2}
          y={y + h * (rows[i] ?? 0.5)}
          centerY
          align="center"
          colors={done && i === 0 ? ['#ffffff', '#ffffff'] : [color, color]}
          text={t}
          z={2}
        />
      ))}
    </>
  );
}

// EnhncTray_Ring is 70 px across; a slotted piece is drawn at 1.1x the ring's scale
// (drawMenuEnhancement, uiCombineSpec.c)
const RING_PX = 70;
const ENH_SCALE = 1.1;

// drawEnhancementOriginLevelEx's level number: game_9 at text scale 1.1 (uiEnhancementDraw's
// textScale from drawMenuEnhancement), colored by font_color
const LEVEL_TEXT_SCALE = 1.1;
const LEVEL_COLORS: Record<EnhLevelTone, [string, string]> = {
  paragon: ['#00deff', '#00deff'], // CLR_PARAGON
  even: ['#ffffff', '#88b6ff'], // CLR_WHITE over 0x88b6ff
  below: ['#ffff00', '#ffff00'], // CLR_YELLOW
  above: ['#00ff00', '#00ff00'], // CLR_GREEN
  unusable: ['#ff0000', '#ff0000'], // CLR_RED
};
// phones: the level numbers grow with the 56 px finger-sized rings, from the build screen's
// desktop ring (vs(35) x .88), the same on every screen
export const PHONE_LEVEL_SCALE = LEVEL_TEXT_SCALE * S * (56 / (vs(35) * 0.88));

/**
 * A slotted enhancement's level number, placed as drawEnhancementOriginLevelEx places it for a
 * piece drawn at scale 1 and up, which a ring is at the 3840x2160 reference resolution (its sc
 * there is 0.55 x 2.8125 real px per texture px).
 *
 * An IO's baseline sits 11.5 x text scale below the piece's top edge (frameHeight / 2 = 32
 * texture px above the center), centered on the piece; any other's 2 texture px above its bottom
 * edge, 0.2 texture px right of center. The reference screenshot puts an IO's number within 1px of
 * this. The game would also draw an E_Number_Frame_2digit plate under the number at this scale,
 * but Homecoming's screens show none, so none is drawn here.
 *
 * @param props.label The number, its place and color (enhLevelLabel).
 * @param props.c The piece's center in the ring's box (stage px).
 * @param props.k Stage px per texture px of the piece.
 * @param props.scale The text's draw scale in stage px (1.1 x s on desktop).
 */
function EnhLevelText({ label, c, k, scale }: { label: EnhLevelLabel; c: number; k: number; scale: number }) {
  const y = label.top ? c - 32 * k + 11.5 * scale : c + 30 * k;
  const x = label.top ? c : c + 0.2 * k;
  return (
    <GameText
      font="game_9"
      scale={scale}
      x={x}
      y={y}
      align="center"
      colors={LEVEL_COLORS[label.tone]}
      text={label.text}
      z={5}
    />
  );
}

// uiLevelSpec.c enhancementAnim_update: a new slot's scale grows by ENHANCE_GROW_SPEED (.1) per
// tick from 0, so 10 ticks; the slots already there slide by ENHANCE_MOVE_SPEED (10 virtual units)
// per tick, so one SPEC_W (36) step takes 3.6 ticks
const GROW_MS = (1 / 0.1) * (1000 / 30);
const SLIDE_MS = (36 / 10) * (1000 / 30);

/**
 * Grow an element from scale 0 to 1, linearly over GROW_MS from `born` (a remount part-way
 * through carries on from where it was; one after the end does nothing).
 *
 * @param ref The element.
 * @param born performance.now() when it was added, or undefined for no growth.
 */
function useGrowIn(ref: RefObject<HTMLDivElement | null>, born: number | undefined): void {
  // before paint, so a new ring never shows one frame at full size
  useLayoutEffect(() => {
    const element = ref.current;
    if (born === undefined || !element?.animate) return;
    const into = performance.now() - born;
    if (into >= GROW_MS) return;
    const animation = element.animate([{ transform: 'scale(0)' }, { transform: 'scale(1)' }], {
      duration: GROW_MS,
      delay: -into,
      easing: 'linear',
    });
    return () => animation.cancel();
  }, [ref, born]);
}

/**
 * An enhancement slot: the tray ring over its hole while empty; a slotted piece is drawn in its
 * place, not inside it.
 *
 * As drawMenuEnhancement does: no ring under a piece, and the piece at 1.1x the ring's scale, so
 * an IO's 64 px frame reaches just past where the ring's edge would be.
 *
 * @param props.born A slot just added on the slot screen: performance.now() of the click; it grows
 *   in as enhancementAnim does.
 * @param props.slide Move to a new x at the slot screen's slide speed instead of jumping.
 * @param props.level The slotted piece's level number (enhLevelLabel), drawn over the piece.
 * @param props.levelScale The level number's draw scale in stage px (default 1.1 x s, the game's).
 */
export function SlotRing({
  x,
  y,
  size = vs(35),
  enhIcon,
  frames,
  pog,
  level,
  levelScale = LEVEL_TEXT_SCALE * S,
  pending,
  born,
  slide,
  onClick,
  onRightClick,
  onLongPress,
  onHover,
  title,
  skin,
  testId,
}: {
  x: number;
  y: number;
  size?: number;
  enhIcon?: string;
  frames?: [string, string];
  pog?: string;
  level?: EnhLevelLabel;
  levelScale?: number;
  pending?: boolean;
  born?: number;
  slide?: boolean;
  onClick?: () => void;
  onRightClick?: () => void;
  onLongPress?: (pt: { x: number; y: number }) => void;
  onHover?: (on: boolean) => void;
  title?: string;
  skin?: Skin;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useGrowIn(ref, born);
  const k = (size / RING_PX) * ENH_SCALE; // stage px per texture px of the piece
  const c = size / 2;
  return (
    <div
      ref={ref}
      className="abs"
      title={title}
      data-testid={testId}
      onClick={onClick}
      onMouseEnter={onHover ? () => onHover(true) : undefined}
      onMouseLeave={onHover ? () => onHover(false) : undefined}
      onContextMenu={
        onRightClick
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              // a long touch on Android arrives as a contextmenu: it is not a right-click
              if (!touchPress()) onRightClick();
            }
          : undefined
      }
      {...pressKeys(onClick, onRightClick, title ?? 'Enhancement slot')}
      {...longPress(onLongPress)}
      style={{
        left: x - size / 2,
        top: y - size / 2,
        width: size,
        height: size,
        cursor: onClick ? 'pointer' : 'default',
        zIndex: 8,
        transition: slide ? `left ${SLIDE_MS}ms linear` : undefined,
      }}
    >
      {enhIcon ? (
        <>
          {/* drawEnhancementOriginLevelEx: frame halves (32 x 64 each), then the type disc (48), then the icon (46) */}
          {frames?.[0] ? (
            <Sprite source={iconUrl('enh', frames[0])} x={c - 32 * k} y={c - 32 * k} w={32 * k} h={64 * k} z={1} />
          ) : null}
          {frames?.[1] ? (
            <Sprite source={iconUrl('enh', frames[1])} x={c} y={c - 32 * k} w={32 * k} h={64 * k} z={1} />
          ) : null}
          {pog ? (
            <Sprite source={iconUrl('enh', pog)} x={c - 24 * k} y={c - 24 * k} w={48 * k} h={48 * k} z={2} />
          ) : null}
          <Sprite source={enhIcon} x={c - 23 * k} y={c - 23 * k} w={46 * k} h={46 * k} z={3} />
          {level ? <EnhLevelText label={level} c={c} k={k} scale={levelScale} /> : null}
        </>
      ) : (
        <>
          <Sprite
            source={ui('creation/enhancements/enhnctray_ringhole', skin)}
            x={size * 0.04}
            y={size * 0.04}
            w={size * 0.92}
            h={size * 0.92}
            z={0}
          />
          <Sprite
            source={ui(
              pending ? 'creation/enhancements/enhnctray_ring_highlight' : 'creation/enhancements/enhnctray_ring',
              skin,
            )}
            x={0}
            y={0}
            w={size}
            h={size}
            z={4}
          />
        </>
      )}
    </div>
  );
}

// game_18 is a dynamic font: each glyph advances by its 18px advance (plus the outline's 1px)
// times the draw scale, so at this size the letters spread out. Measured on the reference
// screenshot: about 3.25 base px wider per glyph than the font's own advance.
const FADE_SPACING = 3.25;

/**
 * fadingText (uiFx.c): game_18 text centered on x with its baseline at y, fading in and out as
 * sin(pi t) over its 30-tick (1s) life while its scale grows by 0.01 per tick (+0.3 in all).
 * Mount it with a fresh key to replay it.
 *
 * The caller's scale is base * screenScale, and the client's text pass multiplies it by the
 * screen scale a second time (only x and y are virtual), so the text grows with the square of
 * the resolution. It is sized here for the 3840x2160 reference screens, where "No slots to
 * assign!" is about two thirds of the screen wide and the +0.3 adds about 7%.
 *
 * @param props.base The per-call factor before screenScale (1.5 on the slot screen).
 * @param props.maxWidth Optional cap (stage px) for narrow layouts; the text shrinks to fit.
 */
export function FadingText({
  x,
  y,
  text,
  color,
  base,
  maxWidth,
}: {
  x: number;
  y: number;
  text: string;
  color: string;
  base: number;
  maxWidth?: number;
}) {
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
