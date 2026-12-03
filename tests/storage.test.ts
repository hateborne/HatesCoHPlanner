/**
 * tryStorage: one use of the browser's storage, with a fallback when the storage is missing or
 * blocked, or the use itself throws.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_STORAGE, SESSION_STORAGE, tryStorage } from '../src/io/storage.ts';
import { memory } from './helpers/visit.ts';

/** A storage whose every access throws, as a browser with site data blocked does. */
const blocked = () => {
  throw new DOMException('denied', 'SecurityError');
};

/** @return A storage stand-in whose every call throws, as one that refuses reads and writes does. */
function refusing(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  // refuses the call
  const refuse = () => {
    throw new DOMException('quota', 'QuotaExceededError');
  };
  return { getItem: refuse, setItem: refuse, removeItem: refuse };
}

describe('tryStorage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives the action's value back", () => {
    const held = memory({ k: 'v' });
    expect(
      tryStorage(
        () => held,
        (s) => s.getItem('k'),
        'fallback',
      ),
    ).toBe('v');
    expect(
      tryStorage(
        () => held,
        (s) => s.getItem('none'),
        'fallback',
      ),
    ).toBeNull();
    tryStorage(
      () => held,
      (s) => s.setItem('k', 'w'),
      undefined,
    );
    expect(held.m.get('k')).toBe('w');
  });

  it('gives the fallback when the storage is missing or blocked, without running the action', () => {
    const action = vi.fn(() => 'read');
    expect(tryStorage(blocked, action, 'fallback')).toBe('fallback');
    // a global that isn't there at all (vitest without a stub)
    const missing = () => {
      throw new ReferenceError('localStorage is not defined');
    };
    expect(tryStorage(missing, action, 'fallback')).toBe('fallback');
    expect(action).not.toHaveBeenCalled();
  });

  it('gives the fallback when a read, a write or a remove throws', () => {
    const held = refusing();
    expect(
      tryStorage(
        () => held,
        (s) => s.getItem('k'),
        'fallback',
      ),
    ).toBe('fallback');
    // writes, then says 'done' (a write gives nothing back of its own)
    const write = (target: Pick<Storage, 'setItem'>): string => {
      target.setItem('k', 'v');
      return 'done';
    };
    // removes, then says 'done'
    const remove = (target: Pick<Storage, 'removeItem'>): string => {
      target.removeItem('k');
      return 'done';
    };
    expect(tryStorage(() => held, write, 'fallback')).toBe('fallback');
    expect(tryStorage(() => held, remove, 'fallback')).toBe('fallback');
  });

  it('gives the fallback when the action throws for another reason (stored text that is not JSON)', () => {
    const held = memory({ k: '{not json' });
    expect(
      tryStorage(
        () => held,
        (s) => JSON.parse(s.getItem('k') ?? 'null') as unknown,
        'fallback',
      ),
    ).toBe('fallback');
    // any error at all: a storage that is not what it should be (a TypeError), an error of another kind
    expect(
      tryStorage(
        () => undefined as unknown as Storage,
        (s) => s.getItem('k'),
        'fallback',
      ),
    ).toBe('fallback');
    expect(
      tryStorage(
        () => held,
        (): string => {
          throw new RangeError('out of range');
        },
        'fallback',
      ),
    ).toBe('fallback');
  });

  it('reaches the storage only when it runs, and keeps nothing between runs', () => {
    const source = vi.fn(() => memory({ k: 'first' }));
    expect(tryStorage(source, (s) => s.getItem('k'), null)).toBe('first');
    expect(source).toHaveBeenCalledTimes(1);
    source.mockImplementation(blocked);
    expect(tryStorage(source, (s) => s.getItem('k'), null)).toBeNull();
    source.mockImplementation(() => memory({ k: 'second' }));
    expect(tryStorage(source, (s) => s.getItem('k'), null)).toBe('second');
    expect(source).toHaveBeenCalledTimes(3);
  });

  it('reads the globals when called, so a stub set after the import is the one used', () => {
    vi.stubGlobal('localStorage', memory({ k: 'local' }));
    vi.stubGlobal('sessionStorage', memory({ k: 'session' }));
    expect(tryStorage(LOCAL_STORAGE, (s) => s.getItem('k'), null)).toBe('local');
    expect(tryStorage(SESSION_STORAGE, (s) => s.getItem('k'), null)).toBe('session');
    vi.stubGlobal('localStorage', memory({ k: 'replaced' }));
    expect(tryStorage(LOCAL_STORAGE, (s) => s.getItem('k'), null)).toBe('replaced');
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError');
      },
    });
    expect(tryStorage(SESSION_STORAGE, (s) => s.getItem('k'), 'fallback')).toBe('fallback');
  });
});
