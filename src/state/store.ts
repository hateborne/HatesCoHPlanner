/**
 * App state: loaded game data, the build, and the level-up flow (wizard or editing one level
 * from the overview). Screens read from here and call these actions; the rules live in engine/.
 */
import { create } from 'zustand';
import type { GameData } from '../data/gamedata.ts';
import {
  DEFAULT_SERVER,
  defaultServer,
  serverById,
  serverFromPath,
  serverHref,
  serverOf,
  SERVERS,
  withServer,
  type GameServer,
} from '../data/servers.ts';
import { resolveVersion, type GameVersions } from '../data/versions.ts';
import { STALLED_MS } from '../data/watch.ts';
import {
  laterPick,
  moveLater,
  raiseToCap,
  swapBreaks,
  swapPick,
  takeEarlier,
  takeSlot,
  type SwapBoost,
} from '../engine/actions.ts';
import { cleanName, cloneBuild, hasWork, newBuild, type Build } from '../engine/build.ts';
import { BuildRules, buildPairProblem, levelUpRespec, MAX_LEVEL } from '../engine/rules.ts';
import { checkBuild, type Checked } from '../engine/validate.ts';
import { levelSteps, respecSteps, stepSlotLevels, type LevelStep } from '../engine/schedule.ts';
import { describeImportFailure, ImportProblem, refusedBuild, unknownServer } from '../io/importproblem.ts';
import { saveFirstText } from '../io/library.ts';
import { decodeShare, encodeShare } from '../io/share.ts';
import { LOCAL_STORAGE, tryStorage } from '../io/storage.ts';
import { lastServer, rememberServer } from './lastserver.ts';
import { returning, trackUse } from './lastused.ts';
import { dataCache, dataFor, prefetch, serverData, underWay, versionCache, versionsFor } from './store/downloads.ts';
import {
  booked,
  continueTarget,
  currentPick,
  dropsEnhancements,
  inRespec,
  LOCKED,
  moveQuestion,
  offerAgain,
  previewBuild,
  previewMove,
  sameScreen,
  slotKeysAt,
  stepsOf,
  swapBoostLabel,
  withoutLevel,
} from './store/levelflow.ts';
import {
  forget,
  hasPicks,
  isRemembered,
  persist,
  persistNotes,
  rememberedBuild,
  restore,
  restoreNotes,
  resumeLabel,
} from './store/remembered.ts';
import { buildServer, missingNote, shareServer } from './store/buildserver.ts';
import {
  ADVANCED_RESPEC_KEY,
  ENH_AT_CAP_KEY,
  fromOtherTab,
  MUSIC_KEY,
  MUTED_KEY,
  readSwitch,
  startsMuted,
  TOOLTIP_MODE_KEY,
  TOOLTIP_MODES,
  writeSwitch,
} from './store/switches.ts';
import type { LevelContext, LevelSub, Store, TooltipMode } from './store/types.ts';
import { tabTitle } from './tabtitle.ts';

export type {
  DialogChoice,
  DialogLink,
  DialogSection,
  LevelContext,
  LevelSub,
  PatchNotes,
  ResumeLabel,
  ScreenId,
  TooltipMode,
} from './store/types.ts';
export { TOOLTIP_MODES, startsMuted, fromOtherTab } from './store/switches.ts';
export { rememberedBuild } from './store/remembered.ts';
export { shareServer } from './store/buildserver.ts';
export {
  stepsOf,
  currentPick,
  previewBuild,
  continueTarget,
  respecUnfinished,
  inRespec,
  moveQuestion,
  ownedRings,
  swapBoostLabel,
} from './store/levelflow.ts';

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

/** @return The server whose data is shown. */
function shownServer(): GameServer {
  return serverById(useStore.getState().serverId) ?? defaultServer();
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

// New Build's data switches in flight (selectServer, selectVersion): only the newest may show its data
let serverSeq = 0;

/**
 * @return The build as it reaches the overview from leveling: its pieces raised to the cap when Max
 *   Slot/Build Level is on.
 */
function atOverview(gd: GameData, build: Build): Build {
  return useStore.getState().enhAtCap ? raiseToCap(gd, build) : build;
}

/** Say how many enhancements a swap that asked nothing (Advanced Respec) dropped. */
function toldDropped(count: number): void {
  if (count) useStore.getState().notify(`${count} enhancement${count > 1 ? 's' : ''} dropped by the swap`);
}

/**
 * Finish a pick reopened from the overview: swap its power (swapPick), asking first when that drops
 * enhancements or frees slots (never in Advanced Respec's respec), then show the overview, or the
 * slot screen when slots were freed. Cancel leaves the player on the power screen. A swap that would
 * break a later pick (swapBreaks) is refused, saying which.
 *
 * @param gd Game data.
 * @param steps The leveling steps.
 * @param level The power screen's state (edit mode).
 */
async function finishSwap(gd: GameData, steps: LevelStep[], level: LevelContext): Promise<void> {
  const pickIndex = currentPick(steps, level);
  const powerId = level.pendingPower;
  if (powerId === undefined || pickIndex < 0) return;
  // the full check: the screens grey what the quick one finds
  const breaks = swapBreaks(
    gd,
    level.orig,
    level.base,
    pickIndex,
    powerId,
    /*chained=*/ !!level.chain,
    /*everyPick=*/ true,
  );
  if (breaks) {
    await useStore.getState().tell({ title: "Can't change this power", text: breaks });
    return;
  }
  // a power the build takes at a later pick, taken here instead (in a chain, later than the swap so far)
  const later = laterPick(level.chain ? level.base : level.orig, pickIndex, powerId);
  if (later >= 0) return takeEarlierFlow(gd, steps, level, pickIndex, later);
  const old = level.chain ? null : level.orig.picks[pickIndex];
  const sw = swapPick(gd, level.chain ? level.base : level.orig, pickIndex, powerId);
  const store = useStore.getState();
  const advanced = store.advancedRespec && inRespec(gd, level.orig, pickIndex);
  if (old && !advanced && (sw.dropped.length || sw.freed.length)) {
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
    freedSlotScreen(orig, build, freed, then?.length ? { then } : {});
    return;
  }
  persist(build);
  useStore.setState({ build, screenId: 'overview', level: undefined });
  openNext(then);
}

/**
 * @return The store's state on leaving a level reopened from the overview: the build as it was, and
 *   for a moved slot the picker it was moved from, open again.
 */
function leaveEdit(level: LevelContext): Partial<Store> {
  const again = level.moved ? { key: level.moved.key, slot: level.moved.slot } : null;
  return { screenId: 'overview', level: undefined, build: level.orig, pickerAgain: again };
}

// The notice when a respec's slots are changed before its powers are all chosen.
const RESPEC_FIRST = 'Choose every power first: use Continue Respec';

/**
 * Open the slot screen for slots taken off the build (a swap's freed slots, a moved slot), each
 * keeping its own level (previewBuild spreads them).
 *
 * @param orig The build before (Cancel on the slot screen restores it).
 * @param build The build without the slots.
 * @param freed The slots' levels, one per slot.
 * @param extra More of the screen's state: the picks to reopen next, the slot moved.
 */
function freedSlotScreen(
  orig: Build,
  build: Build,
  freed: number[],
  extra: Pick<LevelContext, 'then' | 'moved'> = {},
): void {
  const levels = [...freed].sort((x, y) => x - y);
  const step: LevelStep = { level: Math.max(...levels), picks: [], slots: levels.length, slotLevels: levels };
  useStore.setState({
    screenId: 'level',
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
      ...extra,
    },
  });
}

/**
 * Finish the slot screen of a moved slot (store.moveSlot): its enhancement goes into the slot where
 * it was placed when that power can take it; otherwise the player is asked first, and the slot goes
 * there empty. A slot not placed at all (Finish opens when no power can take it) would leave the
 * build with its enhancement, so that asks first too.
 *
 * @param gd Game data.
 * @param steps The leveling steps.
 * @param level The slot screen, its slot placed or not.
 */
async function finishMove(gd: GameData, steps: LevelStep[], level: LevelContext): Promise<void> {
  const enh = level.moved?.enh;
  if (!level.pendingSlots.length) {
    const from = level.moved!;
    const dropped = enh ? swapBoostLabel(gd, level.orig, { key: from.key, slot: from.slot, enh }, from.key) : null;
    const ok = await useStore.getState().askConfirm({
      title: 'Leave the slot unplaced?',
      text: `The slot hasn't been placed on a power and will be left off the build${dropped ? ', and its enhancement removed:' : '. Finish anyway?'}`,
      sections: dropped
        ? [
            { heading: '', lines: [dropped] },
            { heading: 'Finish anyway?', lines: [] },
          ]
        : undefined,
      okLabel: 'Finish',
    });
    if (!ok || !sameScreen(useStore.getState().level, level)) return;
  }
  const { build: placed, entry, slot, refusal } = previewMove(gd, steps, level);
  if (enh && entry && refusal) {
    const from = new BuildRules(gd, level.orig).entries().find((e) => e.key === level.moved!.key);
    const ok =
      !!from &&
      (await useStore.getState().askConfirm({
        ...moveQuestion(gd, { from, fromSlot: level.moved!.slot, to: entry, toSlot: slot }, enh, refusal),
        okLabel: 'OK',
      }));
    // Cancel (or a newer dialog) stays on the slot screen
    if (!ok || !sameScreen(useStore.getState().level, level)) return;
  }
  // booked after the piece is in, so a respec's rebooking keeps the moved slot where it was placed
  const build = booked(gd, steps, level, placed);
  persist(build);
  useStore.setState({ build, screenId: 'overview', level: undefined });
}

/**
 * Whether a Respec build's level is still inside a respec whose powers aren't all chosen (its slots
 * are placed once every power is: Continue Respec).
 *
 * @param gd Game data.
 * @param build The build.
 * @param level The slot level (0-based).
 * @return True when the slots of that level can't be changed yet.
 */
function respecPowersMissing(gd: GameData, build: Build, level: number): boolean {
  const end = build.respecTo;
  return (
    end !== undefined && level <= end && build.picks.some((p, i) => !p && (gd.core.schedule.power[i] ?? 99) <= end)
  );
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
 * Both ask first (Advanced Respec asks nothing within the respec);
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
    const ok = await store.askConfirm({
      title: 'Change power?',
      text: `Taking ${b} at level ${atE} moves ${a} to level ${atL}.${frees}${put.dropped.length ? ' The following enhancements will be dropped:' : ''}`,
      sections: put.dropped.length ? [{ heading: '', lines: put.dropped.map(label) }] : undefined,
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
    const sections = moved.dropped.length
      ? [{ heading: 'The following enhancements will be dropped:', lines: moved.dropped.map(label) }]
      : undefined;
    const ok = await store.askConfirm({
      title: 'Change power?',
      text: old
        ? `Selecting ${b} instead of ${a} at level ${atE} will require that ${a} be reselected at level ${atL}${slotsAt}.`
        : `Selecting ${b} at level ${atE} will require that a power be reselected at level ${atL}.`,
      sections,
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
  muted: tryStorage(LOCAL_STORAGE, (held) => startsMuted(held.getItem(MUTED_KEY)), /*fallback=*/ true),
  musicOn: readSwitch(MUSIC_KEY),

  menuOpen: false,
  pickerAgain: null,
  pickerReopened: () => set({ pickerAgain: null }),
  advancedRespec: readSwitch(ADVANCED_RESPEC_KEY),
  // sets the Advanced Respec browser setting and remembers it
  setAdvancedRespec(on) {
    writeSwitch(ADVANCED_RESPEC_KEY, on);
    set({ advancedRespec: on });
  },
  enhAtCap: readSwitch(ENH_AT_CAP_KEY),
  // sets the Max Slot/Build Level browser setting and remembers it
  setEnhAtCap(on) {
    writeSwitch(ENH_AT_CAP_KEY, on);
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
  tooltipMode: tryStorage<Storage, TooltipMode>(
    LOCAL_STORAGE,
    (held) => {
      const v = held.getItem(TOOLTIP_MODE_KEY) as TooltipMode | null;
      return v && TOOLTIP_MODES.includes(v) ? v : 'enabled';
    },
    'enabled',
  ),
  shift: false,

  // sets the tooltip mode and remembers it in this browser
  setTooltipMode(m) {
    tryStorage(LOCAL_STORAGE, (held) => held.setItem(TOOLTIP_MODE_KEY, m), /* ignore */ undefined);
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
      const { versions, gd } = await serverData(chosen, undefined);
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
    if (level.mode === 'edit' && level.moved) {
      void finishMove(gd, steps, level);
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
      set(leaveEdit(level));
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
    if (level?.mode === 'edit') set(leaveEdit(level));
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
    if (respecPowersMissing(gd, build, level)) {
      get().notify(RESPEC_FIRST);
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
   * Take a bought slot off a power, with its enhancement, and open the slot screen to place it.
   *
   * A respec's slot is refused (with a notice) until every power of the respec is chosen.
   *
   * @param key The power's entry key.
   * @param slotIndex The slot's ring there (a bought one: 1 or more).
   */
  moveSlot(key, slotIndex) {
    const { gd, build } = get();
    if (!gd || !build) return;
    const taken = takeSlot(build, key, slotIndex);
    if (!taken) return;
    if (respecPowersMissing(gd, build, taken.level)) {
      get().notify(RESPEC_FIRST);
      return;
    }
    freedSlotScreen(build, taken.build, [taken.level], {
      moved: taken.enh ? { key, slot: slotIndex, enh: taken.enh } : { key, slot: slotIndex },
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
    writeSwitch(MUTED_KEY, m);
    set({ muted: m });
  },

  // sets the login-screen music on or off for this tab and remembers it in this browser
  setMusicOn(on) {
    writeSwitch(MUSIC_KEY, on);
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
