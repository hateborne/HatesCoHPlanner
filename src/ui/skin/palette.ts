// The planner's own colours that its screens repeat. None is the game client's: a colour taken from
// the client (with a comment naming its source) stays a literal where it is used, as do colours
// used once. Each is written exactly as its uses wrote it, since the string reaches the page.

// the plain text of the planner's own panels and dialogs (the totals, the build menu, the set
// finder and its shopping list, the enhancement picker's texts, the server list, the level log)
export const PLAIN_TEXT = '#cfe8ff';
// muted text beside it: hints, notes, empty lists, a setting that is off
export const MUTED_TEXT = '#8fa1b8';
// what asks for attention: a capped total, the set finder's warnings, the build menu's status
// lines, the ring round a chosen power on the overview
export const ATTENTION = '#ffd24a';
// a total below its neutral value, and the set finder's note when something failed
export const BAD = '#ff5a5a';
// the issues' red: a broken rule's note under a power and in the phone's long-press tooltip, the
// level log's broken lines, the overview title's INVALID POWER SETS (its top colour), a refused
// placement in the enhancement picker
export const ISSUE = '#ff6060';
// an effect's note in the power info and the pet panel (the engine's NOTE_COLOR, kept apart)
export const NOTE_TEXT = '#aaaa88';
// a chosen piece or set: its ring and its count in the enhancement picker, the set finder's
// selected row
export const CHOSEN = '#00d919';
// the line between a tooltip's slot details and its power info
export const TOOLTIP_DIVIDER = '#6d7fd8';
// the dim over the stage behind a dialog (the confirm dialog, the server list, the pet panel)
export const BACKDROP_DIM = 'rgba(0,0,0,0.55)';
