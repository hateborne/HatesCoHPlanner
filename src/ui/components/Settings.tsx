import { useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DEFAULT_SERVER } from '../../data/servers.ts';
import { openSetFinder, useFinderOpen } from '../../state/finderopen.ts';
import {
  continueTarget,
  respecUnfinished,
  stepsOf,
  TOOLTIP_MODES,
  useStore,
  type TooltipMode,
} from '../../state/store.ts';
import { useEscape } from '../escape.ts';
import { SET_FINDER } from '../flags.ts';
import { fitScale, FONTS, S, snap } from '../skin/metrics.ts';
import { pressKeys } from '../press.ts';
import type { Skin } from '../skin/skin.ts';
import { MenuFrame } from './Chrome.tsx';
import { FINDER_NAME } from './FinderIcon.tsx';
import { GameText } from './GameText.tsx';
import { PHONE_MENU_BUTTON, phoneGeometry, phoneMenuButton } from './Phone.tsx';
import { changeOrigin, ORIGIN_PANEL_H, OriginAlignmentPanel } from './OriginAlignment.tsx';
import { ServerLogo } from './Servers.tsx';
import { useStage } from './Stage.tsx';
import { SupportDialog } from './SupportDialog.tsx';
import { Backdrop } from './Backdrop.tsx';
import { MUTED_TEXT } from '../skin/palette.ts';
import type { Rect, Size } from '../stagelayout.ts';

/** The props of Pill. */
interface PillProps {
  x: number; // its left edge, in stage px
  y: number; // its top edge
  w: number; // its width
  h: number; // its height (the corners are rounded to half of it)
  fontSize: number; // its words' font size (px)
  dim?: boolean; // whether its words are greyed (its switch is off)
  title?: string; // its hover title
  onClick: () => void; // what a click or key press on it does
  children: ReactNode; // its words
}

/**
 * A rounded planner button (not game chrome): the sound / music / tooltip switches, Support, View
 * Build. Its outline is the skin's frame colour (the stage sets --menu-border), as the planner's
 * other own buttons' is, and its words are white, greyed while the switch is off.
 */
function Pill({ x, y, w, h, fontSize, dim, title, onClick, children }: PillProps) {
  const bw = h > 30 ? 2 : 1;
  return (
    <div
      className="abs body-text"
      onClick={onClick}
      {...pressKeys(onClick)}
      title={title}
      style={{
        left: x,
        top: y,
        width: w,
        height: h,
        borderRadius: h / 2,
        border: `${bw}px solid var(--menu-border)`,
        fontSize,
        color: dim ? MUTED_TEXT : '#ffffff',
        textAlign: 'center',
        lineHeight: `${h - 2 * bw}px`,
        cursor: 'pointer',
        background: '#000',
        zIndex: 40,
      }}
    >
      {children}
    </div>
  );
}

const TOOLTIP_LABEL: Record<TooltipMode, string> = { enabled: 'Enabled', advanced: 'Advanced', disabled: 'Disabled' };
const TOOLTIP_HELP: Record<TooltipMode, string> = {
  enabled:
    'Tooltips: Enabled -- hovering a power shows its description (build screen) or what it can slot (slot screens). Hold SHIFT to see the Advanced tooltip instead. Click to switch to Advanced.',
  advanced:
    'Tooltips: Advanced -- hovering a power shows what it can slot plus its full detailed info. Click to switch to Disabled.',
  disabled: 'Tooltips: Disabled -- hovering shows nothing. Click to switch to Enabled.',
};

const RESPEC_HELP = {
  normal:
    "Respec: Normal -- a respec's power screens wait for Next, and swapping a power on the build screen asks before it drops enhancements. Click for Advanced.",
  advanced:
    'Respec: Advanced -- on a Respec build, a click on a power takes it and moves straight to the next pick, and swaps on the build screen ask nothing. Click for Normal.',
};

// the tooltip text of an on/off switch: its state and what a click does
const onOffHelp = (label: string, on: boolean) =>
  on ? `${label} is on (click to turn off)` : `${label} is off (click to turn on)`;

// desktop: the server logo left of the switches, between the screens' outer frame (its bottom edge
// 79 above the stage's: 58 + 988 on the 1125-high stage) and the not-affiliated line (from 20 above)
const LOGO = { up: 76, w: 120, h: 54, gap: 12 };
// the switches and Support button right of it, with their gaps
const SWITCHES_W = 120 + 12 + 120 + 12 + 170 + 12 + 150 + 12 + 200;

/**
 * Desktop: where the server logo sits in the bottom bar (the logo and the switches are centered
 * as one group). The refusal notice keeps clear of it (App.tsx).
 *
 * @param stage The stage size.
 * @return The logo's box in stage px.
 */
export function bottomLogoBox(stage: Size): Rect {
  return { x: stage.w / 2 - (LOGO.w + LOGO.gap + SWITCHES_W) / 2, y: stage.h - LOGO.up, w: LOGO.w, h: LOGO.h };
}

/** The props of BottomBar. */
interface BottomBarProps {
  skin: Skin; // the skin its controls are drawn with
}

/**
 * Desktop: the server logo (the server selector), then the sound, music, tooltip and respec mode
 * switches and the Support button, side by side at the bottom center.
 */
function BottomBar({ skin }: BottomBarProps) {
  const { muted, setMuted, musicOn, setMusicOn, tooltipMode, setTooltipMode, advanced, setAdvanced } = useStore(
    useShallow((s) => ({
      muted: s.muted,
      setMuted: s.setMuted,
      musicOn: s.musicOn,
      setMusicOn: s.setMusicOn,
      tooltipMode: s.tooltipMode,
      setTooltipMode: s.setTooltipMode,
      advanced: s.advancedRespec,
      setAdvanced: s.setAdvancedRespec,
    })),
  );
  const [support, setSupport] = useState(false);
  const stage = useStage();
  const logo = bottomLogoBox(stage);
  const x0 = logo.x + logo.w + LOGO.gap;
  const y = stage.h - 54;
  return (
    <>
      <ServerLogo x={logo.x} y={logo.y} w={logo.w} h={logo.h} />
      <Pill
        x={x0}
        y={y}
        w={120}
        h={24}
        fontSize={13}
        dim={muted}
        title={onOffHelp('Sound', !muted)}
        onClick={() => setMuted(!muted)}
      >
        Sound: {muted ? 'off' : 'on'}
      </Pill>
      <Pill
        x={x0 + 132}
        y={y}
        w={120}
        h={24}
        fontSize={13}
        dim={!musicOn}
        title={onOffHelp('Music', musicOn)}
        onClick={() => setMusicOn(!musicOn)}
      >
        Music: {musicOn ? 'on' : 'off'}
      </Pill>
      <Pill
        x={x0 + 264}
        y={y}
        w={170}
        h={24}
        fontSize={13}
        dim={tooltipMode === 'disabled'}
        title={TOOLTIP_HELP[tooltipMode]}
        onClick={() => setTooltipMode(TOOLTIP_MODES[(TOOLTIP_MODES.indexOf(tooltipMode) + 1) % TOOLTIP_MODES.length]!)}
      >
        Tooltips: {TOOLTIP_LABEL[tooltipMode]}
      </Pill>
      <Pill
        x={x0 + 446}
        y={y}
        w={150}
        h={24}
        fontSize={13}
        title={RESPEC_HELP[advanced ? 'advanced' : 'normal']}
        onClick={() => setAdvanced(!advanced)}
      >
        Respec: {advanced ? 'Advanced' : 'Normal'}
      </Pill>
      <Pill
        x={x0 + 608}
        y={y}
        w={200}
        h={24}
        fontSize={13}
        title="How to support the planner"
        onClick={() => setSupport(true)}
      >
        Support HateCoHPlanner
      </Pill>
      {support ? <SupportDialog skin={skin} onClose={() => setSupport(false)} /> : null}
    </>
  );
}

// Phone menu pane (stage px on the phone stage): it drops from the backdrop's frame line along the
// right edge, under the menu button (phoneMenuButton), scrolling when it is taller than the phone.
const PANEL = { right: 8, maxW: 440, pad: 16 };
const ROW_H = 56;
const ROW_GAP = 12;
const PILL_FONT = 20;
const LOGO_H = 84; // the server logo row at the top of the pane
// the Origin / Alignment bars in the pane: bigger than the New Build screen's, to fit a finger
const OA_SCALE = 1.25;

/** The props of PhoneMenu. */
interface PhoneMenuProps {
  skin: Skin; // the skin its button and pane are drawn with
}

/**
 * Phone: a menu button at the top right opening a pane with the planner's own controls, which
 * have no room along the phone's bottom edge: the server logo (the server selector), View Build
 * (while leveling) or Continue Leveling / Continue Respec (on the overview of a build that can go
 * on), each with its level; the respec mode (Normal / Advanced); Sound, Music, Support and, on the
 * build overview, the build's origin and archetype and the Origin / Alignment choice. Hover
 * tooltips don't exist on phones, so the Tooltips switch is left out. Closes on Escape, the button
 * or a tap outside it.
 */
function PhoneMenu({ skin }: PhoneMenuProps) {
  const {
    gd,
    steps,
    level,
    continueLeveling,
    muted,
    setMuted,
    musicOn,
    setMusicOn,
    wizard,
    stopHere,
    build,
    setBuild,
    overview,
    dismissNotice,
    advanced,
    setAdvanced,
  } = useStore(
    useShallow((s) => ({
      gd: s.gd,
      steps: s.steps,
      level: s.level,
      continueLeveling: s.continueLeveling,
      muted: s.muted,
      setMuted: s.setMuted,
      musicOn: s.musicOn,
      setMusicOn: s.setMusicOn,
      wizard: s.screenId === 'level' && s.level?.mode === 'wizard',
      stopHere: s.stopHere,
      build: s.build,
      setBuild: s.setBuild,
      overview: s.screenId === 'overview',
      dismissNotice: s.dismissNotice,
      advanced: s.advancedRespec,
      setAdvanced: s.setAdvancedRespec,
    })),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [support, setSupport] = useState(false);
  // while the set finder's powers are picked on the overview nothing may change the build or leave
  // the screen (overview/PickGuard.tsx): the menu stays shut
  const picking = useFinderOpen((s) => s.picking);
  const notify = useStore((s) => s.notify);
  // opens or closes the phone's settings menu (refused with a notice while powers are being picked)
  const toggle = () => {
    // refused out loud: a button that does nothing reads as broken
    if (picking) return notify('Finish selecting powers first: press Done.');
    // a refusal notice still showing would cover the pane's first row
    if (!settingsOpen) dismissNotice();
    setSettingsOpen(!settingsOpen);
  };
  const stage = useStage();
  useEscape(() => setSettingsOpen(false), settingsOpen);
  const g = phoneGeometry(stage);
  const button = phoneMenuButton(g);
  const panelTop = g.line + 6;

  const panelW = Math.min(PANEL.maxW, stage.w - 2 * PANEL.right);
  const inner = panelW - 2 * PANEL.pad;
  const half = (inner - ROW_GAP) / 2;
  const rows: ReactNode[] = [];
  let y = PANEL.pad;
  rows.push(
    <ServerLogo key="server" x={PANEL.pad} y={y} w={inner} h={LOGO_H} onChoose={() => setSettingsOpen(false)} />,
  );
  y += LOGO_H + ROW_GAP;
  if (overview && build && gd) {
    // the build's origin and archetype (the overview has no room for it on a phone)
    const who = `${gd.core.origins.find((o) => o.id === build.origin)?.dn ?? ''} ${gd.archetype(build.at).dn}`
      .trim()
      .toUpperCase();
    rows.push(
      <GameText
        key="who"
        font="title_14"
        scale={Math.min(S, fitScale(FONTS.title_14, who, inner))}
        x={PANEL.pad}
        y={y + 22}
        colors={skin.heading}
        text={who}
      />,
    );
    y += 40;
  }
  // the top row: View Build while leveling (the level the build would end at), or on the overview
  // Continue Leveling / Continue Respec (the level it resumes at)
  let top: { label: string; title: string; act: () => void } | null = null;
  if (wizard && level) {
    const step = stepsOf(steps, level)[level.step];
    // as stopHere: a respec stopped on its slot screen ends at its respec level
    const end = step ? (level.flow && !step.picks.length ? (level.base.respecTo ?? 49) : step.level) : null;
    if (end !== null)
      top = { label: `View Build (${end + 1})`, title: 'End the build at this level', act: () => stopHere(false) };
  } else if (overview && build && gd) {
    const end = build.endLevel ?? 49;
    const can =
      respecUnfinished(gd, build, steps) || (build.endLevel !== undefined && steps.some((step) => step.level > end));
    const where = can ? continueTarget(gd, build, steps) : null;
    if (where)
      top = {
        label: `${where.flow ? 'Continue Respec' : 'Continue Leveling'} (${where.target.level + 1})`,
        title: 'Pick up where the build stopped',
        act: continueLeveling,
      };
  }
  if (top) {
    const t = top;
    rows.push(
      <Pill
        key="top"
        x={PANEL.pad}
        y={y}
        w={inner}
        h={ROW_H}
        fontSize={PILL_FONT}
        title={t.title}
        onClick={() => {
          setSettingsOpen(false);
          t.act();
        }}
      >
        {t.label}
      </Pill>,
    );
    y += ROW_H + ROW_GAP;
  }
  if (SET_FINDER && overview && build && gd && gd.serverId === DEFAULT_SERVER) {
    rows.push(
      <Pill
        key="finder"
        x={PANEL.pad}
        y={y}
        w={inner}
        h={ROW_H}
        fontSize={PILL_FONT}
        title="Rank the sets this build could slot"
        onClick={() => {
          setSettingsOpen(false);
          openSetFinder();
        }}
      >
        {FINDER_NAME}
      </Pill>,
    );
    y += ROW_H + ROW_GAP;
  }
  // the respec mode (the desktop tray's Respec button)
  rows.push(
    <Pill
      key="advanced"
      x={PANEL.pad}
      y={y}
      w={inner}
      h={ROW_H}
      fontSize={PILL_FONT}
      onClick={() => setAdvanced(!advanced)}
    >
      Respec: {advanced ? 'Advanced' : 'Normal'}
    </Pill>,
  );
  y += ROW_H + ROW_GAP;
  rows.push(
    <Pill
      key="sound"
      x={PANEL.pad}
      y={y}
      w={half}
      h={ROW_H}
      fontSize={PILL_FONT}
      dim={muted}
      onClick={() => setMuted(!muted)}
    >
      Sound: {muted ? 'off' : 'on'}
    </Pill>,
    <Pill
      key="music"
      x={PANEL.pad + half + ROW_GAP}
      y={y}
      w={half}
      h={ROW_H}
      fontSize={PILL_FONT}
      dim={!musicOn}
      onClick={() => setMusicOn(!musicOn)}
    >
      Music: {musicOn ? 'on' : 'off'}
    </Pill>,
  );
  y += ROW_H + ROW_GAP;
  rows.push(
    <Pill
      key="support"
      x={PANEL.pad}
      y={y}
      w={inner}
      h={ROW_H}
      fontSize={PILL_FONT}
      onClick={() => {
        setSettingsOpen(false);
        setSupport(true);
      }}
    >
      Support HateCoHPlanner
    </Pill>,
  );
  y += ROW_H + PANEL.pad;
  if (overview && build) {
    rows.push(
      <OriginAlignmentPanel
        key="oa"
        skin={skin}
        x={0}
        y={y - 10}
        w={panelW}
        k={OA_SCALE}
        originId={build.origin}
        alignment={build.alignment}
        onOrigin={(id) => void changeOrigin(id)}
        onAlignment={(a) => setBuild({ ...build, alignment: a })}
      />,
    );
    y += ORIGIN_PANEL_H * OA_SCALE - 10;
  }
  const panelH = Math.min(y, stage.h - panelTop - 40);

  return (
    <>
      <div
        className="abs"
        aria-label="Menu"
        aria-expanded={settingsOpen}
        onClick={toggle}
        {...pressKeys(toggle, undefined, 'Menu')}
        style={{ left: button.x, top: button.y, width: button.w, height: button.h, cursor: 'pointer', zIndex: 72 }}
      >
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="abs"
            style={{
              left: 10,
              top: PHONE_MENU_BUTTON.pad + i * PHONE_MENU_BUTTON.pitch,
              width: button.w - 20,
              height: PHONE_MENU_BUTTON.bar,
              borderRadius: PHONE_MENU_BUTTON.bar / 2,
              background: 'var(--menu-border)',
              boxShadow: settingsOpen ? '0 0 8px var(--menu-border)' : 'none',
            }}
          />
        ))}
      </div>
      {settingsOpen ? (
        <>
          <Backdrop zIndex={70} onClick={() => setSettingsOpen(false)} />
          {/* on whole device pixels, so the bars inside tile without seams */}
          <div
            className="abs"
            style={{
              left: snap(stage.w - PANEL.right - panelW),
              top: snap(panelTop),
              width: panelW,
              height: panelH,
              zIndex: 71,
            }}
          >
            <MenuFrame x={0} y={0} w={panelW} h={panelH} skin={skin} style={{ background: skin.panel }} />
            <div className="abs scroll-y" style={{ left: 0, top: 0, width: panelW, height: panelH }}>
              <div style={{ position: 'relative', height: y }}>{rows}</div>
            </div>
          </div>
        </>
      ) : null}
      {support ? <SupportDialog skin={skin} onClose={() => setSupport(false)} /> : null}
    </>
  );
}

/** The props of Settings. */
interface SettingsProps {
  skin: Skin; // the skin its controls are drawn with
}

/** The planner's own controls: the bottom bar on desktop, the menu button and pane on phones. */
export function Settings({ skin }: SettingsProps) {
  return useStage().phone ? <PhoneMenu skin={skin} /> : <BottomBar skin={skin} />;
}
