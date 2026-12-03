import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../data/gamedata.ts';
import {
  defaultServer,
  serverById,
  serverInLink,
  serverOf,
  SERVERS,
  withServer,
  type GameServer,
} from '../../data/servers.ts';
import { importTarget, madeOnLabel, type GameVersion } from '../../data/versions.ts';
import { ALIGNMENTS, cleanName, hasWork, toAlignment, type Build } from '../../engine/build.ts';
import { fitToPatch } from '../../engine/migrate.ts';
import { parseEntryKey, type Issue } from '../../engine/rules.ts';
import { finishBuildTxt, isBuildTxt, readBuildTxt } from '../../io/buildtxt.ts';
import { describeImportFailure, noBuildSave, readBuildFile, unknownServer } from '../../io/importproblem.ts';
import { deleteBuild, listBuilds, saveBuild, savedName, saveFirstText, type SavedBuild } from '../../io/library.ts';
import {
  buildToMxDz,
  exportMbd,
  importParsed,
  loadMidsMap,
  mbdToChunk,
  notReadableOn,
  parseMidsText,
} from '../../io/mids.ts';
import { midsMadeOn } from '../../io/midspatches.ts';
import { decodeShare, shareLink } from '../../io/share.ts';
import { askOverRemembered, shareServer, useStore } from '../../state/store.ts';
import { useEscape } from '../escape.ts';
import { MenuFrame, SetTitle } from '../components/Chrome.tsx';
import type { Skin } from '../skin/skin.ts';
import { useStage } from '../components/Stage.tsx';
import { TitleText } from '../components/GameText.tsx';
import { safeFileName } from '../../io/filename.ts';
import { ATTENTION, MUTED_TEXT, PLAIN_TEXT } from '../skin/palette.ts';
import { closeOnOutsideClick } from '../outsideclick.ts';

// the absolute position of a menu button, in stage px
const buttonAt = (left: number, top: number) => ({ left, top, position: 'absolute' as const });

// the most gaps the "Imported, with gaps" list shows before "... and N more"
const MAX_GAP_LINES = 40;
// shown with every Mids export: the planner doesn't chase what Mids lacks
const MIDS_BEST_EFFORT =
  "Warning: Mids export is best effort. Mids doesn't have all of the game's powers and enhancements, so the build may not match in Mids.";

/** @return An issue as a line for the patch-move dialog ("Knockout Blow: Available at level 24"). */
function issueLine(gd: GameData, build: Build, i: Issue): string {
  const { kind, keyNumber } = parseEntryKey(i.key);
  const powerId = kind === 'pick' ? build.picks[keyNumber]?.power : kind === 'grant' ? keyNumber : undefined;
  return powerId !== undefined && gd.powerById.has(powerId) ? `${gd.power(powerId).dn}: ${i.message}` : i.message;
}

/** @return How an approximate version is made, for the note shown when a build opens on one. */
function approxNote(version: GameVersion, gd: GameData, all: GameVersion[]): string {
  const base = gd.core.manifest.approximate?.base;
  const baseLabel = all.find((x) => x.id === base)?.label ?? base ?? 'a later patch';
  return `Opened on ${version.label}: power levels from MidsReborn's database for that patch, everything else from ${baseLabel}.`;
}

/**
 * The reminder shown after each "Save in this browser": the planner has no server, so a saved build
 * lives only in this browser's site data, and clearing it (or a private window closing, or Safari's
 * 7-day limit on sites not visited) loses it. The page's address holds the whole build, so a
 * bookmark keeps it safe.
 *
 * @param touch Whether this is a phone or another touch screen (no keyboard shortcut to name there).
 * @return The dialog's title and text.
 */
export function saveReminder(touch: boolean): { title: string; text: string } {
  const how = touch ? "with your browser's menu" : '(Ctrl+D, or Cmd+D on a Mac)';
  return {
    title: 'Saved in this browser only',
    text:
      'This build is kept only in this browser on this device, not on any server. Clearing your browsing data (cookies and site data) erases it, and so can closing a private window, or Safari after 7 days without a visit.\n' +
      `Bookmark this page now ${how}: its address holds the whole build. Bookmark it again after you change the build.`,
  };
}

/**
 * The status line when the browser refuses a save, naming only ways to keep the build that the
 * menu offers for its server (Thunderspy has no Mids download).
 *
 * @param server The open build's server.
 * @return The message.
 */
export function saveFailedText(server: GameServer): string {
  const keep = server.midsDb ? 'Copy share link or Download Mids .mbd' : 'Copy share link';
  return `Couldn't save in this browser (it may be a private window, or out of space). Use ${keep} to keep the build.`;
}

/** The props of BuildMenu. */
interface BuildMenuProps {
  skin: Skin; // the skin the menu is drawn in
  onClose: () => void; // closes the menu (Escape, a click on the backdrop, and its Close button)
}

/** Save / load / share / Mids import-export, in the in-game skin. */
export function BuildMenu({ skin, onClose }: BuildMenuProps) {
  const { gd, build, loadBuild, versions } = useStore(
    useShallow((s) => ({ gd: s.gd, build: s.build, loadBuild: s.loadBuild, versions: s.versions })),
  );
  useEscape(onClose);
  const [saved, setSaved] = useState<SavedBuild[]>([]);
  const [text, setText] = useState('');
  const [from, setFrom] = useState<string | null>(null); // the file whose text is in the box (a drop), for messages
  const [status, setStatus] = useState<string[]>([]);
  const [dropping, setDropping] = useState(false); // a file is being dragged over the import box
  const stage = useStage();
  const { phone } = stage;
  // reloads the list of builds saved in this browser (an empty list when the library can't be read)
  const refresh = () =>
    listBuilds()
      .then(setSaved)
      .catch(() => setSaved([]));
  useEffect(() => {
    void refresh();
  }, []);
  if (!gd) return null;
  // the server shown (imports go to it) and the open build's own (exports are for it)
  const shown = serverById(gd.serverId) ?? defaultServer();
  const ofBuild = build ? (serverById(serverOf(build)) ?? defaultServer()) : shown;
  // what the import box takes on the shown server (Thunderspy has no Mids database and no /build_save)
  const takes = [
    'a share link',
    ...(shown.midsDb ? ['a Mids share code (|MBD; or |MxDz;)', '.mbd JSON'] : []),
    ...(shown.buildSave ? ['a /build_save file from the game (build.txt)'] : []),
  ];
  const fileKinds = [...(shown.midsDb ? ['.mbd'] : []), ...(shown.buildSave ? ['build.txt'] : [])];
  // sets the menu's status lines
  const say = (...lines: string[]) => setStatus(lines);
  // puts a text in the box and on the clipboard, and says which (or that only the box has it)
  const copy = async (s: string, what: string) => {
    setText(s);
    try {
      await navigator.clipboard.writeText(s);
      say(`${what} copied to the clipboard.`);
    } catch {
      say(`${what} is in the box below (clipboard not available).`);
    }
  };
  // saves a text as a JSON file named `name` (made safe for a file name)
  const download = (name: string, content: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    a.download = safeFileName(name);
    a.click();
    URL.revokeObjectURL(a.href);
  };
  /**
   * Tell the user why an import failed, in the dialog and on the menu's status line.
   *
   * @param e What was thrown (an ImportProblem, or a fault on our side: a generic message).
   * @param lead How the message starts, naming what was imported.
   */
  const fail = async (e: unknown, lead: string) => {
    const f = describeImportFailure(e, lead);
    say(...f.text.split('\n'));
    await useStore.getState().tell({ title: f.title, text: f.text });
  };
  /** A file dropped on the import box: its text goes into the box, to check before importing. */
  const dropFile = (f: File) => {
    readBuildFile(f).then(
      (s) => {
        setText(s);
        setFrom(f.name);
        say(`"${f.name}" is in the box. Import pasted text opens it.`);
      },
      (e: unknown) => void fail(e, `Couldn't import "${f.name}"`),
    );
  };
  /**
   * Open an imported build, then say what couldn't be brought over, if anything (the menu closes
   * when a build opens, so that goes to the dialog).
   *
   * @param toOpen The build.
   * @param gaps What the import couldn't bring over, worded for the user.
   */
  const open = async (toOpen: Build, gaps: string[]) => {
    await useStore.getState().openBuild(toOpen);
    const name = cleanName(toOpen.name) ? `"${cleanName(toOpen.name)}"` : 'The build';
    // a damaged file can report thousands: list the first ones and how many more
    const lines =
      gaps.length > MAX_GAP_LINES
        ? [...gaps.slice(0, MAX_GAP_LINES), `... and ${gaps.length - MAX_GAP_LINES} more`]
        : gaps;
    if (gaps.length)
      void useStore.getState().tell({
        title: 'Imported, with gaps',
        text: `${name} is open, but some of it couldn't be brought over:`,
        lines,
      });
  };
  /**
   * The browser refused to save or delete (a private window, storage full or switched off): say so
   * instead of leaving the user to think the build was kept.
   */
  const storageFailed = (e: unknown, what: 'saved' | 'deleted') => {
    console.error(`saved builds: ${what}`, e);
    say(what === 'saved' ? saveFailedText(ofBuild) : "Couldn't delete that build: this browser's storage refused.");
  };
  /**
   * Save the open build in this browser, then remind the player that only this browser has it. A
   * saved build of the same name is replaced, or kept beside it, as the player chooses.
   */
  const saveHere = async (toSave: Build) => {
    let id: number | undefined;
    const name = savedName(toSave);
    // those of that name, newest first (as the list is); unreadable storage: the save says so below
    const named = await listBuilds().then(
      (all) => all.filter((s) => s.name === name),
      () => [],
    );
    const same = named[0];
    if (same) {
      // several of that name (kept both before): Replace overwrites the newest, and says so
      const which =
        named.length > 1
          ? `${named.length} builds named "${cleanName(name)}" are already saved in this browser. Replace the newest one`
          : `A build named "${cleanName(name)}" is already saved in this browser. Replace it`;
      const answer = await useStore.getState().askThreeWay({
        title: 'Replace the saved build?',
        text: `${which} with this one, or keep both?`,
        okLabel: 'Replace',
        altLabel: 'Keep both',
      });
      if (answer === 'ok') id = same.id;
      else if (answer !== 'alt') {
        if (answer === 'cancel') say('Not saved.');
        return;
      }
    }
    return saveBuild(toSave, id).then(
      () => {
        void refresh();
        say('Saved in this browser.');
        // a tablet held sideways gets the desktop layout but has no Ctrl+D either
        void useStore.getState().tell(saveReminder(phone || matchMedia('(pointer: coarse)').matches));
      },
      (e: unknown) => storageFailed(e, 'saved'),
    );
  };
  /**
   * The open build's own game data and Mids map, for exports: New Build's version picker may be
   * showing another version, and the build must be written out against the data it was made on.
   */
  const buildData = async () => {
    const store = useStore.getState();
    const current = store.build!;
    const bgd =
      store.gd && store.gd.core.manifest.dataVersion === current.dataVersion
        ? store.gd
        : await store.dataForVersion(current.dataVersion);
    return { bgd, map: await loadMidsMap(bgd) };
  };
  /** Mids is an untrusted reference: a failed export says so instead of failing silently. */
  const midsFailed = (e: unknown) => say(`Mids export failed: ${e instanceof Error ? e.message : String(e)}`);
  /**
   * Ask before a loaded or imported build replaces the player's work: the open build when it has
   * any, or, with none open, the build this browser still remembers (askOverRemembered).
   */
  const replaceOk = async (incoming: string) => {
    // an imported name isn't checked yet: shown as the planner would keep it
    const loading = `Loading ${cleanName(incoming) ? `"${cleanName(incoming)}"` : 'this build'}`;
    // the build open now: an import waits on other questions and downloads before it gets here
    const current = useStore.getState().build;
    if (!current) return (await askOverRemembered('Replace your last build?', loading, 'Replace')) === 'go';
    if (!hasWork(current)) return true;
    const keep = await saveFirstText(current);
    return useStore.getState().askConfirm({
      title: 'Replace the current build?',
      text: `${loading} replaces ${current.name ? `"${current.name}"` : 'your current build'}.${keep}`,
      okLabel: 'Replace',
    });
  };
  /**
   * Import a share link or any Mids text. A Mids build opens on the game patch it was made on when
   * the planner carries it; otherwise on the nearest newer patch (else the newest), after the user
   * agrees to the swaps that fit it there (listed before, and kept on the overview after).
   */
  const doImport = async (source: string, file?: string) => {
    try {
      const t = source.trim();
      const m = /#b=([A-Za-z0-9_-]+)/.exec(t);
      if (m) {
        // a link's address names its server (/HatesCoHPlanner/Homecoming/#b=...); a bare code is the
        // server's its game version belongs to (Homecoming's for a code from before servers)
        const named = serverInLink(t, import.meta.env.BASE_URL, location.host);
        if (named.unknown) throw unknownServer(named.unknown);
        const decoded = await decodeShare(m[1]!);
        const linked = withServer(decoded, shareServer(named, decoded.dataVersion));
        if (!(await replaceOk(linked.name))) return;
        await open(linked, []);
        return;
      }
      if (isBuildTxt(t)) {
        if (!shown.buildSave)
          throw noBuildSave(
            shown,
            SERVERS.filter((s) => s.buildSave),
          );
        await importBuildTxt(t);
        return;
      }
      const store = useStore.getState();
      // a server MidsReborn has no database for reads share links only: Mids text is refused as
      // that, anything else as text the planner doesn't read there
      if (!shown.midsDb) throw notReadableOn(shown, t);
      const parsed = await parseMidsText(t);
      const made = parsed.kind === 'mbd' ? midsMadeOn(parsed.mbd) : undefined;
      const { version, move } = versions ? importTarget(versions, made) : { version: undefined, move: false };
      const tgd = version ? await store.dataForVersion(version.id) : gd;
      const result = await importParsed(tgd, await loadMidsMap(tgd), parsed);
      let imported = result.build;
      let changes: string[] = [];
      if (move && made && version) {
        const fit = fitToPatch(tgd, imported);
        const still = fit.remaining.map((i) => `Still flagged: ${issueLine(tgd, fit.build, i)}`);
        const ok = await store.askConfirm({
          title: `Open on ${version.label}?`,
          text:
            `This build was made on ${madeOnLabel(made)}, which the planner doesn't carry. It can open on ${version.label}, the nearest patch it has` +
            (fit.changes.length
              ? ', with these changes (powers keep their slots and enhancements):'
              : still.length
                ? ':'
                : '. No changes are needed.'),
          lines: [...fit.changes, ...still],
          okLabel: 'Open',
        });
        if (!ok) {
          say('Import cancelled.');
          return;
        }
        imported = fit.build;
        changes = fit.changes;
      }
      if (!(await replaceOk(imported.name))) return;
      await open(imported, result.warnings);
      if (changes.length && version)
        useStore.getState().setPatchNotes({ title: `Changes for ${version.label}`, lines: changes });
      // loading a build closes this menu, so the note on approximate data goes to the notice line
      if (version?.approx) useStore.getState().notify(approxNote(version, tgd, versions?.versions ?? []));
    } catch (e) {
      await fail(e, file ? `Couldn't import "${file}"` : "Couldn't import the pasted text");
    }
  };
  /**
   * Import Homecoming's /build_save file. It is written by the live game, so it opens on the
   * newest version; the file holds no alignment and no slot levels, so the user picks the
   * alignment and the build type (Leveling only when the slots could have come from leveling, and
   * never for an archetype planned as Respec only).
   */
  const importBuildTxt = async (t: string) => {
    const store = useStore.getState();
    const tgd = versions ? await store.dataForVersion(versions.default) : gd;
    const imp = readBuildTxt(tgd, t);
    const chosen = await store.askChoices({
      title: 'Import a /build_save file',
      text: `${imp.summary}.\nThe file doesn't record the alignment, or the level each enhancement slot was added at.`,
      okLabel: 'Import',
      choices: [
        { label: 'Alignment', options: ALIGNMENTS.map((a) => ({ id: a, label: a })), value: 'Hero' },
        {
          label: 'Build type',
          options: [
            { id: 'respec', label: 'Respec' },
            { id: 'leveling', label: 'Leveling', ...(imp.leveledBlock ? { block: imp.leveledBlock } : {}) },
          ],
          value: 'respec',
        },
      ],
    });
    if (!chosen) {
      say('Import cancelled.');
      return;
    }
    const imported = finishBuildTxt(tgd, imp, { alignment: toAlignment(chosen[0]), respec: chosen[1] !== 'leveling' });
    if (!(await replaceOk(imported.name))) return;
    await open(imported, imp.warnings);
  };

  // Desktop: two columns. Phone: the whole screen, the same two sections stacked in one scrolling column.
  const W = stage.w;
  const bottom = stage.h - 36; // phones: clear of the not-affiliated line
  const closeY = bottom - 14 - 56;
  const L = phone
    ? {
        frame: [6, 6, W - 12, bottom - 6],
        title: [18, 18],
        wrap: {
          position: 'absolute' as const,
          left: 18,
          top: 70,
          width: W - 36,
          height: closeY - 10 - 70,
          overflowY: 'auto' as const,
        },
      }
    : { frame: [250, 80, 1500, 960], title: [290, 100], wrap: undefined };
  // the left column's rows (stage px from its top): finger-sized and further apart on phones
  const row = (i: number) => (phone ? 44 + i * 66 : 40 + i * 60);
  const IMPORT_Y = phone ? row(5) + 16 : 360;
  const BOX_Y = IMPORT_Y + 40;
  const BOX_H = phone ? 190 : 230;
  const leftStyle = phone
    ? { position: 'relative' as const, width: W - 40, height: BOX_Y + BOX_H + 90, fontSize: 18, color: PLAIN_TEXT }
    : { left: 290, top: 170, width: 640, fontSize: 18, color: PLAIN_TEXT };
  const rightStyle = phone
    ? { position: 'relative' as const, width: W - 40, marginTop: 10 }
    : { left: 980, top: 170, width: 730 };
  const listButton = { position: 'static' as const, height: phone ? 48 : 32 };
  return (
    <div className="overlay" {...closeOnOutsideClick(onClose)}>
      <div onClick={(e) => e.stopPropagation()}>
        <MenuFrame
          x={L.frame[0]!}
          y={L.frame[1]!}
          w={L.frame[2]!}
          h={L.frame[3]!}
          r25
          skin={skin}
          style={{ background: skin.panel }}
        />
        <SetTitle x={L.title[0]!} y={L.title[1]!} size={phone ? 28 : 36} text="Build menu" skin={skin} />
        <div style={L.wrap}>
          <div className={phone ? 'body-text' : 'abs body-text'} style={leftStyle}>
            <TitleText style={{ fontSize: 22 }}>THIS BUILD</TitleText>
            {build ? (
              <>
                <div style={buttonAt(0, row(0))}>
                  <button className="info-button" style={{ position: 'static' }} onClick={() => void saveHere(build)}>
                    Save in this browser
                  </button>
                </div>
                <div style={buttonAt(0, row(1))}>
                  <button
                    className="info-button"
                    style={{ position: 'static' }}
                    onClick={() => void shareLink(build).then((l) => copy(l, 'Share link'))}
                  >
                    Copy share link
                  </button>
                </div>
                {ofBuild.midsDb ? (
                  <>
                    <div style={buttonAt(0, row(2))}>
                      <button
                        className="info-button"
                        style={{ position: 'static' }}
                        onClick={() =>
                          void buildData()
                            .then(async ({ bgd, map }) => {
                              const { mbd, warnings } = exportMbd(bgd, map, build, await shareLink(build));
                              download(`${build.name || 'build'}.mbd`, JSON.stringify(mbd, null, 2));
                              say('Mids .mbd downloaded.', MIDS_BEST_EFFORT, ...warnings.map((w) => `Warning: ${w}`));
                            })
                            .catch(midsFailed)
                        }
                      >
                        Download Mids .mbd
                      </button>
                    </div>
                    <div style={buttonAt(0, row(3))}>
                      <button
                        className="info-button"
                        style={{ position: 'static' }}
                        onClick={() =>
                          void buildData()
                            .then(async ({ bgd, map }) => {
                              const { mbd, warnings } = exportMbd(bgd, map, build, await shareLink(build));
                              await copy(await mbdToChunk(mbd), 'Mids share code');
                              setStatus((s) => [...s, MIDS_BEST_EFFORT, ...warnings.map((w) => `Warning: ${w}`)]);
                            })
                            .catch(midsFailed)
                        }
                      >
                        Copy Mids share code
                      </button>
                    </div>
                    <div style={buttonAt(0, row(4))}>
                      <button
                        className="info-button"
                        style={{ position: 'static' }}
                        onClick={() =>
                          void buildData()
                            .then(async ({ bgd, map }) => {
                              const { text: midsCode, warnings } = await buildToMxDz(bgd, map, build);
                              await copy(midsCode, 'Legacy Mids (MxDz) code');
                              setStatus((s) => [...s, MIDS_BEST_EFFORT, ...warnings.map((w) => `Warning: ${w}`)]);
                            })
                            .catch(midsFailed)
                        }
                      >
                        Copy legacy MxDz code
                      </button>
                    </div>
                  </>
                ) : (
                  // no Mids database for this server (Thunderspy): say so where the Mids buttons would be
                  <div
                    style={{ ...buttonAt(0, row(2)), color: MUTED_TEXT, fontSize: 16, maxWidth: phone ? W - 40 : 600 }}
                  >
                    MidsReborn has no {ofBuild.label} database, so {ofBuild.label} builds can't go to Mids. Share them
                    with the share link.
                  </div>
                )}
              </>
            ) : (
              <div style={{ marginTop: 40 }}>No build yet.</div>
            )}
            <TitleText style={{ ...buttonAt(0, IMPORT_Y), fontSize: 22 }}>IMPORT</TitleText>
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setFrom(null);
              }}
              // a dropped file fills the box; dragged text keeps the browser's own handling
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setDropping(true);
              }}
              onDragLeave={() => setDropping(false)}
              onDrop={(e) => {
                setDropping(false);
                const f = e.dataTransfer.files[0];
                if (!f) return;
                e.preventDefault();
                dropFile(f);
              }}
              placeholder={`Paste ${takes.length > 1 ? `${takes.slice(0, -1).join(', ')}, or ${takes[takes.length - 1]}` : takes[0]}.${fileKinds.length ? ' Or drop a file here.' : ''}`}
              style={{
                position: 'absolute',
                left: 0,
                top: BOX_Y,
                width: phone ? W - 40 : 620,
                height: BOX_H,
                boxSizing: phone ? 'border-box' : undefined,
                background: dropping ? '#001a3a' : '#000',
                color: PLAIN_TEXT,
                border: `2px ${dropping ? 'dashed #9fd0ff' : `solid ${skin.menuBorder}`}`,
                borderRadius: 10,
                padding: 10,
                fontSize: 14,
              }}
            />
            <div style={buttonAt(0, BOX_Y + BOX_H + 20)}>
              <button
                className="info-button"
                style={{ position: 'static' }}
                onClick={() => void doImport(text, from ?? undefined)}
                disabled={!text.trim()}
              >
                Import pasted text
              </button>
              {fileKinds.length ? (
                <label
                  className="info-button"
                  style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', marginLeft: 12 }}
                >
                  Open {fileKinds.join(' or ')}
                  <input
                    type="file"
                    accept={[...(shown.midsDb ? ['.mbd', '.json'] : []), ...(shown.buildSave ? ['.txt'] : [])].join(
                      ',',
                    )}
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = ''; // the same file can be picked again
                      if (f)
                        readBuildFile(f).then(
                          (s) => doImport(s, f.name),
                          (error: unknown) => fail(error, `Couldn't import "${f.name}"`),
                        );
                    }}
                  />
                </label>
              ) : null}
            </div>
          </div>
          <div className={phone ? '' : 'abs'} style={rightStyle}>
            <TitleText style={{ fontSize: 22 }}>SAVED IN THIS BROWSER</TitleText>
            <div className="scroll-y body-text" style={{ height: phone ? 340 : 470, marginTop: 10, fontSize: 18 }}>
              {saved.length === 0 ? <div style={{ color: MUTED_TEXT }}>Nothing saved yet.</div> : null}
              {saved.map((s) => (
                <div
                  key={s.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '6px 0',
                    borderBottom: '1px solid #123',
                  }}
                >
                  <span style={{ flex: 1, color: PLAIN_TEXT }}>
                    {/* the list holds every server's builds: another server's archetype is named by
                        its server instead */}
                    {s.name}{' '}
                    <span style={{ color: MUTED_TEXT, fontSize: 14 }}>
                      (
                      {serverOf(s.build) === gd.serverId
                        ? gd.archetypeById.get(s.at)?.dn
                        : (serverById(serverOf(s.build))?.label ?? serverOf(s.build))}
                      , {new Date(s.saved).toLocaleString()})
                    </span>
                  </span>
                  <button
                    className="info-button"
                    style={listButton}
                    onClick={() =>
                      void replaceOk(s.name).then(async (ok) => {
                        if (ok && (await loadBuild(s.build))) say(`Loaded "${s.name}".`);
                      })
                    }
                  >
                    Load
                  </button>
                  <button
                    className="info-button"
                    style={listButton}
                    onClick={() => void deleteBuild(s.id!).then(refresh, (e: unknown) => storageFailed(e, 'deleted'))}
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
            <div
              className="scroll-y body-text"
              style={{
                height: phone ? 160 : 270,
                marginTop: 20,
                fontSize: 15,
                color: ATTENTION,
                whiteSpace: 'pre-line',
              }}
            >
              {status.join('\n')}
            </div>
          </div>
        </div>
        <button
          className="info-button"
          style={phone ? { left: (W - 140) / 2, top: closeY, width: 140 } : { left: 1600, top: 985 }}
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </div>
  );
}
