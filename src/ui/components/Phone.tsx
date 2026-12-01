import { useEffect, useRef } from 'react';
import type { Skin } from '../skin/skin.ts';
import { CheckBar } from './CheckBar.tsx';
import type { Rect, Size } from '../stagelayout.ts';
import { useStage } from './Stage.tsx';

export type { Rect } from '../stagelayout.ts';

/**
 * Phone layout bands on the phone stage (PHONE_W wide, as tall as the phone): the title bar and
 * menu button, the top-right label, the tab rows, one panel, and Back / Next over the footer line.
 */
export interface PhoneGeometry {
  w: number; // stage size
  h: number;
  titleY: number; // the title bar's center (drawMenuTitle at 30 virtual px)
  line: number; // the backdrop's frame line under the title bar (39 virtual px)
  labelY: number; // baseline of the top-right label (LEVEL N, Current Respec Level)
  tabsY: number; // center of the first tab row
  nextY: number; // center of the Back / Next buttons
  navTop: number; // where what sits above Back / Next stops (a few px above the tray's frame line)
}

// side margin of the phone panels
export const PHONE_PAD = 10;
// the build and slot screens' power lists: how far below the row after a set's last power the next
// set's first power sits, room for its heading and frame top clear of the rings hanging above
export const PHONE_SET_GAP = 36;
// tab rows: centers this far apart, each tab's touch box this tall
export const PHONE_TAB_ROW = 58;
// the description box's height
export const PHONE_DESCRIPTION_H = 150;
// the counter row's height (Slots Available, the respec counter) between what is above and Back / Next
export const PHONE_COUNTER_H = 52;
// the not-affiliated line's room along the bottom edge
const FOOT = 16;
// the skyline backdrop's bottom frame line (texture rows 711-715 of 768) tops the black tray that
// Back / Next sit in
const TRAY_LINE = 711;
const TRAY_TOP = 716;
// Back / Next on phones: their draw scale (the pair nearly meets in the middle of the phone
// stage) and their arrows' centers this far in from the edges
export const PHONE_NEXT_SCALE = 1.3;
export const PHONE_NEXT_X = 46;

/**
 * The phone layout bands for a phone stage of this size.
 *
 * The skyline backdrop is drawn to the stage's full height on a phone, so its frame line sits at
 * 39 virtual px of that height; the title bar sits on it as in the game, and the rest follows.
 *
 * @param stage The phone stage.
 * @param label Leave room for a top-right label line (LEVEL N) above the tabs.
 * @return The bands.
 */
export function phoneGeometry(stage: Size, label = true): PhoneGeometry {
  const vy = stage.h / 768;
  const line = Math.round(39 * vy);
  // Back / Next centered in the black tray between the backdrop's bottom frame line and the
  // not-affiliated line; what sits above them stops a few px above that frame line
  const nextY = (TRAY_TOP * vy + stage.h - FOOT) / 2;
  return {
    w: stage.w,
    h: stage.h,
    titleY: 30 * vy,
    line,
    labelY: line + 32,
    tabsY: line + (label ? 70 : 40),
    nextY,
    navTop: TRAY_LINE * vy - 5,
  };
}

// the menu button at the top right: three bars `pitch` apart
export const PHONE_MENU_BUTTON = { right: 6, w: 58, bar: 6, pitch: 12, pad: 9 };
// the top row's controls (the menu button, the overview's level-log button): their common center
// sits this far above the backdrop's frame line, so the taller level-log button clears it by 8
const TOP_ROW_ABOVE_LINE = 28;

/** @return The center y of the top row's controls, clear of the backdrop's frame line. */
export function phoneTopRowY(g: PhoneGeometry): number {
  return g.line - TOP_ROW_ABOVE_LINE;
}

/** @return The menu button's box: its three bars centered on the top row. */
export function phoneMenuButton(g: PhoneGeometry): Rect {
  const b = PHONE_MENU_BUTTON;
  const h = 3 * b.bar + 2 * (b.pitch - b.bar) + 2 * b.pad;
  return { x: g.w - b.right - b.w, y: phoneTopRowY(g) - h / 2, w: b.w, h };
}

/** The props of PhoneTabStrip. */
interface PhoneTabStripProps {
  skin: Skin; // the skin its check bars are drawn with
  labels: string[]; // the tabs' words, in order
  active: number; // the index of the chosen tab
  onChange: (i: number) => void; // called with a tab's index when it is tapped
  y: number; // center of the row
  x: number; // left edge of the row
  width: number; // width of the row
  disabled?: boolean[]; // tabs shown grey and not tappable (nothing to choose there yet), by index
  flash?: number; // the index of a tab that blinks green twice as it appears (it just became available)
  clickSounds?: string[]; // the sounds a tap plays (default: n_select)
  testId?: string; // the row's data-testid (the picker's is "tabstrip")
}

/**
 * One row of tabs that scrolls sideways (a drag, or the wheel), for more tabs than fit a row: the
 * enhancement picker's categories, and any screen's four tabs (PhoneTabs). Each tab is as wide as
 * three and a bit fit the row, so the next one always peeks in; the chosen tab is brought into
 * view.
 */
export function PhoneTabStrip({
  skin,
  labels,
  active,
  onChange,
  y,
  x,
  width,
  disabled,
  flash,
  clickSounds = ['n_select'],
  testId = 'tabstrip',
}: PhoneTabStripProps) {
  const ref = useRef<HTMLDivElement>(null);
  const s = 1.3;
  const bulb = 22 * s + 4; // the check box's center from the cell's left edge
  // three tabs and a third of the next: the cut-off tab says the row slides
  const cell = Math.round(width / 3.3);
  const shown = useRef(false); // it has been drawn once: later changes glide
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.scrollTo({
      left: Math.max(0, active * cell - (width - cell) / 2),
      behavior: shown.current ? 'smooth' : 'auto',
    });
    shown.current = true;
  }, [active, cell, width]);
  return (
    <div
      ref={ref}
      className="abs noscrollbar"
      data-testid={testId}
      onWheel={(e) => {
        // an up-down wheel turns the row; a sideways one already scrolls it
        if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
      }}
      style={{
        left: x,
        top: y - PHONE_TAB_ROW / 2,
        width,
        height: PHONE_TAB_ROW,
        overflowX: 'auto',
        overflowY: 'hidden',
        touchAction: 'pan-x',
      }}
    >
      <div style={{ position: 'relative', width: labels.length * cell, height: PHONE_TAB_ROW }}>
        {labels.map((l, i) => {
          const off = !!disabled?.[i];
          return (
            <CheckBar
              // by place: a tab whose label changes ("Kept (2)" to "Kept (3)") stays the same tab
              key={i}
              skin={skin}
              x={i * cell + bulb}
              y={PHONE_TAB_ROW / 2}
              w={cell - bulb - 8}
              scale={s}
              hitPad={(PHONE_TAB_ROW - 38 * s) / 2}
              text={l}
              state={off ? 'unselectable' : i === active ? 'selected' : 'standard'}
              down={!off && i === active}
              clickSounds={clickSounds}
              onClick={off ? undefined : () => onChange(i)}
              testId={`tab:${l}`}
            />
          );
        })}
        {/* LockFlash's shape, in green */}
        {flash !== undefined && labels[flash] !== undefined ? (
          <div
            className="abs unlock-flash"
            style={{
              left: flash * cell + bulb - 19 * s,
              top: PHONE_TAB_ROW / 2 - 16 * s,
              width: cell - bulb - 8 + 17 * s,
              height: 32 * s,
              borderRadius: 16 * s,
              zIndex: 20,
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

/**
 * The phone's one panel: under the row of tabs (always one row: PhoneTabs) and above a block
 * `below` px tall that sits on top of Back / Next (the description box, a counter).
 *
 * @param g Phone bands.
 * @param below Height of what sits between the panel and Back / Next.
 * @return The panel's frame.
 */
export function phonePanel(g: PhoneGeometry, below: number): Rect {
  const top = g.tabsY + PHONE_TAB_ROW / 2 + 4;
  return { x: PHONE_PAD, y: top, w: g.w - 2 * PHONE_PAD, h: g.navTop - 8 - below - top };
}

/**
 * The description box, right above Back / Next (or above `above` px of something else there).
 * Its left edge leaves room for the icon ring that straddles it.
 *
 * @param g Phone bands.
 * @param above Height kept clear between the box and Back / Next.
 * @return The box.
 */
export function phoneDescription(g: PhoneGeometry, above = 0): Rect {
  const x = 50;
  return { x, y: g.navTop - 8 - above - PHONE_DESCRIPTION_H, w: g.w - x - PHONE_PAD, h: PHONE_DESCRIPTION_H };
}

/**
 * The counter box (Slots Available, the respec counter), right above Back / Next.
 *
 * @param g Phone bands.
 * @return The box.
 */
export function phoneCounter(g: PhoneGeometry): Rect {
  return { x: (g.w - 290) / 2, y: g.navTop - 8 - PHONE_COUNTER_H, w: 290, h: PHONE_COUNTER_H };
}

/** The props of PhoneTabs. */
interface PhoneTabsProps {
  skin: Skin; // the skin its check bars are drawn with
  labels: string[]; // the tabs' words, in order
  active: number; // the index of the chosen tab
  onChange: (i: number) => void; // called with a tab's index when it is tapped
  y?: number; // center of the row (default: the phone's tab band)
  x?: number; // left edge of the row (default: the phone margin)
  width?: number; // width of the row (default: the stage less both margins)
  disabled?: boolean[]; // tabs shown grey and not tappable (nothing to choose there yet), by index
  flash?: number; // the index of a tab that blinks green twice as it appears (it just became available)
  clickSounds?: string[]; // the sounds a tap plays (default: n_select)
  testId?: string; // the sliding row's data-testid (default "tabs"; a pane over a screen with tabs of its own names another)
}

/**
 * A row of in-game check bars used as tabs to switch the visible panel on phones: up to three
 * share the row; more than three are one row that slides sideways (PhoneTabStrip), never a second
 * row. Switching plays the character creator's tab sound (drawHybridTab: N_Select) unless
 * `clickSounds` says otherwise.
 */
export function PhoneTabs({
  skin,
  labels,
  active,
  onChange,
  y,
  x = PHONE_PAD,
  width,
  disabled,
  flash,
  clickSounds = ['n_select'],
  testId = 'tabs',
}: PhoneTabsProps) {
  const stage = useStage();
  const y0 = y ?? phoneGeometry(stage).tabsY;
  const rowW = width ?? stage.w - 2 * PHONE_PAD;
  const perRow = Math.min(3, labels.length);
  const cell = rowW / perRow;
  const s = 1.3;
  const bulb = 22 * s + 4; // the check box's center from the cell's left edge
  // the check bar's centre and width for tab i in the row
  const cellAt = (i: number) => ({ cx: x + i * cell + bulb, cy: y0, w: cell - bulb - 8 });
  if (labels.length > 3)
    return (
      <PhoneTabStrip
        skin={skin}
        labels={labels}
        active={active}
        onChange={onChange}
        y={y0}
        x={x}
        width={rowW}
        disabled={disabled}
        flash={flash}
        clickSounds={clickSounds}
        testId={testId}
      />
    );
  return (
    <>
      {labels.map((l, i) => {
        const { cx, cy, w } = cellAt(i);
        const off = !!disabled?.[i];
        return (
          <CheckBar
            key={l}
            skin={skin}
            x={cx}
            y={cy}
            w={w}
            scale={s}
            hitPad={(PHONE_TAB_ROW - 38 * s) / 2}
            text={l}
            state={off ? 'unselectable' : i === active ? 'selected' : 'standard'}
            down={!off && i === active}
            clickSounds={clickSounds}
            onClick={off ? undefined : () => onChange(i)}
            testId={`tab:${l}`}
          />
        );
      })}
      {flash !== undefined && labels[flash] !== undefined
        ? (() => {
            const { cx, cy, w } = cellAt(flash);
            // LockFlash's shape, in green
            return (
              <div
                className="abs unlock-flash"
                style={{
                  left: cx - 19 * s,
                  top: cy - 16 * s,
                  width: w + 17 * s,
                  height: 32 * s,
                  borderRadius: 16 * s,
                  zIndex: 20,
                }}
              />
            );
          })()
        : null}
    </>
  );
}
