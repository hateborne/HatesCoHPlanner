import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../data/gamedata.ts';
import { clamp } from '../../data/numbers.ts';
import type { BoostSet, Power } from '../../data/types.ts';
import type { SlottedEnh } from '../../engine/build.ts';
import { LOCAL_STORAGE, tryStorage } from '../../io/storage.ts';
import { capLevel } from '../../engine/actions.ts';
import {
  boostHelpText,
  boostPog,
  canSlot,
  defaultLevel,
  boostFamily,
  enhLines,
  enhLevelRange,
  isLegacyDuplicate,
  madeLevel,
  boostName,
  powerStrength,
  strengthLines,
  type BoostFamily,
} from '../../engine/enhance.ts';
import { placements, type Placement } from '../../engine/placing.ts';
import type { BuildEntry } from '../../engine/rules.ts';
import { boostSetBonusLines, type BoostSetBonusLine } from '../../engine/boostsetbonus.ts';
import { CheckBar, SwitchBox } from '../components/CheckBar.tsx';
import { FadingText, MenuFrame, SetTitle, gameText } from '../components/Chrome.tsx';
import { PHONE_TAB_ROW, PhoneTabStrip } from '../components/Phone.tsx';
import { PhoneBoostSetTooltipLayer } from '../components/PhoneTooltip.tsx';
import { BoostSetTooltipLayer, usePointer } from '../components/PowerTooltip.tsx';
import { useStage } from '../components/Stage.tsx';
import { useHover } from '../hover.ts';
import { longPress, pressKeys, touchPress } from '../press.ts';
import { useStore } from '../../state/store.ts';
import { fitScale, FONTS } from '../skin/metrics.ts';
import { icon, type Skin } from '../skin/skin.ts';
import { TitleText } from '../components/GameText.tsx';
import { HeadingMark, TotalsRow } from '../components/TotalsPanel.tsx';
import { useEscape } from '../escape.ts';
import { smf } from '../smf.tsx';
import { percentText } from '../format.ts';
import { CHOSEN, ISSUE, MUTED_TEXT, PLAIN_TEXT } from '../skin/palette.ts';
import { closeOnOutsideClick } from '../outsideclick.ts';

/** A tab of the enhancement picker. */
type Tab = 'Training' | 'Origin' | 'Invention' | 'Sets' | 'Special';
const TABS: Tab[] = ['Training', 'Origin', 'Invention', 'Sets', 'Special'];
const SPECIAL: BoostFamily[] = ['Hamidon', 'Hydra', 'Titan', 'DSync', 'Synthetic', 'Talisman'];
// the Special tab's groups in order: the Homecoming wiki's Special Enhancements comparison (Hydra,
// Titan, Hamidon, D-Sync), then the kinds it leaves out (the owner's choice)
const SPECIAL_GROUPS: { kind: BoostFamily; title: string }[] = [
  { kind: 'Hydra', title: 'Hydra' },
  { kind: 'Titan', title: 'Titan' },
  { kind: 'Hamidon', title: 'Hamidon' },
  { kind: 'DSync', title: 'D-Sync' },
  { kind: 'Synthetic', title: 'Synthetic Hamidon' },
  { kind: 'Talisman', title: 'Talisman' },
  { kind: 'Other', title: 'Other' },
];

// the Sets and Special groups the player closed ("Sets:Defense Sets", "Special:Hydra"), per browser
const CLOSED_KEY = 'hcp.pickerClosed';

/** @return The closed groups read from localStorage (none when it is unavailable or holds something else). */
function readClosed(): Set<string> {
  return tryStorage(
    LOCAL_STORAGE,
    (held) => {
      const raw = held.getItem(CLOSED_KEY);
      const value: unknown = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []);
    },
    new Set<string>(),
  );
}

// remembers the closed groups in localStorage
function writeClosed(closedGroups: Set<string>): void {
  tryStorage(
    LOCAL_STORAGE,
    (held) => held.setItem(CLOSED_KEY, JSON.stringify([...closedGroups])),
    /* storage unavailable: the groups just aren't remembered */ undefined,
  );
}

// the last enhancement placed (remembered per browser): an empty slot opens on its tab and set,
// and a newly chosen piece starts at its level (e.g. the next Steadfast Protection piece at 30)
const LAST_KEY = 'hcp.lastEnh';
/** What is remembered of the last enhancement placed: its tab, and its set or level where they apply. */
interface LastEnh {
  tab: Tab;
  set?: number; // boost set id when placed from the Sets tab
  ioLevel?: number; // 0-based
}

// reads the last enhancement placed from localStorage (null when there is none or it can't be read)
function readLast(): LastEnh | null {
  return tryStorage(
    LOCAL_STORAGE,
    (held) => {
      const raw = held.getItem(LAST_KEY);
      return raw ? (JSON.parse(raw) as LastEnh) : null;
    },
    null,
  );
}

// remembers the last enhancement placed in localStorage
function writeLast(last: LastEnh): void {
  tryStorage(
    LOCAL_STORAGE,
    (held) => held.setItem(LAST_KEY, JSON.stringify(last)),
    /* storage unavailable: nothing is remembered */ undefined,
  );
}

// the tab an enhancement kind is listed on (null for a kind the picker does not list)
function tabOf(k: BoostFamily): Tab | null {
  if (k === 'Training' || k === 'Origin' || k === 'Invention') return k;
  if (k === 'Set') return 'Sets';
  if (SPECIAL.includes(k) || k === 'Other') return 'Special';
  return null;
}

/** A piece to put in one of the power's slots when Place is pressed (undefined: empty the slot). */
export type { Placement };

/** The props of EnhancementPicker: the power's entry and slot being filled, and the place and close callbacks. */
interface Props {
  gd: GameData;
  skin: Skin;
  entry: BuildEntry;
  // the build's entries (BuildRules.entries()): a set's bonuses are counted across them (rule of
  // five)
  entries: BuildEntry[];
  bonusLevel: number; // 0-based level the totals count set bonuses at
  slot: number;
  originIndex: number;
  atId: number;
  refusal: (boost: Power) => string | null; // BuildRules.slotRefusal for this slot
  lastLevel: number; // the build's last level (0-based): an IO works from 3 levels below its own
  onPlace: (p: Placement[]) => void;
  // why several pieces can't go in together as placed (the game's refusal for one of them), or null
  checkPlace?: (p: Placement[]) => string | null;
  onClose: () => void;
  moveButton?: boolean; // shows Move Slot: phones, and a touch on the desktop layout (a mouse or pen drags instead)
  onMoveSlot?: () => void; // Move Slot: the slot goes to another power (absent: greyed, no slot to give up)
}

// the level switch's hover text
const AT_CAP_HELP =
  "Puts each enhancement in at the highest level this build can use: the set's top level, or your build level + 3, whichever is lower (common IOs come in multiples of 5). While it's on, the level box is greyed, and enhancements rise with the build when it levels further.";

// the multi-selection's headings: the mock-up's yellow, in the body font
const MULTI_HEADING = { color: '#ffd200', fontWeight: 'bold' } as const;

// "FULL!" over a piece Ctrl+Clicked past the slots there are: the slot screen's fadingText, a little smaller
const FULL_SCALE = 1;

// Hovers on the picker's greyed level box so far (0: none yet). Kept out of the picker's own state,
// so a hover redraws only the label that glows, not the whole picker and its list.
const useCapGlow = create<{ hoverCount: number }>(() => ({ hoverCount: 0 }));

/** The Max Slot/Build Level label: each hover on the greyed level box makes it glow twice. */
function CapLabel() {
  const hoverCount = useCapGlow((g) => g.hoverCount);
  // keyed by the count: each hover restarts the glow
  return (
    <span key={hoverCount} className={hoverCount ? 'cap-glow' : undefined}>
      Max Slot/Build Level
    </span>
  );
}

/**
 * Enhancement picker for one slot: only enhancements the game would accept in this power for
 * this origin (power_IsValidBoost) and this build (one of each set piece per power, unique,
 * archetype and level-50 pieces), plus level / booster / attuned / relative-level controls and a
 * live preview of what the piece adds to the power.
 *
 * Planner extras: "Max Slot/Build Level" at the top right (a browser setting) puts every
 * piece in at the highest level the build can use and greys the level box. Ctrl+Click (phones: a
 * tap while Select several is ticked, which a long press on a piece ticks) picks several pieces at
 * once, up to the clicked slot plus the power's empty slots; Place fills those slots left to right
 * in the list's order, so no piece already slotted elsewhere in the power is replaced. Several
 * pieces share the level, attuned and booster controls, and the details show their total after ED
 * above each piece's own values. A set's name shows the set's bonuses when hovered (phones: long
 * pressed).
 *
 * Phones: the categories are one row that scrolls sideways, the set names sit in a frame of
 * their own, and the details leave out the piece's icon and name (its row is lit in the list).
 */
export function EnhancementPicker({
  gd,
  skin,
  entry,
  entries,
  bonusLevel,
  slot,
  originIndex,
  atId,
  refusal,
  lastLevel,
  onPlace,
  checkPlace,
  onClose,
  moveButton = false,
  onMoveSlot,
}: Props) {
  const { atCap, setAtCap } = useStore(useShallow((s) => ({ atCap: s.enhAtCap, setAtCap: s.setEnhAtCap })));
  const current = entry.slots[slot]?.enh;
  // the piece already in this slot always shows, whatever the build now says about it
  const allowed = (boost: Power) => boost.id === current?.boost || !refusal(boost);
  const valid = useMemo(() => {
    const list = gd.boosts.filter(
      (b) => canSlot(gd, entry.power, b, originIndex) && (b.id === current?.boost || !refusal(b)),
    );
    // hide legacy copies (fixed-level common IOs, the "Cone" range enhancements); one already in
    // this slot still shows
    return list.filter((b) => !isLegacyDuplicate(gd, b) || b.id === current?.boost);
  }, [gd, entry.power, originIndex, current?.boost, refusal]);
  const byTab = useMemo(() => {
    const m = new Map<Tab, Power[]>();
    for (const boost of valid) {
      const t = tabOf(boostFamily(gd, boost));
      if (t) m.set(t, [...(m.get(t) ?? []), boost]);
    }
    return m;
  }, [gd, valid]);
  // the Special tab's pieces in their groups (SPECIAL_GROUPS), empty groups left out
  const specialGroups = useMemo(() => {
    const list = byTab.get('Special') ?? [];
    return SPECIAL_GROUPS.map((g) => ({ ...g, list: list.filter((b) => boostFamily(gd, b) === g.kind) })).filter(
      (g) => g.list.length,
    );
  }, [gd, byTab]);
  const [last] = useState(readLast);
  const lastTab = !current && last && byTab.has(last.tab) ? last.tab : null;
  const firstTab =
    (current ? tabOf(boostFamily(gd, gd.power(current.boost))) : lastTab) ??
    TABS.find((t) => byTab.has(t)) ??
    'Training';
  const [tab, setTab] = useState<Tab>(firstTab);
  const stage = useStage();
  const { phone } = stage;
  const at = gd.archetype(atId);

  /**
   * @return The piece's level range (0-based) when its level can be chosen, else null: the levels
   *   it is made at, up to 3 above the build's last level (boost_Effectiveness).
   */
  const rangeOf = (boost: Power): [number, number] | null => {
    const r = enhLevelRange(gd, boost);
    const hi = capLevel(gd, boost, lastLevel);
    return r && hi !== null ? [r[0], hi] : null;
  };
  /** @return The piece at the highest level the build can use (Max Slot/Build Level). */
  const capped = (enh: SlottedEnh): SlottedEnh => {
    const r = rangeOf(gd.power(enh.boost));
    return r ? { ...enh, ioLevel: r[1] } : enh;
  };
  // the chosen pieces: one, or several (Ctrl+Click); the slot's own piece to start with, as it is
  // (Max Slot/Build Level applies to pieces chosen here, never to one merely looked at)
  const [chosenEnhs, setChosenEnhs] = useState<SlottedEnh[]>(() => (current ? [current] : []));
  // why the pieces chosen can't all go in where Place would put them (shown above the buttons)
  const [placeError, setPlaceError] = useState<string | null>(null);
  const selected = chosenEnhs[0];
  const multi = chosenEnhs.length > 1;
  const selectedBoost = selected ? gd.powerById.get(selected.boost) : undefined;
  // the level box's text while it is being typed (null: show the chosen pieces' level)
  const [levelDraft, setLevelDraft] = useState<string | null>(null);
  useEffect(() => useCapGlow.setState({ hoverCount: 0 }), []); // a picker just opened has had no hover yet
  // phones: taps add and remove pieces, as Ctrl+Click does
  const [several, setSeveral] = useState(false);
  // "FULL!" over the pieces clicked past the slots there are
  const [fulls, setFulls] = useState<{ id: number; boost: number }[]>([]);
  const fullId = useRef(0);
  // the slots several pieces go into: the clicked one and the power's empty ones, left to right
  const targets = [...new Set([slot, ...entry.slots.flatMap((s, i) => (s.enh ? [] : [i]))])].sort((a, b) => a - b);

  // sets eligible for this power, grouped by set type
  const boostSets = useMemo(() => {
    const ids = new Set<number>();
    for (const boost of byTab.get('Sets') ?? []) {
      const ref = gd.boostSetOf.get(boost.id);
      if (ref) ids.add(ref.boostSet.id);
    }
    const list = [...ids]
      .map((id) => gd.boostSetById.get(id)!)
      .sort((a, b) => a.grp.localeCompare(b.grp) || a.dn.localeCompare(b.dn));
    return list;
  }, [gd, byTab]);
  const [setId, setSetId] = useState<number | undefined>(() => {
    if (current) return gd.boostSetOf.get(current.boost)?.boostSet.id;
    // the remembered set, when this power takes it
    return lastTab === 'Sets' && last?.set !== undefined && boostSets.some((x) => x.id === last.set)
      ? last.set
      : undefined;
  });
  const chosenSet: BoostSet | undefined = setId !== undefined ? gd.boostSetById.get(setId) : undefined;
  // the sets by set type, in the list's order
  const setGroups = useMemo(() => {
    const m = new Map<string, BoostSet[]>();
    for (const boostSet of boostSets) m.set(boostSet.grp, [...(m.get(boostSet.grp) ?? []), boostSet]);
    return [...m];
  }, [boostSets]);
  // the Sets and Special groups closed: as last left in this browser, but the group holding the
  // slot's piece (or the remembered set) opens
  const [closed, setClosed] = useState(() => {
    const c = readClosed();
    if (chosenSet) c.delete(`Sets:${chosenSet.grp}`);
    const own = current ? gd.power(current.boost) : undefined;
    const kind = own ? boostFamily(gd, own) : undefined;
    const g = kind ? SPECIAL_GROUPS.find((x) => x.kind === kind) : undefined;
    if (g) c.delete(`Special:${g.title}`);
    return c;
  });
  /**
   * Open or close a group, and remember that group only (a group opened for the slot's piece keeps
   * its saved state).
   */
  const toggleGroup = (key: string) => {
    const next = new Set(closed);
    const nowClosed = !next.delete(key);
    if (nowClosed) next.add(key);
    setClosed(next);
    const saved = readClosed();
    if (nowClosed) saved.add(key);
    else saved.delete(key);
    writeClosed(saved);
  };
  // where each piece sits in the lists (tabs in order, sets in order, a set's pieces in order): the
  // order several pieces fill the slots in
  const order = useMemo(() => {
    const m = new Map<number, number>();
    // gives an enhancement the next position, unless it already has one
    const add = (id: number) => m.has(id) || m.set(id, m.size);
    for (const t of TABS) {
      if (t === 'Sets') for (const boostSet of boostSets) for (const v of boostSet.slots) v.forEach(add);
      else if (t === 'Special') for (const g of specialGroups) for (const boost of g.list) add(boost.id);
      else for (const boost of byTab.get(t) ?? []) add(boost.id);
    }
    return m;
  }, [boostSets, specialGroups, byTab]);

  /** @return A list row's identity: a set piece's letter (crafted or attuned), else the enhancement. */
  const rowOf = (id: number) => {
    const r = gd.boostSetOf.get(id);
    return r ? `${r.boostSet.id}:${r.letter}` : `b${id}`;
  };
  /** @return The piece's other version (crafted <-> attuned), when the build allows it here. */
  const altOf = (boost: Power): number | undefined => {
    const r = gd.boostSetOf.get(boost.id);
    const alt = r ? r.boostSet.slots[r.letter]?.[r.variant === 0 ? 1 : 0] : undefined;
    return alt !== undefined && allowed(gd.power(alt)) ? alt : undefined;
  };
  /**
   * A piece as it is chosen: at the cap with Max Slot/Build Level on, else at `like`'s level
   * (the other pieces chosen with it) or the last placed one, clamped to its range.
   *
   * @param boost The piece.
   * @param like A piece already chosen, whose level and boosters it takes.
   */
  const make = (boost: Power, like?: SlottedEnh): SlottedEnh => {
    const range = rangeOf(boost);
    const want = like?.ioLevel ?? last?.ioLevel;
    const ioLevel = range
      ? atCap
        ? range[1]
        : madeLevel(gd, boost, clamp(want ?? range[1], range[0], range[1]))
      : defaultLevel(gd, boost);
    return {
      boost: boost.id,
      ioLevel,
      rel: boost.bie ? undefined : (like?.rel ?? 0),
      boosters: boost.bb ? (like?.boosters ?? 0) : 0,
    };
  };
  /**
   * A click on a piece: chooses it alone, or with `add` (Ctrl+Click, Select several) adds it to the
   * pieces chosen, or takes it out again. Past the slots there are, "FULL!" shows over it.
   */
  const choose = (boost: Power, add: boolean) => {
    setLevelDraft(null);
    setPlaceError(null);
    if (!add) {
      setChosenEnhs([make(boost)]);
      return;
    }
    const k = chosenEnhs.findIndex((p) => rowOf(p.boost) === rowOf(boost.id));
    if (k >= 0) {
      setChosenEnhs(chosenEnhs.filter((_, i) => i !== k));
      return;
    }
    if (chosenEnhs.length >= targets.length) {
      const id = ++fullId.current;
      setFulls((f) => [...f, { id, boost: boost.id }]);
      window.setTimeout(() => setFulls((f) => f.filter((x) => x.id !== id)), 1000);
      return;
    }
    // the shared controls' settings: the Attuned box, the level, relative level and boosters shown
    const like: SlottedEnh = {
      boost: boost.id,
      ioLevel: ranged[0]?.ioLevel,
      rel: relChosen?.rel,
      boosters: boosted?.boosters,
    };
    const alt = attuned && !boost.bup ? altOf(boost) : undefined;
    setChosenEnhs([...chosenEnhs, make(alt !== undefined ? gd.power(alt) : boost, like)]);
  };
  /** @return Where Place would put the chosen pieces: each with its slot (none while nothing is chosen). */
  const placing = (): Placement[] =>
    placements(chosenEnhs, { slot, targets, current, order: (id) => order.get(id) ?? Infinity, row: rowOf });
  /**
   * Handles Place: remembers the chosen level, checks that several pieces fit together, and hands
   * the placements to onPlace (a refusal is shown instead when they don't).
   */
  const place = () => {
    if (!chosenEnhs.length) return;
    // remember a level only when it was chosen (a pre-order piece's fixed level 1 doesn't count)
    const chosen = chosenEnhs.find((p) => rangeOf(gd.power(p.boost)))?.ioLevel;
    writeLast({ tab, set: tab === 'Sets' ? setId : undefined, ioLevel: chosen ?? last?.ioLevel });
    const placed = placing();
    // several pieces: each judged in its own slot with the others in (the list was checked for the clicked slot only)
    const why = multi ? (checkPlace?.(placed) ?? null) : null;
    if (why) {
      setPlaceError(why);
      return;
    }
    onPlace(placed);
  };

  // the shared controls: each sets every chosen piece it applies to
  const ranged = chosenEnhs.filter((p) => rangeOf(gd.power(p.boost)));
  const levelRange: [number, number] | null = ranged.length
    ? [
        Math.min(...ranged.map((p) => rangeOf(gd.power(p.boost))![0])),
        Math.max(...ranged.map((p) => rangeOf(gd.power(p.boost))![1])),
      ]
    : null;
  // the chosen pieces stand at different levels (one with none stored reads as the top of its range,
  // as the level box shows it)
  const mixedLevels = new Set(ranged.map((p) => p.ioLevel ?? rangeOf(gd.power(p.boost))![1])).size > 1;
  // only common IOs chosen: the box's arrows step by 5, the levels they are made at (madeLevel)
  const levelStep = ranged.length && ranged.every((p) => !gd.boostSetOf.has(p.boost)) ? 5 : 1;
  // gives every chosen piece that has a level range this level (0-based), clamped to its range
  const setLevel = (enhLevel: number) =>
    setChosenEnhs(
      chosenEnhs.map((enh) => {
        const r = rangeOf(gd.power(enh.boost));
        return r ? { ...enh, ioLevel: madeLevel(gd, gd.power(enh.boost), clamp(enhLevel, r[0], r[1])) } : enh;
      }),
    );
  const relChosen = chosenEnhs.find((p) => !gd.power(p.boost).bie);
  const boosted = chosenEnhs.find((p) => gd.power(p.boost).bb);
  const withAlt = chosenEnhs.filter((p) => altOf(gd.power(p.boost)) !== undefined);
  const attuned = withAlt.some((p) => gd.power(p.boost).bup);
  // swaps the chosen pieces that have an attuned or crafted twin to the other form
  const toggleAttuned = () =>
    setChosenEnhs(
      chosenEnhs.map((enh) => {
        const alt = altOf(gd.power(enh.boost));
        return alt !== undefined && !!gd.power(enh.boost).bup === attuned ? make(gd.power(alt), enh) : enh;
      }),
    );
  // flips the level switch; turning it on raises the chosen pieces to the build's highest usable level
  const toggleCap = () => {
    setAtCap(!atCap);
    // the slot's own piece, only looked at, keeps its level (Place would otherwise change it)
    if (!atCap)
      setChosenEnhs(
        chosenEnhs.map((p) => (current && p.boost === current.boost && p.ioLevel === current.ioLevel ? p : capped(p))),
      );
    setLevelDraft(null);
  };

  const values = selectedBoost && selected && !multi ? enhLines(gd, at, entry.power, selected, 49) : [];
  // several pieces: what they add together, after ED
  const total = multi ? strengthLines(gd, entry.power, powerStrength(gd, at, entry.power, chosenEnhs, 49).post) : [];
  /** Clamp a typed level into the pieces' range (an empty or unreadable entry keeps the current levels). */
  const commitLevel = () => {
    if (levelDraft === null || !levelRange) return;
    const enhLevel = Math.round(Number(levelDraft)) - 1;
    if (levelDraft.trim() !== '' && Number.isFinite(enhLevel)) setLevel(clamp(enhLevel, levelRange[0], levelRange[1]));
    setLevelDraft(null);
  };
  useEscape(onClose);
  const mouse = usePointer();
  // no set tooltip left behind when the picker closes, or when its row goes without the pointer
  // leaving it (a tab changed or a group closed from the keyboard)
  useEffect(() => () => useHover.setState({ boostSetTooltip: null, press: null }), []);
  useEffect(() => {
    if (useHover.getState().boostSetTooltip) useHover.setState({ boostSetTooltip: null });
  }, [tab, closed]);
  /**
   * @return A set's bonuses as they stand for this power with the chosen pieces placed where Place
   *   puts them: earned already, newly earned, or not earned (as the totals count them).
   */
  const bonusesOf = (boostSet: BoostSet): BoostSetBonusLine[] => {
    const after = entry.slots.map((x) => ({ ...x }));
    for (const p of placing())
      if (after[p.slot]) after[p.slot] = { level: after[p.slot]!.level, ...(p.enh ? { enh: p.enh } : {}) };
    return boostSetBonusLines(gd, entries, entry.key, boostSet, after, bonusLevel);
  };
  /** Show a set's bonuses beside the pointer (null: the pointer left its name). */
  const hoverSet = (boostSet: BoostSet | null) => {
    // a tap on a touch screen counts as a hover and never leaves: no box for it
    if (phone || (boostSet && touchPress())) return;
    useHover.setState({
      boostSetTooltip: boostSet
        ? { boostSet, lines: bonusesOf(boostSet), x: mouse.current.x, y: mouse.current.y }
        : null,
    });
  };

  /** @return A piece's name in the details: its set's name dropped when the set is the one shown. */
  const shortOf = (boost: Power) => {
    const ref = gd.boostSetOf.get(boost.id);
    return (ref && boostName(boost, ref.boostSet.dn)) || boost.dn;
  };
  // several pieces from one set are titled by the set ("Unbreakable Guard:")
  const pickSets = new Set(chosenEnhs.map((p) => gd.boostSetOf.get(p.boost)?.boostSet.id));
  // how many chosen pieces each set holds: the set list shows them, so a piece chosen in a set no
  // longer shown isn't forgotten
  const chosenIn = new Map<number, number>();
  for (const enh of chosenEnhs) {
    const id = gd.boostSetOf.get(enh.boost)?.boostSet.id;
    if (id !== undefined) chosenIn.set(id, (chosenIn.get(id) ?? 0) + 1);
  }
  const oneSet = multi && pickSets.size === 1 ? gd.boostSetOf.get(chosenEnhs[0]!.boost)?.boostSet : undefined;

  /**
   * Enhancements as a list, one row each: the icon and the name. A set's pieces drop the set name
   * the left-hand list already shows ("To Hit Buff/Recharge").
   *
   * @param setName The chosen set's name (Sets tab), stripped from the front of each piece's name.
   */
  const boostList = (list: Power[], setName?: string) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {list.map((boost) => {
        const own = setName === undefined ? boost.dn : boostName(boost, setName);
        // a set row stands for its piece: it stays lit when the attuned version is the one chosen
        const on = chosenEnhs.some((p) => rowOf(p.boost) === rowOf(boost.id));
        return (
          <div
            key={boost.id}
            data-testid={`boost:${boost.id}`}
            onClick={(ev) => choose(boost, several || ev.ctrlKey || ev.metaKey)}
            // phones: a long press starts Select several with this piece in (one already chosen stays);
            // with a single slot to fill there is nothing to add to, so it just chooses the piece
            {...(phone
              ? longPress(() => {
                  if (targets.length < 2) return choose(boost, /*add=*/ false);
                  setSeveral(true);
                  if (!on) choose(boost, /*add=*/ true);
                })
              : {})}
            {...pressKeys(() => choose(boost, several), undefined, own || boost.dn)}
            onKeyDown={(ev) => {
              // Enter or Space picks it; with Ctrl (or Cmd) it adds it, as Ctrl+Click does
              if (ev.target !== ev.currentTarget || (ev.key !== 'Enter' && ev.key !== ' ')) return;
              ev.preventDefault();
              choose(boost, several || ev.ctrlKey || ev.metaKey);
            }}
            title={gameText(boost.sh)}
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              cursor: 'pointer',
              userSelect: 'none',
              padding: phone ? '6px 8px' : '4px 10px',
              borderRadius: 10,
              border: `2px solid ${on ? CHOSEN : 'transparent'}`,
              background: on ? 'rgba(0,217,25,0.15)' : 'transparent',
            }}
          >
            {/* its own box: BoostIcon centers itself with auto margins, which a flex row would stretch */}
            <div style={{ flexShrink: 0 }}>
              <BoostIcon gd={gd} boost={boost} size={52} />
            </div>
            <div className="body-text" style={{ fontSize: phone ? 19 : 16, color: PLAIN_TEXT, lineHeight: 1.2 }}>
              {own || boost.dn}
            </div>
            {fulls
              .filter((f) => f.boost === boost.id)
              .map((f) => (
                <FadingText
                  key={f.id}
                  x={phone ? 150 : 220}
                  y={phone ? 52 : 48}
                  base={FULL_SCALE}
                  color="#ff0000"
                  text="FULL!"
                />
              ))}
          </div>
        );
      })}
    </div>
  );

  /**
   * A Sets or Special group's heading: the Totals panel's +/- and the title; a click opens or closes it.
   *
   * @param chosen How many chosen pieces its sets hold, shown while it is closed.
   */
  const groupHeading = (key: string, title: string, chosen = 0) => {
    const groupOpen = !closed.has(key);
    return (
      <div
        data-testid={`group:${key}`}
        onClick={() => toggleGroup(key)}
        {...pressKeys(() => toggleGroup(key), undefined, title)}
        title={groupOpen ? 'Click to collapse' : 'Click to expand'}
        style={{ cursor: 'pointer', display: 'flex', alignItems: 'baseline', marginTop: 8, userSelect: 'none' }}
      >
        <HeadingMark sectionOpen={groupOpen} size={18} />
        <TitleText style={{ fontSize: 18 }}>{title}</TitleText>
        {!groupOpen && chosen ? <span style={{ color: CHOSEN, fontSize: 14, marginLeft: 8 }}>({chosen})</span> : null}
      </div>
    );
  };

  // Desktop: list beside details. Phone: the whole screen, the tabs in one scrolling row, the list above the details.
  const tabList = TABS.filter((t) => byTab.has(t));
  /**
   * The phone layout's boxes (frame, title, tabs, list, details, buttons), in stage px.
   *
   * @return The boxes as number lists (frame, det and list are [x, y, w, h]; title is [x, y]; tab is
   *   [x, y, step, w]; detIn is [x, y, w]), plus the buttons' row y and button width.
   */
  const phoneG = () => {
    const W = stage.w;
    const bottom = stage.h - 36; // clear of the not-affiliated line
    const tabsY = 116; // under the title row and its two switches (the level switch, Select several)
    const listY = tabsY + PHONE_TAB_ROW / 2 + 8;
    const buttonY = bottom - 14 - 56;
    const room = buttonY - 8 - listY;
    const listH = Math.round(room * 0.55);
    const detY = listY + listH + 8;
    const detH = buttonY - 10 - detY;
    return {
      frame: [6, 6, W - 12, bottom - 6],
      title: [18, 18],
      tab: [0, tabsY, 0, 0],
      list: [16, listY, W - 32, listH],
      det: [10, detY, W - 20, detH],
      detIn: [22, detY + 10, W - 44],
      buttonY,
      buttonW: Math.min(140, (W - 60) / 4),
    };
  };
  const G = phone
    ? phoneG()
    : {
        frame: [200, 90, 1600, 940],
        title: [240, 110],
        tab: [265, 190, 300, 240],
        list: [230, 230, 1100, 690],
        det: [1350, 230, 420, 690],
        detIn: [1370, 245, 380],
        buttonY: 940,
        buttonW: 116,
      };
  const [frameX, frameY, frameW, frameH] = G.frame as [number, number, number, number];
  const [tabX, tabY, tabStep, tabW] = G.tab as [number, number, number, number];
  const [listX, listY, listW, listH] = G.list as [number, number, number, number];
  const [detailX, detailY, detailW, detailH] = G.det as [number, number, number, number];
  // the desktop's four buttons (a touch's Move Slot) narrow a little and reach just past the details frame
  const fourOnDesktop = moveButton && !phone;
  const buttonW = fourOnDesktop ? 104 : G.buttonW;
  const rowGap = fourOnDesktop ? 10 : 14;
  const rowW = fourOnDesktop ? 4 * buttonW + 3 * rowGap : detailW;
  const [innerX, innerY, innerW] = G.detIn as [number, number, number];
  // the top right: the level switch (and on phones Select several), the title left of it
  const SWITCH_W = phone ? 250 : 440;
  const titleText = `${entry.power.dn} -- slot ${slot + 1}`;
  const titleW = frameW - (phone ? 24 : 60) - SWITCH_W;
  const titleSize = phone ? Math.min(24, fitScale(FONTS.title_12, titleText, titleW) * FONTS.title_12.size) : 34;
  const capSw = phone ? 34 : 24; // the top switches: the overview's (48 / 30), scaled down
  const setsH = Math.round(listH * 0.45); // phones: the most the set names' box takes of the list

  return (
    <div className="overlay" {...closeOnOutsideClick(onClose)}>
      <div onClick={(e) => e.stopPropagation()}>
        <MenuFrame x={frameX} y={frameY} w={frameW} h={frameH} r25 skin={skin} style={{ background: skin.panel }} />
        <SetTitle x={G.title[0]!} y={G.title[1]!} size={titleSize} width={titleW} text={titleText} skin={skin} />
        <div
          className="abs body-text"
          style={{
            left: frameX + frameW - SWITCH_W - (phone ? 12 : 30),
            top: frameY + (phone ? 10 : 26),
            width: SWITCH_W,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: phone ? 6 : 0,
            fontSize: phone ? 15 : 18,
            color: PLAIN_TEXT,
          }}
        >
          <label
            title={AT_CAP_HELP}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              minHeight: phone ? 32 : undefined,
            }}
          >
            <CapLabel /> {/* the overview's totals switch, a little smaller */}
            <SwitchBox skin={skin} on={atCap} size={capSw} onChange={toggleCap} testId="picker:atcap" />
          </label>
          {phone ? (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', minHeight: 32 }}>
              {'Select several '}
              <SwitchBox
                skin={skin}
                on={several}
                size={capSw}
                onChange={() => setSeveral(!several)}
                testId="picker:several"
              />
            </label>
          ) : null}
        </div>
        {phone ? (
          <PhoneTabStrip
            skin={skin}
            labels={tabList}
            active={tabList.indexOf(tab)}
            onChange={(i) => setTab(tabList[i]!)}
            y={tabY}
            x={16}
            width={frameW - 20}
            clickSounds={['powerselect2']}
          />
        ) : (
          tabList.map((t, i) => (
            <CheckBar
              key={t}
              testId={`tab:${t}`}
              skin={skin}
              x={tabX + i * tabStep}
              y={tabY}
              w={tabW}
              scale={1}
              text={t}
              state={t === tab ? 'selected' : 'standard'}
              down={t === tab}
              onClick={() => setTab(t)}
            />
          ))
        )}
        <div
          className={tab === 'Sets' ? 'abs' : 'abs scroll-y'}
          style={{ left: listX, top: listY, width: listW, height: listH }}
        >
          {tab === 'Sets' ? (
            // the set names and the chosen set's pieces scroll separately
            <div style={{ display: 'flex', gap: 16, flexDirection: phone ? 'column' : 'row', height: '100%' }}>
              {/* phones: the set names in a rounded box of their own (as tall as its list, up to
                  setsH), apart from the tabs above and the pieces below */}
              <div
                className="scroll-y"
                data-testid="picker:sets"
                style={
                  phone
                    ? {
                        maxHeight: setsH,
                        boxSizing: 'border-box',
                        padding: '2px 6px 6px',
                        flexShrink: 0,
                        background: 'rgba(0,0,0,0.533)',
                        border: `2px solid ${skin.menuBorder}`,
                        borderRadius: 14,
                      }
                    : { width: 430, height: '100%' }
                }
              >
                {setGroups.map(([group, list]) => (
                  <div key={group}>
                    {groupHeading(
                      `Sets:${group}`,
                      group,
                      list.reduce((t, s) => t + (chosenIn.get(s.id) ?? 0), 0),
                    )}
                    {closed.has(`Sets:${group}`)
                      ? null
                      : list.map((boostSet) => {
                          const chosen = chosenIn.get(boostSet.id) ?? 0;
                          return (
                            <div
                              key={boostSet.id}
                              data-testid={`pickerset:${boostSet.id}`}
                              onClick={() => setSetId(boostSet.id)}
                              // its bonuses: beside the pointer, or (phones) in a box a long press opens
                              onMouseEnter={() => hoverSet(boostSet)}
                              onMouseLeave={() => hoverSet(null)}
                              {...(phone
                                ? longPress((pt) =>
                                    useHover.setState({
                                      press: { kind: 'set', boostSet, lines: bonusesOf(boostSet), ...pt },
                                    }),
                                  )
                                : {})}
                              {...pressKeys(() => setSetId(boostSet.id), undefined, boostSet.dn)}
                              className="body-text"
                              // a set holding chosen pieces is lit (the shown set more brightly) and counts them
                              style={{
                                cursor: 'pointer',
                                padding: phone ? '12px 8px' : '3px 8px',
                                borderRadius: 8,
                                color: boostSet.id === setId || chosen ? '#88ffaa' : PLAIN_TEXT,
                                background:
                                  boostSet.id === setId
                                    ? 'rgba(0,217,25,0.18)'
                                    : chosen
                                      ? 'rgba(0,217,25,0.07)'
                                      : 'transparent',
                                fontSize: phone ? 19 : 16,
                              }}
                            >
                              {boostSet.dn}{' '}
                              <span style={{ color: MUTED_TEXT, fontSize: 13 }}>
                                ({boostSet.minL}-{boostSet.maxL})
                              </span>
                              {chosen ? (
                                <span
                                  data-testid={`pickerset-chosen:${boostSet.id}`}
                                  style={{ color: CHOSEN, fontSize: 13, marginLeft: 6 }}
                                >
                                  {chosen} chosen
                                </span>
                              ) : null}
                            </div>
                          );
                        })}
                  </div>
                ))}
              </div>
              <div className="scroll-y" style={{ flex: 1, minHeight: 0, height: phone ? undefined : '100%' }}>
                {chosenSet ? (
                  boostList(
                    chosenSet.slots
                      .map((v) => gd.power(v[0]!))
                      .filter((b) => canSlot(gd, entry.power, b, originIndex) && allowed(b)),
                    chosenSet.dn,
                  )
                ) : (
                  <div className="description-text">Choose a set.</div>
                )}
              </div>
            </div>
          ) : tab === 'Special' ? (
            specialGroups.map((g) => (
              <div key={g.kind}>
                {groupHeading(`Special:${g.title}`, g.title)}
                {closed.has(`Special:${g.title}`) ? null : boostList(g.list)}
              </div>
            ))
          ) : (
            boostList(byTab.get(tab) ?? [])
          )}
        </div>
        {/* selection details and controls */}
        <MenuFrame x={detailX} y={detailY} w={detailW} h={detailH} skin={skin} />
        <div
          className="abs body-text scroll-y"
          style={{
            left: innerX,
            top: innerY,
            width: innerW,
            height: detailH - (phone ? 20 : 30),
            fontSize: phone ? 19 : 16,
            color: PLAIN_TEXT,
          }}
        >
          {selectedBoost && selected ? (
            <>
              {/* phones: no icon or name here (the chosen rows are lit in the list above) */}
              {phone ? null : (
                <>
                  <BoostIcon gd={gd} boost={selectedBoost} size={80} />
                  <TitleText style={{ fontSize: 20, whiteSpace: 'normal' }}>
                    {multi ? (oneSet ? `${oneSet.dn}:` : 'Multiple Selections') : selectedBoost.dn}
                  </TitleText>
                  {oneSet ? <div style={{ color: '#ffd200', fontSize: 14 }}>(Multiple Selections)</div> : null}
                </>
              )}
              {/* the choices for the enhancement(s) on one row: level (or relative level), attuned, boosters */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  columnGap: 18,
                  rowGap: 6,
                  margin: '8px 0',
                }}
              >
                {levelRange ? (
                  <label
                    style={atCap ? { opacity: 0.55 } : undefined}
                    title={atCap ? 'Max Slot/Build Level is on' : undefined}
                    // greyed by Max Slot/Build Level: pointing at it makes that switch's label glow twice
                    onMouseEnter={
                      atCap ? () => useCapGlow.setState((g) => ({ hoverCount: g.hoverCount + 1 })) : undefined
                    }
                  >
                    Level{' '}
                    <input
                      type="number"
                      data-testid="picker:level"
                      min={levelRange[0] + 1}
                      max={levelRange[1] + 1}
                      step={levelStep}
                      disabled={atCap}
                      // pieces at different levels (each at its own cap, or chosen apart) show none
                      // of them; a level typed in sets them all
                      value={levelDraft ?? (mixedLevels ? '' : String((ranged[0]?.ioLevel ?? levelRange[1]) + 1))}
                      placeholder={mixedLevels ? 'Mixed' : undefined}
                      onChange={(e) => {
                        // keep what is typed ("2" on the way to "25"); apply at once only when in range
                        const typed = e.target.value;
                        const enhLevel = Number(typed) - 1;
                        if (
                          typed !== '' &&
                          Number.isInteger(enhLevel) &&
                          enhLevel >= levelRange[0] &&
                          enhLevel <= levelRange[1]
                        ) {
                          setLevel(enhLevel);
                          setLevelDraft(null);
                        } else setLevelDraft(typed);
                      }}
                      onBlur={commitLevel}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitLevel();
                      }}
                      style={{
                        width: phone ? 90 : 70,
                        height: phone ? 44 : undefined,
                        background: atCap ? '#222' : '#000',
                        color: '#fff',
                        border: `1px solid ${skin.menuBorder}`,
                      }}
                    />
                  </label>
                ) : null}
                {!levelRange && chosenEnhs.every((p) => gd.power(p.boost).bup) ? (
                  <span style={{ color: MUTED_TEXT }}>Scales with your level</span>
                ) : null}
                {relChosen ? (
                  <label>
                    Relative level{' '}
                    <select
                      data-testid="picker:rel"
                      value={relChosen.rel ?? 0}
                      onChange={(e) =>
                        setChosenEnhs(
                          chosenEnhs.map((p) => (gd.power(p.boost).bie ? p : { ...p, rel: Number(e.target.value) })),
                        )
                      }
                      style={{ height: phone ? 44 : undefined, background: '#000', color: '#fff' }}
                    >
                      {/* -3..+3 to choose from, plus an imported outleveled piece's own level */}
                      {[...new Set([3, 2, 1, 0, -1, -2, -3, relChosen.rel ?? 0])].map((r) => (
                        <option key={r} value={r}>
                          {r > 0 ? `+${r}` : r < -3 ? `${r} (outleveled)` : r}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {withAlt.length ? (
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: phone ? 8 : 6,
                      minHeight: phone ? 44 : undefined,
                      cursor: 'pointer',
                    }}
                  >
                    <SwitchBox
                      skin={skin}
                      on={attuned}
                      size={phone ? 30 : 20}
                      onChange={toggleAttuned}
                      testId="picker:attuned"
                    />
                    {' Attuned'}
                  </label>
                ) : null}
                {boosted ? (
                  <label>
                    Boosters{' '}
                    <select
                      data-testid="picker:boosters"
                      value={boosted.boosters ?? 0}
                      onChange={(e) =>
                        setChosenEnhs(
                          chosenEnhs.map((p) =>
                            gd.power(p.boost).bb ? { ...p, boosters: Number(e.target.value) } : p,
                          ),
                        )
                      }
                      style={{ height: phone ? 44 : undefined, background: '#000', color: '#fff' }}
                    >
                      {[0, 1, 2, 3, 4, 5].map((r) => (
                        <option key={r} value={r}>
                          +{r}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
              {multi ? (
                <>
                  {/* the pieces together (after ED), then a gap, then each piece's own values, compact */}
                  <div
                    style={{ ...MULTI_HEADING, marginTop: phone ? 16 : 12 }}
                  >{`Total after ED (${chosenEnhs.map((p) => shortOf(gd.power(p.boost))).join(', ')})`}</div>
                  {total.map((v) => (
                    <TotalsRow key={v.label} label={v.label} value={percentText(v.value)} tone={v.value} noMark />
                  ))}
                  <div style={{ height: phone ? 26 : 22 }} />
                  {chosenEnhs.map((enh) => {
                    const boost = gd.power(enh.boost);
                    return (
                      <div
                        key={enh.boost}
                        data-testid={`picker:enh:${enh.boost}`}
                        style={{ fontSize: phone ? 16 : 14, lineHeight: 1.15, marginBottom: 6 }}
                      >
                        <div style={MULTI_HEADING}>{shortOf(boost)}</div>
                        {enhLines(gd, at, entry.power, enh, 49).map((v) => (
                          <TotalsRow key={v.label} label={v.label} value={percentText(v.value)} tone={v.value} noMark />
                        ))}
                      </div>
                    );
                  })}
                </>
              ) : (
                <>
                  {/* the game's tooltip: the short help in blue, then the long help with this piece's values
                      filled in (as the build screen's enhancement tooltip shows it) */}
                  <div style={{ margin: '6px 0', color: '#7fd3ff' }}>{gameText(selectedBoost.sh)}</div>
                  <div style={{ margin: '6px 0 10px', color: '#ffffff', lineHeight: 1.3 }}>
                    {smf(boostHelpText(gd, at, selected, 49))}
                  </div>
                  {values.length ? (
                    <>
                      {/* about two lines of space after the description, so the panel reads less busy */}
                      <TitleText style={{ fontSize: 16, marginTop: phone ? 44 : 32 }}>
                        Adds to this power (before ED)
                      </TitleText>
                      {/* laid out like the build overview's totals: label left, value right (green: it helps);
                          nothing here expands, so no +/- column */}
                      {values.map((v) => (
                        <TotalsRow key={v.label} label={v.label} value={percentText(v.value)} tone={v.value} noMark />
                      ))}
                    </>
                  ) : null}
                </>
              )}
            </>
          ) : (
            <div className="description-text">Choose an enhancement.</div>
          )}
        </div>
        {/* desktop: how to pick several (phones have Select several), small and grey like the not-affiliated line */}
        {phone ? null : (
          <div
            className="abs notice"
            style={{ left: frameX, top: frameY + frameH - 30, width: frameW, textAlign: 'center', opacity: 0.6 }}
          >
            Use CTRL + Left-Click to select multiple enhancements
          </div>
        )}
        {placeError ? (
          <div
            className="abs body-text"
            data-testid="picker:error"
            style={{
              left: detailX,
              top: G.buttonY - (phone ? 44 : 40),
              width: detailW,
              textAlign: 'center',
              fontSize: phone ? 16 : 15,
              color: ISSUE,
            }}
          >
            {placeError}
          </div>
        ) : null}
        {/* equal-width buttons with equal gaps, centered under the details frame (Move Slot only for a
            finger: a mouse or pen drags the slot on the overview instead) */}
        <div
          className="abs"
          style={{
            left: detailX + (detailW - rowW) / 2,
            top: G.buttonY,
            width: rowW,
            display: 'flex',
            justifyContent: 'center',
            gap: rowGap,
          }}
        >
          {(
            [
              ['Remove', () => onPlace([{ slot, enh: undefined }]), !current],
              ...(moveButton ? ([['Move Slot', () => onMoveSlot?.(), !onMoveSlot]] as const) : []),
              ['Cancel', onClose, false],
              ['Place', place, !chosenEnhs.length],
            ] as const
          ).map(([label, act, off]) => (
            <button
              key={label}
              data-testid={`picker:${label.toLowerCase().replace(' ', '-')}`}
              className="info-button"
              style={{ position: 'static', width: buttonW, padding: 0 }}
              onClick={act}
              disabled={off}
            >
              {label}
            </button>
          ))}
        </div>
        {phone ? <PhoneBoostSetTooltipLayer gd={gd} skin={skin} /> : <BoostSetTooltipLayer gd={gd} skin={skin} />}
      </div>
    </div>
  );
}

/** The props of BoostIcon. */
interface BoostIconProps {
  gd: GameData; // the game data, to pick the type disc
  boost: Power; // the enhancement to draw
  size: number; // its width and height in px
  // fetch its pictures only when it nears the part of a list in view (a long list of icons, most
  // of them scrolled out of sight)
  lazy?: boolean;
}

/**
 * Enhancement icon as drawEnhancementOriginLevelEx layers it: the left / right origin or
 * invention frame halves, the type disc (pog, 48/64) and the 46/64 icon on top.
 */
export function BoostIcon({ gd, boost, size, lazy }: BoostIconProps) {
  const inner = (size * 46) / 64;
  const pogSize = (size * 48) / 64;
  const pog = boostPog(gd, boost);
  const loading = lazy ? 'lazy' : undefined;
  return (
    <div style={{ position: 'relative', width: size, height: size, margin: '0 auto' }}>
      {boost.bf?.[0] ? (
        <img
          src={icon('enh', boost.bf[0])}
          loading={loading}
          width={size / 2}
          height={size}
          alt=""
          style={{ position: 'absolute', left: 0, top: 0 }}
        />
      ) : null}
      {boost.bf?.[1] ? (
        <img
          src={icon('enh', boost.bf[1])}
          loading={loading}
          width={size / 2}
          height={size}
          alt=""
          style={{ position: 'absolute', left: size / 2, top: 0 }}
        />
      ) : null}
      {pog ? (
        <img
          src={icon('enh', pog)}
          loading={loading}
          width={pogSize}
          height={pogSize}
          alt=""
          style={{ position: 'absolute', left: (size - pogSize) / 2, top: (size - pogSize) / 2 }}
        />
      ) : null}
      <img
        src={icon('enh', boost.icon)}
        loading={loading}
        width={inner}
        height={inner}
        alt=""
        style={{ position: 'absolute', left: (size - inner) / 2, top: (size - inner) / 2 }}
      />
    </div>
  );
}
