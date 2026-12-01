/**
 * App state: loaded game data, the build, and the level-up flow (wizard or editing one level
 * from the overview). Screens read from here and call these actions; the rules live in engine/.
 */
import { create } from 'zustand';
import { loadGameData, type GameData } from '../data/gamedata.ts';
import {
  dataRoot,
  DEFAULT_SERVER,
  defaultServer,
  serverById,
  serverFromPath,
  serverHref,
  serverOf,
  SERVERS,
  versionServer,
  withServer,
  type GameServer,
} from '../data/servers.ts';
import {
  loadVersions,
  missingVersionNote,
  normalizeVersion,
  resolveVersion,
  type GameVersion,
  type GameVersions,
} from '../data/versions.ts';
import { STALLED_MS, Watch } from '../data/watch.ts';
import {
  addSlot,
  laterPick,
  moveLater,
  raiseToCap,
  rebookRespecSlots,
  setPick,
  swapPick,
  takeEarlier,
  type SwapBoost,
} from '../engine/actions.ts';
import { boostName } from '../engine/enhance.ts';
import { cleanName, cloneBuild, hasWork, newBuild, type Alignment, type Build } from '../engine/build.ts';
import { BuildRules, buildPairProblem, levelUpRespec, MAX_LEVEL } from '../engine/rules.ts';
import { checkBuild, type Checked } from '../engine/validate.ts';
import { levelSteps, lowestFreeLevels, respecSteps, stepSlotLevels, type LevelStep } from '../engine/schedule.ts';
import { describeImportFailure, ImportProblem, refusedBuild, unknownServer, wrongServer } from '../io/importproblem.ts';
import { saveFirstText } from '../io/library.ts';
import { decodeShare, encodeShare } from '../io/share.ts';
import { lastServer, rememberServer } from './lastserver.ts';
import { returning, trackUse } from './lastused.ts';
import { tabTitle } from './tabtitle.ts';

/** The screen the stage shows: the loading and error screens, New Build (setup), a level-up step, or the overview. */
export type ScreenId = 'loading' | 'error' | 'setup' | 'level' | 'overview';

/** The changes made when an import was moved to another game patch, kept on the overview until dismissed. */
export interface PatchNotes {
  title: string; // "Changes for Issue 28, Page 4"
  lines: string[]; // one change per line, "before -> after"
}
/** One row of options in the planner's dialog (askChoices); one option is always picked. */
export interface DialogChoice {
  label: string; // the row's heading ("Alignment")
  options: { id: string; label: string; block?: string }[]; // block: why it can't be picked (greyed, reason shown)
  value: string; // the picked option's id
}
/** Hover tooltips: Enabled (description / slot details; Shift shows Advanced), Advanced, Disabled. */
export type TooltipMode = 'enabled' | 'advanced' | 'disabled';
export const TOOLTIP_MODES: TooltipMode[] = ['enabled', 'advanced', 'disabled'];
/** The part of a level-up step on screen: a power pick, a pool or epic set picker, or the slot screen. */
export type LevelSub = 'power' | 'pool' | 'epic' | 'slots';

/** A list under a dialog's text, with the line that introduces it (askConfirm's `sections`). */
export interface DialogSection {
  heading: string; // the line above the list ("will drop the following enhancements:")
  lines: string[]; // one item per line, drawn as a bullet
}

/**
 * A phrase in a dialog's text that opens a page in a new tab (an address in the planner's own code,
 * never one from a build or file).
 */
export interface DialogLink {
  phrase: string; // the words in the text to link (the first time they appear)
  href: string; // https address
}

/**
 * Where the level-up flow is and what the user has chosen but not yet confirmed: the wizard
 * (a new build, level by level) or the editing of one level from the overview.
 */
export interface LevelContext {
  step: number; // index into levelSteps()
  pickInStep: number; // which of the step's picks (level 1 has two)
  mode: 'wizard' | 'edit';
  sub: LevelSub;
  base: Build; // build without this level's choice
  orig: Build; // build before editing (edit mode; restored on Cancel)
  pendingPower?: number;
  pendingSet?: number; // a new pool/epic set chosen on the set picker
  pendingSlots: string[]; // entry keys, one per slot placed at this level
  flow?: LevelStep[]; // a Respec build's wizard order (respecSteps); absent: the leveling order
  freed?: boolean; // the slot screen after a power swap freed slots: `flow` holds one step with just those slots
  chain?: { freed: number[] }; // a later pick to choose again (a power taken earlier): the slots to place after it
  then?: number[]; // picks of the same level to reopen after this one (level 1's orb: its secondary pick)
}

/**
 * The app's one store: the game data and versions shown, the build, the level-up flow, the dialogs
 * and notices, and the browser settings (sound, tooltips, Advanced Respec). Screens read it and
 * call its actions; the rules live in engine/.
 */
interface Store {
  serverId: string; // the game server whose data is shown (the build's, or the one picked on New Build)
  /**
   * Show another game server's data on New Build, on its default game version, and clear the
   * current build (a build never moves to another server: its archetype and sets may not exist
   * there; the caller asks first). New Build then clears its archetype and power sets. Refused on
   * every other screen.
   *
   * @param id The server's id.
   * @return Whether it is shown (the build is cleared only then).
   */
  selectServer(id: string): Promise<boolean>;
  serverAsk: {
    cancellable: boolean;
    preselect: string;
    resume?: ResumeLabel;
    resolve: (id: string | null) => void;
  } | null; // the server list dialog, while open
  /**
   * Ask which game server to use, in the server list dialog.
   *
   * @param cancellable Whether it can be closed without a pick (switching servers from the logo); a
   *   first visit's can't, and Escape there takes the preselected server.
   * @param preselect The server highlighted at first (Enter, Space or OK takes it).
   * @param resume The label of a button that continues the last build instead (a page load after a
   *   long break); it starts highlighted then.
   * @return The picked server's id, CONTINUE_BUILD for the resume button, or null when cancelled.
   */
  askServer(cancellable: boolean, preselect: string, resume?: ResumeLabel): Promise<string | null>;
  /** Close the server list dialog with a pick, or with null as cancelled. */
  closeServerAsk(id: string | null): void;
  gd?: GameData; // the data of the version being shown (the build's, or the one picked on New Build)
  steps: LevelStep[];
  versions?: GameVersions; // every game version the site has data for, on the server shown
  /** Show another game version's data (the New Build screen's version picker); false if it failed. */
  selectVersion(id: string): Promise<boolean>;
  error?: string;
  screenId: ScreenId;
  build?: Build;
  level?: LevelContext;
  // the Sound switch, off is muted (this tab's; new tabs start from the last change in any tab; off
  // until switched on)
  muted: boolean;
  musicOn: boolean; // the login-screen music switch (this tab's, like muted; off until switched on)
  setupAlignment: Alignment; // the alignment picked on the setup screen (its skin and backdrop)
  tooltipMode: TooltipMode; // hover tooltip setting (the browser's: open tabs follow a change in any tab)
  shift: boolean; // Shift held: Enabled tooltips show the Advanced view
  setTooltipMode(m: TooltipMode): void;
  notice: { id: number; text: string } | null; // a short red message (a refused change)
  notify(text: string): void;
  dismissNotice(): void; // a tap on the phone's notice
  lockFlash: { id: number; key: string; label: string } | null; // a power bar flashing a refusal
  poolsBlinked: boolean; // phones: the Pools tab has blinked for this build's first pool pick
  epicBlinked: boolean; // phones: ...and for the first pick that can open an epic pool
  flashLocked(key: string, label?: string): void;
  confirmDialog: {
    title: string;
    text: string;
    okLabel?: string;
    cancelLabel?: string; // the last button's label (default Cancel)
    altLabel?: string; // a third button between them (askThreeWay)
    lines?: string[];
    sections?: DialogSection[]; // lists with headings, in the list box (askConfirm)
    highlight?: string[]; // phrases in the text drawn in the game's yellow (power names)
    choices?: DialogChoice[];
    alert?: boolean; // a message with one OK button (tell)
    link?: DialogLink; // a phrase in the text that opens a page
    // a countdown message: it can't be closed before this time (performance.now() ms, which a clock
    // change can't move)
    waitUntil?: number;
    // replaced: by a newer dialog, unanswered
    resolve: (answer: boolean | 'alt', chosen?: string[], replaced?: boolean) => void;
  } | null;
  /** Ask a yes / no question in the planner's dialog (with an optional list under it); resolves true on Proceed. */
  askConfirm(q: {
    title: string;
    text: string;
    okLabel?: string;
    cancelLabel?: string;
    lines?: string[];
    sections?: DialogSection[];
    highlight?: string[];
  }): Promise<boolean>;
  /**
   * Ask a question with two ways forward and Cancel in the planner's dialog.
   *
   * Cancel has the keyboard focus, so Escape and Enter stay where the player is.
   *
   * @param q The question: OK's label, the second way's label, and Cancel's (default Cancel).
   * @return 'ok' or 'alt' for the first two buttons, 'cancel' for Cancel and Escape, 'replaced'
   *   when a newer dialog took its place before the player answered.
   */
  askThreeWay(q: {
    title: string;
    text: string;
    okLabel: string;
    altLabel: string;
    cancelLabel?: string;
  }): Promise<'ok' | 'alt' | 'cancel' | 'replaced'>;
  /**
   * Ask for one option in each of several rows in the planner's dialog.
   *
   * @param q The question; each row starts on its `value`.
   * @return The picked option id of each row, in order, or null when cancelled.
   */
  askChoices(q: { title: string; text: string; okLabel?: string; choices: DialogChoice[] }): Promise<string[] | null>;
  /** Pick an option in a row of the open dialog (ignored when the option is blocked). */
  setConfirmChoice(row: number, id: string): void;
  /**
   * Show a message in the planner's dialog with one OK button (an optional list under it, an
   * optional phrase linking to a page); resolves when it closes. With `wait`, OK (and Escape)
   * unlock only after that many seconds, counted down on the button, and a newer dialog waits for
   * it to close instead of replacing it.
   */
  tell(q: { title: string; text: string; lines?: string[]; link?: DialogLink; wait?: number }): Promise<void>;
  patchNotes: PatchNotes | null; // what a patch move changed in the current build
  /** Show (or with null, dismiss) the current build's patch-move changes; remembered per tab. */
  setPatchNotes(n: PatchNotes | null): void;
  /** @return A game version's data (fetched once per page), for imports that open on another version. */
  dataForVersion(id: string): Promise<GameData>;
  /** Close the dialog: true for its OK button, 'alt' for askThreeWay's second, false to cancel. */
  closeConfirm(answer: boolean | 'alt'): void;
  load(): Promise<void>;
  /**
   * Load again from scratch: every download is fetched anew, so one that never answered no longer
   * holds the page on its loading screen. The load before it, if still waiting, shows nothing.
   */
  retryLoad(): void;
  /** Start a new build's wizard; `respecTo` (0-based) makes it a Respec: every power first, then the slots. */
  startBuild(args: {
    name: string;
    at: number;
    origin: number;
    alignment: Alignment;
    primary: number;
    secondary: number;
    respecTo?: number;
  }): void;
  setBuild(build: Build): void;
  toSetup(): void;
  toOverview(): void;
  choosePower(powerId: number | undefined): void;
  openSetPicker(kind: 'pool' | 'epic'): void;
  closeSetPicker(set?: number, powerId?: number): void;
  addPendingSlot(key: string): void;
  removePendingSlot(index: number): void;
  finishLevel(): void;
  backLevel(): void;
  cancelLevel(): void;
  /**
   * Reopen a pick of the build on its power screen (a power bar, a level orb).
   *
   * @param pickIndex The pick.
   * @param then Picks to reopen after it, in turn (a level with two picks: level 1's orb).
   */
  editPick(pickIndex: number, then?: number[]): void;
  editSlots(level: number): void;
  stopHere(openMenu: boolean): void;
  continueLeveling(): void;
  setMuted(m: boolean): void;
  setMusicOn(on: boolean): void;
  menuOpen: boolean;
  setMenu(menuOpen: boolean): void;
  // Advanced Respec (browser setting): a Respec build's power picks advance on a click, and swaps
  // ask nothing
  advancedRespec: boolean;
  setAdvancedRespec(on: boolean): void;
  // Max Slot/Build Level (browser setting): pieces go in at the highest level the build can use,
  // and rise with it
  enhAtCap: boolean;
  setEnhAtCap(on: boolean): void;
  /**
   * Open a build from outside (link, saved, import) with its own game version's data.
   *
   * @raise ImportProblem when the build is refused (checkBuild); another Error when its game data
   *   won't load (a fault on the planner's side).
   */
  openBuild(build: Build): Promise<void>;
  /**
   * openBuild(), telling the user in the dialog when the build can't be opened.
   *
   * @return Whether it opened.
   */
  loadBuild(build: Build): Promise<boolean>;
}

const STORAGE_KEY = 'hcp.current';
const NOTES_KEY = 'hcp.patchNotes';

/**
 * The resume button's label, in the two parts the button keeps apart: a long build name is cut
 * short to fit, the server it continues on never is.
 */
export interface ResumeLabel {
  build: string; // 'Continue "Fire Guy"', or 'Continue your last build' for one without a name
  serverLabel: string; // 'on Thunderspy'
}

/** What the server list answers when its resume button (continue the last build) is used. */
export const CONTINUE_BUILD = ':continue';

// whether this page load comes after a long break (read once, before any input here counts as a use)
const AWAY_AT_LOAD = returning(Date.now());
// the answer to the return question, once given: Try again on the error screen keeps it
let returnAnswer: string | null = null;
// load() calls so far: only the newest may show what it loaded (retryLoad starts another while the
// one before may still be waiting on its downloads)
let loadSeq = 0;
// a share link came into the address while the page was still loading: read once the load is done
let linkWhileLoading = false;

/** What the error screen says when the game data won't load (the details go to the console). */
export const LOAD_FAILED = "Couldn't load the game data. Check your connection, then try again.";

/** @return What ties patch notes to one build (they are dropped when another build opens; a rename keeps them). */
function buildTag(build: Build): string {
  return [...(build.server ? [build.server] : []), build.dataVersion, build.at, build.primary, build.secondary].join(
    '|',
  );
}

/** Remember (or forget) the current build's patch notes for this tab. */
function persistNotes(n: PatchNotes | null, build: Build | undefined): void {
  try {
    if (n && build) sessionStorage.setItem(NOTES_KEY, JSON.stringify({ ...n, tag: buildTag(build) }));
    else sessionStorage.removeItem(NOTES_KEY);
  } catch {
    /* storage unavailable: the notes last until the page closes */
  }
}

/** @return This tab's remembered patch notes, when they belong to this build. */
function restoreNotes(build: Build): PatchNotes | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(NOTES_KEY) ?? 'null') as (PatchNotes & { tag?: string }) | null;
    if (!raw || raw.tag !== buildTag(build) || typeof raw.title !== 'string' || !Array.isArray(raw.lines)) return null;
    return { title: raw.title, lines: raw.lines.filter((l): l is string => typeof l === 'string') };
  } catch {
    return null;
  }
}

/** A download behind one of the two caches below, while it is under way. */
interface UnderWay {
  made: Promise<unknown>; // the download, as its cache holds it
  watch: Watch; // hears of what the download receives, and gives it up
}
// the downloads behind the two caches below that have not ended yet (retryLoad looks through them)
const underWay = new Set<UnderWay>();

/**
 * Keep one download per key for the page, watched while it is under way.
 *
 * A download that fails leaves its cache, so the next ask fetches again. With `retry`, so does one
 * that has stalled (nothing received for STALLED_MS): it is given up and started anew, as Try again
 * would do. New Build's picks ask that way, since New Build has no Try again of its own; nothing
 * else does, so a download someone else waits for is never given up behind their back.
 *
 * @param cache The cache.
 * @param key What the download is kept under.
 * @param start Starts the download, handed the watch on it.
 * @param retry Whether a cached download that has stalled is given up and started anew.
 * @return The cached download, or the one just started.
 */
function kept<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  start: (watch: Watch) => Promise<T>,
  retry: boolean,
): Promise<T> {
  const have = cache.get(key);
  if (have) {
    const stalled = retry ? [...underWay].find((u) => u.made === have && u.watch.quiet(STALLED_MS)) : undefined;
    if (!stalled) return have;
    underWay.delete(stalled);
    cache.delete(key);
    stalled.watch.cancel();
  }
  const watch = new Watch();
  const made = start(watch);
  const d: UnderWay = { made, watch };
  underWay.add(d);
  made.then(
    () => underWay.delete(d),
    () => {
      underWay.delete(d);
      // a failed fetch may be retried (unless a retry already put a newer one in its place)
      if (cache.get(key) === made) cache.delete(key);
    },
  );
  cache.set(key, made);
  return made;
}

// one fetch of each server's version list per page (revalidated on every visit: see loadVersions)
const versionCache = new Map<string, Promise<GameVersions>>();
// a server's game version list, kept once per page (`retry` as for `kept`)
function versionsFor(server: GameServer, retry = false): Promise<GameVersions> {
  return kept(
    versionCache,
    server.id,
    (watch) => loadVersions(dataRoot(server, import.meta.env.BASE_URL), watch),
    retry,
  );
}

/**
 * The server a decoded share code opens on: the one its address names, else the one its game
 * version belongs to (`versionServer`: the id's prefix tells it, so nothing is downloaded and a link
 * never fails because another server's files won't load).
 *
 * A link from before versions carries none and opens on the address's server, else Homecoming; an
 * older saved build's data id counts as Homecoming's i28p4.
 *
 * @param named What the link's address says about its server.
 * @param versionId The code's game version.
 * @return The server's id, or undefined for Homecoming.
 * @raise ImportProblem when the address names one server and the version another's: a Thunderspy
 *   code is never decoded against Homecoming's ids.
 */
export function shareServer(named: { server?: GameServer }, versionId: string | undefined): string | undefined {
  const made = versionId ? versionServer(normalizeVersion(versionId)) : undefined;
  if (named.server && made && made.id !== named.server.id) throw wrongServer(made, named.server);
  return (named.server ?? made)?.id;
}

// one fetch per game version per page: switching back to a version already seen is instant
const dataCache = new Map<string, Promise<GameData>>();
/**
 * Fetch (once per page) the game data of one game version on one server.
 *
 * @param server The server.
 * @param version The game version.
 * @param retry Whether a cached download that has stalled is given up and started anew (see `kept`).
 * @return The game data.
 */
function dataFor(server: GameServer, version: GameVersion, retry = false): Promise<GameData> {
  return kept(
    dataCache,
    `${server.id}/${version.id}`,
    (watch) => loadGameData(server, import.meta.env.BASE_URL, version, watch),
    retry,
  );
}

/**
 * Start loading a server's game data in the background (the server list's likely pick), so the
 * screen behind it shows sooner once it is picked. The caches above keep it; a failure is dropped
 * from them and left for the real load to report.
 *
 * @param server The server.
 * @param version The game version a build asks for (its default when none or unknown).
 */
function prefetch(server: GameServer, version?: unknown): void {
  versionsFor(server)
    .then((vs) => dataFor(server, resolveVersion(vs, typeof version === 'string' ? version : undefined).version))
    .catch(() => undefined);
}

/**
 * The server a build is for.
 *
 * @param build The build.
 * @return Its server.
 * @raise ImportProblem when the site doesn't carry it.
 */
function buildServer(build: Build): GameServer {
  const server = serverById(serverOf(build));
  if (!server) throw unknownServer(String(build.server));
  return server;
}

/** @return The server whose data is shown. */
function shownServer(): GameServer {
  return serverById(useStore.getState().serverId) ?? defaultServer();
}

/** Say so when a build asked for a game version this site no longer has. */
function missingNote(missing: string | undefined, used: GameVersion): string | undefined {
  return missing ? missingVersionNote(missing, used) : undefined;
}

/**
 * Remember the build: per tab (sessionStorage, so two tabs hold two builds) and as the browser's
 * most recent build (localStorage, what a brand-new tab starts from). The address bar carries it
 * too (see the #b= sync below).
 */
function persist(build: Build | undefined): void {
  if (!build) return;
  const raw = JSON.stringify(build);
  try {
    sessionStorage.setItem(STORAGE_KEY, raw);
  } catch {
    /* storage unavailable (private mode) */
  }
  try {
    localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    /* storage unavailable (private mode) -- the build just isn't remembered */
  }
}

/**
 * Forget a cleared build: this tab's copy, and the browser's most recent one when that is still
 * this tab's (another tab may have saved its own there since). The tab's saved copy is compared,
 * not the build in memory: some steps (Back while leveling) change the build without saving it.
 *
 * @param build The build being cleared, if any.
 */
function forget(build: Build | undefined): void {
  if (!build) return;
  let own: string | null = JSON.stringify(build);
  try {
    own = sessionStorage.getItem(STORAGE_KEY) ?? own;
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
  try {
    if (localStorage.getItem(STORAGE_KEY) === own) localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** @return The remembered builds: this tab's, then the browser's most recent one (unchecked: see checkBuild). */
function storedBuilds(): Build[] {
  // even touching window.sessionStorage throws when site data is blocked, so the access itself is
  // inside the try
  const read = (get: () => Storage) => {
    try {
      const raw = get().getItem(STORAGE_KEY);
      const build: unknown = raw ? JSON.parse(raw) : undefined;
      return build && typeof build === 'object' ? [build as Build] : [];
    } catch {
      return [];
    }
  };
  return [...read(() => sessionStorage), ...read(() => localStorage)];
}

/**
 * @param accept Which remembered builds may open (one for the server the address names).
 * @return This tab's build, else the browser's most recent one, the first `accept` takes
 *   (unchecked: see checkBuild).
 */
function restore(accept: (build: Build) => boolean = () => true): Build | undefined {
  return storedBuilds().find((build) => {
    try {
      return accept(build);
    } catch {
      return false;
    }
  });
}

/**
 * The build this browser remembers (this tab's, else the most recent), when it has a power picked.
 *
 * Whatever would replace it while it isn't open asks first (askOverRemembered): after the return
 * question's tile, or at another server's address, it is still remembered but nothing on screen
 * shows it.
 *
 * @return It (unchecked: open it through loadBuild), or undefined.
 */
export function rememberedBuild(): Build | undefined {
  const build = restore();
  // one with a power picked: checkBuild refuses to open a build without any, so there is nothing
  // to offer back (the same test the return question uses)
  return build && hasPicks(build) ? build : undefined;
}

/**
 * Ask before something replaces the build this browser remembers while no build is open: go ahead,
 * open the remembered build instead, or stay.
 *
 * A new build, an import, a saved build or a link pasted into the address bar all become the
 * remembered build, and the one remembered now is kept nowhere else unless the player saved or
 * bookmarked it. An open build's own question is the caller's: this asks only when none is open.
 *
 * @param title The question's title ("Start a new build?").
 * @param what What replaces it, starting a sentence ('A new build', 'Loading "Fire Guy"').
 * @param okLabel The button that goes ahead ("Start new", "Replace").
 * @return 'go' to go ahead (also when a build is open or nothing is remembered); 'cancel' when the
 *   player stayed; 'opened' when the remembered build was opened instead; 'replaced' when a newer
 *   dialog took the question's place before any answer (nothing was decided).
 */
export async function askOverRemembered(
  title: string,
  what: string,
  okLabel: string,
): Promise<'go' | 'cancel' | 'opened' | 'replaced'> {
  if (useStore.getState().build) return 'go';
  const old = rememberedBuild();
  if (!old) return 'go';
  const named = cleanName(old.name);
  const answer = await useStore.getState().askThreeWay({
    title,
    text: `This browser still remembers your last build${named ? ` "${named}"` : ''}. ${what} replaces it. Open your last build to keep working on it, or to save it first (Saved builds / Import).`,
    okLabel,
    altLabel: 'Open it',
  });
  if (answer === 'alt') {
    await useStore.getState().loadBuild(old);
    return 'opened';
  }
  return answer === 'ok' ? 'go' : answer;
}

/**
 * Whether a share link holds this browser's own remembered build (the address keeps the open
 * build's code, so a reloaded tab's link is its own build, not one someone sent).
 *
 * @param shareCode The link's share code.
 * @param serverId The server the link opens on.
 * @return True when it is the code of a remembered build for that server.
 */
async function isRemembered(shareCode: string, serverId: string): Promise<boolean> {
  for (const build of storedBuilds()) {
    try {
      if (serverOf(build) === serverId && (await encodeShare(build)) === shareCode) return true;
    } catch {
      /* a damaged remembered build is nobody's code */
    }
  }
  return false;
}

/**
 * @return Whether a remembered build has a power picked (one with none is nothing to continue:
 *   checkBuild drops it).
 */
function hasPicks(build: Build): boolean {
  return Array.isArray(build.picks) && build.picks.some((p) => p);
}

/** @return The resume button's label for a build ('Continue "Fire Guy"', 'on Thunderspy'). */
function resumeLabel(build: Build, server: GameServer): ResumeLabel {
  const name = cleanName(build.name).trim();
  return { build: name ? `Continue "${name}"` : 'Continue your last build', serverLabel: `on ${server.label}` };
}

// New Build's data switches in flight (selectServer, selectVersion): only the newest may show its data
let serverSeq = 0;

/** @return The steps the level-up flow walks: a Respec's own order, else the leveling steps. */
export function stepsOf(steps: LevelStep[], l: LevelContext): LevelStep[] {
  return l.flow ?? steps;
}

/** @return The pick index the flow is on (power steps only). */
export function currentPick(steps: LevelStep[], l: LevelContext): number {
  return stepsOf(steps, l)[l.step]?.picks[l.pickInStep] ?? -1;
}

/**
 * Give each slot placed on a step its level. Outside a respec that is the step's level; a respec
 * screen merges several slot levels, and each slot takes the lowest one its power is owned at.
 *
 * @param step The step the slots are placed on.
 * @param owned For each slot, the level its power was taken.
 * @param taken Levels already held by slots kept on the screen (ones holding enhancements stay
 *   put when it is reopened): not handed out again.
 * @return One level per slot, in the same order.
 */
function spreadSlots(step: LevelStep, owned: number[], taken: number[] = []): number[] {
  if (!step.slotLevels) return owned.map(() => step.level);
  const free = [...step.slotLevels];
  for (const level of taken) {
    const k = free.indexOf(level);
    if (k >= 0) free.splice(k, 1);
  }
  return lowestFreeLevels(free, owned, step.level);
}

/** Build with this level's pending choices applied (what the screens draw). */
export function previewBuild(gd: GameData, steps: LevelStep[], l: LevelContext): Build {
  const step = stepsOf(steps, l)[l.step];
  if (!step) return l.base;
  if (l.sub === 'slots') {
    let build = l.base;
    const entries = new BuildRules(gd, build).entries();
    const pending = l.pendingSlots.map((key) => entries.find((x) => x.key === key));
    const span = new Set(step.slotLevels ?? []);
    // a freed-slot screen offers exactly the freed levels: other slots at those levels aren't its own
    const taken = l.freed
      ? []
      : entries.flatMap((x) => x.slots.filter((sl, i) => i > 0 && span.has(sl.level)).map((sl) => sl.level));
    const levels = spreadSlots(
      step,
      pending.map((e) => e?.level ?? 0),
      taken,
    );
    pending.forEach((entry, i) => {
      if (entry) build = addSlot(build, entry.key, levels[i]!, entry.level);
    });
    return build;
  }
  const pickIndex = currentPick(steps, l);
  if (l.pendingPower === undefined || pickIndex < 0) return l.base;
  if (l.mode !== 'edit') return setPick(gd, l.base, pickIndex, l.pendingPower);
  // a level reopened from the overview: the build Finish would make (store.finishSwap), so the
  // totals never count a power twice or show slots the swap drops
  if (l.chain) {
    const next = laterPick(l.base, pickIndex, l.pendingPower);
    return next < 0
      ? swapPick(gd, l.base, pickIndex, l.pendingPower).build
      : takeEarlier(gd, l.base, pickIndex, next).build;
  }
  const later = laterPick(l.orig, pickIndex, l.pendingPower);
  if (later < 0) return swapPick(gd, l.orig, pickIndex, l.pendingPower).build;
  return l.orig.picks[pickIndex] && !inRespec(gd, l.orig, later)
    ? moveLater(gd, l.orig, pickIndex, later).result.build
    : takeEarlier(gd, l.orig, pickIndex, later).build;
}

/**
 * The build a finished slot screen leaves: within a Respec build's respec, where the planner picked
 * the slots' levels (the respec's slot screen, a swap's freed slots), its empty slots booked again
 * (rebookRespecSlots), as slots kept from earlier screens may hold the levels a later power needs.
 *
 * Done once the screen is finished, not while it shows (it tells its own slots by their levels), and
 * only on the flow's last screen (the respec's slot screen ends its flow; a freed-slot screen is a
 * flow of one), so Back never meets a screen whose slots were booked again under it. A slot level
 * reopened from the overview keeps the level the player placed: its slots may go on any power, at
 * that level.
 *
 * @param gd Game data.
 * @param steps The leveling steps.
 * @param l The screen being finished.
 * @param build The build it made (previewBuild).
 * @return The build to keep.
 */
function booked(gd: GameData, steps: LevelStep[], l: LevelContext, build: Build): Build {
  const step = stepsOf(steps, l)[l.step];
  const top = build.respecTo;
  if (
    l.sub !== 'slots' ||
    !l.flow ||
    l.step !== l.flow.length - 1 ||
    !step ||
    top === undefined ||
    !l.pendingSlots.length
  )
    return build;
  return stepSlotLevels(step).some((lv) => lv <= top) ? rebookRespecSlots(gd, build) : build;
}

/**
 * Remove a level's choices so it can be redone: the pick itself, or slots gained at the level.
 *
 * @param keepEnhanced Keep slots that hold an enhancement (reopening a slot level: they stay
 *   placed and locked; only empty slots can be moved).
 * @param order Pick indices in the order the flow asks them (default: index order).
 */
function withoutLevel(
  build: Build,
  step: LevelStep,
  pickIndex: number | null,
  dropLater: boolean,
  keepEnhanced = false,
  order?: number[],
): Build {
  const updated = cloneBuild(build);
  const levels = stepSlotLevels(step);
  const first = Math.min(...levels);
  // "later" follows the flow's own order (a respec asks level 1's pick 1 before pick 0)
  const rank = (i: number) => (order ? order.indexOf(i) : i);
  if (pickIndex !== null)
    updated.picks = updated.picks.map((p, i) =>
      i === pickIndex || (dropLater && rank(i) > rank(pickIndex)) ? null : p,
    );
  else if (dropLater) updated.picks = updated.picks.map((p) => (p && p.level > step.level ? null : p));
  // whether a slot at this level goes: the level's own, or (dropLater) this one and every later
  const drop = (level: number) => (dropLater ? level >= first : levels.includes(level));
  // a power's slots without the dropped ones (its first slot always stays; enhanced ones too if kept)
  const filt = <T extends { level: number; enh?: unknown }>(slots: T[]) =>
    slots.filter((s, i) => i === 0 || !drop(s.level) || (keepEnhanced && !!s.enh));
  for (const pick of updated.picks) if (pick) pick.slots = filt(pick.slots);
  for (const granted of Object.values(updated.granted)) granted.slots = filt(granted.slots);
  return updated;
}

/** @return Entry keys of the slots gained at these levels, one per slot (only empty ones if asked). */
function slotKeysAt(gd: GameData, build: Build, levels: number[], emptyOnly = false): string[] {
  const keys: string[] = [];
  for (const entry of new BuildRules(gd, build).entries()) {
    entry.slots.forEach((slot, i) => {
      if (i > 0 && levels.includes(slot.level) && !(emptyOnly && slot.enh)) keys.push(entry.key);
    });
  }
  return keys;
}

/** @return Whether undoing a level (and, with dropLater, everything after it) would discard an enhancement. */
function dropsEnhancements(
  gd: GameData,
  build: Build,
  step: LevelStep,
  pickIndex: number | null,
  dropLater: boolean,
  order?: number[],
): boolean {
  const after = withoutLevel(build, step, pickIndex, dropLater, false, order);
  // how many enhancements a build holds
  const count = (given: Build) =>
    new BuildRules(gd, given).entries().reduce((n, e) => n + e.slots.filter((s) => s.enh).length, 0);
  return count(after) < count(build);
}

/**
 * A power offered again on its pick's screen (Back, a level reopened from the overview), with the
 * pool or epic set it needs shown.
 *
 * The screen lists only the pool and epic sets the build owns without this pick, so a pick that
 * was the build's only power from its set brings the set along, as one chosen on the set picker.
 *
 * @param gd Game data.
 * @param base The build without the pick.
 * @param pickIndex The pick.
 * @param powerId The power it held, if any.
 * @return The flow's pending power, and its set when the screen wouldn't list it.
 */
function offerAgain(
  gd: GameData,
  base: Build,
  pickIndex: number,
  powerId: number | undefined,
): Pick<LevelContext, 'pendingPower' | 'pendingSet'> {
  const powerSet = powerId !== undefined ? gd.setOfPower.get(powerId)?.powerSet : undefined;
  if (!powerSet) return { pendingPower: powerId };
  const rules = new BuildRules(gd, base);
  const kind = rules.setKind(powerSet);
  // setOptions lists a pool or epic set exactly when the build owns it at the pick without the pick
  const listed =
    (kind !== 'pool' && kind !== 'epic') ||
    rules.ownedSets(rules.ownedAt(rules.pickLevel(pickIndex), pickIndex)).has(powerSet.id);
  return listed ? { pendingPower: powerId } : { pendingPower: powerId, pendingSet: powerSet.id };
}

const LOCKED = 'Remove enhancements first';

/** @return A browser setting switch (off when unset or storage is unavailable). */
function readSwitch(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/** Remember a browser setting switch (kept for this page only when storage is unavailable). */
function writeSwitch(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}

/**
 * @return The build as it reaches the overview from leveling: its pieces raised to the cap when Max
 *   Slot/Build Level is on.
 */
function atOverview(gd: GameData, build: Build): Build {
  return useStore.getState().enhAtCap ? raiseToCap(gd, build) : build;
}

/**
 * How a power swap's question names an enhancement: "Unbreakable Guard: Resistance (50)",
 * "Invention: Recharge Reduction (50)", with the power it sits in when that isn't the pick itself
 * (a power the old one granted).
 *
 * @param gd Game data.
 * @param build The build before the swap.
 * @param swapBoost The enhancement, with its entry and slot.
 * @param pickKey The swapped pick's entry key.
 * @return The line.
 */
function swapBoostLabel(gd: GameData, build: Build, swapBoost: SwapBoost, pickKey: string): string {
  const boost = gd.powerById.get(swapBoost.enh.boost);
  if (!boost) return 'Unknown enhancement';
  const ref = gd.boostSetOf.get(boost.id);
  // a set piece's name drops its set's ("Resistance"); others carry their kind ("Invention: Damage")
  const name = ref ? `${ref.boostSet.dn}: ${boostName(boost, ref.boostSet.dn) || boost.dn}` : boost.dn;
  const rel = swapBoost.enh.rel ?? 0;
  const label = boost.bup
    ? 'Attuned'
    : boost.bie
      ? swapBoost.enh.ioLevel !== undefined
        ? String(swapBoost.enh.ioLevel + 1)
        : ''
      : rel > 0
        ? `+${rel}`
        : rel < 0
          ? String(rel)
          : '';
  const where =
    swapBoost.key === pickKey
      ? ''
      : ` (in ${new BuildRules(gd, build).entries().find((e) => e.key === swapBoost.key)?.power.dn ?? 'a granted power'})`;
  return `${name}${label ? ` (${label})` : ''}${where}`;
}

/**
 * Whether Sound starts off (muted) for what the browser has stored for it.
 *
 * Sound and Music both start off and stay off until switched on: a page that plays nothing
 * downloads none of the sounds (ui/sound.ts). Sound's stored value is "1" for muted and "0" for on,
 * as it always was, so only a visitor who switched it on here before starts with it on; a first
 * visit, cleared storage and blocked storage all start silent. Music reads as any switch does
 * (readSwitch): on only when stored as on.
 *
 * @param stored The stored hcp.muted value (null: none).
 * @return True unless it was switched on.
 */
export function startsMuted(stored: string | null): boolean {
  return stored !== '0';
}

/** @return Whether a step's picks are made and its slots (if it grants any) are all placed. */
function stepDone(rules: BuildRules, build: Build, s: LevelStep): boolean {
  return s.picks.every((k) => build.picks[k]) && (s.slots === 0 || rules.slotsLeft(stepSlotLevels(s)) <= 0);
}

/**
 * Where Continue Leveling / Continue Respec picks up: the first level that isn't finished (the one
 * after the stop level when everything up to it is done); an unfinished respec where it stopped
 * (powers, then slots), after which leveling goes on.
 *
 * @param gd Game data.
 * @param build The build.
 * @param steps The leveling steps.
 * @return The respec flow (undefined when leveling), the step's index in it and the step; null
 *   when every step is done.
 */
export function continueTarget(
  gd: GameData,
  build: Build,
  steps: LevelStep[],
): { flow: LevelStep[] | undefined; step: number; target: LevelStep } | null {
  const rules = new BuildRules(gd, build);
  const rflow = build.respecTo !== undefined ? respecSteps(steps, build.respecTo) : undefined;
  const ri = rflow ? rflow.findIndex((s) => !stepDone(rules, build, s)) : -1;
  const flow = ri >= 0 ? rflow : undefined;
  const step = flow ? ri : steps.findIndex((s) => !stepDone(rules, build, s));
  return step < 0 ? null : { flow, step, target: (flow ?? steps)[step]! };
}

/** @return Whether a Respec build still has powers or slots to place (it offers Continue Respec). */
export function respecUnfinished(gd: GameData, build: Build, steps: LevelStep[]): boolean {
  if (build.respecTo === undefined) return false;
  const rules = new BuildRules(gd, build);
  return respecSteps(steps, build.respecTo).some((s) => !stepDone(rules, build, s));
}

/**
 * @return Whether a pick is in a Respec build's respec (at or below its respec level): there the
 *   player is trusted more (the respec flow, Advanced Respec); picks after it level as usual.
 */
export function inRespec(gd: GameData, build: Build, pickIndex: number): boolean {
  return build.respecTo !== undefined && (gd.core.schedule.power[pickIndex] ?? MAX_LEVEL) <= build.respecTo;
}

/**
 * The picks a change leaves breaking a rule they didn't break before (a pool prerequisite gone, a
 * set limit reached), as a swap's question lists them: they are flagged in red, never changed.
 *
 * @param gd Game data.
 * @param before The build before the change.
 * @param after The build after it.
 * @param skip The picks the change itself is about.
 * @return One line per pick ("Level 14: Air Superiority (Requirements not met)").
 */
function newlyFlagged(gd: GameData, before: Build, after: Build, skip: number[]): string[] {
  const had = new Set(new BuildRules(gd, before).issues().map((i) => `${i.key}|${i.message}`));
  const out: string[] = [];
  for (const i of new BuildRules(gd, after).issues()) {
    const k = i.key.startsWith('pick:') ? Number(i.key.slice(5)) : -1;
    const pick = k >= 0 ? after.picks[k] : null;
    if (!pick || i.slot !== undefined || skip.includes(k) || had.has(`${i.key}|${i.message}`)) continue;
    out.push(`Level ${pick.level + 1}: ${gd.power(pick.power).dn} (${i.message})`);
  }
  return out;
}

/** @return The section listing the picks a change flags, if any. */
function flaggedSection(lines: string[]): DialogSection[] {
  return lines.length ? [{ heading: 'These picks will be flagged in red (they no longer meet a rule):', lines }] : [];
}

/**
 * @return Whether the level-up flow is still on the screen a question was asked from (the same pick
 *   of the same swap), so its answer may still act.
 */
function sameScreen(a: LevelContext | undefined, b: LevelContext): boolean {
  return (
    !!a &&
    a.orig === b.orig &&
    a.base === b.base &&
    a.step === b.step &&
    a.pickInStep === b.pickInStep &&
    a.sub === b.sub &&
    a.pendingPower === b.pendingPower
  );
}

/** Say how many enhancements a swap that asked nothing (Advanced Respec) dropped. */
function toldDropped(count: number): void {
  if (count) useStore.getState().notify(`${count} enhancement${count > 1 ? 's' : ''} dropped by the swap`);
}

/**
 * Finish a pick reopened from the overview: swap its power (swapPick), asking first when that drops
 * enhancements, frees slots or flags other picks (never in Advanced Respec's respec), then show the
 * overview, or the slot screen when slots were freed. Cancel leaves the player on the power screen.
 *
 * @param gd Game data.
 * @param steps The leveling steps.
 * @param level The power screen's state (edit mode).
 */
async function finishSwap(gd: GameData, steps: LevelStep[], level: LevelContext): Promise<void> {
  const pickIndex = currentPick(steps, level);
  const powerId = level.pendingPower;
  if (powerId === undefined || pickIndex < 0) return;
  // a power the build takes at a later pick, taken here instead (in a chain, later than the swap so far)
  const later = laterPick(level.chain ? level.base : level.orig, pickIndex, powerId);
  if (later >= 0) return takeEarlierFlow(gd, steps, level, pickIndex, later);
  const old = level.chain ? null : level.orig.picks[pickIndex];
  const sw = swapPick(gd, level.chain ? level.base : level.orig, pickIndex, powerId);
  const store = useStore.getState();
  const advanced = store.advancedRespec && inRespec(gd, level.orig, pickIndex);
  const flagged = old ? newlyFlagged(gd, level.orig, sw.build, [pickIndex]) : [];
  if (old && !advanced && (sw.dropped.length || sw.freed.length || flagged.length)) {
    const from = gd.power(old.power).dn;
    const to = gd.power(powerId).dn;
    const key = `pick:${pickIndex}`;
    // an enhancement's line in the question, named against the build before the swap
    const label = (swapBoost: SwapBoost) => swapBoostLabel(gd, level.orig, swapBoost, key);
    // a kept piece the game would refuse in the new power stays (flagged in red on the overview): say so
    const after = new BuildRules(gd, sw.build);
    const entry = after.entries().find((e) => e.key === key);
    // a kept enhancement's line: its label, with why the new power refuses it when it does
    const keptLabel = (swapBoost: SwapBoost) => {
      const why = entry ? after.enhRefusal(entry, swapBoost.slot, swapBoost.enh) : null;
      return why ? `${label(swapBoost)} - kept, but flagged: ${why}` : label(swapBoost);
    };
    const freedCount = sw.freed.length;
    const frees = `${freedCount} enhancement slot${freedCount > 1 ? 's' : ''}. You'll place ${freedCount > 1 ? 'them' : 'it'} next.`;
    const intro = `Changing ${from} to ${to} for the level ${(gd.core.schedule.power[pickIndex] ?? 0) + 1} power choice`;
    const sections = [
      ...(sw.dropped.length ? [{ heading: '', lines: sw.dropped.map(label) }] : []),
      ...(sw.dropped.length && sw.kept.length
        ? [{ heading: 'The following enhancements will be kept:', lines: sw.kept.map(keptLabel) }]
        : []),
      ...(sw.dropped.length && freedCount ? [{ heading: `It also frees ${frees}`, lines: [] }] : []),
      ...flaggedSection(flagged),
    ];
    const ok = await store.askConfirm({
      title: 'Change power?',
      text: sw.dropped.length
        ? `${intro} will drop the following enhancements:`
        : freedCount
          ? `${intro} frees ${frees}`
          : `${intro}.`,
      sections: sections.length ? sections : undefined,
      highlight: [from, to],
      okLabel: 'OK',
    });
    // Cancel (or a newer dialog) stays on the power screen; so does a screen that moved on meanwhile
    if (!ok || !sameScreen(useStore.getState().level, level)) return;
  } else if (advanced) toldDropped(sw.dropped.length);
  // a later pick chosen again: the slots its old power held are placed now too
  finishWith(level.orig, sw.build, [...(level.chain?.freed ?? []), ...sw.freed], level.then);
}

/**
 * End a swap: show the overview with the new build, or first the slot screen for the slots it freed;
 * then the next pick of a reopened level (`then`), on its own power screen.
 *
 * @param orig The build before the swap (Cancel on the slot screen restores it).
 * @param build The build after it.
 * @param freed The freed slots' levels, one per slot.
 * @param then Picks to reopen next (level 1's orb: its secondary pick).
 */
function finishWith(orig: Build, build: Build, freed: number[], then?: number[]): void {
  if (freed.length) {
    // one screen for the freed slots, each keeping its own level (previewBuild spreads them)
    const levels = [...freed].sort((x, y) => x - y);
    const step: LevelStep = { level: Math.max(...levels), picks: [], slots: levels.length, slotLevels: levels };
    useStore.setState({
      level: {
        step: 0,
        pickInStep: 0,
        mode: 'edit',
        sub: 'slots',
        base: build,
        orig,
        pendingSlots: [],
        flow: [step],
        freed: true,
        ...(then?.length ? { then } : {}),
      },
    });
    return;
  }
  persist(build);
  useStore.setState({ build, screenId: 'overview', level: undefined });
  openNext(then);
}

/**
 * Reopen the next pick of a level on its power screen, once the one before it is done (level 1's
 * orb: the primary pick, then the secondary). The build is the store's, the earlier change in it.
 *
 * @param then The picks still to reopen, in turn.
 */
function openNext(then: readonly number[] | undefined): void {
  if (then?.length) useStore.getState().editPick(then[0]!, then.slice(1));
}

/**
 * Take a power the build has at a later pick at a reopened earlier one (B at E, from L).
 *
 * Outside a Respec build's respec, the earlier pick's power (A) moves up to L (moveLater: it keeps
 * the slots gained at L or after, and so do the powers it grants; the ones before are freed, their
 * enhancements dropped); when A can't be taken at L the swap is refused, saying why. Within the
 * respec (or for an earlier pick that held nothing) L is emptied instead: A leaves with its
 * enhancements, and the player chooses L again (A offered first), then places A's bought slots.
 * Both ask first, listing the picks it flags (Advanced Respec asks nothing within the respec);
 * Cancel stays on the power screen, and Undo Swap later on undoes it all. A pick being chosen again
 * (a chain) may take a later power too: the move starts from the swap so far, the chain goes on to
 * that later pick, and the slots to place gather along it.
 *
 * @param gd Game data.
 * @param steps The leveling steps.
 * @param level The power screen's state (edit mode, B chosen).
 * @param pickIndex The earlier pick (E).
 * @param later The later pick holding B (L).
 */
async function takeEarlierFlow(
  gd: GameData,
  steps: LevelStep[],
  level: LevelContext,
  pickIndex: number,
  later: number,
): Promise<void> {
  // the build the move starts from: a pick being chosen again (a chain) moves within the swap so far,
  // and Undo Swap still goes back to the build before it all (level.orig)
  const orig = level.chain ? level.base : level.orig;
  const store = useStore.getState();
  const old = orig.picks[pickIndex];
  const b = gd.power(orig.picks[later]!.power).dn;
  const a = old ? gd.power(old.power).dn : '';
  const atE = (gd.core.schedule.power[pickIndex] ?? 0) + 1;
  const atL = (gd.core.schedule.power[later] ?? 0) + 1;
  const key = `pick:${pickIndex}`;
  // an enhancement's line in the question, named against the build the move starts from
  const label = (swapBoost: SwapBoost) => swapBoostLabel(gd, orig, swapBoost, key);
  if (old && !inRespec(gd, orig, later)) {
    // leveling: more guardrails. A must be legal at L, else nothing changes
    const { result: put, refusal } = moveLater(gd, orig, pickIndex, later);
    if (refusal) {
      await store.tell({
        title: "Can't swap these powers",
        text: `Taking ${b} at level ${atE} would move ${a} to level ${atL}, but ${a} can't be taken there: ${refusal}.`,
      });
      return;
    }
    const freedCount = put.freed.length;
    const frees = freedCount
      ? ` It frees ${freedCount} enhancement slot${freedCount > 1 ? 's' : ''} gained before level ${atL}; you'll place ${freedCount > 1 ? 'them' : 'it'} next.`
      : '';
    const sections = [
      ...(put.dropped.length ? [{ heading: '', lines: put.dropped.map(label) }] : []),
      ...flaggedSection(newlyFlagged(gd, orig, put.build, [pickIndex, later])),
    ];
    const ok = await store.askConfirm({
      title: 'Change power?',
      text: `Taking ${b} at level ${atE} moves ${a} to level ${atL}.${frees}${put.dropped.length ? ' The following enhancements will be dropped:' : ''}`,
      sections: sections.length ? sections : undefined,
      highlight: [b, a],
      okLabel: 'OK',
    });
    if (!ok || !sameScreen(useStore.getState().level, level)) return;
    finishWith(level.orig, put.build, [...(level.chain?.freed ?? []), ...put.freed], level.then);
    return;
  }
  // within a Respec build's respec (or nothing at E): L is chosen again
  const moved = takeEarlier(gd, orig, pickIndex, later);
  const advanced = store.advancedRespec && inRespec(gd, orig, later);
  if (!advanced) {
    const slotsAt = moved.freed.length ? ', as well as reinserting enhancement slots' : '';
    const sections = [
      ...(moved.dropped.length
        ? [{ heading: 'The following enhancements will be dropped:', lines: moved.dropped.map(label) }]
        : []),
      ...flaggedSection(newlyFlagged(gd, orig, moved.build, [pickIndex, later])),
    ];
    const ok = await store.askConfirm({
      title: 'Change power?',
      text: old
        ? `Selecting ${b} instead of ${a} at level ${atE} will require that ${a} be reselected at level ${atL}${slotsAt}.`
        : `Selecting ${b} at level ${atE} will require that a power be reselected at level ${atL}.`,
      sections: sections.length ? sections : undefined,
      highlight: old ? [b, a] : [b],
      okLabel: 'OK',
    });
    if (!ok || !sameScreen(useStore.getState().level, level)) return;
  } else toldDropped(moved.dropped.length);
  const step = steps.findIndex((s) => s.picks.includes(later));
  if (step < 0) return;
  // A offered first at L when it can be taken there
  const offer =
    old && new BuildRules(gd, moved.build).powerOption(old.power, later).state === 'available'
      ? offerAgain(gd, moved.build, later, old.power)
      : {};
  useStore.setState({
    level: {
      step,
      pickInStep: steps[step]!.picks.indexOf(later),
      mode: 'edit',
      sub: 'power',
      base: moved.build,
      orig: level.orig,
      ...offer,
      pendingSlots: [],
      chain: { freed: [...(level.chain?.freed ?? []), ...moved.freed] },
      ...(level.then?.length ? { then: level.then } : {}),
    },
  });
}

// Advanced Respec's auto-advance: when the last click took a power and moved on (performance.now())
let autoAt = -Infinity;
// a second click this soon after is the same double-click, landing on the next screen: ignored
const AUTO_GAP_MS = 450;

/**
 * Whether an Advanced Respec click may take a power and move on: not the second click of a
 * double-click, which would land on the next screen's bar under the pointer and take that too.
 *
 * @return True (and the click is counted) when it may.
 */
export function autoAdvanceReady(): boolean {
  const now = performance.now();
  if (now - autoAt < AUTO_GAP_MS) return false;
  autoAt = now;
  return true;
}

export const useStore = create<Store>((set, get) => ({
  // the address's server from the start, so the logo and footer don't show another one while loading
  serverId:
    (typeof location !== 'undefined' ? serverFromPath(location.pathname, import.meta.env.BASE_URL).server : undefined)
      ?.id ?? defaultServer().id,
  serverAsk: null,
  /**
   * Open the server list dialog and wait for its answer; a question still unanswered is cancelled.
   *
   * @see Store::askServer()
   */
  askServer(cancellable, preselect, resume) {
    get().serverAsk?.resolve(null); // a newer question replaces an unanswered one
    return new Promise<string | null>((resolve) => set({ serverAsk: { cancellable, preselect, resume, resolve } }));
  },
  // closes the server list dialog, answering its question with the pick (null: cancelled)
  closeServerAsk(id) {
    const a = get().serverAsk;
    if (!a) return;
    set({ serverAsk: null });
    a.resolve(id);
  },
  /**
   * Switch New Build to another server's data on its default game version, and clear the build.
   *
   * Only on the setup screen. The data is downloaded first; it is shown only if New Build is still
   * open and no newer switch was asked for, and a failed download is told in plain words.
   *
   * @see Store::selectServer()
   */
  async selectServer(id) {
    const server = serverById(id);
    if (!server || get().screenId !== 'setup') return false;
    const seq = ++serverSeq;
    try {
      // a pick again of a server whose download has stalled starts it anew (New Build has no Try again)
      const versions = await versionsFor(server, /*retry=*/ true);
      const gd = await dataFor(server, resolveVersion(versions, undefined).version, /*retry=*/ true);
      // left New Build while it loaded, or a newer switch was asked for
      if (get().screenId !== 'setup' || seq !== serverSeq) return false;
      forget(get().build);
      persistNotes(null, undefined);
      set({
        serverId: server.id,
        versions,
        gd,
        steps: levelSteps(gd.core),
        build: undefined,
        patchNotes: null,
        menuOpen: false,
      });
      return true;
    } catch (e) {
      if (seq !== serverSeq) return false; // a switch already replaced: nothing to say
      // in plain words: the details go to the console
      console.error(`couldn't load ${server.id}'s game data`, e);
      get().notify(`Couldn't load ${server.label}'s game data. Check your connection, then try again.`);
      return false;
    }
  },
  steps: [],
  screenId: 'loading',
  muted: (() => {
    try {
      return startsMuted(localStorage.getItem('hcp.muted'));
    } catch {
      return true;
    }
  })(),
  musicOn: readSwitch('hcp.music'),

  menuOpen: false,
  advancedRespec: readSwitch('hcp.advancedRespec'),
  // sets the Advanced Respec browser setting and remembers it
  setAdvancedRespec(on) {
    writeSwitch('hcp.advancedRespec', on);
    set({ advancedRespec: on });
  },
  enhAtCap: readSwitch('hcp.enhAtCap'),
  // sets the Max Slot/Build Level browser setting and remembers it
  setEnhAtCap(on) {
    writeSwitch('hcp.enhAtCap', on);
    set({ enhAtCap: on });
  },
  setupAlignment: 'Hero',
  lockFlash: null,
  poolsBlinked: false,
  epicBlinked: false,
  patchNotes: null,
  // shows (or with null, drops) the build's patch-move changes, and remembers them for this tab
  setPatchNotes(n) {
    persistNotes(n, get().build);
    set({ patchNotes: n });
  },
  // a game version's data on the server shown (fetched once per page); throws when the site has no such version
  async dataForVersion(id) {
    const version = get().versions?.versions.find((x) => x.id === id);
    if (!version) throw new Error(`game version ${id} is not available`);
    return dataFor(shownServer(), version);
  },
  confirmDialog: null,
  // asks a yes / no question in the dialog; resolves true on its OK button
  askConfirm(q) {
    // a newer question replaces an unanswered one (a countdown message: once it closes)
    return afterCountdown(() => {
      get().confirmDialog?.resolve(false, undefined, /*replaced=*/ true);
      return new Promise<boolean>((resolve) =>
        set({ confirmDialog: { ...q, resolve: (answer) => resolve(answer === true) } }),
      );
    });
  },
  /**
   * Open the dialog with two ways forward and Cancel, and wait for the answer.
   *
   * A newer dialog replacing it unanswered resolves it as 'replaced'.
   *
   * @see Store::askThreeWay()
   */
  askThreeWay(q) {
    return afterCountdown(() => {
      get().confirmDialog?.resolve(false, undefined, /*replaced=*/ true);
      return new Promise<'ok' | 'alt' | 'cancel' | 'replaced'>((resolve) =>
        set({
          confirmDialog: {
            ...q,
            resolve: (answer, _chosen, replaced) =>
              resolve(answer === true ? 'ok' : answer === 'alt' ? 'alt' : replaced ? 'replaced' : 'cancel'),
          },
        }),
      );
    });
  },
  /**
   * Open the dialog with a row of options per choice, and wait for the answer.
   *
   * Each row is copied, so picking in the dialog never changes the caller's rows.
   *
   * @see Store::askChoices()
   */
  askChoices(q) {
    return afterCountdown(() => {
      get().confirmDialog?.resolve(false, undefined, /*replaced=*/ true);
      return new Promise<string[] | null>((resolve) =>
        set({
          confirmDialog: {
            ...q,
            choices: q.choices.map((c) => ({ ...c })),
            resolve: (answer, chosen) => resolve(answer === true ? (chosen ?? []) : null),
          },
        }),
      );
    });
  },
  // shows a message with one OK button; with `wait` seconds, OK stays locked until they pass
  tell({ wait, ...q }) {
    return afterCountdown(() => {
      get().confirmDialog?.resolve(false, undefined, /*replaced=*/ true);
      const waitUntil = wait ? performance.now() + wait * 1000 : undefined;
      return new Promise<void>((resolve) =>
        set({ confirmDialog: { ...q, alert: true, okLabel: 'OK', waitUntil, resolve: () => resolve() } }),
      );
    });
  },
  // picks an option in a row of the open dialog, unless the option is blocked
  setConfirmChoice(row, id) {
    const c = get().confirmDialog;
    const option = c?.choices?.[row]?.options.find((o) => o.id === id);
    if (!c || !option || option.block !== undefined) return;
    set({ confirmDialog: { ...c, choices: c.choices!.map((x, i) => (i === row ? { ...x, value: id } : x)) } });
  },
  /**
   * Close the open dialog and answer its question.
   *
   * Ignored while a countdown message is still counting, and for 'alt' on a dialog that has no
   * second button. The picked option of each row goes with the answer.
   *
   * @see Store::closeConfirm()
   */
  closeConfirm(answer) {
    const c = get().confirmDialog;
    if (!c) return;
    if (c.waitUntil !== undefined && performance.now() < c.waitUntil) return; // a countdown can't be skipped
    if (answer === 'alt' && c.altLabel === undefined) return; // only askThreeWay has a second way
    set({ confirmDialog: null });
    c.resolve(
      answer,
      c.choices?.map((x) => x.value),
    );
  },
  // plays the refusal sound and flashes the power bar of an entry key with a refusal label for 1.6 s
  flashLocked(key, label = 'Remove Enhancements First!') {
    const id = (get().lockFlash?.id ?? 0) + 1;
    // loaded lazily: the sound module imports this store, so a static import would be circular
    void import('../ui/sound.ts').then((m) => m.play('reject5'));
    set({ lockFlash: { id, key, label } });
    window.setTimeout(() => {
      if (get().lockFlash?.id === id) set({ lockFlash: null });
    }, 1600);
  },
  notice: null,
  // shows a short red message (a refused change), which goes by itself after a few seconds
  notify(text) {
    const id = (get().notice?.id ?? 0) + 1;
    set({ notice: { id, text } });
    setTimeout(() => {
      if (get().notice?.id === id) set({ notice: null });
    }, 3200); // the phone notice's stay (index.css .phone-notice); desktop's text fades by 2.2s
  },
  // clears the notice at once (a tap on the phone's notice)
  dismissNotice() {
    set({ notice: null });
  },
  tooltipMode: (() => {
    try {
      const v = localStorage.getItem('hcp.tooltips') as TooltipMode | null;
      return v && TOOLTIP_MODES.includes(v) ? v : 'enabled';
    } catch {
      return 'enabled';
    }
  })(),
  shift: false,

  // sets the tooltip mode and remembers it in this browser
  setTooltipMode(m) {
    try {
      localStorage.setItem('hcp.tooltips', m);
    } catch {
      /* ignore */
    }
    set({ tooltipMode: m });
  },

  // opens or closes the menu
  setMenu(menuOpen) {
    set({ menuOpen });
  },

  /**
   * Show another game version's data on New Build (its version picker).
   *
   * The data is downloaded first and shown only if New Build is still open on the same server and
   * no newer pick replaced this one; a failed download is told in plain words.
   *
   * @see Store::selectVersion()
   */
  async selectVersion(id) {
    const { versions, gd } = get();
    const version = versions?.versions.find((x) => x.id === id);
    if (!version) return false;
    // counted before anything else: picking the version already shown takes back a pick still loading
    const seq = ++serverSeq;
    if (gd?.core.manifest.dataVersion === id) return true;
    const server = shownServer();
    try {
      // a pick again of a version whose download has stalled starts it anew (New Build has no Try again)
      const data = await dataFor(server, version, /*retry=*/ true);
      // left New Build while it loaded, the server changed, or a newer version or server was picked
      if (get().screenId !== 'setup' || get().serverId !== server.id || seq !== serverSeq) return false;
      set({ gd: data, steps: levelSteps(data.core) });
      return true;
    } catch (e) {
      if (seq !== serverSeq) return false; // a pick already replaced: nothing to say
      console.error(`couldn't load ${server.id}/${version.id}`, e);
      get().notify(`Couldn't load ${version.label}'s game data. Check your connection, then try again.`);
      return false;
    }
  },

  /**
   * Open a build from outside (link, saved build, import) on its own server and game version.
   *
   * The build goes through checkBuild against that version's data before it replaces anything: a
   * repairable one is repaired, an unusable one refused. A game version the site no longer has opens
   * on the nearest one, with a note saying so.
   *
   * @see Store::openBuild()
   */
  async openBuild(build) {
    const server = buildServer(build);
    const versions = await versionsFor(server);
    const { version, missing } = resolveVersion(versions, build.dataVersion);
    const gd = await dataFor(server, version);
    // checked before it replaces anything: an unusable build is refused, a repairable one repaired
    const { build: checked, fixes } = checkBuild(gd, build);
    if (!checked) throw refusedBuild(fixes);
    if (fixes.length) console.warn('build repaired:', fixes);
    persist(checked);
    persistNotes(null, undefined);
    set({
      serverId: server.id,
      versions,
      gd,
      steps: levelSteps(gd.core),
      build: checked,
      screenId: 'overview',
      level: undefined,
      menuOpen: false,
      poolsBlinked: false,
      epicBlinked: false,
      patchNotes: null,
    });
    warnInvalidPair();
    const note = missingNote(missing, version);
    if (note) get().notify(note);
  },

  // opens a build, telling the player in a dialog (not throwing) when it can't be opened
  async loadBuild(build) {
    try {
      await get().openBuild(build);
      return true;
    } catch (e) {
      const f = describeImportFailure(e, "Couldn't open that build", "Couldn't open the build");
      await get().tell({ title: f.title, text: f.text });
      return false;
    }
  },

  /**
   * Load again after a failure (the error screen's Try again): downloads that have stalled are
   * given up, the rest of what was cached is dropped, and load() runs anew.
   *
   * @see Store::retryLoad()
   */
  retryLoad() {
    // A download still coming in is kept: the new load waits for it too, and starting it over
    // would only throw away what it has (and, for one that has no answer yet, its place in line).
    // One that has stalled (nothing received for STALLED_MS) is given up: its requests are cancelled, so
    // the browser lets go of them, and its files are asked for past the browser's cache
    // (Watch.cancel). All else, what has arrived included, leaves the caches and is fetched
    // afresh, as Try again has always done.
    const coming = new Set<Promise<unknown>>();
    for (const d of [...underWay]) {
      if (d.watch.quiet(STALLED_MS)) {
        underWay.delete(d);
        d.watch.cancel();
      } else coming.add(d.made);
    }
    const caches: Map<string, Promise<unknown>>[] = [versionCache, dataCache];
    for (const cache of caches) {
      for (const [key, made] of cache) if (!coming.has(made)) cache.delete(key);
    }
    set({ screenId: 'loading' });
    void get().load();
  },

  /**
   * Load the game data and open what the page starts with.
   *
   * In order: the build in the address's share link, else this tab's or the browser's remembered
   * build (each checked against its own game version's data, and for the server the address
   * names), else New Build on the server the address names or the player picks. After a long break
   * the player's own build is not reopened unannounced: the server list asks first. A load that a
   * newer load() overtook shows nothing. Every build found goes through checkBuild first: what it
   * repairs is kept (and logged), and a build it refuses is not opened. A link that can't be opened
   * is told in plain words; a remembered build that can't is told only when the player asked to
   * continue it or it could not be read at all.
   */
  async load() {
    const run = ++loadSeq;
    // a newer load() has started: this one shows nothing
    const stale = () => run !== loadSeq;
    const read = location.hash; // the address's link as this load reads it
    try {
      // the server the address names (/HatesCoHPlanner/Homecoming/), if any
      const named = serverFromPath(location.pathname, import.meta.env.BASE_URL);
      // every build from outside the app is checked (and repaired where safe) against its own game
      // version's data before it is used or saved again: a share link (#b=...) first, else this
      // tab's / the browser's remembered build. A link is for the server its address names (one
      // naming none is Homecoming's); a remembered build for another server than the address
      // names is left for that server's address.
      const hashMatch = /#b=([A-Za-z0-9_-]+)/.exec(location.hash);
      const candidates: (() => Promise<Build | undefined>)[] = [
        async () => {
          if (!hashMatch) return undefined;
          // an address naming a server the site doesn't carry: never open its link on another's data
          if (named.unknown) throw unknownServer(named.unknown);
          const linked = await decodeShare(hashMatch[1]!);
          return withServer(linked, shareServer(named, linked.dataVersion));
        },
        async () => restore((r) => !named.server || serverOf(r) === named.server.id),
      ];
      let linkFailed: unknown; // why the address's share link couldn't be opened, if it couldn't
      let lastFailed: unknown; // why the remembered build couldn't be opened, if it couldn't
      let lastUnreadable = false; // the remembered build made the check itself fail
      // a bad link falls back to the remembered build, then says so
      const tellLink = (opened: boolean) => {
        if (linkFailed === undefined) return;
        const f = describeImportFailure(
          linkFailed,
          "The share link in the page's address couldn't be opened",
          "Couldn't open the share link",
        );
        void get().tell({ title: f.title, text: opened ? `${f.text}\nYour last build is open instead.` : f.text });
      };
      let linkFor: string | undefined; // the server the address's link was decoded for, when it was
      let asked = false; // the return question (below) is asked once per load
      let fresh: GameServer | undefined; // the server it picked for a new build instead
      let continued: GameServer | undefined; // the server of the build it was told to continue
      for (const [k, next] of candidates.entries()) {
        let raw: Build | undefined;
        try {
          raw = await next();
        } catch (e) {
          if (k === 0) linkFailed = e;
          continue;
        }
        if (stale()) return;
        if (!raw) continue;
        if (k === 0) linkFor = serverOf(raw);
        const server = serverById(serverOf(raw));
        if (!server) {
          if (k === 0) linkFailed = unknownServer(String(raw.server));
          continue;
        }
        // after a long break the player's own build (this browser's remembered one, or the link a
        // reloaded tab keeps in its address) doesn't reopen unannounced: the server list asks first,
        // with a button that continues it. A link someone sent opens as always.
        if (
          AWAY_AT_LOAD &&
          !asked &&
          SERVERS.length > 1 &&
          hasPicks(raw) &&
          (k === 1 || (await isRemembered(hashMatch?.[1] ?? '', server.id)))
        ) {
          if (stale()) return; // a newer load asks for itself
          asked = true;
          prefetch(server, raw.dataVersion); // what Continue opens
          const id =
            returnAnswer ??
            (await get().askServer(
              /*cancellable=*/ false,
              (named.server ?? lastServer() ?? server).id,
              resumeLabel(raw, server),
            ));
          if (id === null) return; // a newer load() asked again (React's dev double mount): it carries on
          returnAnswer = id;
          if (id !== CONTINUE_BUILD) {
            fresh = serverById(id);
            // New Build: the address no longer carries the build (it stays remembered until a new one starts)
            if (k === 0 && typeof history !== 'undefined')
              history.replaceState(history.state, '', `${location.pathname}${location.search}`);
            break;
          }
          continued = server;
        }
        let versions: GameVersions;
        try {
          versions = await versionsFor(server);
        } catch (e) {
          // A link whose server's version list won't load stops on the error screen with its
          // address as it was, so Try again reads the link again; so does a build the player just
          // asked to continue (Try again keeps that answer). Any other remembered build's is left
          // like one whose data won't load (below): its server being down must not keep the
          // player from the others.
          if (k === 0 || continued) throw e;
          if (stale()) return;
          console.error(`couldn't load ${server.id}'s version list for a remembered build`, e);
          lastFailed = e;
          continue;
        }
        if (stale()) return;
        const { version, missing } = resolveVersion(
          versions,
          typeof raw.dataVersion === 'string' ? raw.dataVersion : undefined,
        );
        let gd: GameData;
        try {
          gd = await dataFor(server, version);
        } catch (e) {
          if (stale()) return;
          // that version's data won't load (a network hiccup): try the next build, then New Build,
          // rather than stopping on the error screen
          console.error(`couldn't load ${server.id}/${version.id} for a ${k === 0 ? 'linked' : 'remembered'} build`, e);
          if (k === 0) linkFailed = e;
          else lastFailed = e;
          continue;
        }
        if (stale()) return;
        let c: Checked;
        try {
          c = checkBuild(gd, raw);
        } catch (e) {
          // a build the check itself can't read (it should refuse it, not throw): left like one it
          // refuses, and said so, since a stored one would otherwise fail every load until the
          // browser's site data is cleared
          console.error(`couldn't check a ${k === 0 ? 'linked' : 'remembered'} build`, e);
          if (k === 0) linkFailed = e;
          else {
            lastFailed = e;
            lastUnreadable = true;
          }
          continue;
        }
        if (!c.build) {
          // a build started but with no power picked yet (the address keeps it from New Build's
          // first screen) is nothing to open, not a broken link
          if (k === 0 && c.fixes[c.fixes.length - 1] !== 'no powers picked yet') linkFailed = refusedBuild(c.fixes);
          else if (k === 1) lastFailed = refusedBuild(c.fixes);
          continue;
        }
        if (c.fixes.length) console.warn('saved build repaired:', c.fixes);
        persist(c.build);
        set({
          serverId: server.id,
          versions,
          gd,
          steps: levelSteps(gd.core),
          build: c.build,
          screenId: 'overview',
          patchNotes: restoreNotes(c.build),
        });
        warnInvalidPair();
        const note = missingNote(missing, version);
        if (note) get().notify(note);
        tellLink(true);
        return;
      }
      // asked to continue a build that then couldn't open, or a remembered build the check couldn't
      // read at all: say so (a link already says why), and show New Build on its server rather than
      // asking again
      if ((continued || lastUnreadable) && linkFailed === undefined && lastFailed !== undefined) {
        const f = describeImportFailure(
          lastFailed,
          "Your last build couldn't be opened",
          "Couldn't open your last build",
        );
        void get().tell({ title: f.title, text: f.text });
      }
      // no build: New Build on the server picked above, else the one the address names; else, for a
      // link refused for what it holds (damaged, another server's, a build checkBuild refuses), its
      // own server (the one its code was made on; for a damaged code the default, as for every link
      // at the site root before servers), where the reason is told; else, once the site carries more
      // than one, the player picks (the server last shown in this browser, else the default, is one
      // key press away, and its data loads while the list is open), so a link whose server's data
      // won't load leaves the other servers a click away; else the only one
      // (an address naming a server the site doesn't carry is never opened as another's: it asks)
      const refused = linkFailed instanceof ImportProblem && !named.unknown;
      let chosen =
        fresh ?? continued ?? named.server ?? (refused ? (serverById(linkFor ?? '') ?? defaultServer()) : undefined);
      if (!chosen && SERVERS.length > 1) {
        const likely = lastServer() ?? defaultServer();
        prefetch(likely);
        const id = await get().askServer(/*cancellable=*/ false, likely.id);
        if (id === null) return; // a newer load() asked again (React's dev double mount): it carries on
        chosen = serverById(id);
      }
      chosen ??= defaultServer();
      const versions = await versionsFor(chosen);
      const gd = await dataFor(chosen, resolveVersion(versions, undefined).version);
      if (stale()) return;
      // a link that couldn't open stays in the address for a reload to retry, but only on its own
      // server: shown on another (a bare Thunderspy code whose data didn't load, Homecoming picked)
      // the address would name the wrong server for it. At the site root it moves to its own
      // server's address, so the reload reads it for that server (a damaged code names none, and
      // stays only on the default server, where a link at the root is read).
      if (linkFailed !== undefined && typeof history !== 'undefined') {
        if (linkFor && linkFor !== chosen.id)
          history.replaceState(history.state, '', `${location.pathname}${location.search}`);
        else if (linkFor && hashMatch && !named.server && !named.unknown) {
          history.replaceState(
            history.state,
            '',
            `${serverHref(chosen, import.meta.env.BASE_URL)}${location.search}${location.hash}`,
          );
        }
      }
      set({ serverId: chosen.id, versions, gd, steps: levelSteps(gd.core), build: undefined, screenId: 'setup' });
      tellLink(false);
    } catch (e) {
      if (stale()) return;
      // in plain words: the details go to the console
      console.error("couldn't load the planner", e);
      set({ screenId: 'error', error: LOAD_FAILED });
    } finally {
      // a link pasted into the address while this load ran changed only the hash, and the load had
      // read the address already: read it now, as a link pasted into an open planner (it asks
      // before it replaces a build with work)
      if (!stale() && linkWhileLoading && get().versions) {
        linkWhileLoading = false;
        if (location.hash !== read) readPastedLink();
      }
    }
  },

  /**
   * Start a new build's wizard on the game data shown.
   *
   * Refused (with a notice) when the archetype, power sets or origin don't belong to that data, as
   * New Build's choices may be from another server's or version's data that was swapped out
   * meanwhile. An archetype whose training forces a respec starts as a Respec build, to that level
   * at least.
   *
   * @see Store::startBuild()
   */
  startBuild(args) {
    const { gd } = get();
    if (!gd) return;
    // the choices must belong to the data shown: New Build's may have been made on another server's
    // or version's data that replaced it meanwhile (each server numbers its archetypes and sets)
    const at = gd.archetypeById.get(args.at);
    // whether a power set (by id) is one of an archetype's category
    const inCategory = (category: string | undefined, id: number) =>
      !!category && gd.setsInCategory(category).some((s) => s.id === id);
    if (
      !at ||
      !inCategory(at.cats.pri, args.primary) ||
      !inCategory(at.cats.sec, args.secondary) ||
      !gd.core.origins.some((o) => o.id === args.origin)
    ) {
      get().notify('The game data changed while you chose: pick the archetype and power sets again.');
      return;
    }
    // an archetype whose training forces a respec (Arachnos Soldier and Widow) is planned as a
    // Respec build only, to that level at least (respecOnlyNote)
    const forced = levelUpRespec(gd, at);
    const respecTo = forced === undefined ? args.respecTo : Math.max(args.respecTo ?? MAX_LEVEL, forced);
    const build = newBuild({
      ...args,
      respecTo,
      server: gd.serverId,
      dataVersion: gd.core.manifest.dataVersion,
      pickCount: gd.core.schedule.power.length,
    });
    persist(build);
    persistNotes(null, undefined);
    const flow = respecTo !== undefined ? respecSteps(get().steps, respecTo) : undefined;
    set({
      build,
      screenId: 'level',
      level: { step: 0, pickInStep: 0, mode: 'wizard', sub: 'power', base: build, orig: build, pendingSlots: [], flow },
      poolsBlinked: false,
      epicBlinked: false,
      patchNotes: null,
    });
  },

  // replaces the build and remembers it
  setBuild(build) {
    persist(build);
    set({ build });
  },

  // shows New Build, leaving any level-up flow
  toSetup() {
    set({ screenId: 'setup', level: undefined });
  },

  /**
   * Show the overview.
   *
   * When New Build switched to another game version or server meanwhile, the open build's own data
   * is loaded again first (loadBuild), and its invalid power sets warning is not repeated.
   *
   * @see Store::toOverview()
   */
  toOverview() {
    // the New Build screen may have switched to another game version or server: show the build's own again
    const { build, gd } = get();
    if (build && gd && (build.dataVersion !== gd.core.manifest.dataVersion || serverOf(build) !== gd.serverId)) {
      // the build already open, shown again: its invalid power sets warning isn't repeated
      reopening = build;
      reopens++;
      void get()
        .loadBuild(build)
        .finally(() => {
          if (--reopens === 0) reopening = undefined;
        });
      return;
    }
    set({ screenId: 'overview', level: undefined });
  },

  // picks the power (or none) on the power screen; a new pool or epic set stays only while the power belongs to it
  choosePower(powerId) {
    const { level, gd } = get();
    if (!level || !gd) return;
    // A new pool/epic set stays shown only while the chosen power belongs to it.
    const keepSet =
      powerId !== undefined &&
      level.pendingSet !== undefined &&
      gd.setOfPower.get(powerId)?.powerSet.id === level.pendingSet;
    set({ level: { ...level, pendingPower: powerId, pendingSet: keepSet ? level.pendingSet : undefined } });
  },

  // shows the pool or epic power set picker in place of the power screen
  openSetPicker(kind) {
    const { level } = get();
    if (level) set({ level: { ...level, sub: kind } });
  },

  // back to the power screen, with the set and power picked on the set picker (none when it was cancelled)
  closeSetPicker(setId, powerId) {
    const { level } = get();
    if (!level) return;
    if (setId === undefined || powerId === undefined) {
      set({ level: { ...level, sub: 'power' } });
      return;
    }
    set({ level: { ...level, sub: 'power', pendingSet: setId, pendingPower: powerId } });
  },

  // places one more slot of this level on the entry with this key (not yet confirmed)
  addPendingSlot(key) {
    const { level } = get();
    if (level) set({ level: { ...level, pendingSlots: [...level.pendingSlots, key] } });
  },

  // takes back the pending slot at this index in the list
  removePendingSlot(index) {
    const { level } = get();
    if (level) set({ level: { ...level, pendingSlots: level.pendingSlots.filter((_, i) => i !== index) } });
  },

  /**
   * Confirm the screen's choices and move on.
   *
   * Reopening a power from the overview goes through finishSwap (which asks when the swap drops
   * enhancements); reopening slots returns to the overview. In the wizard it goes to the next
   * pick, then the level's slot screen, then the next level, and after the last step to the
   * overview.
   */
  finishLevel() {
    const { gd, steps, level } = get();
    if (!gd || !level) return;
    if (level.mode === 'edit' && level.sub === 'power') {
      void finishSwap(gd, steps, level);
      return;
    }
    const build = booked(gd, steps, level, previewBuild(gd, steps, level));
    persist(build);
    if (level.mode === 'edit') {
      set({ build, screenId: 'overview', level: undefined });
      openNext(level.then);
      return;
    }
    // advance the wizard
    const flow = stepsOf(steps, level);
    let step = level.step;
    let pickInStep = level.pickInStep;
    const current = flow[step];
    if (level.sub !== 'slots' && current && pickInStep + 1 < current.picks.length) {
      pickInStep++;
    } else if (level.sub !== 'slots' && current && current.slots > 0) {
      set({
        build,
        level: {
          ...level,
          base: build,
          sub: 'slots',
          pendingPower: undefined,
          pendingSet: undefined,
          pendingSlots: [],
        },
      });
      return;
    } else {
      step++;
      pickInStep = 0;
    }
    const next = flow[step];
    if (!next) {
      const done = atOverview(gd, build);
      persist(done);
      set({ build: done, screenId: 'overview', level: undefined });
      return;
    }
    set({
      build,
      level: {
        step,
        pickInStep,
        mode: 'wizard',
        sub: next.picks.length ? 'power' : 'slots',
        base: build,
        orig: build,
        pendingSlots: [],
        flow: level.flow,
      },
    });
  },

  /**
   * Go back one screen in the wizard, discarding the level it lands on and everything after it.
   *
   * Refused (with a notice) while any of what it would discard holds an enhancement. Before the
   * first step it returns to New Build. When a level was reopened from the overview it leaves, and
   * the build as it was is restored.
   */
  backLevel() {
    const { gd, steps, level, build } = get();
    if (!gd || !level || !build) return;
    if (level.mode === 'edit') {
      set({ screenId: 'overview', level: undefined, build: level.orig });
      return;
    }
    // previous position in the wizard
    const flow = stepsOf(steps, level);
    let step = level.step;
    let pickInStep = level.pickInStep;
    let sub: LevelSub = level.sub === 'slots' ? 'slots' : 'power';
    const current = flow[step];
    if (sub === 'slots' && current && current.picks.length) {
      sub = 'power';
      pickInStep = current.picks.length - 1;
    } else if (sub === 'power' && pickInStep > 0) {
      pickInStep--;
    } else {
      step--;
      const previous = flow[step];
      if (!previous) {
        set({ screenId: 'setup', level: undefined });
        return;
      }
      sub = previous.slots > 0 ? 'slots' : 'power';
      pickInStep = Math.max(0, previous.picks.length - 1);
    }
    const target = flow[step]!;
    const committed = level.base;
    // Back discards that level and everything after it: not while any of it holds enhancements
    const order = flow.flatMap((s) => s.picks);
    if (dropsEnhancements(gd, committed, target, sub === 'slots' ? null : target.picks[pickInStep]!, true, order)) {
      get().notify(LOCKED);
      return;
    }
    if (sub === 'slots') {
      const pending = slotKeysAt(gd, committed, stepSlotLevels(target));
      const base = withoutLevel(committed, target, null, true);
      set({
        build: base,
        level: { step, pickInStep, mode: 'wizard', sub, base, orig: base, pendingSlots: pending, flow: level.flow },
      });
    } else {
      const pickIndex = target.picks[pickInStep]!;
      const base = withoutLevel(committed, target, pickIndex, true, false, order);
      const offer = offerAgain(gd, base, pickIndex, committed.picks[pickIndex]?.power);
      set({
        build: base,
        level: {
          step,
          pickInStep,
          mode: 'wizard',
          sub,
          base,
          orig: base,
          ...offer,
          pendingSlots: [],
          flow: level.flow,
        },
      });
    }
  },

  // Cancel: a reopened level goes back to the overview as it was; in the wizard it is a step back
  cancelLevel() {
    const { level } = get();
    if (level?.mode === 'edit') set({ screenId: 'overview', level: undefined, build: level.orig });
    else get().backLevel();
  },

  /**
   * Reopen a pick of the build on its power screen, the pick emptied in the working copy while the
   * build itself stays as it was (Cancel restores it).
   *
   * @see Store::editPick()
   */
  editPick(pickIndex, then) {
    const { build, steps } = get();
    if (!build) return;
    // a swap that drops enhancements or slots is asked about on Finish (finishSwap)
    const gd = get().gd;
    const step = steps.findIndex((s) => s.picks.includes(pickIndex));
    if (step < 0) return;
    const base = cloneBuild(build);
    base.picks[pickIndex] = null;
    const powerId = build.picks[pickIndex]?.power;
    set({
      screenId: 'level',
      level: {
        step,
        pickInStep: steps[step]!.picks.indexOf(pickIndex),
        mode: 'edit',
        sub: 'power',
        base,
        orig: build,
        ...(gd ? offerAgain(gd, base, pickIndex, powerId) : { pendingPower: powerId }),
        pendingSlots: [],
        ...(then?.length ? { then: [...then] } : {}),
      },
    });
  },

  /**
   * Reopen the slots gained at a level on the slot screen.
   *
   * Slots holding enhancements stay where they are (locked); only the empty ones can move. A
   * Respec build's level within its respec is refused (with a notice) until every power is chosen.
   *
   * @param level The level (0-based).
   */
  editSlots(level) {
    const { gd, build, steps } = get();
    if (!gd || !build) return;
    // a respec places its slots after every power is chosen: until then, Continue Respec
    const end = build.respecTo;
    if (
      end !== undefined &&
      level <= end &&
      build.picks.some((p, i) => !p && (gd.core.schedule.power[i] ?? 99) <= end)
    ) {
      get().notify('Choose every power first: use Continue Respec');
      return;
    }
    // the slots booked at that level, as leveling reopens them (a respec's may move to any power:
    // BuildRules.slotsAnyPower); slots holding enhancements stay where they are (locked), only the
    // empty ones can move
    const step = steps.findIndex((s) => s.level === level && s.slots > 0);
    if (step < 0) return;
    const pending = slotKeysAt(gd, build, [level], true);
    const base = withoutLevel(build, steps[step]!, null, false, true);
    set({
      screenId: 'level',
      level: { step, pickInStep: 0, mode: 'edit', sub: 'slots', base, orig: build, pendingSlots: pending },
    });
  },

  /**
   * End the wizard at the level it is on (View Build, Save, Share mid-leveling): the build keeps
   * its choices so far and the overview hides the levels after it.
   *
   * @param openMenu Whether the menu is open on the overview.
   */
  stopHere(openMenu) {
    // View Build / Save / Share mid-leveling: the build ends at this level (its choices so far
    // included) and the overview hides the levels after it
    const { gd, steps, level } = get();
    if (!gd || !level || level.mode !== 'wizard') return;
    const step = stepsOf(steps, level)[level.step];
    if (!step) return;
    const now = previewBuild(gd, steps, level);
    // a respec stopped on its slot screens has every power: it ends at its respec level
    const build = atOverview(gd, {
      ...now,
      endLevel: level.flow && !step.picks.length ? (now.respecTo ?? 49) : step.level,
    });
    persist(build);
    set({ build, screenId: 'overview', level: undefined, menuOpen: openMenu });
  },

  /**
   * Pick the wizard up where it stopped (Continue Leveling, Continue Respec), at the first step
   * that is not finished (continueTarget). The build's stop level is cleared (a respec's goes back
   * to its respec level).
   */
  continueLeveling() {
    const { gd, build, steps } = get();
    if (!gd || !build) return;
    const where = continueTarget(gd, build, steps);
    if (!where) return;
    const { flow, step, target } = where;
    const updated = cloneBuild(build);
    if (flow) updated.endLevel = build.respecTo! < 49 ? build.respecTo : undefined;
    else delete updated.endLevel;
    persist(updated);
    const firstPick = target.picks.findIndex((k) => !updated.picks[k]);
    const sub: LevelSub = firstPick >= 0 ? 'power' : 'slots';
    const pendingSlots = sub === 'slots' ? slotKeysAt(gd, updated, stepSlotLevels(target), true) : [];
    const base = sub === 'slots' ? withoutLevel(updated, target, null, false, true) : updated;
    set({
      build: base,
      screenId: 'level',
      level: { step, pickInStep: Math.max(0, firstPick), mode: 'wizard', sub, base, orig: base, pendingSlots, flow },
    });
  },

  // sets Sound off (muted) or on for this tab and remembers it in this browser
  setMuted(m) {
    try {
      localStorage.setItem('hcp.muted', m ? '1' : '0');
    } catch {
      /* ignore */
    }
    set({ muted: m });
  },

  // sets the login-screen music on or off for this tab and remembers it in this browser
  setMusicOn(on) {
    try {
      localStorage.setItem('hcp.music', on ? '1' : '0');
    } catch {
      /* ignore */
    }
    set({ musicOn: on });
  },
}));

/**
 * The page address for the app's state: the build's server's (its share code opens on that
 * server's data), or with no build the server the New Build screen shows.
 *
 * @param s The store's state.
 * @return The address path ("/HatesCoHPlanner/Homecoming/").
 */
function addressPath(s: { build?: Build; serverId: string }): string {
  const server = serverById(s.build ? serverOf(s.build) : s.serverId) ?? defaultServer();
  return serverHref(server, import.meta.env.BASE_URL);
}

// The address bar always carries this tab's build as a share code on its server's address
// (/HatesCoHPlanner/Homecoming/#b=...), replaced in place so edits don't pile up Back-button
// entries: a reload, a bookmark or a copied address brings back exactly this build, and two tabs
// keep two builds apart.
if (typeof window !== 'undefined') {
  let timer = 0;
  useStore.subscribe((s, previous) => {
    if (s.build === previous.build || !s.build) return;
    const build = s.build;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      void encodeShare(build)
        .then((shareCode) => {
          if (useStore.getState().build !== build) return;
          const want = `${addressPath(useStore.getState())}${location.search}#b=${shareCode}`;
          // replaceState fires no hashchange, so this doesn't reload the build
          if (`${location.pathname}${location.search}${location.hash}` !== want)
            history.replaceState(history.state, '', want);
        })
        .catch(() => undefined);
    }, 300);
  });
  // with no build the address names the server shown (an old or bare address gains it). A share
  // code left in it (a link that couldn't open) stays only while the address still means the same
  // server: moved to another one, a reload would open it on the wrong data. A build cleared by a
  // server switch takes its share code with it, so a reload can't bring it back.
  useStore.subscribe((s, previous) => {
    // the error screen leaves the address as it was, so Try again and a reload read the same link
    // (the store's server there may only be the default: the address named none)
    if (s.build || s.screenId === 'loading' || s.screenId === 'error') return;
    const cleared = !!previous.build;
    if (!cleared && s.serverId === previous.serverId && previous.screenId !== 'loading') return;
    window.clearTimeout(timer); // a share code still being written for the cleared build
    const path = addressPath(s);
    const was = serverFromPath(location.pathname, import.meta.env.BASE_URL);
    const same = !was.unknown && (was.server?.id ?? DEFAULT_SERVER) === s.serverId;
    const hash = cleared || !same ? '' : location.hash;
    if (location.pathname !== path || location.hash !== hash)
      history.replaceState(history.state, '', `${path}${location.search}${hash}`);
  });
}

// A click, tap, key or wheel in any tab is a use: a page load after RETURN_AFTER without one asks
// before reopening the last build (see load)
if (typeof window !== 'undefined') trackUse(window);

// The logo's server list belongs to New Build: a build opening behind it (a link pasted into the
// address bar) closes it, since a pick there could no longer switch anything. So does a dialog
// opening while it is up (that link's question): the list draws above dialogs and takes Enter and
// Space, so the dialog's own keys would pick a server instead.
useStore.subscribe((s, previous) => {
  if (!s.serverAsk?.cancellable) return;
  if ((previous.screenId === 'setup' && s.screenId !== 'setup') || (s.confirmDialog && !previous.confirmDialog))
    s.closeServerAsk(null);
});

// The server shown once the page is up (picked, switched to, or a build's) is the one the server
// list starts on next time
if (typeof window !== 'undefined') {
  useStore.subscribe((s, previous) => {
    if (s.screenId === 'loading' || s.screenId === 'error') return;
    if (s.serverId !== previous.serverId || s.screenId !== previous.screenId) rememberServer(s.serverId);
  });
}

// The tab's title names the build ("HCP: <name>"), so a bookmark or a copied tab carries the name
if (typeof document !== 'undefined') {
  // sets the tab's title from the build's name
  const showTitle = (build: Build | undefined) => {
    const t = tabTitle(build?.name);
    if (document.title !== t) document.title = t;
  };
  showTitle(useStore.getState().build);
  useStore.subscribe((s, previous) => {
    if (s.build !== previous.build) showTitle(s.build);
  });
}

/**
 * Read the share link in the address into the open planner: a link pasted into a tab that already
 * has the planner open only changes the hash (the page does not reload), so the linked build loads
 * when the hash changes too.
 *
 * While the page is still loading there is nothing to open it on yet. A question the load asked
 * (the first visit's server list, the return question) would hold the link back until a reload, so
 * the load starts over with it; a load still downloading reads it once it is done (load()).
 */
export function readPastedLink(): void {
  const m = /#b=([A-Za-z0-9_-]+)/.exec(location.hash);
  const { versions, loadBuild, screenId, serverAsk, closeServerAsk, load } = useStore.getState();
  if (!m) return;
  if (!versions) {
    if (screenId !== 'loading') return; // the error screen: Try again reads the address
    if (serverAsk && !serverAsk.cancellable) {
      closeServerAsk(null); // the waiting load stops there
      void load();
    } else linkWhileLoading = true;
    return;
  }
  const named = serverFromPath(location.pathname, import.meta.env.BASE_URL);
  // for the server the address names (or, naming none, the one the code's game version belongs to)
  const decoding = named.unknown
    ? Promise.reject(unknownServer(named.unknown))
    : decodeShare(m[1]!).then((d) => withServer(d, shareServer(named, d.dataVersion)));
  void decoding.then(
    async (linked) => {
      // the build open now, after the waits above (it may have changed meanwhile)
      const current = useStore.getState().build;
      // the link's name isn't checked yet: shown as the planner would keep it
      const incoming = cleanName(linked.name) ? `"${cleanName(linked.name)}"` : 'another build';
      // as the Build menu does: a build with work is only replaced once the user agrees (and the
      // link to the build already open replaces nothing)
      if (current && hasWork(current)) {
        if ((await encodeShare(current)) === m[1] && serverOf(current) === serverOf(linked)) return;
        const keep = await saveFirstText(current);
        const ok = await useStore.getState().askConfirm({
          title: 'Replace the current build?',
          text: `The link opens ${incoming}, replacing ${current.name ? `"${current.name}"` : 'your current build'}.${keep}`,
          okLabel: 'Replace',
        });
        if (!ok) {
          // keep the address on the build that stays open (on its own server's address)
          void encodeShare(current).then((shareCode) =>
            history.replaceState(
              history.state,
              '',
              `${addressPath(useStore.getState())}${location.search}#b=${shareCode}`,
            ),
          );
          return;
        }
      } else if (!current) {
        const answer = await askOverRemembered(
          'Replace your last build?',
          `Opening the link's build ${incoming}`,
          'Replace',
        );
        if (answer !== 'go') {
          // Cancel stays on New Build, and the declined link leaves the address so a reload
          // doesn't open it, unless the address has moved on to another link since. A question a
          // newer dialog replaced decided nothing: the link stays. Opening the remembered build
          // instead writes that build's code.
          if (answer === 'cancel' && location.hash === `#b=${m[1]}`)
            history.replaceState(history.state, '', `${addressPath(useStore.getState())}${location.search}`);
          return;
        }
      }
      await loadBuild(linked); // loads its game version, checks it first, and says when it can't
    },
    (e: unknown) => {
      // a bad link leaves the current build alone, and says why
      const f = describeImportFailure(e, "The share link couldn't be opened", "Couldn't open the share link");
      void useStore.getState().tell({ title: f.title, text: f.text });
    },
  );
}

if (typeof window !== 'undefined') window.addEventListener('hashchange', readPastedLink);

/**
 * What a switch changed in another tab of the site means for this one (the storage event).
 *
 * Every switch is saved in localStorage, so each new or reloaded tab starts from the last change
 * made in any tab. Tabs already open follow only Tooltips: Sound and Music stay as each tab has
 * them, so tabs open side by side to compare builds don't all start the music, each at its own
 * place in the track.
 *
 * @param key The localStorage key that changed (null: the site's storage was cleared).
 * @param value Its new value.
 * @return The state to set in this tab, or null for none.
 */
export function fromOtherTab(key: string | null, value: string | null): { tooltipMode: TooltipMode } | null {
  if (key === 'hcp.tooltips')
    return { tooltipMode: TOOLTIP_MODES.includes(value as TooltipMode) ? (value as TooltipMode) : 'enabled' };
  if (key === null) return { tooltipMode: 'enabled' }; // site data cleared: the default
  return null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    const change = fromOtherTab(e.key, e.newValue);
    if (change) useStore.setState(change);
  });
}

// Shift held anywhere switches Enabled tooltips to their Advanced view
if (typeof window !== 'undefined') {
  // tracks the Shift key going down or up
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Shift' && useStore.getState().shift !== (e.type === 'keydown'))
      useStore.setState({ shift: e.type === 'keydown' });
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', () => useStore.getState().shift && useStore.setState({ shift: false }));
}

/** @return Which tooltip a hover shows now: none, the normal one, or the advanced one. */
export function useTooltipLevel(): 'off' | 'basic' | 'advanced' {
  const tooltipMode = useStore((s) => s.tooltipMode);
  const shift = useStore((s) => s.shift);
  if (tooltipMode === 'disabled') return 'off';
  return tooltipMode === 'advanced' || shift ? 'advanced' : 'basic';
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  const w = window as unknown as { __store: typeof useStore; __autoWizard: () => string };
  w.__store = useStore;
  // Dev helper: walk the wizard to level 50 taking the first legal power and spreading slots.
  w.__autoWizard = () => {
    for (let guard = 0; guard < 400; guard++) {
      const s = useStore.getState();
      if (s.screenId !== 'level' || !s.level || !s.gd) return s.screenId;
      const l = s.level;
      if (l.sub === 'slots') {
        const step = stepsOf(s.steps, l)[l.step]!;
        const levels = stepSlotLevels(step);
        for (let k = 0; k < 200; k++) {
          const current = useStore.getState().level!;
          const rules = new BuildRules(s.gd, previewBuild(s.gd, s.steps, current));
          if (rules.slotsLeft(levels) <= 0) break;
          const cands = rules.entries().filter((e) => rules.slotBlock(e, step.level, levels) === null);
          const entry = cands[k % Math.max(1, cands.length)];
          if (!entry) break;
          s.addPendingSlot(entry.key);
        }
        useStore.getState().finishLevel();
        continue;
      }
      const pickIndex = currentPick(s.steps, l);
      const rules = new BuildRules(s.gd, l.base);
      let chosen = rules
        .setOptions(pickIndex)
        .flatMap((o) => o.powers)
        .find((o) => o.state === 'available')?.power.id;
      if (chosen === undefined) {
        for (const c of rules.newSetChoices('pool', pickIndex).filter((c) => !c.block)) {
          chosen = c.powerSet.p.map((pid) => rules.powerOption(pid, pickIndex)).find((o) => o.state === 'available')
            ?.power.id;
          if (chosen !== undefined) break;
        }
      }
      if (chosen === undefined) return `stuck at pick ${pickIndex}`;
      useStore.getState().choosePower(chosen);
      useStore.getState().finishLevel();
    }
    return 'guard';
  };
}

// the message a build whose power sets can't go together opens with, and how long its OK stays locked
export const PAIR_WARNING_TITLE = 'Invalid power sets';
const PAIR_WARNING_WAIT = 5; // seconds
let pairWarnings = 0; // warnings asked for: only the latest one shows
let reopening: Build | undefined; // the build toOverview is showing again on its own data (no warning)
let reopens = 0; // toOverview's reopenings still loading (Back pressed again before the first ends)

/**
 * Open a dialog once no countdown message is up: a newer dialog waits for it to close rather than
 * replacing it, so the countdown is never cut short. With none up it opens at once.
 *
 * @param openNow Opens the dialog.
 * @return What `openNow` returns.
 */
function afterCountdown<T>(openNow: () => Promise<T>): Promise<T> {
  // whether a countdown message is up (it can't be closed before its time)
  const counting = () => useStore.getState().confirmDialog?.waitUntil !== undefined;
  if (!counting()) return openNow();
  return new Promise<T>((resolve, reject) => {
    const off = useStore.subscribe(() => {
      if (counting()) return;
      off();
      // once the closing has finished (its resolve and the other listeners)
      queueMicrotask(() => afterCountdown(openNow).then(resolve, reject));
    });
  });
}

/**
 * Warn about the build just opened when its primary and secondary can't start a build: an older
 * link's, a saved build's or an import's, from before New Build greyed such pairs (buildPairProblem).
 *
 * The message's OK unlocks after a countdown. It waits for any message the opening itself shows (an
 * import's gaps, a link that couldn't open), which is asked for right after the build opens. Leaving
 * New Build for the build already open (toOverview) doesn't repeat it.
 */
export function warnInvalidPair(): void {
  const { gd, build } = useStore.getState();
  let problem: string | null = null;
  try {
    problem = gd && build ? buildPairProblem(gd, build) : null;
  } catch (e) {
    // a warning is never worth failing the build that opens (links in production keep opening)
    console.error("couldn't check the build's power sets", e);
  }
  if (!problem || !build) return;
  const reopened = reopening;
  if (
    reopened &&
    serverOf(reopened) === serverOf(build) &&
    reopened.at === build.at &&
    reopened.primary === build.primary &&
    reopened.secondary === build.secondary
  )
    return;
  const text = `${problem}. The game won't start a character with these two sets, so this build's level 1 powers can't be picked (they're flagged in red). The build is kept as it is. To play it, start a new build with sets that go together.`;
  const seq = ++pairWarnings;
  // already up: React's dev double mount opens the same build twice
  const shown = () => {
    const c = useStore.getState().confirmDialog;
    return c?.title === PAIR_WARNING_TITLE && c.text === text;
  };
  /**
   * Show the warning, unless a later open warns for itself, it is up already, or the open build
   * is no longer this one.
   */
  const show = () => {
    const s = useStore.getState();
    // a later open warns for itself
    if (
      seq !== pairWarnings ||
      shown() ||
      s.build?.at !== build.at ||
      s.build.primary !== build.primary ||
      s.build.secondary !== build.secondary
    )
      return;
    void s.tell({ title: PAIR_WARNING_TITLE, text, wait: PAIR_WARNING_WAIT });
  };
  setTimeout(() => {
    if (shown()) return;
    if (!useStore.getState().confirmDialog) return show();
    const off = useStore.subscribe((s) => {
      if (s.confirmDialog) return;
      off();
      show();
    });
  }, 0);
}
