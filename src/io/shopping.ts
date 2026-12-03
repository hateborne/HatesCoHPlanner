/**
 * The set finder's shopping list as the browser keeps it (localStorage), until the player clears
 * it. It is never part of a build, a saved build or a link. Enhancement ids are a server's own, so
 * each server has its own list.
 */
import { SERVERS } from '../data/servers.ts';
import type { ShopItem } from '../engine/finder/shopping.ts';
import { LOCAL_STORAGE, tryStorage } from './storage.ts';

export const SHOPPING_KEY = 'hcp.shopping';
// the most items a list keeps: far more than a build has slots, and little enough to read back at once
export const MAX_SHOP_ITEMS = 600;
// no enhancement level is higher (0-based 52 is the game's 53)
const MAX_LEVEL = 60;
// stored text past this is not a list this app wrote
const MAX_TEXT = 200_000;
// more servers than the planner will ever carry; lists past this are not kept
const MAX_SERVERS = 16;

/** One stored item: [enhancement id, 0-based level or -1 for none, 1 when owned]. */
type StoredItem = [number, number, number];

/**
 * One server's stored list, as items.
 *
 * Text from the browser's storage is not trusted: an entry that is not three whole numbers in
 * range is left out, and only the newest MAX_SHOP_ITEMS are kept (as when a list is written).
 *
 * @param list What is stored for the server.
 * @return The items, oldest first.
 */
function itemsOf(list: unknown): ShopItem[] {
  if (!Array.isArray(list)) return [];
  // a whole number (any sign)
  const whole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);
  const out: ShopItem[] = [];
  // from the newest back, so a list longer than any this app writes costs no more to read
  for (let i = list.length - 1; i >= 0 && out.length < MAX_SHOP_ITEMS; i--) {
    const e: unknown = list[i];
    if (!Array.isArray(e) || e.length !== 3) continue;
    const [boost, level, owned] = e as unknown[];
    if (
      !whole(boost) ||
      boost < 0 ||
      boost > 0x7fffffff ||
      !whole(level) ||
      level < -1 ||
      level > MAX_LEVEL ||
      (owned !== 0 && owned !== 1)
    )
      continue;
    out.push({ boost, level: level < 0 ? null : level, owned: owned === 1 });
  }
  return out.reverse();
}

// the stored text last read, and the lists read from it
let lastRead: { raw: string | null; lists: Map<string, ShopItem[]> } = { raw: null, lists: new Map() };

/**
 * Read what the browser holds, keeping only what has the stored form.
 *
 * The server names are text from storage too, so the lists are held in a Map (a name such as
 * "__proto__" is only a key there), and the planner's own servers are read first: names it does
 * not know can't crowd a real list out of the MAX_SERVERS kept.
 *
 * @return Each server's list, checked (empty when nothing readable is stored).
 */
function readAll(): Map<string, ShopItem[]> {
  const out = new Map<string, ShopItem[]>();
  return tryStorage(
    LOCAL_STORAGE,
    (held) => {
      const raw = held.getItem(SHOPPING_KEY);
      if (!raw || raw.length > MAX_TEXT) return out;
      // the same text as last time: read once (the pane asks on every draw), handed out as copies
      if (raw === lastRead.raw) return new Map([...lastRead.lists].map(([id, items]) => [id, items.slice()]));
      const d = JSON.parse(raw) as { v?: unknown; lists?: unknown } | null;
      if (!d || d.v !== 1 || !d.lists || typeof d.lists !== 'object' || Array.isArray(d.lists)) return out;
      const lists = new Map(Object.entries(d.lists as Record<string, unknown>));
      const known = SERVERS.map((s) => s.id).filter((id) => lists.has(id));
      const others = [...lists.keys()].filter((id) => !known.includes(id));
      for (const serverId of [...known, ...others].slice(0, MAX_SERVERS)) {
        const items = itemsOf(lists.get(serverId));
        if (items.length) out.set(serverId, items);
      }
      lastRead = { raw, lists: new Map([...out].map(([id, items]) => [id, items.slice()])) };
      return out;
    },
    // no storage (private browsing) or text that is not JSON: no list
    out,
  );
}

/**
 * The shopping list kept for a server.
 *
 * @param serverId The server's id.
 * @return The items, oldest first (see itemsOf for what is left out).
 */
export function readShopping(serverId: string): ShopItem[] {
  return readAll().get(serverId) ?? [];
}

/**
 * Whether the stored text is a list in a later form than this release writes ("v" past 1).
 *
 * @param raw The stored text.
 * @return True only for a later form; anything else (garbage included) is not.
 */
function laterForm(raw: string): boolean {
  try {
    const d = JSON.parse(raw) as { v?: unknown } | null;
    return !!d && typeof d === 'object' && typeof d.v === 'number' && d.v > 1;
  } catch {
    return false;
  }
}

/**
 * Keep a server's shopping list in the browser (an empty one removes it).
 *
 * The other servers' lists are written back as they were read, checked, so what is stored is
 * always text this app could have written. A list stored in a later form (a newer release, open
 * in another tab or used before this page was loaded from the browser's cache) is never written
 * over: this release can't read it, and writing would lose every server's list. A later release
 * that changes the stored form raises "v".
 *
 * @param serverId The server's id.
 * @param items The items; only the newest MAX_SHOP_ITEMS are kept.
 * @return False when the browser would not store it, or a later form is stored.
 */
export function writeShopping(serverId: string, items: readonly ShopItem[]): boolean {
  return tryStorage(
    LOCAL_STORAGE,
    (held) => {
      const raw = held.getItem(SHOPPING_KEY);
      if (raw && raw.length <= MAX_TEXT && laterForm(raw)) return false;
      const all = readAll();
      if (items.length) all.set(serverId, items.slice(-MAX_SHOP_ITEMS));
      else all.delete(serverId);
      if (!all.size) {
        held.removeItem(SHOPPING_KEY);
        return true;
      }
      // no prototype, so every server name is a plain key of its own
      const lists = Object.create(null) as Record<string, StoredItem[]>;
      for (const [id, list] of all) lists[id] = list.map((i): StoredItem => [i.boost, i.level ?? -1, i.owned ? 1 : 0]);
      held.setItem(SHOPPING_KEY, JSON.stringify({ v: 1, lists }));
      return true;
    },
    /*fallback=*/ false,
  );
}
