/**
 * The remembered build: the build and its patch notes kept in the browser's storage (per tab and
 * the browser's most recent), read back, forgotten, and the resume button's label for it.
 */
import { serverOf, type GameServer } from '../../data/servers.ts';
import { cleanName, type Build } from '../../engine/build.ts';
import { encodeShare } from '../../io/share.ts';
import { LOCAL_STORAGE, SESSION_STORAGE, tryStorage } from '../../io/storage.ts';
import type { PatchNotes, ResumeLabel } from './types.ts';

const STORAGE_KEY = 'hcp.current';
const NOTES_KEY = 'hcp.patchNotes';

/** @return What ties patch notes to one build (they are dropped when another build opens; a rename keeps them). */
function buildTag(build: Build): string {
  return [...(build.server ? [build.server] : []), build.dataVersion, build.at, build.primary, build.secondary].join(
    '|',
  );
}

/** Remember (or forget) the current build's patch notes for this tab. */
export function persistNotes(n: PatchNotes | null, build: Build | undefined): void {
  tryStorage(
    SESSION_STORAGE,
    (held) => {
      if (n && build) held.setItem(NOTES_KEY, JSON.stringify({ ...n, tag: buildTag(build) }));
      else held.removeItem(NOTES_KEY);
    },
    /* storage unavailable: the notes last until the page closes */ undefined,
  );
}

/** @return This tab's remembered patch notes, when they belong to this build. */
export function restoreNotes(build: Build): PatchNotes | null {
  return tryStorage(
    SESSION_STORAGE,
    (held) => {
      const raw = JSON.parse(held.getItem(NOTES_KEY) ?? 'null') as (PatchNotes & { tag?: string }) | null;
      if (!raw || raw.tag !== buildTag(build) || typeof raw.title !== 'string' || !Array.isArray(raw.lines))
        return null;
      return { title: raw.title, lines: raw.lines.filter((l): l is string => typeof l === 'string') };
    },
    null,
  );
}

/**
 * Remember the build: per tab (sessionStorage, so two tabs hold two builds) and as the browser's
 * most recent build (localStorage, what a brand-new tab starts from). The address bar carries it
 * too (see the #b= sync in store.ts).
 */
export function persist(build: Build | undefined): void {
  if (!build) return;
  const raw = JSON.stringify(build);
  tryStorage(
    SESSION_STORAGE,
    (held) => held.setItem(STORAGE_KEY, raw),
    /* storage unavailable (private mode) */ undefined,
  );
  tryStorage(
    LOCAL_STORAGE,
    (held) => held.setItem(STORAGE_KEY, raw),
    /* storage unavailable (private mode) -- the build just isn't remembered */ undefined,
  );
}

/**
 * Forget a cleared build: this tab's copy, and the browser's most recent one when that is still
 * this tab's (another tab may have saved its own there since). The tab's saved copy is compared,
 * not the build in memory: some steps (Back while leveling) change the build without saving it.
 *
 * @param build The build being cleared, if any.
 */
export function forget(build: Build | undefined): void {
  if (!build) return;
  let own: string | null = JSON.stringify(build);
  tryStorage(
    SESSION_STORAGE,
    (held) => {
      own = held.getItem(STORAGE_KEY) ?? own;
      held.removeItem(STORAGE_KEY);
    },
    /* storage unavailable */ undefined,
  );
  tryStorage(
    LOCAL_STORAGE,
    (held) => {
      if (held.getItem(STORAGE_KEY) === own) held.removeItem(STORAGE_KEY);
    },
    /* storage unavailable */ undefined,
  );
}

/** @return The remembered builds: this tab's, then the browser's most recent one (unchecked: see checkBuild). */
function storedBuilds(): Build[] {
  // even touching window.sessionStorage throws when site data is blocked, so the access itself is
  // inside tryStorage's try
  const read = (get: () => Storage) =>
    tryStorage(
      get,
      (held) => {
        const raw = held.getItem(STORAGE_KEY);
        const build: unknown = raw ? JSON.parse(raw) : undefined;
        return build && typeof build === 'object' ? [build as Build] : [];
      },
      [],
    );
  return [...read(SESSION_STORAGE), ...read(LOCAL_STORAGE)];
}

/**
 * @param accept Which remembered builds may open (one for the server the address names).
 * @return This tab's build, else the browser's most recent one, the first `accept` takes
 *   (unchecked: see checkBuild).
 */
export function restore(accept: (build: Build) => boolean = () => true): Build | undefined {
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
 * Whether a share link holds this browser's own remembered build (the address keeps the open
 * build's code, so a reloaded tab's link is its own build, not one someone sent).
 *
 * @param shareCode The link's share code.
 * @param serverId The server the link opens on.
 * @return True when it is the code of a remembered build for that server.
 */
export async function isRemembered(shareCode: string, serverId: string): Promise<boolean> {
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
export function hasPicks(build: Build): boolean {
  return Array.isArray(build.picks) && build.picks.some((p) => p);
}

/** @return The resume button's label for a build ('Continue "Fire Guy"', 'on Thunderspy'). */
export function resumeLabel(build: Build, server: GameServer): ResumeLabel {
  const name = cleanName(build.name).trim();
  return { build: name ? `Continue "${name}"` : 'Continue your last build', serverLabel: `on ${server.label}` };
}
