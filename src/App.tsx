import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { askFinderStatistics } from './data/finderstatistics.ts';
import { dataRoot, DEFAULT_SERVER, defaultServer, serverById } from './data/servers.ts';
import { skinOf } from './engine/build.ts';
import { closeSetFinder, setPanelDrawn, useFinderOpen } from './state/finderopen.ts';
import { useStore } from './state/store.ts';
import { SideTotals } from './ui/components/SideTotals.tsx';
import { StopButtons } from './ui/components/StopButtons.tsx';
import { ConfirmDialog } from './ui/components/ConfirmDialog.tsx';
import { ServerDialog } from './ui/components/Servers.tsx';
import { MenuFrame } from './ui/components/Chrome.tsx';
import { phoneGeometry } from './ui/components/Phone.tsx';
import { bottomLogoBox, Settings } from './ui/components/Settings.tsx';
import { Stage, useStage } from './ui/components/Stage.tsx';
import { AddEnhancementSlot } from './ui/screens/AddEnhancementSlot.tsx';
import { BuildMenu } from './ui/screens/BuildMenu.tsx';
import { ChooseNewPower } from './ui/screens/ChooseNewPower.tsx';
import { ChoosePoolSet } from './ui/screens/ChoosePoolSet.tsx';
import { Overview } from './ui/screens/Overview.tsx';
import { Setup } from './ui/screens/Setup.tsx';
import { useEscape } from './ui/escape.ts';
import { SKINS, type Skin } from './ui/skin/skin.ts';
import { setMusicSkin } from './ui/sound.ts';
import { TitleText } from './ui/components/GameText.tsx';
import { versionLabel } from './version.ts';
import { BAD, ISSUE, MUTED_TEXT, PLAIN_TEXT } from './ui/skin/palette.ts';
import type { Size } from './ui/stagelayout.ts';

// the set finder's pane, once downloaded (see FinderPanel)
let finderPanel: ComponentType<{ skin: Skin }> | null = null;

// how long the panel's code may take before the wait is said on screen: a download that is quick
// shows nothing in between
const FINDER_WAIT_MS = 400;

// where the wait's box is drawn: over the overview, under its tooltips (a phone's long-press
// tooltip is at 66, PhoneTooltip.tsx) and under every pop-up
const FINDER_WAIT_Z = 60;

/** The props of FinderWait. */
interface FinderWaitProps {
  skin: Skin; // the skin of the box's frame
}

/**
 * What stands in for the set finder's panel while its code downloads: after a moment, a box that
 * says so. The overview around it works as before. Escape gives the wait up; a phone has no
 * Escape, so there a tap on the box does, and the box says so. On the desktop it takes no clicks.
 */
function FinderWait({ skin }: FinderWaitProps) {
  const stage = useStage();
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), FINDER_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  useEscape(closeSetFinder);
  const { phone } = stage;
  const w = Math.min(460, stage.w - 24);
  const h = phone ? 104 : 76;
  const x = Math.round((stage.w - w) / 2);
  const y = Math.round((stage.h - h) / 2);
  return (
    // the status box is on the page from the start, empty, so that its words are announced when they arrive
    <div
      className="abs"
      role="status"
      style={{ left: 0, top: 0, width: 0, height: 0, pointerEvents: 'none', zIndex: FINDER_WAIT_Z }}
    >
      {late ? (
        <>
          <MenuFrame x={x} y={y} w={w} h={h} r25 style={{ background: skin.panel }} skin={skin} />
          <div
            className="abs body-text"
            data-testid="finder:wait"
            onClick={phone ? closeSetFinder : undefined}
            style={{
              left: x,
              top: y,
              width: w,
              height: h,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              color: PLAIN_TEXT,
              fontSize: 20,
              pointerEvents: phone ? 'auto' : 'none',
            }}
          >
            <div>Loading the Set Finder...</div>
            {phone ? <div style={{ fontSize: 16, color: MUTED_TEXT }}>Tap here to stop waiting.</div> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

/** The props of FinderPanel. */
interface FinderPanelProps {
  skin: Skin; // the skin passed on to the set finder's panel
}

/**
 * The set finder's panel. Its screen and engine are downloaded when the panel is first opened, not
 * with the page, and the build statistics are asked for alongside (the panel's state joins that
 * download). While the code is on its way a line says so (FinderWait). A download that fails
 * closes the panel with a notice, and the next opening tries again; one that fails after the
 * player gave the wait up says nothing. A page opened before the site was updated asks for a file
 * the update replaced: the notice says so, as the Mids code reader's does (io/mids/chunks.ts),
 * since only a reload fixes that.
 */
function FinderPanel({ skin }: FinderPanelProps) {
  const [Panel, setPanel] = useState<ComponentType<{ skin: Skin }> | null>(() => finderPanel);
  useEffect(() => {
    if (Panel) return;
    let live = true;
    // the statistics download with the code, not after it (Homecoming builds: the finder covers no other)
    const { gd, serverId } = useStore.getState();
    const server = serverById(serverId);
    if (gd && server && gd.serverId === DEFAULT_SERVER) askFinderStatistics(dataRoot(server, import.meta.env.BASE_URL));
    import('./ui/screens/SetFinder.tsx')
      .then((m) => {
        finderPanel = m.default;
        if (live) setPanel(() => m.default);
      })
      .catch((e: unknown) => {
        console.warn('set finder: the panel did not load', e);
        // the player closed it or went elsewhere meanwhile: nothing is waiting for it
        if (!live) return;
        closeSetFinder();
        useStore
          .getState()
          .notify(
            "The set finder couldn't load (the site may have been updated since this page was opened). Reload the page, then try again.",
          );
      });
    return () => {
      live = false;
    };
  }, [Panel]);
  // the overview keeps its own long-press tooltip until this panel covers it (said before the
  // panel's first frame is painted: the two never show at once)
  useLayoutEffect(() => {
    if (!Panel) return;
    setPanelDrawn(/*panelDrawn=*/ true);
    return () => setPanelDrawn(/*panelDrawn=*/ false);
  }, [Panel]);
  return Panel ? <Panel skin={skin} /> : <FinderWait skin={skin} />;
}

/** The props of Notice. */
interface NoticeProps {
  skin: Skin; // the skin of the phone's notice frame
}

/**
 * A refused change ("Remove enhancements first"). Desktop: small red text at the bottom center
 * that fades after ~2s, kept clear of each screen's own bottom elements (Slots Available, the help
 * box). Phones: a notice that drops in under the title bar (PhoneNotice).
 */
function Notice({ skin }: NoticeProps) {
  const { notice, screenId, level, dismissNotice } = useStore(
    useShallow((s) => ({ notice: s.notice, screenId: s.screenId, level: s.level, dismissNotice: s.dismissNotice })),
  );
  const stage = useStage();
  if (!notice) return null;
  if (stage.phone) return <PhoneNotice key={notice.id} skin={skin} text={notice.text} onClose={dismissNotice} />;
  // the slot screens' line sits above Slots Available; the others share the bottom bar's row with
  // the server logo
  const slots = screenId === 'level' && level?.sub === 'slots';
  return (
    <DesktopNotice
      key={notice.id}
      text={notice.text}
      y={slots ? 985 : 1050}
      clearOf={slots ? undefined : bottomLogoBox(stage)}
    />
  );
}

// desktop notice: its line height, its gap to the server logo, and how far in from each edge the
// Back / Next buttons' tails reach (a long notice keeps between the logo and the right one)
const NOTICE_LINE = 18;
const NOTICE_GAP = 16;
const NEXT_TAIL = 400;

/** The props of DesktopNotice. */
interface DesktopNoticeProps {
  text: string; // the notice
  y: number; // the top of its (last) line
  clearOf?: { x: number; w: number }; // the server logo's box to keep clear of, when on the same row
}

/**
 * Desktop: the notice text, centered on the stage while it clears the server logo. A wider one
 * moves into the room right of the logo (up to the Next button's tail), wrapping upward there
 * when it is wider still, so it never runs over the logo.
 */
function DesktopNotice({ text, y, clearOf }: DesktopNoticeProps) {
  const stage = useStage();
  const ref = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  // the text's one-line width, measured before the first paint
  useLayoutEffect(() => setWidth(ref.current?.offsetWidth ?? null), [text]);
  const room = clearOf ? clearOf.x + clearOf.w + NOTICE_GAP : 0;
  const centered = !clearOf || (width !== null && width <= stage.w - 2 * room);
  const box = centered ? { left: 0, width: stage.w } : { left: room, width: stage.w - NEXT_TAIL - room };
  const style = { fontSize: 15, lineHeight: `${NOTICE_LINE}px` };
  return (
    <>
      <span
        ref={ref}
        className="abs body-text"
        aria-hidden="true"
        style={{ ...style, left: 0, top: 0, whiteSpace: 'nowrap', visibility: 'hidden' }}
      >
        {text}
      </span>
      <div
        className="abs body-text notice-msg"
        style={{
          ...style,
          ...box,
          bottom: stage.h - y - NOTICE_LINE,
          textAlign: 'center',
          color: BAD,
          zIndex: 80,
          visibility: width === null ? 'hidden' : 'visible',
          overflowWrap: 'anywhere',
        }}
      >
        {text}
      </div>
    </>
  );
}

// the notice's widest (stage px), and its text size: about 16 px on the phone's screen
const PHONE_NOTICE_MAX_W = 460;
const PHONE_NOTICE_PX = 20;

/** The props of PhoneNotice. */
interface PhoneNoticeProps {
  skin: Skin; // the skin of the notice's frame
  text: string; // the notice
  onClose: () => void; // dismisses the notice (a tap on it)
}

/**
 * Phones: a refused change as a notice at the top center, framed like the power hover box with the
 * red refusal text. It slides down over the tabs (and any pop-up), stays ~3s and fades; a tap
 * dismisses it early.
 */
function PhoneNotice({ skin, text, onClose }: PhoneNoticeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Size | null>(null);
  // the frame is drawn from sprites at a fixed size: measure the text first
  useLayoutEffect(() => {
    const element = ref.current;
    if (element) setBox({ w: element.offsetWidth, h: element.offsetHeight });
  }, [text]);
  const stage = useStage();
  const px = PHONE_NOTICE_PX;
  const maxW = Math.min(PHONE_NOTICE_MAX_W, stage.w - 30);
  const w = box?.w ?? maxW;
  return (
    <div
      className="abs phone-notice"
      role="status"
      onClick={onClose}
      style={{
        left: (stage.w - w) / 2,
        top: phoneGeometry(stage).line + 8,
        width: w,
        height: box?.h ?? 0,
        zIndex: 110,
        cursor: 'pointer',
      }}
    >
      {box ? <MenuFrame x={0} y={0} w={box.w} h={box.h} skin={skin} style={{ background: skin.panel }} /> : null}
      <div
        ref={ref}
        className="abs body-text"
        style={{
          left: 0,
          top: 0,
          width: 'max-content',
          maxWidth: maxW,
          padding: `${Math.round(px * 0.7)}px ${Math.round(px * 1.2)}px`,
          boxSizing: 'border-box',
          textAlign: 'center',
          fontSize: px,
          lineHeight: `${Math.round(px * 1.25)}px`,
          color: BAD,
          zIndex: 5,
          visibility: box ? 'visible' : 'hidden',
        }}
      >
        {text}
      </div>
    </div>
  );
}

// how long the loading screen shows before it offers Try again. Nothing is cancelled when it does:
// a slow connection's downloads carry on and still open the page (and pressing it keeps them too:
// only a download that has received nothing for STALLED_MS is given up: see retryLoad). By then
// every file that got no answer has been asked for again by itself (ask, in src/data/watch.ts).
const SLOW_LOAD_MS = 10_000;

/** The props of TryAgain. */
interface TryAgainProps {
  px: number; // the button's font size in px
  onClick: () => void; // what the button does when clicked
}

/** A Try again button in the planner's button style, for the loading and error screens. */
function TryAgain({ px, onClick }: TryAgainProps) {
  return (
    <button
      className="info-button"
      style={{ position: 'static', fontSize: px, padding: `${Math.round(px / 4)}px ${Math.round(px * 1.2)}px` }}
      onClick={onClick}
    >
      Try again
    </button>
  );
}

/**
 * The loading screen. After SLOW_LOAD_MS with no question on screen (the server list and the return
 * question wait on the player, not on a download) it offers Try again, which starts the load again
 * (retryLoad): a download that has gone quiet is given up and asked for anew, one still coming in
 * is kept. A download that never answers would otherwise hold the page here for good. After a
 * press it is offered again after the same wait.
 */
function LoadingScreen() {
  const stage = useStage();
  const waiting = useStore((s) => !s.serverAsk && !s.confirmDialog);
  const retryLoad = useStore((s) => s.retryLoad);
  const [tries, setTries] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const t = window.setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => window.clearTimeout(t);
  }, [waiting, tries]);
  // desktop: where it has always been; phones: the same place on their taller, narrower stage
  const top = stage.phone ? Math.round(stage.h * 0.46) : 520;
  const px = stage.phone ? 34 : 48;
  return (
    <>
      <TitleText className="abs" style={{ left: 0, right: 0, top, textAlign: 'center', fontSize: px }}>
        LOADING...
      </TitleText>
      {slow && waiting ? (
        <div className="abs" style={{ left: 0, right: 0, top: top + px * 2, textAlign: 'center' }}>
          <TryAgain
            px={stage.phone ? 20 : 24}
            onClick={() => {
              setTries((n) => n + 1);
              retryLoad();
            }}
          />
        </div>
      ) : null}
    </>
  );
}

/** The props of ErrorScreen. */
interface ErrorScreenProps {
  text: string; // what to say (the store's `error`)
}

/**
 * The game data wouldn't load: what happened, in plain words, and Try again (a failed download
 * isn't kept, so trying again really fetches again).
 */
function ErrorScreen({ text }: ErrorScreenProps) {
  const stage = useStage();
  const pad = stage.phone ? 24 : 200;
  return (
    <div
      className="abs body-text"
      style={{
        left: pad,
        top: stage.phone ? Math.round(stage.h * 0.3) : 400,
        width: stage.w - 2 * pad,
        fontSize: stage.phone ? 20 : 28,
        color: ISSUE,
      }}
    >
      {text}
      <div style={{ marginTop: 32 }}>
        <TryAgain
          px={stage.phone ? 20 : 24}
          onClick={() => {
            useStore.setState({ screenId: 'loading' });
            void useStore.getState().load();
          }}
        />
      </div>
    </div>
  );
}

/** Top-level router: loading, setup, the level-up screens and the build overview. */
export function App() {
  const { screenId, error, build, level, load, menuOpen, setMenu, setupAlignment } = useStore(
    useShallow((s) => ({
      screenId: s.screenId,
      error: s.error,
      build: s.build,
      level: s.level,
      load: s.load,
      menuOpen: s.menuOpen,
      setMenu: s.setMenu,
      setupAlignment: s.setupAlignment,
    })),
  );
  const finderOpen = useFinderOpen((s) => s.panelOpen);
  useEffect(() => {
    void load();
  }, [load]);
  // the set finder's pane belongs to the overview: leaving it closes the pane, so it can't come back on return
  useEffect(() => {
    if (screenId !== 'overview') closeSetFinder();
  }, [screenId]);
  const skin = SKINS[build ? skinOf(build.alignment) : 'hero'];
  // the setup screen picks its own track from the alignment being chosen
  useEffect(() => {
    if (screenId !== 'setup') setMusicSkin(screenId === 'loading' || screenId === 'error' ? null : skin.name);
  }, [screenId, skin.name]);

  const stageSkin = screenId === 'setup' ? SKINS[skinOf(setupAlignment)] : skin;
  let screenElement = null;
  if (screenId === 'loading') {
    screenElement = <LoadingScreen />;
  } else if (screenId === 'error') {
    screenElement = <ErrorScreen text={error ?? ''} />;
  } else if (screenId === 'setup') {
    screenElement = <Setup />;
  } else if (screenId === 'level' && level) {
    if (level.sub === 'slots') screenElement = <AddEnhancementSlot skin={skin} />;
    else if (level.sub === 'pool' || level.sub === 'epic')
      screenElement = <ChoosePoolSet skin={skin} kind={level.sub} />;
    else screenElement = <ChooseNewPower skin={skin} />;
    screenElement = (
      <>
        {screenElement}
        <StopButtons skin={skin} />
        <SideTotals skin={skin} />
      </>
    );
  } else if (screenId === 'overview') {
    screenElement = <Overview skin={skin} />;
  }
  return (
    <Stage skin={stageSkin}>
      {screenElement}
      {menuOpen ? <BuildMenu skin={stageSkin} onClose={() => setMenu(false)} /> : null}
      {finderOpen && screenId === 'overview' ? <FinderPanel skin={skin} /> : null}
      <Notice skin={stageSkin} />
      <ConfirmDialog />
      <ServerDialog />
      <Settings skin={stageSkin} />
      <Footer />
    </Stage>
  );
}

/**
 * The not-affiliated line along the bottom edge (two lines on a phone), naming the planner's
 * version and the server shown.
 */
function Footer() {
  const { phone } = useStage();
  const server = useStore((s) => serverById(s.serverId) ?? defaultServer());
  return (
    <div
      className="abs notice"
      style={{
        left: 10,
        right: 10,
        bottom: phone ? 3 : 4,
        textAlign: 'center',
        fontSize: phone ? 10.5 : 12,
        lineHeight: phone ? '12px' : undefined,
        opacity: 0.6,
      }}
    >
      Hate&apos;s CoH Planner {versionLabel()} -- not affiliated with or endorsed by NCSoft or {server.label}. City of
      Heroes data and art belong to their owners.
    </div>
  );
}
