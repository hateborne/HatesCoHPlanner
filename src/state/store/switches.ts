/**
 * The browser settings' switches: their localStorage keys, how a switch is read and written,
 * how Sound starts, and what a change in another tab means for this one.
 */
import { LOCAL_STORAGE, tryStorage } from '../../io/storage.ts';
import type { TooltipMode } from './types.ts';

export const TOOLTIP_MODES: TooltipMode[] = ['enabled', 'advanced', 'disabled'];

// the browser settings' keys (localStorage)
export const MUTED_KEY = 'hcp.muted';
export const MUSIC_KEY = 'hcp.music';
export const ADVANCED_RESPEC_KEY = 'hcp.advancedRespec';
export const ENH_AT_CAP_KEY = 'hcp.enhAtCap';
export const TOOLTIP_MODE_KEY = 'hcp.tooltips';

/** @return A browser setting switch (off when unset or storage is unavailable). */
export function readSwitch(key: string): boolean {
  return tryStorage(LOCAL_STORAGE, (held) => held.getItem(key) === '1', /*fallback=*/ false);
}

/** Remember a browser setting switch (kept for this page only when storage is unavailable). */
export function writeSwitch(key: string, on: boolean): void {
  tryStorage(LOCAL_STORAGE, (held) => held.setItem(key, on ? '1' : '0'), /* storage unavailable */ undefined);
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
  if (key === TOOLTIP_MODE_KEY)
    return { tooltipMode: TOOLTIP_MODES.includes(value as TooltipMode) ? (value as TooltipMode) : 'enabled' };
  if (key === null) return { tooltipMode: 'enabled' }; // site data cleared: the default
  return null;
}
