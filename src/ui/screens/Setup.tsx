import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { PHONE_PAD, PHONE_TAB_ROW, phoneDescription, phoneGeometry, PhoneTabs } from '../components/Phone.tsx';
import { useStage } from '../components/Stage.tsx';
import type { GameData } from '../../data/gamedata.ts';
import { serverOf } from '../../data/servers.ts';
import type { Archetype } from '../../data/types.ts';
import { ALIGNMENTS, carryOrigin, hasWork, skinOf, type Alignment } from '../../engine/build.ts';
import { saveFirstText } from '../../io/library.ts';
import {
  levelUpRespec,
  pairProblem,
  respecOnlyNote,
  setsGoTogether,
  startingLocks,
  startingSets,
} from '../../engine/rules.ts';
import { askOverRemembered, useStore } from '../../state/store.ts';
import { BulbSpark } from '../components/AdvancedRespec.tsx';
import { CheckBar } from '../components/CheckBar.tsx';
import { DescriptionBox, InfoButton, MenuFrame, NextButton, SetTitle, TitleBar } from '../components/Chrome.tsx';
import { GameScroll } from '../components/GameScroll.tsx';
import { OriginAlignmentPanel, originSounds, SELECT } from '../components/OriginAlignment.tsx';
import { icon, SKINS } from '../skin/skin.ts';
import { setMusicSkin } from '../sound.ts';
import { PLAIN_TEXT } from '../skin/palette.ts';

// Origin & Alignment first, then Archetype, Primary and Secondary (left to right)
const COLUMNS = [
  { x: 33, w: 470 },
  { x: 515, w: 480 },
  { x: 1007, w: 480 },
  { x: 1499, w: 468 },
];
const TOP = 103;
const H = 759;
const FRAME_TOP = 58; // the outer frame; the name field sits fully above it

// a second click this soon after one that switched Advanced Respec is the same double-click, not a switch back
const DOUBLE_CLICK_MS = 500;

// an archetype click also plays N_Archetype_<class> (origin sounds live with OriginAlignmentPanel)
const atSounds = (at: Archetype) => [...SELECT, `n_archetype_${at.n}`];

/** How the build is made: leveling up one level at a time, or a respec (every power, then every slot). */
type BuildType = 'leveling' | 'respec';
const BUILD_TYPES: { id: BuildType; label: string; help: string }[] = [
  {
    id: 'leveling',
    label: 'Leveling',
    help: 'Leveling: choose a power or place enhancement slots one level at a time, the way a character levels up.',
  },
  {
    id: 'respec',
    label: 'Respec',
    help: "Respec: choose every power first, level by level, then place every enhancement slot, the way the game's respecification works. Set the level to respec to (50 unless you change it).",
  },
];

/** @return A typed respec level as a whole level from `min` to 50 (50 when it isn't a number). */
const respecLevel = (raw: string, min = 1) => {
  const level = Math.round(Number(raw));
  return Number.isFinite(level) && raw.trim() !== '' ? Math.min(50, Math.max(min, level)) : 50;
};

/**
 * @return The lowest level (1-based) a Respec build of an archetype may run to: the level its
 *   training forces a respec at (Arachnos Soldier and Widow: 24, levelUpRespec), else 1.
 */
function lowestRespec(gd: GameData | undefined, at: Archetype | undefined): number {
  const forced = gd && at ? levelUpRespec(gd, at) : undefined;
  return forced === undefined ? 1 : forced + 1;
}

/**
 * Build setup in the in-game style: origin and alignment, archetype, primary, secondary and a
 * name. Finish starts the level 1 power picks.
 */
export function Setup() {
  const { gd, build, startBuild, toOverview, versions, selectVersion, advancedRespec, setAdvancedRespec } = useStore(
    useShallow((s) => ({
      gd: s.gd,
      build: s.build,
      startBuild: s.startBuild,
      toOverview: s.toOverview,
      versions: s.versions,
      selectVersion: s.selectVersion,
      advancedRespec: s.advancedRespec,
      setAdvancedRespec: s.setAdvancedRespec,
    })),
  );
  // Back returns to a build only when there is one to see: a build left on its first power screen
  // has no picks, and its overview would be empty with nothing to continue
  const hasPicks = !!build?.picks.some((p) => p);
  // the build's archetype and sets start picked only on its own server: another's may not have them
  const own = build && gd && serverOf(build) === gd.serverId ? build : undefined;
  const [atId, setAtId] = useState<number | undefined>(own?.at);
  const [primaryId, setPrimaryId] = useState<number | undefined>(own?.primary);
  const [secondaryId, setSecondaryId] = useState<number | undefined>(own?.secondary);
  const [originId, setOriginId] = useState<number | undefined>(build?.origin);
  const [alignment, setAlignment] = useState<Alignment>(build?.alignment ?? 'Hero');
  const [name, setName] = useState(build?.name ?? '');
  const [description, setDescription] = useState<{ text: string; icon?: string } | null>(null);
  const [buildType, setBuildType] = useState<BuildType>(build?.respecTo !== undefined ? 'respec' : 'leveling');
  const respecSwitched = useRef(-Infinity); // when a click on Respec last switched Advanced Respec (performance.now())
  // Advanced Respec switched on from the tray while this screen is up: Respec is ticked with it, so its
  // box crackles
  const [advancedSeen, setAdvancedSeen] = useState(advancedRespec);
  if (advancedSeen !== advancedRespec) {
    setAdvancedSeen(advancedRespec);
    if (advancedRespec) setBuildType('respec');
  }
  // typed text, 1-based; an archetype planned as Respec only starts at its lowest respec level
  const [respecTo, setRespecTo] = useState(() =>
    String(Math.max((build?.respecTo ?? 49) + 1, lowestRespec(gd, own && gd?.archetypeById.get(own.at)))),
  );
  const [tab, setTab] = useState(0);
  // switching servers (the logo) clears the archetype and both power sets; the rest stays, the
  // origin by its internal name while the new server has it (each server numbers origins on its own)
  const [seenGd, setSeenGd] = useState(gd);
  if (gd && gd !== seenGd) {
    setSeenGd(gd);
    if (gd.serverId !== seenGd?.serverId) {
      setAtId(undefined);
      setPrimaryId(undefined);
      setSecondaryId(undefined);
      setDescription(null);
      setOriginId(carryOrigin(originId, seenGd?.core.origins, gd.core.origins));
    }
  }
  const stage = useStage();
  const { phone } = stage;
  const at = atId !== undefined ? gd?.archetypeById.get(atId) : undefined;
  const primaries = useMemo(() => (gd && at ? startingSets(gd, at.cats.pri, at) : []), [gd, at]);
  const secondaries = useMemo(() => (gd && at ? startingSets(gd, at.cats.sec, at) : []), [gd, at]);
  const primary = primaries.find((s) => s.id === primaryId);
  const secondary = secondaries.find((s) => s.id === secondaryId);
  // sets that can't go with the set chosen in the other list, and why: the character creator greys
  // them (a requirement may also read the origin and alignment chosen)
  const clashes = useMemo(
    () =>
      gd && at
        ? startingLocks(gd, at, primaries, secondaries, primary, secondary, { origin: originId, alignment })
        : new Map<number, string>(),
    [gd, at, primaries, secondaries, primary, secondary, originId, alignment],
  );
  // whether level 1's picks can't be made with the chosen pair, and why when the sets clash
  const { pairBlocked, problem } = useMemo(() => {
    if (!gd || !at || !primary || !secondary) return { pairBlocked: false, problem: null };
    const who = { origin: originId, alignment };
    if (setsGoTogether(gd, at, primary, secondary, who)) return { pairBlocked: false, problem: null };
    return { pairBlocked: true, problem: pairProblem(gd, at, primary, secondary, who) };
  }, [gd, at, primary, secondary, originId, alignment]);
  // a choice that blocks the pair says why at once (a tapped set's help stays up on phones)
  useEffect(() => {
    if (pairBlocked) setDescription(null);
  }, [pairBlocked]);
  useEffect(() => {
    setMusicSkin(skinOf(alignment));
    useStore.setState({ setupAlignment: alignment });
  }, [alignment]);
  // an archetype whose training forces a respec (Arachnos Soldier and Widow at 24) is planned as a
  // Respec build: Leveling is greyed for it, with the reason, and the player's own Build Type
  // comes back for another archetype
  const respecOnly = gd && at ? respecOnlyNote(gd, at) : null;
  const noteTitle = respecOnly?.title;
  const noteText = respecOnly?.text;
  // picked (or already picked when New Build opens) while Leveling is ticked: say why it is a Respec
  useEffect(() => {
    if (noteTitle && noteText && buildType === 'leveling')
      void useStore.getState().tell({ title: noteTitle, text: noteText });
  }, [noteTitle, noteText, buildType]);
  if (!gd) return null;
  const skin = SKINS[skinOf(alignment)];
  const type: BuildType = respecOnly ? 'respec' : buildType;
  const levelingLocked = noteText ?? null;
  const lowest = lowestRespec(gd, at);
  // ids are stable across game versions, but a choice may not exist in the version picked here
  const ready =
    at !== undefined &&
    primary !== undefined &&
    secondary !== undefined &&
    !pairBlocked &&
    gd.core.origins.some((o) => o.id === originId);
  /** @return A set's help text, after why it can't be chosen when it can't. */
  const setHelp = (powerSet: (typeof primaries)[number]) => {
    const lock = clashes.get(powerSet.id);
    return lock ? `${lock}.<br>${powerSet.lh || powerSet.sh}` : powerSet.lh || powerSet.sh;
  };
  // the description box's text while nothing is hovered
  const pairNote = pairBlocked
    ? `${problem ?? "Level 1's powers can't be picked with these sets"}. Choose another primary or secondary power set.`
    : undefined;
  const ROW = 47;
  /**
   * Starts the new build from the chosen archetype, power sets and origin, after asking first
   * when it would replace a build with work in it or one the browser still remembers.
   */
  const finish = async () => {
    if (atId === undefined || primaryId === undefined || secondaryId === undefined || originId === undefined) return;
    // a new build replaces the current one (and this tab's address): ask first when it has any work
    if (build && hasWork(build)) {
      const keep = await saveFirstText(build, 'Saved builds / Import');
      const ok = await useStore.getState().askConfirm({
        title: 'Start a new build?',
        text: `This replaces ${build.name ? `"${build.name}"` : 'your current build'}.${keep}`,
        okLabel: 'Start new',
      });
      if (!ok) return;
    } else if (!build && (await askOverRemembered('Start a new build?', 'A new build', 'Start new')) !== 'go') {
      // nothing open, but the browser still remembers a build (the return question's tile, another
      // server's address): the player stayed, or opened that build instead
      return;
    }
    // the choices were made on this server's data: a server switch that finished while the question
    // was open has cleared them (each server numbers its archetypes and sets on its own)
    if (useStore.getState().gd?.serverId !== gd.serverId) return;
    startBuild({
      name,
      at: atId,
      origin: originId,
      alignment,
      primary: primaryId,
      secondary: secondaryId,
      respecTo: type === 'respec' ? respecLevel(respecTo, lowest) - 1 : undefined,
    });
  };
  // chooses an archetype: clears the power sets and lifts a too-low respec level
  const pickAt = (at: Archetype) => {
    if (at.id === atId) return;
    setAtId(at.id);
    setPrimaryId(undefined);
    setSecondaryId(undefined);
    // a respec level below the one the archetype's training forces moves up to it
    const low = lowestRespec(gd, at);
    if (low > 1) setRespecTo((t) => String(respecLevel(t, low)));
  };
  /** Which game version's data the new build uses (each version keeps its own data on the site). */
  const versionPicker = (style: CSSProperties) => (
    <select
      className="abs body-text"
      aria-label="Game version"
      title="Game version: the patch whose powers and enhancements this build uses"
      value={gd.core.manifest.dataVersion}
      onChange={(e) => void selectVersion(e.target.value)}
      style={{
        fontFamily: "'Montreal'",
        fontSize: 20,
        color: '#fff',
        background: `linear-gradient(${skin.select[0]}, ${skin.select[1]})`,
        border: `2px solid ${skin.menuBorder}`,
        borderRadius: 22,
        padding: '0 12px 0 18px',
        cursor: 'pointer',
        ...style,
      }}
    >
      {(versions?.versions ?? []).map((version) => (
        <option key={version.id} value={version.id} style={{ background: skin.select[1] }}>
          {version.label}
        </option>
      ))}
    </select>
  );
  /**
   * The Build Type bars (Leveling / Respec) from (x, y), `step` apart, `w` wide. A click on Respec
   * while it is ticked switches Advanced Respec, whose crackle then loops around Respec's box.
   */
  const typeBars = (x: number, y: number, step: number, w: number, scale?: number) =>
    BUILD_TYPES.map((t, i) => {
      const locked = t.id === 'leveling' ? levelingLocked : null;
      const spark = t.id === 'respec' && type === 'respec' && advancedRespec;
      return (
        <Fragment key={t.id}>
          <CheckBar
            testId={`buildtype:${t.id}`}
            skin={skin}
            x={x}
            y={y + i * step}
            w={w}
            scale={scale}
            text={t.label}
            state={locked ? 'unselectable' : t.id === type ? 'selected' : 'standard'}
            down={t.id === type}
            title={locked ?? undefined}
            clickSounds={SELECT}
            hoverSounds
            onClick={
              locked
                ? undefined
                : () => {
                    // a click on Respec once it is ticked switches Advanced Respec (the tray's Respec
                    // button follows), so a double-click on an unticked Respec ticks it and switches; a
                    // double-click on a ticked one switches once, not back again
                    const now = performance.now();
                    if (t.id === 'respec' && type === 'respec' && now - respecSwitched.current > DOUBLE_CLICK_MS) {
                      respecSwitched.current = now;
                      setAdvancedRespec(!advancedRespec);
                    }
                    setBuildType(t.id);
                    setDescription({ text: t.help });
                  }
            }
            onHover={(on) => setDescription(on ? { text: locked ?? t.help } : null)}
            onLongPress={locked ? () => setDescription({ text: locked }) : undefined}
          />
          {spark ? <BulbSpark x={x} y={y + i * step} scale={scale} skin={skin} /> : null}
        </Fragment>
      );
    });
  /** "Respec to level" and its field, shown while Respec is ticked; the label's left edge at x. */
  const levelField = (x: number, cy: number, size: number) =>
    type === 'respec' ? (
      <div
        className="abs body-text"
        style={{
          left: x,
          top: cy - size,
          height: 2 * size,
          display: 'flex',
          alignItems: 'center',
          gap: size * 0.6,
          color: PLAIN_TEXT,
          fontSize: size,
          zIndex: 5,
        }}
      >
        <label htmlFor="respec-level">Respec to level</label>
        <input
          id="respec-level"
          type="number"
          min={lowest}
          max={50}
          value={respecTo}
          onChange={(e) => setRespecTo(e.target.value)}
          onBlur={() => setRespecTo(String(respecLevel(respecTo, lowest)))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') setRespecTo(String(respecLevel(respecTo, lowest)));
          }}
          style={{
            width: size * 4.2,
            height: size * 1.9,
            background: '#000',
            border: `2px solid ${skin.menuBorder}`,
            borderRadius: size,
            color: '#fff',
            fontSize: size,
            textAlign: 'center',
            boxSizing: 'border-box',
          }}
        />
      </div>
    ) : null;
  const nameStyle = {
    background: '#000',
    border: `2px solid ${skin.menuBorder}`,
    borderRadius: 22,
    color: '#fff',
    fontSize: 22,
    padding: '0 20px',
    boxSizing: 'border-box' as const,
  };

  if (phone) {
    const pg = phoneGeometry(stage, false);
    const half = (pg.w - 3 * PHONE_PAD) / 2;
    // under the title: the name, then the version and Saved / Import, the row of tabs, the panel
    // and the description
    const nameY = pg.line + 10;
    const rowY = nameY + 58;
    const tabsY = rowY + 56 + 8 + PHONE_TAB_ROW / 2;
    const descriptionBox = phoneDescription(pg);
    const top = tabsY + PHONE_TAB_ROW / 2 + 4;
    const P = { x: PHONE_PAD, y: top, w: pg.w - 2 * PHONE_PAD, h: descriptionBox.y - 8 - top };
    const R = 64;
    const BX = 52; // bars' check-box center
    const BW = P.w - 86;
    const bars: ReactElement[] = [];
    let end = 0; // content height
    if (tab === 0) {
      // Origin, Alignment and Build Type, each under its heading
      let y = 12;
      // adds a heading and moves down past it
      const heading = (text: string) => {
        bars.push(<SetTitle key={`h-${text}`} skin={skin} x={18} y={y} text={text} />);
        y += 56;
      };
      heading('Origin');
      gd.core.origins.forEach((originData) => {
        bars.push(
          <CheckBar
            key={originData.id}
            testId={`origin:${originData.id}`}
            skin={skin}
            x={BX}
            y={y}
            w={BW}
            text={originData.dn}
            state={originData.id === originId ? 'selected' : 'standard'}
            down={originData.id === originId}
            icon={icon('origin', originData.icon)}
            clickSounds={originSounds(originData)}
            hoverSounds
            onClick={() => {
              setOriginId(originData.id);
              setDescription({ text: originData.lh || originData.sh, icon: icon('origin', originData.icon) });
            }}
          />,
        );
        y += R;
      });
      heading('Alignment');
      ALIGNMENTS.forEach((choice) => {
        bars.push(
          <CheckBar
            key={choice}
            testId={`alignment:${choice}`}
            skin={skin}
            x={BX}
            y={y}
            w={BW}
            text={choice}
            state={choice === alignment ? 'selected' : 'standard'}
            down={choice === alignment}
            clickSounds={SELECT}
            hoverSounds
            onClick={() => setAlignment(choice)}
          />,
        );
        y += R;
      });
      heading('Build Type');
      bars.push(...typeBars(BX, y, R, BW));
      y += 2 * R - 10;
      const field = levelField(24, y, 22);
      if (field) {
        bars.push(<div key="respec-level">{field}</div>);
        y += 50;
      }
      end = y;
    } else if (tab === 1) {
      gd.core.archetypes.forEach((at, i) =>
        bars.push(
          <CheckBar
            key={at.id}
            testId={`at:${at.id}`}
            skin={skin}
            x={BX}
            y={44 + i * R}
            w={BW}
            text={at.dn}
            state={at.id === atId ? 'selected' : 'standard'}
            down={at.id === atId}
            icon={icon('at', at.icon)}
            clickSounds={atSounds(at)}
            hoverSounds
            onClick={() => {
              pickAt(at);
              setDescription({ text: at.lh || at.sh, icon: icon('at', at.icon) });
            }}
          />,
        ),
      );
      end = 44 + gd.core.archetypes.length * R;
    } else {
      const list = tab === 2 ? primaries : secondaries;
      const value = tab === 2 ? primaryId : secondaryId;
      const setv = tab === 2 ? setPrimaryId : setSecondaryId;
      if (!list.length)
        bars.push(
          <div key="x" className="description-text abs" style={{ left: 20, top: 20, fontSize: 20 }}>
            Choose an archetype first.
          </div>,
        );
      list.forEach((powerSet, i) => {
        // a locked set takes no tap; a long press says why (phones have no hover)
        const lock = clashes.get(powerSet.id);
        bars.push(
          <CheckBar
            key={powerSet.id}
            testId={`set:${powerSet.id}`}
            skin={skin}
            x={BX}
            y={44 + i * R}
            w={BW}
            noBox
            text={powerSet.dn}
            state={lock ? 'unselectable' : powerSet.id === value ? 'selected' : 'standard'}
            down={powerSet.id === value}
            title={lock}
            clickSounds={SELECT}
            hoverSounds
            onClick={
              lock
                ? undefined
                : () => {
                    setv(powerSet.id);
                    setDescription({ text: setHelp(powerSet) });
                  }
            }
            onLongPress={lock ? () => setDescription({ text: setHelp(powerSet) }) : undefined}
          />,
        );
      });
      end = 44 + Math.max(1, list.length) * R;
    }
    return (
      <>
        <TitleBar skin={skin} text="CREATE A BUILD" />
        <input
          className="abs body-text"
          value={name}
          maxLength={40}
          placeholder="Build name"
          onChange={(e) => setName(e.target.value)}
          style={{ ...nameStyle, left: PHONE_PAD, top: nameY, width: pg.w - 2 * PHONE_PAD, height: 50 }}
        />
        {versionPicker({ left: PHONE_PAD, top: rowY + 3, width: half, height: 50 })}
        <button
          className="info-button"
          style={{ left: 2 * PHONE_PAD + half, top: rowY, width: half }}
          onClick={() => useStore.getState().setMenu(true)}
        >
          Saved / Import
        </button>
        <PhoneTabs
          skin={skin}
          labels={['Origin', 'Archetype', 'Primary', 'Secondary']}
          active={tab}
          onChange={setTab}
          y={tabsY}
          clickSounds={SELECT}
        />
        <MenuFrame x={P.x} y={P.y} w={P.w} h={P.h} skin={skin} />
        <GameScroll skin={skin} left={P.x + 4} top={P.y + 8} width={P.w - 8} height={P.h - 16} barX={P.x + P.w}>
          <div style={{ position: 'relative', height: end + 20 }}>{bars}</div>
        </GameScroll>
        <DescriptionBox
          skin={skin}
          iconSource={description?.icon}
          text={
            description?.text ??
            pairNote ??
            'Choose an origin and alignment, an archetype and its primary and secondary sets, then Finish.'
          }
        />
        <NextButton skin={skin} direction="left" text="Back" locked={!hasPicks} onClick={toOverview} />
        <NextButton skin={skin} direction="right" text="Finish" locked={!ready} glow={ready} onClick={finish} />
      </>
    );
  }

  const [cOrigin, cAt, cPri, cSec] = COLUMNS as [
    (typeof COLUMNS)[0],
    (typeof COLUMNS)[0],
    (typeof COLUMNS)[0],
    (typeof COLUMNS)[0],
  ];
  return (
    <>
      <TitleBar skin={skin} text="CREATE A BUILD" />
      <input
        className="abs body-text"
        value={name}
        maxLength={40}
        placeholder="Build name"
        onChange={(e) => setName(e.target.value)}
        style={{ ...nameStyle, right: 50, top: 6, width: 520, height: 44 }}
      />
      {versionPicker({ right: 586, top: 6, width: 260, height: 44 })}
      <MenuFrame x={32} y={FRAME_TOP} w={1937} h={988} r25 outer skin={skin} />
      <InfoButton
        skin={skin}
        x={1000}
        y={FRAME_TOP}
        text="Saved builds / Import"
        onClick={() => useStore.getState().setMenu(true)}
      />
      {COLUMNS.map((c) => (
        <MenuFrame key={c.x} x={c.x} y={TOP} w={c.w} h={H} skin={skin} />
      ))}
      <OriginAlignmentPanel
        skin={skin}
        x={cOrigin.x}
        y={TOP}
        w={cOrigin.w}
        originId={originId}
        alignment={alignment}
        onOrigin={setOriginId}
        onAlignment={setAlignment}
        onDescription={setDescription}
      />
      {/* Build Type under Alignment, spaced like the pane's own headings and bars */}
      <SetTitle skin={skin} x={cOrigin.x + 20} y={TOP + 566} text="Build Type" />
      {typeBars(cOrigin.x + 60, TOP + 636, 47, cOrigin.w - 100, 1)}
      {levelField(cOrigin.x + 60, TOP + 728, 20)}
      <SetTitle skin={skin} x={cAt.x + 20} y={TOP + 18} text="Archetype" />
      <SetTitle skin={skin} x={cPri.x + 20} y={TOP + 18} text="Primary Power Set" />
      <SetTitle skin={skin} x={cSec.x + 20} y={TOP + 18} text="Secondary Power Set" />
      <GameScroll skin={skin} left={cAt.x + 2} top={TOP + 62} width={cAt.w - 4} height={H - 80} barX={cAt.x + cAt.w}>
        <div style={{ position: 'relative', height: gd.core.archetypes.length * ROW + 30 }}>
          {gd.core.archetypes.map((at, i) => (
            <CheckBar
              key={at.id}
              testId={`at:${at.id}`}
              skin={skin}
              x={60}
              y={28 + i * ROW}
              w={cAt.w - 100}
              scale={1}
              text={at.dn}
              state={at.id === atId ? 'selected' : 'standard'}
              down={at.id === atId}
              icon={icon('at', at.icon)}
              clickSounds={atSounds(at)}
              hoverSounds
              onClick={() => pickAt(at)}
              onHover={(on) => setDescription(on ? { text: at.lh || at.sh, icon: icon('at', at.icon) } : null)}
            />
          ))}
        </div>
      </GameScroll>
      {[
        { column: cPri, sets: primaries, value: primaryId, set: setPrimaryId },
        { column: cSec, sets: secondaries, value: secondaryId, set: setSecondaryId },
      ].map(({ column, sets, value, set }) => (
        <GameScroll
          key={column.x}
          skin={skin}
          left={column.x + 2}
          top={TOP + 62}
          width={column.w - 4}
          height={H - 80}
          barX={column.x + column.w}
        >
          <div style={{ position: 'relative', height: sets.length * ROW + 30 }}>
            {sets.map((powerSet, i) => (
              <CheckBar
                key={powerSet.id}
                testId={`set:${powerSet.id}`}
                skin={skin}
                x={50}
                y={28 + i * ROW}
                w={column.w - 90}
                scale={1}
                noBox
                text={powerSet.dn}
                state={clashes.has(powerSet.id) ? 'unselectable' : powerSet.id === value ? 'selected' : 'standard'}
                down={powerSet.id === value}
                title={clashes.get(powerSet.id)}
                clickSounds={SELECT}
                hoverSounds
                onClick={clashes.has(powerSet.id) ? undefined : () => set(powerSet.id)}
                onHover={(on) => setDescription(on ? { text: setHelp(powerSet) } : null)}
              />
            ))}
          </div>
        </GameScroll>
      ))}
      <DescriptionBox
        skin={skin}
        iconSource={description?.icon}
        text={
          description?.text ??
          pairNote ??
          'Choose an origin and an alignment, an archetype and its primary and secondary power sets, then press Finish to pick your level 1 powers.'
        }
      />
      <NextButton skin={skin} direction="left" text="Back" locked={!hasPicks} onClick={toOverview} />
      <NextButton skin={skin} direction="right" text="Finish" locked={!ready} glow={ready} onClick={finish} />
    </>
  );
}
