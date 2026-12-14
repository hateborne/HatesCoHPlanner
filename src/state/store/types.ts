/**
 * The store's types: the screens, the dialogs' parts, the level-up flow's state, the resume
 * button's label and the store's own shape (Store).
 */
import type { GameData } from '../../data/gamedata.ts';
import type { GameVersions } from '../../data/versions.ts';
import type { Alignment, Build, SlottedEnh } from '../../engine/build.ts';
import type { LevelStep } from '../../engine/schedule.ts';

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
  // a slot moved from the picker (store.moveSlot): the power and ring it was opened on (Cancel opens
  // the picker there again) and the enhancement that goes with it
  moved?: { key: string; slot: number; enh?: SlottedEnh };
}

/**
 * The app's one store: the game data and versions shown, the build, the level-up flow, the dialogs
 * and notices, and the browser settings (sound, tooltips, Advanced Respec). Screens read it and
 * call its actions; the rules live in engine/.
 */
export interface Store {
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
  /**
   * Take a slot off a power and place it on another, on the slot screen (the picker's Move Slot).
   *
   * @param key The power's entry key.
   * @param slotIndex The slot's ring there (a bought one: 1 or more).
   */
  moveSlot(key: string, slotIndex: number): void;
  stopHere(openMenu: boolean): void;
  continueLeveling(): void;
  setMuted(m: boolean): void;
  setMusicOn(on: boolean): void;
  menuOpen: boolean;
  // the enhancement picker to open again on the overview (Cancel on a moved slot's screen), or null
  pickerAgain: { key: string; slot: number } | null;
  /** Mark the picker reopened (the overview opened it). */
  pickerReopened(): void;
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

/**
 * The resume button's label, in the two parts the button keeps apart: a long build name is cut
 * short to fit, the server it continues on never is.
 */
export interface ResumeLabel {
  build: string; // 'Continue "Fire Guy"', or 'Continue your last build' for one without a name
  serverLabel: string; // 'on Thunderspy'
}
