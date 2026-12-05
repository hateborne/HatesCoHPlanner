/** The set finder's gains and losses of a change: its figures, written as the totals pane writes them, and their rows. */
import { useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../../data/gamedata.ts';
import type { BuildDiff, DiffRow } from '../../../engine/finder/diff.ts';
import { lineAmount, lineLabel } from '../../../engine/finder/labels.ts';
import { CheckBar } from '../../components/CheckBar.tsx';
import { TitleText } from '../../components/GameText.tsx';
import { MPH, TotalsRow } from '../../components/TotalsPanel.tsx';
import { NAMED_BONUS } from '../../../engine/finder/goals.ts';
import { shownColors, usePriorityColors } from '../../../state/findercolors.ts';
import { pressKeys } from '../../press.ts';
import { textColorStyle } from '../../skin/textcolors.ts';
import { icon, type Skin } from '../../skin/skin.ts';
import { ATTENTION, MUTED_TEXT } from '../../skin/palette.ts';

// what the purple figure means, for its tooltip
const SOFT_CAP_TITLE = 'At the 45% defense soft cap: more only helps against enemies with extra chance to hit.';
// what a proc's row shows, for its tooltip
const PROC_TITLE =
  'In brackets: how often the proc fires a minute, per target hit, with the power used whenever it is ready. The figures: its damage a minute, before and after.';

// the label of a line only the wanted or an also-preferred bonus names: white
const BONUS_LABEL = '#ffffff';
// the name over a power the change reaches only from afar: bold and white, after the power's icon
const AFAR_HEADING: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  color: '#ffffff',
  fontWeight: 'bold',
  letterSpacing: 0.4,
  marginBottom: 1,
};
// the totals pane's own names where they differ from the lines' labels
const PANEL_LABEL: Record<string, string> = { endrdx: 'End Discount', stealth: 'Stealth (PvE)' };

/**
 * A figure of a gains-and-losses row, written as the totals pane writes that stat.
 *
 * @param key The row's key: a totals line, or one of a power's own figures.
 * @param value The figure.
 * @param ofPower Whether the row is a power's own figure ("heal" is hit points there, a percentage in the totals).
 * @return The text.
 */
function figure(key: string, value: number, ofPower: boolean): string {
  if (ofPower) {
    // a proc's damage a minute
    if (key.startsWith('proc:')) return value > 0 && value < 10 ? value.toFixed(1) : value.toFixed(0);
    if (key === 'accuracy') return `${value.toFixed(2)}x`;
    if (key === 'recharge') return `${value.toFixed(1)}s`;
    return value.toFixed(2);
  }
  if (key === 'regen' || key === 'recov' || key === 'enduse') return `${value.toFixed(2)}/s`;
  if (key === 'run' || key === 'fly' || key === 'jumpspd') return `${(value * MPH).toFixed(2)} mph`;
  if (key === 'jumph') return `${(value * 4).toFixed(2)} ft`;
  if (key === 'hp' || key === 'endmax') return value.toFixed(1);
  if (key === 'perc' || key === 'stealth') return `${value.toFixed(0)} ft`;
  return lineAmount(key, value);
}

/** A piece of a row's value: a figure or what joins two, and whether it is a figure at its cap. */
interface ValuePart {
  text: string; // the figure, or " -> " and the like
  cap?: boolean; // a figure standing at its cap: it glows
}

/**
 * A row's before and after, with what a figure holds past its cap written as the character sheet
 * writes it, "cap (actual)": going into the cap "old -> cap (new)", staying past it
 * "cap (old -> new)", dropping out of it "cap (old) -> new". The figure at the cap is marked.
 *
 * @param r The row.
 * @param ofPower Whether the row is a power's own figure.
 * @return The value in parts, in reading order.
 */
function rowParts(r: DiffRow, ofPower: boolean): ValuePart[] {
  // a value as the row's figure is written
  const f = (value: number) => figure(r.key, value, ofPower);
  const { rawBefore: rb, rawAfter: ra } = r;
  const before: ValuePart = { text: f(r.before), cap: r.wasAtCap };
  const after: ValuePart = { text: f(r.after), cap: r.atCap };
  if (rb === undefined && ra === undefined) return [before, { text: ' -> ' }, after];
  if (rb === undefined) return [before, { text: ' -> ' }, after, { text: ` (${f(ra!)})` }];
  if (ra === undefined) return [before, { text: ` (${f(rb)}) -> ` }, after];
  // past the cap on both sides; the cap itself moves only for a figure worked out from another
  // (regeneration per second from max HP)
  if (before.text === after.text) return [after, { text: ` (${f(rb)} -> ${f(ra)})` }];
  return [before, { text: ` (${f(rb)}) -> ` }, after, { text: ` (${f(ra)})` }];
}

/** @return A row's value as plain text. */
const rowText = (r: DiffRow, ofPower: boolean): string =>
  rowParts(r, ofPower)
    .map((x) => x.text)
    .join('');

/**
 * @param r A row.
 * @param ofPower Whether the row is a power's own figure.
 * @return Whether the row's change shows in its figures as they are written: a change smaller than
 *   the last digit shown would read "1.85/s -> 1.85/s".
 */
function shows(r: DiffRow, ofPower: boolean): boolean {
  // a value as the row's figure is written (undefined stays undefined)
  const f = (value: number | undefined) => (value === undefined ? undefined : figure(r.key, value, ofPower));
  return f(r.before) !== f(r.after) || f(r.rawBefore) !== f(r.rawAfter);
}

/** @return A change's gains and losses without the rows whose change is too small to show (shows). */
function shownDiff(d: BuildDiff): BuildDiff {
  // the rows whose change shows in their figures
  const keep = (rows: DiffRow[], ofPower: boolean) => rows.filter((r) => shows(r, ofPower));
  return {
    gains: keep(d.gains, /*ofPower=*/ false),
    losses: keep(d.losses, /*ofPower=*/ false),
    powers: d.powers.map((p) => ({
      ...p,
      gains: keep(p.gains, /*ofPower=*/ true),
      losses: keep(p.losses, /*ofPower=*/ true),
    })),
  };
}

// a figure standing at its cap: amber, with a glow
const AT_CAP: CSSProperties = {
  color: ATTENTION,
  textShadow: '0 0 6px rgba(255, 210, 74, 0.75), 0 0 12px rgba(255, 170, 0, 0.5)',
};
// at a soft cap (defense's 45%): purple, to tell it from a cap nothing gets past
const AT_SOFT_CAP: CSSProperties = {
  color: '#d2a8ff',
  textShadow: '0 0 6px rgba(190, 130, 255, 0.8), 0 0 12px rgba(150, 80, 255, 0.55)',
};

/** The props of RowValue. */
interface RowValueProps {
  r: DiffRow; // the row whose figures are drawn
  ofPower: boolean; // the row is a power's own figure, not a total's
}

/** A row's value, the figure at its cap glowing (amber for a cap, purple for a soft cap). */
function RowValue({ r, ofPower }: RowValueProps) {
  return (
    <>
      {rowParts(r, ofPower).map((x, i) =>
        x.cap ? (
          <span key={i} style={r.softCap ? AT_SOFT_CAP : AT_CAP} title={r.softCap ? SOFT_CAP_TITLE : undefined}>
            {x.text}
          </span>
        ) : (
          x.text
        ),
      )}
    </>
  );
}

/** The props of DiffRows. */
interface DiffRowsProps {
  gd: GameData; // the game data, to name the totals' lines
  rows: DiffRow[]; // the rows of one side
  gain: boolean; // the side is the gains (true) or the losses (false)
  ofPower: boolean; // the rows are a power's own figures, not the totals'
  named?: (key: string) => number | null; // which part of the search names a totals line (namesLine)
}

/**
 * Rows of one side of the gains and losses, laid out like the totals pane. The lines the search
 * names come first, by priority row then the bonuses, each label in its priority's colour (white for
 * a bonus), glowing where the player switched its glow on, so what was asked for is seen first.
 */
function DiffRows({ gd, rows, gain, ofPower, named }: DiffRowsProps) {
  // the colour under the pointer in a priority's palette shows here until it leaves
  const picked = usePriorityColors(useShallow((c) => ({ colors: c.colors, preview: c.preview, glows: c.glows })));
  const colors = shownColors(picked);
  const glows = picked.glows;
  // the damage bonuses of types the build's powers don't deal are folded into one row
  const [unusedOpen, setUnusedOpen] = useState(false);
  /**
   * One gain or loss as a totals row.
   *
   * @param r The row.
   * @return The row, with its figure coloured by gain or loss.
   */
  const row = (r: DiffRow) => (
    // a proc's row carries two figures: say which is which
    <div
      key={r.key}
      title={ofPower && r.key.startsWith('proc:') ? PROC_TITLE : undefined}
      data-named={namer(r) ?? undefined}
    >
      <TotalsRow
        // a line of a family ("def.03") is named by the totals with its type alone
        label={ofPower ? r.label : (PANEL_LABEL[r.key] ?? (r.key.includes('.') ? lineLabel(gd, r.key) : r.label))}
        labelStyle={labelStyle(r)}
        labelGlow={glowing(r)}
        value={<RowValue r={r} ofPower={ofPower} />}
        tone={gain ? 1 : -1}
        noMark
        wrapRight
      />
    </div>
  );
  // the part of the search that names a row (never a power's own figure, nor an unused damage type)
  const namer = (r: DiffRow) => (ofPower || r.unused ? null : (named?.(r.key) ?? null));
  // a named row's label: its priority's colour, a bonus's white
  const labelStyle = (r: DiffRow): CSSProperties | undefined => {
    const by = namer(r);
    if (by === null) return undefined;
    return textColorStyle(by === NAMED_BONUS ? BONUS_LABEL : (colors[by] ?? BONUS_LABEL));
  };
  // whether a named row's label glows: its priority's glow is on (a bonus never glows)
  const glowing = (r: DiffRow): boolean => {
    const by = namer(r);
    return by !== null && by !== NAMED_BONUS && (glows[by] ?? false);
  };
  // the named rows by priority row, the bonuses last (NAMED_BONUS sorts after every row)
  const order = (r: DiffRow) => {
    const by = namer(r)!;
    return by === NAMED_BONUS ? Number.MAX_SAFE_INTEGER : by;
  };
  // whether some part of the search names the row
  const isNamed = (r: DiffRow) => namer(r) !== null;
  const unused = rows.filter((r) => r.unused);
  const values = new Set(unused.map((r) => rowText(r, ofPower)));
  // shows or hides the folded Unused Damage rows
  const fold = () => setUnusedOpen(!unusedOpen);
  return (
    <>
      {rows
        .filter(isNamed)
        .sort((a, b) => order(a) - order(b))
        .map(row)}
      {rows.filter((r) => !r.unused && !isNamed(r)).map(row)}
      {unused.length ? (
        <>
          {/* of no use to this build: greyed, so it draws no eye */}
          <div
            data-testid={`finder:unused:${gain ? 'gains' : 'losses'}`}
            onClick={fold}
            {...pressKeys(
              fold,
              undefined,
              `Unused Damage: ${unusedOpen ? 'hide' : 'show'} the ${unused.length} damage types this build does not deal`,
            )}
            title="Damage types none of this build's powers deal"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              cursor: 'pointer',
              color: MUTED_TEXT,
              padding: '1px 0',
            }}
          >
            <span>{unusedOpen ? '-' : '+'} Unused Damage</span>
            <span>{values.size === 1 ? [...values][0]! : ''}</span>
          </div>
          {unusedOpen ? <div style={{ paddingLeft: 18, opacity: 0.7 }}>{unused.map(row)}</div> : null}
        </>
      ) : null}
    </>
  );
}

/** The props of PowerHeading. */
interface PowerHeadingProps {
  gd: GameData; // the game data, to find the power
  skin: Skin; // the skin of the power's bar
  powerId: number; // the id of the power
  phone: boolean; // the phone layout: a larger bar
  width: number; // the room the bar has (stage px)
}

/**
 * A re-slotted power's heading over its figures: the power's bar as the build overview draws it
 * (its icon in the ring, its name on the bar), so it reads as the power and not as one more list
 * title. It is a picture only: nothing happens on a click.
 */
function PowerHeading({ gd, skin, powerId, phone, width }: PowerHeadingProps) {
  const power = gd.power(powerId);
  // the overview's bar at a smaller scale; its ring reaches 19 units left of its center and its box
  // is 32 units tall (Overview.tsx)
  const scale = phone ? 1.25 : 1.1;
  return (
    <div data-testid={`finder:power:${powerId}`} style={{ position: 'relative', height: 36 * scale, marginBottom: 2 }}>
      <CheckBar
        skin={skin}
        x={20 * scale}
        y={18 * scale}
        w={width - 32 * scale}
        scale={scale}
        text={power.dn}
        state="standard"
        icon={icon('powers', power.icon || 'power_missing')}
      />
    </div>
  );
}

/** The props of Diff. */
interface DiffProps {
  gd: GameData; // the game data
  diff: BuildDiff; // the change's gains and losses, before the rows too small to show are left out
  skin: Skin; // the skin of the power bars
  phone: boolean; // the phone layout
  width: number; // the room the rows have (stage px)
  named?: (key: string) => number | null; // which part of the search names a totals line (namesLine): listed first, in its colour
}

/**
 * The gains and losses of a change: the powers it re-slots first, each under its bar (PowerHeading)
 * with its own figures (the better ones, then the worse), then the totals' net gains and net losses. A
 * power the change only reaches from afar (its procs fire more or less often with the build's
 * recharge) comes under the gains or the losses, with its name over its rows. A row whose change
 * is too small to show in its figures is left out (shownDiff). The totals' lines the search names
 * lead their side.
 */
export function Diff({ gd, diff: all, skin, phone, width, named }: DiffProps) {
  const diff = shownDiff(all);
  const active = diff.powers.filter((p) => p.slotted && (p.gains.length || p.losses.length));
  const others = diff.powers.filter((p) => !p.slotted);
  if (
    !diff.gains.length &&
    !diff.losses.length &&
    !active.length &&
    !others.some((p) => p.gains.length || p.losses.length)
  )
    return <div className="description-text">No change in the totals.</div>;
  const iconPx = phone ? 24 : 20;
  /**
   * One side's rows for the powers the swap does not slot into, each power's rows indented under
   * its icon and name.
   *
   * @param side The gains or the losses.
   * @return Each such power's heading and rows.
   */
  const afar = (side: 'gains' | 'losses') =>
    others
      .filter((p) => p[side].length)
      .map((p) => {
        const power = gd.power(p.power);
        return (
          <div key={p.key} style={{ marginTop: 6 }}>
            <div data-testid={`finder:afar:${p.power}`} style={AFAR_HEADING}>
              <div
                className="sprite"
                style={{
                  position: 'static',
                  flex: 'none',
                  width: iconPx,
                  height: iconPx,
                  backgroundImage: `url(${icon('powers', power.icon || 'power_missing')})`,
                }}
              />
              {power.dn}
            </div>
            {/* indented past the icon, so the rows read as the power's */}
            <div style={{ paddingLeft: iconPx + 6 }}>
              <DiffRows gd={gd} rows={p[side]} gain={side === 'gains'} ofPower />
            </div>
          </div>
        );
      });
  // "None." when a side has no rows at all
  const none = (side: 'gains' | 'losses') =>
    diff[side].length || others.some((p) => p[side].length) ? null : <div style={{ color: MUTED_TEXT }}>None.</div>;
  return (
    <>
      {active.length ? (
        <div data-testid="finder:powers">
          {active.map((p) => (
            <div key={p.key} style={{ marginTop: 10 }}>
              <PowerHeading gd={gd} skin={skin} powerId={p.power} phone={phone} width={width} />
              <DiffRows gd={gd} rows={p.gains} gain ofPower />
              <DiffRows gd={gd} rows={p.losses} gain={false} ofPower />
            </div>
          ))}
        </div>
      ) : null}
      <TitleText style={{ fontSize: 18, marginTop: 12 }}>Net Gains</TitleText>
      <div data-testid="finder:gains">
        {none('gains')}
        <DiffRows gd={gd} rows={diff.gains} gain ofPower={false} named={named} />
        {afar('gains')}
      </div>
      <TitleText style={{ fontSize: 18, marginTop: 14 }}>Net Losses</TitleText>
      <div data-testid="finder:losses">
        {none('losses')}
        <DiffRows gd={gd} rows={diff.losses} gain={false} ofPower={false} named={named} />
        {afar('losses')}
      </div>
    </>
  );
}
