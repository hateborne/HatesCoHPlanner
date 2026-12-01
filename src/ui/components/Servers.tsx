import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DEFAULT_SERVER, defaultServer, serverById, serverOf, SERVERS, type GameServer } from '../../data/servers.ts';
import { hasWork, skinOf } from '../../engine/build.ts';
import { saveFirstText } from '../../io/library.ts';
import { lastServer } from '../../state/lastserver.ts';
import { CONTINUE_BUILD, useStore, type ResumeLabel } from '../../state/store.ts';
import { useEscape } from '../escape.ts';
import { pressKeys } from '../press.ts';
import { SKINS } from '../skin/skin.ts';
import { play } from '../sound.ts';
import { MenuFrame, SetTitle } from './Chrome.tsx';
import { SELECT } from './OriginAlignment.tsx';
import { useStage } from './Stage.tsx';
import { POPUP_LAYER } from '../floating.ts';
import { BACKDROP_DIM, MUTED_TEXT, PLAIN_TEXT } from '../skin/palette.ts';

/** @return A server's logo URL. */
const logoSource = (server: GameServer) => `${import.meta.env.BASE_URL}${server.logo}`;

/**
 * Open the server list from the logo on New Build, and show the server picked there. A build in
 * the background can't come along (its archetype and sets may not exist on the other server), so
 * the switch clears it, after asking. Picking the server already shown changes nothing.
 */
async function switchServer(): Promise<void> {
  const store = useStore.getState();
  // only New Build switches (an open list, a first visit's above all, is never replaced)
  if (store.serverAsk || store.screenId !== 'setup') return;
  const id = await store.askServer(/*cancellable=*/ true, store.serverId);
  const to = serverById(id ?? undefined);
  const { build, serverId, askConfirm, selectServer } = useStore.getState();
  if (!to || to.id === serverId) return;
  // a build with nothing in it (left on its first power screen) is cleared without asking
  if (build && hasWork(build)) {
    const from = serverById(serverOf(build))?.label ?? 'another server';
    const keep = await saveFirstText(build, 'Saved builds / Import');
    const ok = await askConfirm({
      title: `Switch to ${to.label}?`,
      text: `This clears ${build.name ? `"${build.name}"` : 'your current build'}: it is a ${from} build and can't move to another server.${keep}`,
      okLabel: 'Switch',
    });
    if (!ok) return;
  }
  await selectServer(to.id);
}

/** The props of ServerLogo. */
interface ServerLogoProps {
  x: number; // its box's left edge, in stage px
  y: number; // its box's top edge
  w: number; // its box's width
  h: number; // its box's height
  onChoose?: () => void; // called when a click on it (New Build only) opens the server list
}

/**
 * The shown server's logo, on every screen. On New Build it is also the server selector: a click
 * (or Enter / Space) opens the server list. Elsewhere it only shows the server: a build's
 * archetype and power sets may not exist on another one. Desktop draws it in the bottom bar beside
 * the planner's switches, phones at the top of the menu pane.
 */
export function ServerLogo({ x, y, w, h, onChoose }: ServerLogoProps) {
  const server = useStore((s) => serverById(s.serverId) ?? defaultServer());
  const active = useStore((s) => s.screenId === 'setup');
  // a click on the logo: tells the screen, then opens the server list
  const open = () => {
    onChoose?.();
    void switchServer();
  };
  const help = active ? `Game server: ${server.label}. Click to choose a server.` : `Game server: ${server.label}`;
  return (
    <div
      className={`abs server-logo${active ? ' active' : ''}`}
      title={help}
      {...(active ? { onClick: open, ...pressKeys(open, undefined, help) } : { role: 'img', 'aria-label': help })}
      style={{ left: x, top: y, width: w, height: h, cursor: active ? 'pointer' : 'default', zIndex: 40 }}
    >
      <img
        src={logoSource(server)}
        alt={server.label}
        draggable={false}
        style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
      />
    </div>
  );
}

// desktop tile (stage px): the logo box and the gap between tiles
const TILE = { w: 300, h: 150, gap: 28 };
// phone tile: one per row, as wide as the panel allows
const PHONE_TILE_H = 170;

/**
 * The server list (askServer): each server's logo as a tile, side by side (stacked on phones). A
 * first visit opens it once the site carries more than one server; the logo opens it any time.
 * The server last shown in this browser (else the default) starts highlighted on a first visit, the
 * shown server when switching. Enter or Space (or a first visit's OK) takes the highlighted one,
 * the arrow keys move the highlight and a click picks a tile; hovering only lights a tile up, so
 * the pointer crossing one on its way to OK changes nothing. Escape cancels a switch; a first visit
 * can't be left without a server, so there it takes the preselected one.
 *
 * A page load after a long break (`resume`) shows the same list with a Continue button for the last
 * build in place of OK. Continue starts highlighted (Enter and Escape take it); the arrow keys move
 * between it and the tiles, and a tile starts a new build on its server.
 */
export function ServerDialog() {
  const ask = useStore(
    useShallow((s) =>
      s.serverAsk
        ? { cancellable: s.serverAsk.cancellable, preselect: s.serverAsk.preselect, resume: s.serverAsk.resume }
        : null,
    ),
  );
  return ask ? <ServerList cancellable={ask.cancellable} preselect={ask.preselect} resume={ask.resume} /> : null;
}

/** The props of ServerList. */
interface ServerListProps {
  cancellable: boolean; // whether Escape cancels the switch (else it takes Continue when `resume` is given, or the preselected server)
  preselect: string; // the id of the server that starts highlighted
  resume?: ResumeLabel; // the last build's labels: given, the list shows a Continue button for it
}

/** The open server list (mounted per opening, so each starts on its own highlighted server). */
function ServerList({ cancellable, preselect, resume }: ServerListProps) {
  const { close, shown, alignment, hasBuild } = useStore(
    useShallow((s) => ({
      close: s.closeServerAsk,
      shown: s.serverId,
      alignment: s.build?.alignment,
      hasBuild: !!s.build && hasWork(s.build),
    })),
  );
  const stage = useStage();
  const serverCount = SERVERS.length;
  // the highlight: a tile's index, or n for the Continue button (a return after a long break)
  const items = resume ? serverCount + 1 : serverCount;
  const first = Math.max(
    0,
    SERVERS.findIndex((s) => s.id === preselect),
  );
  const [hi, setHi] = useState(resume ? serverCount : first);
  // the server this browser last showed, named in a first visit's list (read once per opening)
  const [last] = useState(() => lastServer()?.id);
  const tiles = useRef<(HTMLDivElement | null)[]>([]);
  const resumeRef = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // answers the list with server i (or Continue when i is the extra last item), after the select sound
  const chooseServer = (i: number) => {
    const id = resume && i === serverCount ? CONTINUE_BUILD : SERVERS[i]?.id;
    if (!id) return;
    play(SELECT[0]!);
    close(id);
  };
  useEscape(() => (cancellable ? close(null) : chooseServer(resume ? serverCount : first)));
  // the keyboard focus follows the highlight
  useEffect(() => {
    (hi < serverCount ? tiles.current[hi] : resumeRef.current)?.focus();
  }, [hi, serverCount]);
  // Enter / Space / arrows belong to the list wherever the focus is: caught before anything else
  // (capture on window, ahead of React's handlers) so nothing behind the dialog acts on them
  useEffect(() => {
    /**
     * Moves the highlight with the arrow keys and picks the highlighted item with Enter or Space.
     *
     * @param e The key press, caught on the window before anything else sees it.
     */
    const onKey = (e: KeyboardEvent) => {
      const keys = ['Enter', ' ', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
      if (!keys.includes(e.key)) return; // Escape and Tab go on as usual
      // the dialog's own buttons (Cancel, OK, Continue) answer their own Enter and Space
      const own = e.target instanceof HTMLButtonElement && root.current?.contains(e.target);
      if (own && (e.key === 'Enter' || e.key === ' ')) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return; // a key held down from opening the list (Enter on the logo) picks nothing
      if (e.key === 'Enter' || e.key === ' ') chooseServer(hi);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') setHi((hi + 1) % items);
      else setHi((hi + items - 1) % items);
    };
    window.addEventListener('keydown', onKey, /*capture=*/ true);
    return () => window.removeEventListener('keydown', onKey, /*capture=*/ true);
  });

  const { phone } = stage;
  const skin = SKINS[alignment ? skinOf(alignment) : 'hero'];
  const pad = phone ? 24 : 40;
  const textTop = phone ? 76 : 90;
  const textH = phone ? 150 : 104; // ~3 lines of the text
  const labelH = 40; // the name line under each logo
  const w = phone ? stage.w - 24 : Math.max(760, serverCount * TILE.w + (serverCount - 1) * TILE.gap + 2 * pad);
  const tileW = phone ? w - 2 * pad : TILE.w;
  const tileH = phone ? PHONE_TILE_H : TILE.h;
  const rowsH = phone ? serverCount * (tileH + labelH) + (serverCount - 1) * 16 : tileH + labelH;
  const buttonH = phone ? 100 : 90; // Cancel when switching, OK on a first visit, Continue after a break
  const h = textTop + textH + rowsH + buttonH;
  const x = (stage.w - w) / 2;
  const y = Math.max(12, (stage.h - h) / 2);
  const fallbackServer = defaultServer();
  const text = cancellable
    ? SERVERS.length > 1
      ? `Each server has its own archetypes, powers and enhancements, so picking another server clears the archetype and power sets chosen here${hasBuild ? ', and your current build (you are asked first)' : ''}.`
      : `The planner covers ${fallbackServer.label} for now. Other servers are added once their game data is in.`
    : `Which server do you play on? Each server has its own powers and enhancements.${resume ? '\nPick one to start a new build, or continue where you left off.' : ''}`;
  const rowTop = y + textTop + textH;
  const rowLeft = phone ? x + pad : x + (w - (serverCount * TILE.w + (serverCount - 1) * TILE.gap)) / 2;
  const buttonW = Math.min(170, (w - 72) / 2);
  return (
    <div
      {...POPUP_LAYER}
      ref={root}
      className="abs"
      role="dialog"
      aria-label="Choose a server"
      style={{ left: 0, top: 0, width: stage.w, height: stage.h, zIndex: 106, background: BACKDROP_DIM }}
    >
      <MenuFrame x={x} y={y} w={w} h={h} r25 skin={skin} style={{ background: skin.panel }} />
      <SetTitle skin={skin} x={x + (phone ? 22 : 36)} y={y + 26} size={phone ? 26 : 28} text="Choose a Server" />
      <div
        className="abs body-text"
        style={{
          left: x + pad,
          top: y + textTop,
          width: w - 2 * pad,
          fontSize: 19,
          lineHeight: 1.35,
          color: PLAIN_TEXT,
          whiteSpace: 'pre-line',
        }}
      >
        {text}
      </div>
      {SERVERS.map((server, i) => {
        const tx = phone ? rowLeft : rowLeft + i * (TILE.w + TILE.gap);
        const ty = phone ? rowTop + i * (tileH + labelH + 16) : rowTop;
        const on = i === hi;
        const note = cancellable
          ? server.id === shown
            ? ' (current)'
            : ''
          : server.id === (last ?? DEFAULT_SERVER)
            ? last
              ? ' (last used)'
              : ' (default)'
            : '';
        return (
          <div key={server.id}>
            <div
              ref={(element) => {
                tiles.current[i] = element;
              }}
              className={`abs server-tile${on ? ' on' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={`${server.label}${note}`}
              data-testid={`server:${server.id}`}
              onClick={() => chooseServer(i)}
              onFocus={() => setHi(i)}
              style={{ left: tx, top: ty, width: tileW, height: tileH }}
            >
              <img
                src={logoSource(server)}
                alt=""
                draggable={false}
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
              />
            </div>
            <div
              className="abs body-text"
              style={{
                left: tx,
                top: ty + tileH + 8,
                width: tileW,
                textAlign: 'center',
                fontSize: 19,
                color: on ? '#ffffff' : MUTED_TEXT,
              }}
            >
              {server.label}
              {note}
            </div>
          </div>
        );
      })}
      <div
        className="abs"
        style={{ left: x, top: y + h - (phone ? 84 : 72), width: w, display: 'flex', justifyContent: 'center' }}
      >
        {cancellable ? (
          <button
            className="info-button"
            style={{ position: 'static', width: buttonW, padding: 0 }}
            onClick={() => close(null)}
          >
            Cancel
          </button>
        ) : resume ? (
          <button
            ref={resumeRef}
            className={`info-button server-continue${hi === serverCount ? ' on' : ''}`}
            data-testid="server:continue"
            title={`${resume.build} ${resume.serverLabel}`}
            aria-label={`${resume.build} ${resume.serverLabel}`}
            style={{ position: 'static', maxWidth: w - 2 * pad, padding: '0 28px' }}
            onFocus={() => setHi(serverCount)}
            onClick={() => chooseServer(serverCount)}
          >
            {/* a long build name is cut short; the server it continues on always shows */}
            <span className="server-continue-build">{resume.build}</span>
            <span className="server-continue-server">{resume.serverLabel}</span>
          </button>
        ) : (
          <button
            className="info-button"
            data-testid="server:ok"
            style={{ position: 'static', width: buttonW, padding: 0 }}
            onClick={() => chooseServer(hi)}
          >
            OK
          </button>
        )}
      </div>
    </div>
  );
}
