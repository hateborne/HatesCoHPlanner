/** The title bar at the top of each screen (drawMenuTitle) and its rename field. */
import { useEffect, useRef, useState } from 'react';
import { FONTS, ITALIC_DEG, S, textWidth, vx, vy } from '../../skin/metrics.ts';
import { ui, type Skin } from '../../skin/skin.ts';
import { pressKeys } from '../../press.ts';
import { GameText, useFontsReady } from '../GameText.tsx';
import { phoneGeometry } from '../Phone.tsx';
import { Sprite } from '../Sprite.tsx';
import { wrapTitle } from '../../titlelines.ts';
import { useStage } from '../Stage.tsx';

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

/** The props of TitleBar. */
interface TitleBarProps {
  skin: Skin; // the skin its bar is drawn with
  text: string; // the title
  scale?: number; // the draw scale (default: S on desktop, shrunk to fit on phones)
  reserve?: number; // phones: stage px kept free at the right besides the menu button (the overview's level-log button)
  limit?: number; // desktop: stage x the bar must end before (the overview's Origin / Alignment button); undefined lets it run as wide as its title
  edit?: TitleEdit; // makes the title renamable in place
  alt?: TitleAlt; // a second title to alternate with (the overview's INVALID POWER SETS)
}

/**
 * drawMenuTitle(10*sx, 30*sy, s): glowing dot, black bar with pipes and right cap that slides
 * open by 30s per frame, and the title_18 x 1.5 title starting on top of the dot.
 *
 * Planner additions for a build's name on the overview: on desktop, a title whose bar would reach
 * `limit` wraps onto two lines at half size, which fit the bar's height; with `edit`, the dot and
 * the bar open a text field to rename the build in place; with `alt`, the title alternates with
 * another, the bar sized for the wider of the two.
 */
export function TitleBar({ skin, text, scale: scaleIn, reserve = 0, limit, edit, alt }: TitleBarProps) {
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

/** The props of TitleField. */
interface TitleFieldProps {
  left: number; // stage x the text starts at (where the title's text starts)
  baseline: number; // stage y of the title's baseline
  width: number; // stage px the field may take
  em: number; // the title's font size in stage px
  color: string; // text colour (the title's top gradient colour)
  edit: TitleEdit; // the rename's value, limits and commit callback
  draft: string; // the field's text while renaming
  setDraft: (value: string | null) => void; // sets the draft (null closes the field)
}

/**
 * The title bar's rename field: the title's font and size over the open bar. Enter or leaving it
 * keeps the new name, Escape the old one.
 */
function TitleField({ left, baseline, width, em, color, edit, draft, setDraft }: TitleFieldProps) {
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
