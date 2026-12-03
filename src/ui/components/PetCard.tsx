import { Fragment, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { create } from 'zustand';
import type { GameData } from '../../data/gamedata.ts';
import type { Archetype, Power } from '../../data/types.ts';
import type { Build } from '../../engine/build.ts';
import { makesPets, petEntries, type PetCard, type PetEntry, type PetSource } from '../../engine/petcards.ts';
import { buffsPets, petPowerOn } from '../../engine/pettotals.ts';
import { INFO_LABEL_COLOR, powerInfo, prettyDuration, type InfoEffect } from '../../engine/powerinfo.ts';
import type { BuildRules } from '../../engine/rules.ts';
import { useTooltipLevel } from '../../state/store.ts';
import { useEscape } from '../escape.ts';
import { placePopOut, toStage, type StageRect } from '../floating.ts';
import { Backdrop } from './Backdrop.tsx';
import { useHover } from '../hover.ts';
import { longPress, pressKeys } from '../press.ts';
import type { Skin } from '../skin/skin.ts';
import { smf } from '../smf.tsx';
import { OnSwitch } from './CheckBar.tsx';
import { MenuFrame } from './Chrome.tsx';
import { GameScroll } from './GameScroll.tsx';
import { TitleText } from './GameText.tsx';
import { InfoBlocks, Segs, useInfoFiles } from './PowerInfoView.tsx';
import { Floating, TOOLTIP, TOOLTIP_PX } from './PowerTooltip.tsx';
import { useStage } from './Stage.tsx';
import { TotalsPanel, type SectionMemory } from './TotalsPanel.tsx';
import { useCombat } from '../../state/combat.ts';
import { BACKDROP_DIM, NOTE_TEXT, TOOLTIP_DIVIDER } from '../skin/palette.ts';

const NONE: readonly PetEntry[] = [];
// a subscribe function that never fires, for a store read that has nothing to watch
const noSubscribe = () => () => undefined;
const W = 760; // a pet power's tooltip width (the Advanced tooltip's)
const MARK_W = 20; // the totals rows' +/- column (TotalsPanel), so a pet's name lines up with theirs
const SWITCH = 18; // a pet power's switch, the size of the text beside it
// the pet pane's sections, remembered apart from the build's totals: Base starts open, the rest
// (Powers included) closed
const PANEL_SECTIONS: SectionMemory = { key: 'hcp.petpane.sections', fallback: { base: true } };

/**
 * The Pets and Minions rows of a build at a level (petEntries; each card is worked out when first
 * shown), once the version's real pets file is there. The file is asked for only when one of the
 * build's powers may make a real pet (makesPets, decided once the pets file's fetch has ended), and
 * the rows show when it arrives.
 *
 * @param gd Game data.
 * @param rules Rules view of the build (none: no rows).
 * @param build The build.
 * @param level 0-based level (the totals' level).
 * @return The rows (none while the file is missing or the build makes no pet), in the totals'
 *   combat state (the Out of Combat switch).
 */
export function usePetCards(
  gd: GameData | null | undefined,
  rules: BuildRules | null,
  build: Build | null | undefined,
  level: number,
): readonly PetEntry[] {
  const file = useSyncExternalStore(gd?.subscribeHenchmen ?? noSubscribe, () => gd?.henchmen ?? null);
  const petsReady = useSyncExternalStore(gd?.subscribePets ?? noSubscribe, () => !!gd?.petsSettled);
  const outOfCombat = useCombat((s) => s.outOfCombat);
  const wants = useMemo(() => petsReady && !!gd && !!rules && makesPets(gd, rules.entries()), [gd, rules, petsReady]);
  // asked again as the build changes: a fetch the network failed is retried then (a no-op otherwise)
  useEffect(() => {
    if (gd && wants) gd.requestHenchmen();
  }, [gd, wants, rules]);
  // a build that makes no pet has no rows, even with the file there from an earlier build
  return useMemo(
    () => (file && wants && gd && rules && build ? petEntries(gd, rules, build, level, outOfCombat) : NONE),
    [file, wants, gd, rules, build, level, outOfCombat],
  );
}

/** Which pet's pane is open: its row's key (PetEntry.key), or null, and where its row is (stage px). */
export const usePetPanel = create<{ key: string | null; anchor?: StageRect }>(() => ({ key: null }));

/** Close the pet pane. */
const closePanel = () => usePetPanel.setState({ key: null });

// how many PetPanelLayers are drawn: the pane closes once none is
let panelHosts = 0;

// the pet pane on the desktop stage: the enhancement picker's height (its frame), at a width that
// fits a power's longest effect lines on one line; it pops out of its row (placePopOut). No client
// screen has such a pane.
const PANEL_W = 672;
const PANEL_H = 940;
const PANEL_TOP = 90; // the picker's top: the highest the pane goes (above it, the title and the level strip)

/** @return How many a row's pets are: the sure ones, and how many more may come ("x6 (+7)", "up to 2"). */
export function petCount(sources: readonly PetSource[]): string {
  const sure = sources.reduce((t, s) => t + s.count, 0);
  const extra = sources.reduce((t, s) => t + s.extra, 0);
  if (!sure) return `up to ${extra}`;
  return `x${sure}${extra ? ` (+${extra})` : ''}`;
}

/** @return A source's line: the power, whom it is used on, how many, over and for how long ("Battle Drones: x3"). */
function sourceText(s: PetSource): string {
  const countText = s.count ? `x${s.count}${s.extra ? ` (up to ${s.extra} more)` : ''}` : `up to ${s.extra}`;
  return `${s.from}${s.on ? ` on a ${s.on}` : ''}: ${countText}${s.over ? ` over ${prettyDuration(s.over)}` : ''}${s.duration ? `, for ${prettyDuration(s.duration)}` : ''}`;
}

/** The props of PetRow. */
interface PetRowProps {
  petEntry: PetEntry; // the pet's row (its card is worked out when its pane opens)
}

/**
 * A pet's row in the totals' Pets and Minions section: its name and how many the build makes. Its
 * name glows under the pointer; a click (a tap on a phone) opens its pane (PetPanelLayer), which on
 * the desktop pops out of the row.
 */
export function PetRow({ petEntry }: PetRowProps) {
  const stage = useStage();
  const row = useRef<HTMLDivElement>(null);
  // the pane pops out of the row: where the row is goes with it (a click on the open pet's row lands
  // on the pane's backdrop, which closes it)
  const openPanel = () =>
    usePetPanel.setState({ key: petEntry.key, anchor: toStage(row.current?.getBoundingClientRect(), stage) });
  return (
    <div
      ref={row}
      className="pet-row"
      data-testid={`pet:${petEntry.key}`}
      onClick={openPanel}
      {...pressKeys(openPanel, undefined, `${petEntry.name} ${petCount(petEntry.sources)}`)}
      style={{ display: 'flex', justifyContent: 'space-between', padding: '1px 0', cursor: 'pointer' }}
    >
      <span className="pet-name" style={{ paddingLeft: MARK_W }}>
        {petEntry.name}
      </span>
      <span>{petCount(petEntry.sources)}</span>
    </div>
  );
}

/** The props of PetPanelLayer. */
interface PetPanelLayerProps {
  gd: GameData; // the game data
  skin: Skin; // the skin its pane is drawn with
  entries: readonly PetEntry[]; // the build's Pets and Minions rows (usePetCards)
  build: Build | null | undefined; // the build (its archetype and pet switches)
  onSwitch?: (power: Power, on: boolean) => void; // called with the power and its new state when its switch is clicked (none: the switches do nothing)
}

/**
 * The pet pane of the pet whose row was clicked (usePetPanel): its stats read like the build's
 * totals, only the stats that aren't zero, under a Powers section with its attacks and other powers.
 * It closes on Escape, a click (a tap) outside it, its pet's row included (the click does nothing
 * else), or when the build no longer makes the pet; it goes with the screen. It holds the keyboard
 * focus while open.
 */
export function PetPanelLayer({ gd, skin, entries, build, onSwitch }: PetPanelLayerProps) {
  const key = usePetPanel((s) => s.key);
  const petEntry = key ? entries.find((e) => e.key === key) : undefined;
  // the pane goes with the screen that drew it, and with a pet the build no longer makes; a layout
  // flip (phone and desktop) swaps one layer for another in one commit, which keeps it open
  useEffect(() => {
    panelHosts++;
    return () => {
      panelHosts--;
      setTimeout(() => panelHosts || closePanel(), 0);
    };
  }, []);
  useEffect(() => {
    if (key && !petEntry) closePanel();
  }, [key, petEntry]);
  if (!petEntry || !build) return null;
  return <PetPanel gd={gd} skin={skin} petEntry={petEntry} build={build} onSwitch={onSwitch} />;
}

/** The props of PetPanel. */
interface PetPanelProps {
  gd: GameData; // the game data
  skin: Skin; // the UI skin
  petEntry: PetEntry; // the pet to show
  build: Build; // the build the pet belongs to
  onSwitch?: (power: Power, on: boolean) => void; // called when a power's switch is clicked (only the overview passes it)
}

/**
 * The pet panel: one pet's card (its totals, and its making powers with their switches) in a pop-out
 * beside the clicked row, or filling the phone's stage.
 *
 * It closes with Escape or a click outside, takes the focus while open and gives it back on close.
 */
function PetPanel({ gd, skin, petEntry, build, onSwitch }: PetPanelProps) {
  const stage = useStage();
  useEscape(closePanel);
  // the hovered power's card goes with the pane
  useEffect(() => () => useHover.setState({ petPower: null }), []);
  const card = petEntry.card();
  const at = gd.archetype(build.at);
  const phone = stage.phone;
  // a phone keeps a strip above and below the pane, where a tap closes it
  const row = usePetPanel((s) => s.anchor);
  const rect = phone
    ? { x: 8, y: 64, w: stage.w - 16, h: stage.h - 150 }
    : placePopOut(row, stage, PANEL_W, PANEL_H, PANEL_TOP);
  const titleSize = phone ? 30 : 34; // title size
  const sub = 16 + 20 * card.sources.length; // a line per making power
  const top = 18 + titleSize + 8 + sub;
  const zoom = phone ? 1.05 : 1.15;
  const inner = { left: 24, top, width: rect.w - 56, height: rect.h - top - 20 };
  // focus moves into the pane while it is open (Tab stays inside it) and back where it was after
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus({ preventScroll: true });
    return () => before?.focus({ preventScroll: true });
  }, []);
  /**
   * A click outside only closes the pane: it does nothing to what lies under it (the owner's
   * choice), its own pet's row included. A double-click's second click is ignored, so a
   * double-click on a row opens the pane and leaves it open.
   */
  const away = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.detail <= 1) closePanel();
  };
  return (
    <>
      {/* a click outside closes it, and does nothing else; under the tooltips (65) and the phone's
          long-press card (66) */}
      <Backdrop zIndex={61} dim={BACKDROP_DIM} onClick={away} />
      <div
        ref={dialog}
        className="abs"
        role="dialog"
        aria-modal="true"
        aria-label={card.name}
        tabIndex={-1}
        onKeyDown={(e) => keepFocusIn(e, dialog.current)}
        data-testid="pet-panel"
        style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: 62, outline: 'none' }}
      >
        <MenuFrame x={0} y={0} w={rect.w} h={rect.h} skin={skin} style={{ background: skin.panel }} />
        <div className="abs body-text" style={{ left: 24, top: 18, width: rect.w - 48 }}>
          <TitleText style={{ fontSize: titleSize }}>{card.name}</TitleText>
          <div style={{ color: TOOLTIP.list, fontSize: 16, marginTop: 8, lineHeight: '20px' }}>
            {/* each making power and how many it makes; the level once ("Battle Drones: x3 (Level 19)") */}
            {card.sources.map((s, i) => (
              <div key={i}>{`${sourceText(s)}${i ? '' : ` (Level ${card.level + 1})`}`}</div>
            ))}
          </div>
        </div>
        <GameScroll
          skin={skin}
          left={inner.left}
          top={inner.top}
          width={inner.width}
          height={inner.height}
          barX={rect.w - 8}
        >
          <div style={{ zoom }}>
            <TotalsPanel
              gd={gd}
              totals={card.totals}
              width={(inner.width - 12) / zoom}
              nonZero
              memory={PANEL_SECTIONS}
              lead={{
                id: 'powers',
                title: 'Powers',
                body: () => <PetPowers gd={gd} skin={skin} card={card} build={build} onSwitch={onSwitch} />,
              }}
            />
          </div>
        </GameScroll>
      </div>
      <PetPowerTooltipLayer gd={gd} at={at} skin={skin} />
    </>
  );
}

/**
 * Keep Tab and Shift+Tab inside a dialog: from its last focusable part back to its first, and the
 * other way round.
 *
 * @param e The key press.
 * @param box The dialog.
 */
function keepFocusIn(e: React.KeyboardEvent, box: HTMLElement | null): void {
  if (e.key !== 'Tab' || !box) return;
  const parts = [...box.querySelectorAll<HTMLElement>('[tabindex="0"], button, input, select, a[href]')];
  if (!parts.length) {
    e.preventDefault();
    return;
  }
  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  const focused = document.activeElement;
  if (e.shiftKey && (focused === first || focused === box)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && focused === last) {
    e.preventDefault();
    first.focus();
  }
}

/** The props of PowerName. */
interface PowerNameProps {
  card: PetCard; // the pet's card (what the power runs as)
  power: Power; // the power whose card it shows
  children: ReactNode; // the name's text
}

/**
 * A pet power's name: the pointer over it shows the power's card (PetPowerTooltipLayer), and so does
 * keyboard focus on it; a long press on a phone does (PhoneTooltipLayer).
 */
function PowerName({ card, power, children }: PowerNameProps) {
  const stage = useStage();
  /** Show the card at a window point (the pointer, or the name's own corner for keyboard focus). */
  const showAt = (cx: number, cy: number, anchor: DOMRect) => {
    const wrap = document.querySelector('.stage')?.parentElement;
    const r = wrap?.getBoundingClientRect();
    const x = r && r.width ? ((cx - r.left) / r.width) * stage.w : 0;
    const y = r && r.height ? ((cy - r.top) / r.height) * stage.h : 0;
    useHover.setState({ petPower: { card, power, x, y, anchor } });
  };
  // shows the card at the pointer
  const show = (e: React.MouseEvent<HTMLElement>) =>
    showAt(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
  // shows the card at the name's own bottom-left corner when it takes keyboard focus
  const onPanelFocus = (e: React.FocusEvent<HTMLElement>) => {
    const anchor = e.currentTarget.getBoundingClientRect();
    showAt(anchor.left, anchor.bottom, anchor);
  };
  // hides this power's card (another power's card is left alone)
  const hide = () => useHover.setState((h) => (h.petPower?.power === power ? { petPower: null } : h));
  // a name that goes (the section closed, the build changed) takes its card with it
  useEffect(() => () => useHover.setState((h) => (h.petPower?.power === power ? { petPower: null } : h)), [power]);
  return (
    <span
      data-testid={`petpower:${power.n}`}
      tabIndex={stage.phone ? undefined : 0}
      onMouseEnter={stage.phone ? undefined : show}
      onMouseLeave={stage.phone ? undefined : hide}
      onFocus={stage.phone ? undefined : onPanelFocus}
      onBlur={stage.phone ? undefined : hide}
      {...longPress(
        stage.phone ? (pt) => useHover.setState({ press: { kind: 'petPower', card, power, ...pt } }) : undefined,
      )}
      style={{ cursor: 'default' }}
    >
      {children}
    </span>
  );
}

/** The props of PetSwitch. */
interface PetSwitchProps {
  gd: GameData; // the game data
  skin: Skin; // the skin its switch is drawn with
  power: Power; // the pet power it switches
  build: Build; // the build (its pet switches)
  onSwitch?: (power: Power, on: boolean) => void; // called with the power and its new state on a click (none: the switch does nothing)
}

/**
 * A pet power's switch: whether it counts in the pets' stats (petPowerOn), drawn like the
 * overview's. Only a power that can move a stat (buffsPets) has a working one, and only in the
 * overview's pane. Every other one does nothing: it is drawn like the rest (an attack lit, as the
 * pet always uses it), so the names line up, and greys out under the pointer.
 */
function PetSwitch({ gd, skin, power, build, onSwitch }: PetSwitchProps) {
  const box = {
    position: 'relative' as const,
    display: 'inline-block',
    width: SWITCH,
    height: SWITCH,
    marginRight: 8,
    verticalAlign: -SWITCH / 4,
    borderRadius: SWITCH / 2,
  };
  if (!onSwitch || !buffsPets(gd, power)) {
    const shown = buffsPets(gd, power) ? petPowerOn(gd, build, power) : true;
    return (
      <span aria-hidden className="inert-switch" style={box}>
        <span className="inert-normal">
          <OnSwitch skin={skin} on={shown} size={SWITCH} />
        </span>
        <span className="inert-gray">
          <OnSwitch skin={skin} on={false} size={SWITCH} gray />
        </span>
      </span>
    );
  }
  const on = petPowerOn(gd, build, power);
  // turns the power's switch the other way
  const flip = () => onSwitch(power, !on);
  return (
    <span
      className="switch-hover"
      data-testid={`petswitch:${power.n}`}
      title={
        on ? "Counted in the pets' stats (click to leave it out)" : "Not counted in the pets' stats (click to count it)"
      }
      onClick={flip}
      {...pressKeys(flip, undefined, on ? "Counted in the pets' stats" : "Not counted in the pets' stats")}
      aria-pressed={on}
      style={{ ...box, cursor: 'pointer' }}
    >
      <OnSwitch skin={skin} on={on} size={SWITCH} />
    </span>
  );
}

/** The props of PowerBlock. */
interface PowerBlockProps {
  gd: GameData; // the game data
  skin: Skin; // the skin its switch is drawn with
  card: PetCard; // the pet's card (what the power runs as)
  power: Power; // the power
  name: string; // the name shown for it
  when?: string; // the condition it needs, shown in italics under its name
  lines: readonly InfoEffect[]; // what it does (the power info's effect lines)
  build: Build; // the build (its pet switches)
  onSwitch?: (power: Power, on: boolean) => void; // called with the power and its new state when its switch is clicked (none: the switch does nothing)
}

/**
 * One power in the Powers section: its switch (when it can move a stat), its name (its card on
 * hover), how many of the pets have it and the condition it needs, then what it does.
 */
function PowerBlock({ gd, skin, card, power, name, when, lines, build, onSwitch }: PowerBlockProps) {
  return (
    <div style={{ marginTop: 6 }}>
      <div>
        <PetSwitch gd={gd} skin={skin} power={power} build={build} onSwitch={onSwitch} />
        <PowerName card={card} power={power}>
          <span style={{ color: INFO_LABEL_COLOR }}>{name}</span>
        </PowerName>
      </div>
      <div style={{ paddingLeft: SWITCH + 8 }}>
        {when ? <div style={{ color: NOTE_TEXT, fontStyle: 'italic' }}>{when}</div> : null}
        {lines.map((l, j) => (
          <Fragment key={j}>
            <div>
              <Segs segs={l.line} />
            </div>
            {l.notes.map((n, k) => (
              <div key={k} style={{ fontStyle: 'italic', color: NOTE_TEXT }}>
                <Segs segs={n} />
              </div>
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** The props of PetPowers. */
interface PetPowersProps {
  gd: GameData; // the game data
  skin: Skin; // the skin its switches are drawn with
  card: PetCard; // the pet's card (its attacks and other powers)
  build: Build; // the build (its pet switches)
  onSwitch?: (power: Power, on: boolean) => void; // called with the power and its new state when a switch is clicked (none: the switches do nothing)
}

/**
 * The pet pane's Powers section: its attacks, then its other powers, each with what it does (the
 * power info's effect lines, enhanced by the summon's slotting with the base in parentheses), its
 * name showing the power's card on hover, and a switch on each power that can move a stat.
 */
function PetPowers({ gd, skin, card, build, onSwitch }: PetPowersProps) {
  const stage = useStage();
  const shared = { gd, skin, card, build, onSwitch };
  return (
    <div style={{ paddingLeft: MARK_W, fontSize: stage.phone ? 14 : 16 }}>
      {card.attacks.map((a, i) => (
        <PowerBlock
          key={`a${i}`}
          {...shared}
          power={a.power}
          name={a.users ? `${a.name} (${a.users} of them)` : a.name}
          when={a.when}
          lines={a.lines}
        />
      ))}
      {card.powers.map((p, i) => (
        <PowerBlock key={`p${i}`} {...shared} power={p.power} name={p.name} when={p.when} lines={p.lines} />
      ))}
    </div>
  );
}

/** The props of PetPowerDetails. */
interface PetPowerDetailsProps {
  gd: GameData; // the game data
  at: Archetype; // the creator's archetype
  card: PetCard; // the pet's card (what the power runs as)
  power: Power; // the power
}

/**
 * A pet power's card: its name, short help when it has one, and its detailed info run as the pet
 * (its class, its level, its summon's slotting), as a power's Advanced tooltip shows it.
 */
export function PetPowerDetails({ gd, at, card, power }: PetPowerDetailsProps) {
  const files = useInfoFiles(gd);
  const info = useMemo(() => {
    void files; // read through gd: worked out again when the pets or info file arrives
    return powerInfo(gd, at, power, card.level, card.strength, card.run);
  }, [gd, at, power, card, files]);
  return (
    <>
      <div style={{ color: TOOLTIP.name, fontWeight: 700, fontSize: '1.1em' }}>{power.dn}</div>
      {power.sh ? <div style={{ color: TOOLTIP.text }}>{smf(power.sh)}</div> : null}
      <div style={{ borderTop: `1px solid ${TOOLTIP_DIVIDER}`, margin: `${TOOLTIP_PX * 0.8}px 0` }} />
      <InfoBlocks info={info} />
    </>
  );
}

/** The props of PetPowerTooltipLayer. */
interface PetPowerTooltipLayerProps {
  gd: GameData; // the game data
  at: Archetype; // the creator's archetype
  skin: Skin; // the skin its box is drawn with
}

/**
 * The desktop's card of the pet power under the pointer in the pet pane (useHover.petPower), drawn
 * like the Advanced tooltip. It takes every wheel turn while it shows (Floating's lock), so the
 * pane under it never scrolls away from the pointer. Phones show it on a long press instead.
 */
function PetPowerTooltipLayer({ gd, at, skin }: PetPowerTooltipLayerProps) {
  const tooltip = useHover((h) => h.petPower);
  const tooltipLevel = useTooltipLevel();
  const stage = useStage();
  if (!tooltip || tooltipLevel === 'off' || stage.phone) return null;
  return (
    <Floating
      key={`${tooltip.card.key}:${tooltip.power.n}`}
      lock
      x={tooltip.x}
      y={tooltip.y}
      w={W}
      gap={34}
      left={30}
      avoid={tooltip.anchor}
      render={(b, ref) => (
        <div
          ref={ref}
          className="abs scroll-y"
          role="tooltip"
          style={{
            left: b.x,
            top: b.y,
            width: W + b.bar,
            maxHeight: b.maxH,
            boxSizing: 'border-box',
            padding: `${TOOLTIP_PX * 0.6}px ${TOOLTIP_PX * 0.8 + b.gutter}px ${TOOLTIP_PX * 0.6}px ${TOOLTIP_PX * 0.8}px`,
            background: skin.panel,
            border: `2px solid ${skin.panelBorder}`,
            borderRadius: TOOLTIP_PX * 0.6,
            fontFamily: "'Montreal'",
            fontSize: TOOLTIP_PX,
            lineHeight: 1.3,
            color: TOOLTIP.text,
          }}
        >
          <PetPowerDetails gd={gd} at={at} card={tooltip.card} power={tooltip.power} />
        </div>
      )}
    />
  );
}
