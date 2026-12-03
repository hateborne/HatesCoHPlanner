/**
 * The browser's storage (localStorage, sessionStorage), used without trusting it to be there: even
 * touching the global throws when site data is blocked (and in tests that stub none), so every use
 * goes through tryStorage, which reaches the global only when it runs.
 */

/** @return The browser's localStorage, read when called (it may throw: see tryStorage). */
export const LOCAL_STORAGE = () => localStorage;
/** @return This tab's sessionStorage, read when called (it may throw: see tryStorage). */
export const SESSION_STORAGE = () => sessionStorage;

/**
 * Do one thing with a storage, or come back with a fallback when the storage is missing or blocked,
 * or the thing done with it throws (a read, a write or a remove refused, stored text that won't parse).
 *
 * The storage is reached inside the try, when this runs, never when the module is imported: tests
 * replace the globals and then import the store afresh.
 *
 * @param storage Reaches the storage (LOCAL_STORAGE, SESSION_STORAGE, or a test's own).
 * @param action What to do with it.
 * @param fallback What comes back when reaching it or the action throws (evaluated by the caller,
 *   before the action runs).
 * @return The action's value, else the fallback.
 */
export function tryStorage<S, T>(storage: () => S, action: (held: S) => T, fallback: T): T {
  try {
    return action(storage());
  } catch {
    return fallback;
  }
}
