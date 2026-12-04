import { memo, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import type { GameData } from '../../data/gamedata.ts';
import { isRec } from '../../data/guards.ts';
import type { PetEntry } from '../../engine/petcards.ts';
import {
  atDefenseSoftCap,
  MEZ,
  type ChanceSource,
  type BoostSetBonusFigure,
  type CappedPower,
  type TotalsLine,
  type Totals,
} from '../../engine/totals.ts';
import { LOCAL_STORAGE, tryStorage } from '../../io/storage.ts';
import { useCombat, toggleOutOfCombat } from '../../state/combat.ts';
import type { Skin } from '../skin/skin.ts';
import { CapWarning } from './CapWarning.tsx';
import { SwitchBox } from './CheckBar.tsx';
import { TitleText } from './GameText.tsx';
import { PetRow } from './PetCard.tsx';
import { useStage } from './Stage.tsx';
import { percentText } from '../format.ts';
import { ATTENTION, BAD, PLAIN_TEXT } from '../skin/palette.ts';

// Smash, Lethal, Fire, Cold, Energy, Neg, Psi, Toxic, Melee, Ranged, AoE
const DEFENSE_ORDER = [3, 4, 5, 6, 7, 8, 9, 10, 1, 0, 2];
const RESISTANCE_ORDER = [0, 1, 2, 3, 4, 5, 6, 9]; // Smash, Lethal, Fire, Cold, Energy, Neg, Psi, Toxic
export const MPH = 21 * 0.681818; // a speed of 1.0 (21 ft/s) in mph

// bonus / penalty colors (the penalty's is the palette's BAD, a capped total's ATTENTION): more of
// every colored stat helps, so above its neutral value is good
const GOOD = '#5cff5c';
const SOURCE = '#8fb8e8';
const EPS = 1e-6;

/** @return A #rrggbb color darkened to `k` of its brightness. */
function darken(hex: string, k = 0.8): string {
  const rgb = parseInt(hex.slice(1), 16);
  // the colour channel at bit offset `sh`, darkened, as two hex digits
  const c = (sh: number) =>
    Math.round(((rgb >> sh) & 255) * k)
      .toString(16)
      .padStart(2, '0');
  return `#${c(16)}${c(8)}${c(0)}`;
}

/** @return Green above the neutral value, red below, `plain` at it or when there is no tone. */
function toneColor(tone: number | undefined, plain: string): string {
  if (tone === undefined || Math.abs(tone) < EPS) return plain;
  return tone > 0 ? GOOD : BAD;
}

// a data key as words: underscores become spaces
function nice(s: string): string {
  return s.replace(/_/g, ' ');
}

/** Source values: absolute numbers (HP) as such, fractions as percentages. */
const sourceDefault = (value: number) => (Math.abs(value) >= 5 ? value.toFixed(1) : percentText(value));

/** A number with at most two decimals and no trailing zeros: 100, 10.25, 0.5. */
const trim = (x: number) => String(Number(x.toFixed(2)));

/**
 * A chance source's roll, what it gives and for how long: "20% chance for 100% for 10.25s".
 *
 * @param c The chance source.
 * @param percent The line is a percentage (resistance); else a magnitude (protection).
 * @return The text after the source's name.
 */
function chanceText(c: ChanceSource, percent: boolean): string {
  const amount = percent ? `${trim(c.value * 100)}%` : trim(c.value);
  return `${trim(c.chance * 100)}% chance for ${amount}${c.duration ? ` for ${trim(c.duration)}s` : ''}`;
}
const MARK_W = 20; // the +/- column (a little wider than the + so it never touches the label)

// a glowing label's blurred copy: laid over the label's own place, under its letters, not hit by the pointer
const HALO: CSSProperties = { position: 'absolute', inset: 0, pointerEvents: 'none', userSelect: 'none' };

/** The props of a totals row: its label, its collapsed and expanded values, and where its sources come from. */
interface RowProps {
  label: string;
  labelStyle?: CSSProperties; // the label's own colour (the set finder's lines its search names)
  labelGlow?: boolean; // the label glows in that colour: blurred copies behind it, its letters left sharp
  value: ReactNode; // collapsed value (the set finder marks a figure at its cap inside it)
  openValue?: ReactNode; // header value while expanded (default: value)
  tone?: number; // signed distance from the neutral value; undefined = never colored
  over?: string; // the uncapped value when it is past the cap: shown as "cap (actual)"; a defense at its soft cap: "soft cap"
  line?: TotalsLine;
  formatValue?: (value: number) => string; // source value format (default sourceDefault)
  detail?: ReactNode; // expanded content in place of the source list
  cap?: boolean;
  noMark?: boolean; // no +/- column: a list where nothing expands (the enhancement picker)
  // a value too long for its line wraps against the right edge (the set finder's "cap (actual)"
  // figures)
  wrapRight?: boolean;
}

/**
 * A clickable totals row that expands to list every source (the detailed breakdown). Also used
 * plain (no sources) wherever a stat should read like the totals pane: label left, value right.
 */
export function TotalsRow(props: RowProps) {
  return <Row {...props} />;
}

/**
 * One totals row: a +/- marker, the label, and the value, coloured by its tone and shown as
 * "cap (actual)" when past its cap. A click expands the row into the sources of its line.
 *
 * @param props See RowProps.
 */
function Row({
  label,
  labelStyle,
  labelGlow,
  value,
  openValue,
  tone,
  over,
  line,
  formatValue = sourceDefault,
  detail,
  cap,
  noMark,
  wrapRight,
}: RowProps) {
  const [rowOpen, setRowOpen] = useState(false);
  const chances = line?.chances ?? [];
  const has = !!detail || (!!line && (line.sources.length > 0 || chances.length > 0));
  const plain = cap ? ATTENTION : PLAIN_TEXT;
  return (
    <div>
      <div
        className="stat-row"
        onClick={() => has && setRowOpen(!rowOpen)}
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          cursor: has ? 'pointer' : 'default',
          color: plain,
          padding: '1px 0',
        }}
        title={has ? 'Click to see where this comes from' : undefined}
      >
        {/* the marker sits in its own fixed column so every label starts at the same x */}
        <span style={{ display: 'flex' }}>
          {noMark ? null : (
            <span style={{ width: MARK_W, flex: 'none', textAlign: 'center' }}>{has ? (rowOpen ? '-' : '+') : ''}</span>
          )}
          {labelGlow ? (
            // two blurred copies (near and far) behind the label, so the glow never covers its letters
            <span style={{ position: 'relative', display: 'inline-block' }}>
              <span aria-hidden style={{ ...labelStyle, ...HALO, filter: 'blur(6px)' }}>
                {label}
              </span>
              <span aria-hidden style={{ ...labelStyle, ...HALO, filter: 'blur(2px)' }}>
                {label}
              </span>
              <span style={{ ...labelStyle, position: 'relative' }}>{label}</span>
            </span>
          ) : (
            <span style={labelStyle}>{label}</span>
          )}
        </span>
        <span style={{ color: toneColor(tone, plain), textAlign: wrapRight ? 'right' : undefined }}>
          {rowOpen ? (openValue ?? value) : value}
          {/* chance sources aren't in the value: they're listed under Chance */}
          {chances.length ? ' (*)' : null}
          {over ? <span style={{ color: darken(toneColor(tone, plain)) }}> ({over})</span> : null}
        </span>
      </div>
      {rowOpen && detail ? <div style={{ paddingLeft: MARK_W + 10, fontSize: 15, color: SOURCE }}>{detail}</div> : null}
      {rowOpen && !detail && line ? (
        <div style={{ paddingLeft: MARK_W + 10, fontSize: 15, color: SOURCE }}>
          {line.sources.map((s, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{s.name}</span>
              <span style={{ color: tone === undefined ? SOURCE : toneColor(s.value, SOURCE) }}>
                {formatValue(s.value)}
              </span>
            </div>
          ))}
          {/* always last, whatever the alphabet says: the sources that only sometimes apply */}
          {chances.length ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Chance</span>
                <span>*</span>
              </div>
              {chances.map((c, i) => (
                <div key={`c${i}`} style={{ paddingLeft: MARK_W }}>
                  {`${c.name} - ${chanceText(c, !line.key.startsWith('mezprot.'))}`}
                </div>
              ))}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// section open / closed state, remembered per browser; Base starts open, the rest closed
const OPEN_KEY = 'hcp.totals.sections';
const OPEN_DEFAULT: Record<string, boolean> = { base: true };

/**
 * Read a panel's remembered section state.
 *
 * @param key Its localStorage key.
 * @param fallback The state when none is remembered (or the remembered value is damaged).
 * @return Section id -> open.
 */
function readOpen(key: string, fallback: Record<string, boolean>): Record<string, boolean> {
  return tryStorage(
    LOCAL_STORAGE,
    (held) => {
      const raw = held.getItem(key);
      const value: unknown = raw ? JSON.parse(raw) : null;
      // anything but a plain object (a corrupted value) falls back to the default
      return isRec(value) ? (value as Record<string, boolean>) : fallback;
    },
    fallback,
  );
}

/** The props of HeadingMark. */
interface HeadingMarkProps {
  sectionOpen: boolean; // whether the section is open (a minus) or closed (a plus)
  size?: number; // the heading's font size (px), default 20
}

/**
 * A section heading's +/- drawn as bars in the title colors with a 1 device px black outline,
 * centred on the title caps (0..0.8em above the baseline). Neither title font's hyphen works:
 * RedCircle's is a square block and Montreal's sits at x-height, half the plus's width. The
 * enhancement picker's collapsible groups use it too.
 */
export function HeadingMark({ sectionOpen, size = 20 }: HeadingMarkProps) {
  const box = { position: 'absolute' as const };
  const fill = 'linear-gradient(var(--title-top), var(--title-bottom))';
  const ring = 'var(--dev-px, 1px)';
  const h = { left: '0.04em', top: '0.34em', width: '0.52em', height: '0.12em' };
  const v = { left: '0.24em', top: '0.14em', width: '0.12em', height: '0.52em' };
  const bars = sectionOpen ? [h] : [h, v];
  return (
    <span
      style={{
        display: 'inline-block',
        position: 'relative',
        width: '0.9em',
        height: '0.8em',
        fontSize: size,
        flex: 'none',
      }}
    >
      {/* outlines first, then fills, so the plus has no black seam where its bars cross */}
      {bars.map((b, i) => (
        <span key={`o${i}`} style={{ ...box, ...b, background: '#000', boxShadow: `0 0 0 ${ring} #000` }} />
      ))}
      {bars.map((b, i) => (
        <span key={`f${i}`} style={{ ...box, ...b, background: fill }} />
      ))}
    </span>
  );
}

/** A set bonus stat's value in its unit. */
const figureText = (s: BoostSetBonusFigure) =>
  s.unit === '%' ? percentText(s.value) : s.unit === 'ft' ? `${s.value.toFixed(1)} ft` : s.value.toFixed(2);

// The totals panel is the planner's own (the client has none), so its sizes follow its own text:
const HEADING_PX = 20; // a section heading's title text
const LINE = 1.3; // the panel's line height
const HEADING_LINE = HEADING_PX * LINE; // a section heading's line
const COMBAT_SW = HEADING_PX + 2; // the Out of Combat switch: the heading's text plus the switch's outline
export const COMBAT_ROW = HEADING_LINE; // the Out of Combat switch's line, above the scrolling totals
// the gap between that line and the scrolling totals: a section heading's top margin, kept while they scroll
export const COMBAT_GAP = 8;
// on a phone the cap warning is twice the size, so a finger can tap it, and the line grows with it
const PHONE_WARNING_GROW = 2;
// on a phone the switch and its label are 1.5 times the size
const PHONE_SWITCH_GROW = 1.5;

/** @return The Out of Combat switch's line height before the totals' zoom: twice COMBAT_ROW on a phone. */
export const combatRow = (phone: boolean) => COMBAT_ROW * (phone ? PHONE_WARNING_GROW : 1);

/** The props of CombatSwitch. */
interface CombatSwitchProps {
  skin: Skin; // the current skin
  left: number; // the stage x of its line's left end
  top: number; // the stage y of its line's top
  width: number; // its line's width; the switch sits at the right end
  scale?: number; // the totals' text zoom (the phone's larger text), 1 by default
  capped?: readonly CappedPower[]; // powers at their recharge or damage cap: a warning at the line's left end (CapWarning)
}

/**
 * The Out of Combat switch: off (in combat), the totals leave out what a fight stops (Hide's and
 * Stealth's extra defense, a travel power's speed); on, they count it. A power at its recharge cap
 * puts a warning at the line's left end (CapWarning). Drawn on the stage at the
 * top right of the totals' box, above their scrolling area (which starts `combatRow(phone) * scale`
 * lower), so it never scrolls and no row passes under it. On a phone the warning is drawn twice the
 * size and the switch 1.5 times, so a finger can tap them.
 */
export function CombatSwitch({ skin, left, top, width, scale: textScale = 1, capped }: CombatSwitchProps) {
  const on = useCombat((s) => s.outOfCombat);
  const { phone } = useStage();
  const warningScale = textScale * (phone ? PHONE_WARNING_GROW : 1);
  const switchScale = textScale * (phone ? PHONE_SWITCH_GROW : 1);
  return (
    <div
      className="abs"
      style={{
        left,
        top,
        width,
        height: combatRow(phone) * textScale,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        zIndex: 2,
      }}
    >
      {capped?.length ? (
        <div style={{ marginRight: 'auto', display: 'flex', alignItems: 'center' }}>
          <CapWarning
            skin={skin}
            capped={capped}
            scale={warningScale}
            size={COMBAT_SW}
            tipWidth={width}
            tipText={15 * textScale}
          />
        </div>
      ) : null}
      <label
        className="body-text"
        style={{
          zoom: switchScale,
          height: COMBAT_ROW,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 16,
          cursor: 'pointer',
          color: PLAIN_TEXT,
        }}
      >
        {'Out of Combat '}
        <SwitchBox skin={skin} on={on} size={COMBAT_SW} onChange={toggleOutOfCombat} testId="totals:outofcombat" />
      </label>
    </div>
  );
}

/** A section put ahead of the totals' own (the pet pane's Powers). */
export interface LeadSection {
  id: string;
  title: string;
  body: () => ReactNode;
}

/** How a panel remembers its sections: its storage key and the state it starts with. */
export interface SectionMemory {
  key: string;
  fallback: Record<string, boolean>;
}

/** The props of TotalsPanel. */
interface TotalsPanelProps {
  gd: GameData; // the game data (the attribute names)
  totals: Totals; // the build's totals to show
  width: number; // the panel's width in px
  pets?: readonly PetEntry[]; // the pets the build makes (the Pets and Minions section; none: no section)
  lead?: LeadSection; // a section ahead of the rest (the pet pane's Powers)
  nonZero?: boolean; // show only the rows whose value isn't zero, and no section left empty (a pet's stats)
  memory?: SectionMemory; // where the section state is remembered (default: the build's totals')
  underSwitch?: boolean; // under the Out of Combat switch, whose gap (COMBAT_GAP) stands in for the first heading's top margin
}

/**
 * Totals in collapsible sections (Base, Movement, Damage Resistance, Defense, Debuff Resistance,
 * Status Protection, Status Resistance, Pets and Minions, Set Bonuses), every line expandable into
 * its sources. Pets and Minions lists each kind of pet the build makes; a click opens its pane
 * (PetPanelLayer). A build that makes none has no such section.
 * A value above its stat's neutral value is green, below it red; positive numbers carry no sign;
 * a value past its archetype cap reads "cap (actual)", the actual 20% darker. Set Bonuses lists
 * each set with the piece counts of every power where it earns a bonus (two or more pieces) and its
 * summed bonuses (rule-of-5 copies left out). A unique piece's global effect (Luck of the Gambler's
 * recharge) is no set bonus: it shows only in its stat's sources. A chance of a status effect
 * (Shield Wall's 20% chance of teleport resistance) adds nothing to its line's value, which reads
 * "0.00% (*)"; it is listed under "Chance", after the line's other sources. Section state is
 * remembered per browser.
 */
export const TotalsPanel = memo(function TotalsPanel({
  gd,
  totals,
  width,
  pets,
  lead,
  nonZero,
  memory,
  underSwitch,
}: TotalsPanelProps) {
  const mem = memory ?? { key: OPEN_KEY, fallback: OPEN_DEFAULT };
  const [openSections, setOpenSections] = useState(() => readOpen(mem.key, mem.fallback));
  // opens or closes a section and remembers that in localStorage
  const toggle = (id: string) => {
    const next = { ...openSections, [id]: !openSections[id] };
    setOpenSections(next);
    tryStorage(
      LOCAL_STORAGE,
      (held) => held.setItem(mem.key, JSON.stringify(next)),
      /* storage unavailable: the state just isn't remembered */ undefined,
    );
  };
  // the totals line for a key, if the build has one
  const lineOf = (k: string) => totals.lines.get(k);
  // a line's value after its cap (0 when it has none)
  const v = (k: string) => lineOf(k)?.capped ?? 0;
  // whether a line's value is past its cap
  const capped = (k: string) => {
    const line = lineOf(k);
    return !!line && line.cap !== undefined && line.value > line.cap;
  };
  /** @return The uncapped percentage of a line past its cap, else undefined. */
  const overPct = (k: string, add = 0) => (capped(k) ? percentText(add + lineOf(k)!.value) : undefined);
  // a defense line has no hard cap: one at the soft cap is marked (the cap's colour and a
  // "(soft cap)" note) and its value is never cut, as defense past it still counts against a foe
  // with more to-hit
  const atSoftCap = (k: string) => k.startsWith('def.') && atDefenseSoftCap(v(k));
  const attribNames = gd.core.attribNames;
  /** @return A row, or null when it reads zero and only nonzero rows show. */
  const row = (zero: number, props: RowProps & { key?: string }): ReactElement | null => {
    if (nonZero && Math.abs(zero) < EPS) return null;
    const { key, ...rest } = props;
    return <Row key={key ?? props.label} {...rest} />;
  };
  /**
   * A collapsible section: a clickable heading and, when open, its rows.
   *
   * @param id The section's key in the remembered open state.
   * @param title The heading text.
   * @param rows Builds the rows; called only when the section is open (or for a pet's stats).
   * @return The section, or null when only nonzero rows show and none is left.
   */
  const section = (id: string, title: string, rows: () => ReactNode) => {
    // a closed section's rows are not built; a pet's stats build them all the same, as they show
    // no section with nothing in it
    const body = openSections[id] || nonZero ? rows() : null;
    if (nonZero && Array.isArray(body) && !body.some(Boolean)) return null;
    return (
      <div key={id}>
        <div
          onClick={() => toggle(id)}
          style={{ cursor: 'pointer', display: 'flex', alignItems: 'baseline', marginTop: 8 }}
          title={openSections[id] ? 'Click to collapse' : 'Click to expand'}
        >
          <HeadingMark sectionOpen={!!openSections[id]} />
          <TitleText style={{ fontSize: HEADING_PX }}>{title}</TitleText>
        </div>
        {openSections[id] ? body : null}
      </div>
    );
  };

  const hp = totals.hpMax.toFixed(1);
  const regeneration = `${totals.regenerationPerSecond.toFixed(2)}/s`;
  const recovery = `${totals.recoveryPerSecond.toFixed(2)}/s`;
  const bal = totals.recoveryPerSecond - totals.enduranceUsePerSecond;
  /**
   * The uncapped figure to show beside a capped value.
   *
   * @param raw The value before its cap.
   * @param shown The value after its cap.
   * @param text The raw value as text.
   * @return `text` when the raw value is past the shown one, else undefined.
   */
  const past = (raw: number, shown: number, text: string) => (raw > shown + 1e-6 ? text : undefined);
  const hpOver = past(totals.hpRaw, totals.hpMax, totals.hpRaw.toFixed(1));
  const regenerationOver = past(
    totals.regenerationPerSecondRaw,
    totals.regenerationPerSecond,
    `${totals.regenerationPerSecondRaw.toFixed(2)}/s`,
  );
  const recoveryOver = past(
    totals.recoveryPerSecondRaw,
    totals.recoveryPerSecond,
    `${totals.recoveryPerSecondRaw.toFixed(2)}/s`,
  );
  // a distance in feet with one decimal
  const ft = (x: number) => `${x.toFixed(1)} ft`;
  /**
   * A speed row, shown in mph and (expanded) as a percentage of base speed.
   *
   * @param label The row's label.
   * @param key The totals line's key.
   * @param mult The speed as a multiple of the base speed (1.0 = 21 ft/s).
   * @return The row, or null when it reads zero and only nonzero rows show.
   */
  const speed = (label: string, key: string, mult: number) =>
    row(mult, {
      label,
      value: `${(mult * MPH).toFixed(2)} mph`,
      openValue: `${(mult * MPH).toFixed(2)} mph (${percentText(mult)})`,
      tone: v(key),
      line: lineOf(key),
    });
  // the strongest of several lines (defense debuff resistance is given per defense type)
  const strongest = (prefix: RegExp): TotalsLine | undefined => {
    let best: TotalsLine | undefined;
    for (const line of totals.lines.values())
      if (prefix.test(line.key) && (!best || line.value > best.value)) best = line;
    return best;
  };
  // a percentage row for a resistance line; it shows when the line has a value or a chance source
  const resistanceRow = (label: string, line: TotalsLine | undefined) =>
    row(line?.value || (line?.chances?.length ?? 0), {
      label,
      value: percentText(line?.value ?? 0),
      tone: line?.value ?? 0,
      line,
    });
  const mezKeys = Object.keys(MEZ);
  const hasSets = totals.setGroups.length > 0 || totals.bonusesOver5 > 0;

  return (
    <div
      className="body-text"
      style={{ width, fontSize: 16, lineHeight: LINE, position: 'relative', marginTop: underSwitch ? -COMBAT_GAP : 0 }}
    >
      {lead ? section(lead.id, lead.title, lead.body) : null}
      {section('base', 'Base', () => [
        row(totals.hpMax, {
          label: 'Max HP',
          value: hp,
          openValue: `${hp} (${percentText(totals.hpMax / totals.hpBase)})`,
          tone: totals.hpMax - totals.hpBase,
          over: hpOver,
          line: lineOf('hp'),
          cap: !!hpOver,
        }),
        row(totals.enduranceMax, {
          label: 'Max End',
          value: totals.enduranceMax.toFixed(1),
          tone: v('endmax'),
          line: lineOf('endmax'),
        }),
        row(totals.regenerationPerSecond, {
          label: 'Regeneration',
          value: regeneration,
          openValue: `${regeneration} (${percentText(1 + v('regen'))})`,
          tone: v('regen'),
          over: regenerationOver,
          line: lineOf('regen'),
          cap: !!regenerationOver,
        }),
        row(totals.recoveryPerSecond, {
          label: 'Recovery',
          value: recovery,
          openValue: `${recovery} (${percentText(1 + v('recov'))})`,
          tone: v('recov'),
          over: recoveryOver,
          line: lineOf('recov'),
          cap: !!recoveryOver,
        }),
        // recovery minus what the running toggles drain; expands into each toggle's cost
        row(bal, {
          label: 'End Balance',
          value: `${bal.toFixed(2)}/s`,
          openValue: `${bal.toFixed(2)}/s (${totals.recoveryPerSecond.toFixed(2)} - ${totals.enduranceUsePerSecond.toFixed(2)})`,
          tone: bal,
          line: lineOf('enduse'),
          formatValue: (x) => `${x.toFixed(2)}/s`,
        }),
        row(v('rech'), {
          label: 'Recharge',
          value: percentText(v('rech')),
          tone: v('rech'),
          over: overPct('rech'),
          line: lineOf('rech'),
          cap: capped('rech'),
        }),
        row(v('dmg.00'), {
          label: 'Damage',
          value: percentText(v('dmg.00')),
          tone: v('dmg.00'),
          over: overPct('dmg.00'),
          line: lineOf('dmg.00'),
          cap: capped('dmg.00'),
        }),
        row(v('acc'), { label: 'Accuracy', value: percentText(v('acc')), tone: v('acc'), line: lineOf('acc') }),
        row(v('tohit'), { label: 'ToHit', value: percentText(v('tohit')), tone: v('tohit'), line: lineOf('tohit') }),
        row(v('endrdx'), {
          label: 'End Discount',
          value: percentText(v('endrdx')),
          tone: v('endrdx'),
          line: lineOf('endrdx'),
        }),
        row(v('heal'), { label: 'Healing', value: percentText(v('heal')), tone: v('heal'), line: lineOf('heal') }),
        row(v('range'), { label: 'Range', value: percentText(v('range')), tone: v('range'), line: lineOf('range') }),
        row(totals.perception, {
          label: 'Perception',
          value: `${totals.perception.toFixed(0)} ft`,
          tone: v('perc'),
          line: lineOf('perc'),
        }),
        row(v('stealth'), {
          label: 'Stealth (PvE)',
          value: `${v('stealth').toFixed(0)} ft`,
          tone: v('stealth'),
          line: lineOf('stealth'),
          formatValue: ft,
        }),
      ])}
      {section('movement', 'Movement', () => [
        speed('Running Speed', 'run', totals.speeds.run),
        speed('Flying Speed', 'fly', totals.speeds.fly),
        speed('Jumping Speed', 'jumpspd', totals.speeds.jump),
        row(totals.speeds.jumpHeight, {
          label: 'Max Jump Height',
          value: `${(totals.speeds.jumpHeight * 4).toFixed(2)} ft`,
          openValue: `${(totals.speeds.jumpHeight * 4).toFixed(2)} ft (${percentText(totals.speeds.jumpHeight)})`,
          tone: v('jumph'),
          line: lineOf('jumph'),
        }),
      ])}
      {section('resistance', 'Damage Resistance', () =>
        RESISTANCE_ORDER.map((i) => {
          const k = `res.${String(i).padStart(2, '0')}`;
          return row(v(k), {
            key: k,
            label: nice(attribNames.Damage[i]?.dn ?? ''),
            value: percentText(v(k)),
            tone: v(k),
            over: overPct(k),
            line: lineOf(k),
            cap: capped(k),
          });
        }),
      )}
      {section('defense', 'Defense', () =>
        DEFENSE_ORDER.map((i) => {
          const k = `def.${String(i).padStart(2, '0')}`;
          return row(v(k), {
            key: k,
            label: nice(attribNames.Defense[i]?.dn ?? ''),
            value: percentText(v(k)),
            tone: v(k),
            over: overPct(k) ?? (atSoftCap(k) ? 'soft cap' : undefined),
            line: lineOf(k),
            cap: capped(k) || atSoftCap(k),
          });
        }),
      )}
      {section('debuff', 'Debuff Resistance', () => [
        resistanceRow('Regeneration', lineOf('resx.Regeneration')),
        resistanceRow('Recovery', lineOf('resx.Recovery')),
        resistanceRow('ToHit', lineOf('resx.ToHit')),
        resistanceRow('Recharge Time', lineOf('resx.RechargeTime')),
        resistanceRow('Defense', strongest(/^resx\.Defense(Type\d+)?$/)),
        resistanceRow('Endurance', lineOf('resx.Endurance')),
        resistanceRow('Slow (Run/Fly Speed)', strongest(/^resx\.Speed(Running|Flying)$/)),
      ])}
      {section('protection', 'Status Protection', () =>
        mezKeys.map((a) => {
          const k = `mezprot.${a}`;
          // a line with only a chance source reads zero: it still shows, with its (*)
          return row(v(k) || (lineOf(k)?.chances?.length ?? 0), {
            key: k,
            label: MEZ[a]!,
            value: v(k).toFixed(1),
            tone: v(k),
            line: lineOf(k),
            formatValue: (x) => x.toFixed(2),
          });
        }),
      )}
      {section('statusres', 'Status Resistance', () =>
        mezKeys.map((a) => resistanceRow(MEZ[a]!, lineOf(`mezres.${a}`))),
      )}
      {pets?.length
        ? section('pets', 'Pets and Minions', () => pets.map((c) => <PetRow key={c.key} petEntry={c} />))
        : null}
      {nonZero && !hasSets
        ? null
        : section('sets', 'Set Bonuses', () => (
            <>
              {totals.setGroups.length === 0 ? <Row label="No set bonuses yet" value="" /> : null}
              {totals.setGroups.map((g) => (
                <Row
                  key={g.boostSet.id}
                  label={`${g.boostSet.dn} ${g.counts.map((c) => `(${c})`).join(' ')}`}
                  value=""
                  detail={g.figures.map((s, i) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>{s.label}</span>
                      <span style={{ color: toneColor(s.value, SOURCE) }}>{figureText(s)}</span>
                    </div>
                  ))}
                />
              ))}
              {totals.bonusesOver5 > 0 ? <Row label="Over the rule of 5" value={String(totals.bonusesOver5)} /> : null}
            </>
          ))}
    </div>
  );
});
