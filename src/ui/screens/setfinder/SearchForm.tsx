/** The set finder's search form: priorities, kinds of sets, the wanted bonus and the additional ones, set type. */
import type { CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  GOALS,
  MAX_EXTRA,
  MAX_GOALS,
  queryProblem,
  setGoalAt,
  type Depth,
  type GoalId,
  type Importance,
  type PowerPick,
  type SetTag,
} from '../../../engine/finder/query.ts';
import { BUDGET_TAG } from '../../../engine/finder/candidates.ts';
import type { LineSection } from '../../../engine/finder/view.ts';
import { useFinder } from '../../../state/finder.ts';
import { startPickingPowers } from '../../../state/finderopen.ts';
import { TitleText } from '../../components/GameText.tsx';
import { ColorBox } from './PriorityColor.tsx';
import { pressText } from '../../hover.ts';
import { longPress } from '../../press.ts';
import type { Skin } from '../../skin/skin.ts';
import { ATTENTION, MUTED_TEXT, PLAIN_TEXT } from '../../skin/palette.ts';

const IMPORTANCES: { id: Importance; name: string }[] = [
  { id: 'low', name: 'Low' },
  { id: 'medium', name: 'Medium' },
  { id: 'high', name: 'High' },
  { id: 'critical', name: 'Critical' },
];
const TAGS: { id: SetTag; name: string; title: string }[] = [
  { id: 'pvp', name: 'PvP', title: 'PvP sets (Shield Wall, Panacea, ...)' },
  { id: 'seasonal', name: 'Seasonal', title: 'Winter and event sets' },
  { id: 'purple', name: 'Purple', title: 'Very rare sets, level 50 only' },
  { id: 'archetype', name: 'Archetype', title: "Your archetype's own sets" },
];
const DEPTHS: { id: Depth; name: string }[] = [
  { id: 'any', name: 'Anywhere' },
  { id: '2-3', name: '2-3 pieces' },
  { id: '4-6', name: '4-6 pieces' },
];

// the set type box's two entries that are not set types: go pick the powers, and "( Use the N selected powers )"
const CHOOSE_POWERS = '__pick';
const POWERS_CHOSEN = '__picked';

/** The props of Tick. */
interface TickProps {
  label: string; // the text beside the box
  checked: boolean; // whether the box is ticked
  onChange: (on: boolean) => void; // called with the box's new state when it is clicked
  testId: string; // the data-testid of the box
  title?: string; // the native tooltip text of the label and box
  phone: boolean; // the phone layout: a larger box
  disabled?: boolean; // the box can't be changed (greyed out)
}

/**
 * A box the player ticks: a native check box with its label, sized for a finger on phones. Its
 * hint is its hover text; on phones a long press shows it.
 */
function Tick({ label, checked, onChange, testId, title, phone, disabled }: TickProps) {
  return (
    <label
      title={title}
      {...longPress(phone && title ? pressText(title) : undefined)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        minHeight: phone ? 44 : 28,
        cursor: disabled ? 'default' : 'pointer',
        marginRight: 16,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        style={phone ? { width: 28, height: 28, margin: 0 } : { width: 18, height: 18, margin: 0 }}
      />
      {label}
    </label>
  );
}

/** The powers picked on the overview that the build can still search, for the set type box. */
export interface ChosenPowers {
  picks: PowerPick[]; // in the order picked
  columns: string[][]; // their names by the overview's column: primary, secondary, the rest
}

/** The props of SearchForm. */
interface SearchFormProps {
  skin: Skin; // the skin of the form's drop-downs
  sections: LineSection[]; // the totals lines to choose from, by section
  groups: string[]; // the set types offered in the set type box
  chosen: ChosenPowers; // the powers picked (kept while another set type is searched)
  phone: boolean; // the phone layout: taller controls and larger text
}

/**
 * The search form: priorities (each with the colour its stats take in the gains and losses, and
 * their glow), kinds of sets, the wanted bonus and the additional ones, set type.
 */
export function SearchForm({ skin, sections, groups, chosen, phone }: SearchFormProps) {
  const { query, setQuery } = useFinder(useShallow((s) => ({ query: s.query, setQuery: s.setQuery })));
  const count = chosen.picks.length;
  /**
   * The set type box changed: a set type, every set type, the powers picked, or off to the overview to
   * pick them. The powers picked are kept while a set type is searched, until a reset.
   */
  const setType = (value: string) => {
    if (value === CHOOSE_POWERS) startPickingPowers(chosen.picks);
    else if (value === POWERS_CHOSEN) {
      if (count) setQuery({ powers: chosen.picks, groups: undefined });
    } else setQuery({ groups: value ? [value] : undefined, powers: undefined });
  };
  const select: CSSProperties = {
    fontFamily: "'Montreal'",
    fontSize: 16,
    color: '#fff',
    background: `linear-gradient(${skin.select[0]}, ${skin.select[1]})`,
    border: `2px solid ${skin.menuBorder}`,
    borderRadius: 16,
    padding: '0 6px 0 10px',
    height: phone ? 48 : 34,
    cursor: 'pointer',
    minWidth: 0,
  };
  const option: CSSProperties = { background: skin.select[1] };
  // a heading for a group of the query's controls
  const heading = (text: string) => (
    <TitleText style={{ fontSize: 18, marginTop: 14, marginBottom: 4 }}>{text}</TitleText>
  );

  /** Set, change or clear priority `i`, or its importance; a goal another row holds moves here. */
  const setGoal = (i: number, patch: { goal?: GoalId | null; importance?: Importance }) =>
    setQuery({ goals: setGoalAt(query.goals, i, patch) });
  // sets extra line i to a totals line (an empty key removes it); the main line is kept out of the list
  const setExtra = (i: number, lineKey: string) => {
    const extra = query.extra.slice();
    if (!lineKey) extra.splice(i, 1);
    else extra[i] = lineKey;
    setQuery({ extra: [...new Set(extra)].filter((k) => k !== query.main?.lineKey) });
  };
  // the totals lines to choose from, by section; lines already `taken` are greyed out
  const lineOptions = (taken: (string | undefined)[]) =>
    sections.map((section) => (
      <optgroup key={section.title} label={section.title} style={option}>
        {section.choices.map((c) => (
          <option key={c.key} value={c.key} disabled={taken.includes(c.key)} style={option}>
            {c.label}
          </option>
        ))}
      </optgroup>
    ));
  const row: CSSProperties = { display: 'flex', gap: 8, marginBottom: 8 };
  const invalid = queryProblem(query);

  return (
    <div className="body-text" style={{ fontSize: phone ? 19 : 16, color: PLAIN_TEXT }}>
      {heading('Priorities')}
      {Array.from({ length: MAX_GOALS }, (_, i) => {
        const current = query.goals[i];
        return (
          <div key={i} style={row}>
            <select
              data-testid={`finder:goal:${i}`}
              aria-label={`Priority ${i + 1}`}
              value={current?.goal ?? ''}
              onChange={(e) => setGoal(i, { goal: (e.target.value as GoalId) || null })}
              style={{ ...select, flex: 3 }}
            >
              <option value="" style={option}>
                {i === 0 ? 'Choose a priority' : 'Add a priority'}
              </option>
              {GOALS.map((g) => {
                // a goal another row holds can still be picked: it moves here and that row empties
                const used = query.goals.findIndex((x, k) => k !== i && x.goal === g.id);
                return (
                  <option key={g.id} value={g.id} style={used < 0 ? option : { ...option, color: ATTENTION }}>
                    {used < 0 ? g.name : `${g.name} (priority ${used + 1})`}
                  </option>
                );
              })}
            </select>
            <select
              data-testid={`finder:importance:${i}`}
              aria-label={`Importance of priority ${i + 1}`}
              value={current?.importance ?? 'medium'}
              onChange={(e) => setGoal(i, { importance: e.target.value as Importance })}
              style={{ ...select, flex: 2 }}
            >
              {IMPORTANCES.map((m) => (
                <option key={m.id} value={m.id} style={option}>
                  {m.name}
                </option>
              ))}
            </select>
            {/* 15% under the drop-downs' height, centred on them */}
            <ColorBox row={i} size={Math.round((phone ? 48 : 34) * 0.85)} skin={skin} phone={phone} />
          </div>
        );
      })}
      {/* why Search is off, on the phone only: the desktop's results pane says it */}
      {invalid && phone ? (
        <div data-testid="finder:invalid" style={{ color: ATTENTION, fontSize: phone ? 16 : 13 }}>
          {invalid}
        </div>
      ) : null}

      {heading('Sets to look at')}
      <div style={{ color: MUTED_TEXT, fontSize: phone ? 16 : 13, marginBottom: 4 }}>
        Uncommon and rare sets always enabled.
      </div>
      <div>
        {TAGS.map((t) => (
          <Tick
            key={t.id}
            testId={`finder:tag:${t.id}`}
            label={t.name}
            title={t.title}
            phone={phone}
            checked={query.tags.includes(t.id)}
            disabled={!!query.budget && t.id !== BUDGET_TAG}
            onChange={(on) => setQuery({ tags: on ? [...query.tags, t.id] : query.tags.filter((x) => x !== t.id) })}
          />
        ))}
      </div>
      <Tick
        testId="finder:attuned"
        label="Attuned pieces"
        title="Place attuned pieces instead of crafted ones at the highest level that works"
        phone={phone}
        checked={!!query.attuned}
        disabled={!!query.budget}
        onChange={(on) => setQuery({ attuned: on })}
      />
      <Tick
        testId="finder:budget"
        label="Budget"
        title="Rank swaps lower for the rarest salvage their recipes need"
        phone={phone}
        checked={!!query.budget}
        // (the set types a budget search can't take are let go; Seasonal, which it can, stays as ticked)
        onChange={(on) =>
          setQuery(
            on ? { budget: true, tags: query.tags.filter((x) => x === BUDGET_TAG), attuned: false } : { budget: false },
          )
        }
      />

      {heading('Set bonus wanted')}
      <div style={row}>
        <select
          data-testid="finder:main"
          aria-label="Set bonus wanted"
          value={query.main?.lineKey ?? ''}
          onChange={(e) =>
            setQuery({
              main: e.target.value ? { lineKey: e.target.value, depth: query.main?.depth ?? 'any' } : undefined,
              extra: query.extra.filter((k) => k !== e.target.value),
            })
          }
          style={{ ...select, flex: 3 }}
        >
          <option value="" style={option}>
            Any bonus
          </option>
          {lineOptions([])}
        </select>
        <select
          data-testid="finder:depth"
          aria-label="How many pieces the bonus may take"
          value={query.main?.depth ?? 'any'}
          disabled={!query.main}
          onChange={(e) =>
            query.main && setQuery({ main: { lineKey: query.main.lineKey, depth: e.target.value as Depth } })
          }
          style={{ ...select, flex: 2, opacity: query.main ? 1 : 0.45 }}
        >
          {DEPTHS.map((d) => (
            <option key={d.id} value={d.id} style={option}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      {heading('Also prefer')}
      {Array.from({ length: Math.min(MAX_EXTRA, query.extra.length + 1) }, (_, i) => (
        <div key={i} style={row}>
          <select
            data-testid={`finder:extra:${i}`}
            aria-label={`Additional bonus ${i + 1}`}
            value={query.extra[i] ?? ''}
            onChange={(e) => setExtra(i, e.target.value)}
            style={{ ...select, flex: 1 }}
          >
            <option value="" style={option}>
              {i === 0 ? 'No other bonus' : 'Add another bonus'}
            </option>
            {lineOptions([query.main?.lineKey, ...query.extra.filter((_, k) => k !== i)])}
          </select>
        </div>
      ))}

      {heading('Set type')}
      <div style={row}>
        <select
          data-testid="finder:group"
          aria-label="Set type"
          // the powers picked, while any of them is still on the build (fitQuery trims a stale search)
          value={query.powers && count ? POWERS_CHOSEN : (query.groups?.[0] ?? '')}
          onChange={(e) => setType(e.target.value)}
          style={{ ...select, flex: 1 }}
        >
          {/* any set type first, then the powers to use (in angle brackets: not a set type), then the set types A to Z */}
          <option value="" style={option}>
            Any set type
          </option>
          <option value={CHOOSE_POWERS} style={option}>
            {count ? `< Change selected powers (${count}) >` : '< Select powers to use >'}
          </option>
          {count ? (
            <option value={POWERS_CHOSEN} style={option}>
              {`( Use the ${count} selected ${count === 1 ? 'power' : 'powers'} )`}
            </option>
          ) : null}
          {[...groups]
            .sort((a, b) => a.localeCompare(b))
            .map((g) => (
              <option key={g} value={g} style={option}>
                {g}
              </option>
            ))}
        </select>
      </div>
      {/* the powers searched, in the overview's columns: primary, secondary, the rest */}
      {query.powers && count ? (
        <div
          data-testid="finder:powersnote"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            columnGap: 8,
            // set in a little from the box, and a little under it
            paddingLeft: phone ? 20 : 16,
            marginTop: 4,
            color: MUTED_TEXT,
            fontSize: phone ? 16 : 13,
          }}
        >
          {chosen.columns.map((names, i) => (
            <div key={i} data-testid={`finder:powers:${i}`}>
              {names.map((n, k) => (
                <div key={k}>{n}</div>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
