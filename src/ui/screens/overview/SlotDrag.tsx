/**
 * Dragging a slot from one power to another on the desktop overview: the drag's own small store
 * (so the pointer's moves redraw only the ring under it, never the screen), the ring that follows
 * the pointer, and the pointer handling from the press to the drop.
 */
import { useEffect, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { create } from 'zustand';
import { SlotRing } from '../../components/chrome/SlotRing.tsx';
import { ElectricFlash, preloadElectricFlash } from '../../components/ElectricFlash.tsx';
import { SLOT_FLASH_TICKS } from '../../electric.ts';
import type { Skin } from '../../skin/skin.ts';
import { clearHover } from '../../hover.ts';

// how far (window px, whatever the stage's scale) the pointer must move with the button down before a
// press becomes a drag: a slightly shaky click stays a click
const DRAG_START_PX = 6;

/** How the dragged ring looks: its enhancement's pictures, as the overview draws it. */
export interface DraggedLook {
  enhIcon?: string; // the enhancement's icon (none: an empty ring)
  frames?: [string, string]; // its frame halves
  pog?: string; // its type disc
  size: number; // the ring's width and height (stage px)
}

/** The slot being dragged. */
export interface SlotDragState {
  key: string; // the entry the slot is on
  slot: number; // its ring there
  look: DraggedLook; // how it is drawn under the pointer
  targets: string[]; // the entries that can take it (their bars glow)
}

/** Where the pointer is over during a drag: an entry, and its ring when over one (absent: its bar). */
export interface DragOver {
  key: string; // the entry
  ring?: number; // its ring under the pointer, if any
}

/** The drag store: the slot dragged (set at the start and end only) and the pointer (every move). */
interface SlotDragStore {
  drag: SlotDragState | null; // the slot being dragged, or null
  x: number; // the pointer, stage px
  y: number;
  over: DragOver | null; // the entry under the pointer (changed only when another is reached)
  landed: { key: string; ring: number; born: number } | null; // the slot just dropped, while it flashes
}

/** The drag's store: the overview reads `drag` (start and end), the ghost ring the pointer. */
export const useSlotDrag = create<SlotDragStore>(() => ({ drag: null, x: 0, y: 0, over: null, landed: null }));

/**
 * Flash a dropped slot where it landed, as the slot screen flashes a slot placed (ElectricFlash).
 *
 * @param key The entry it landed on.
 * @param ring Its ring there.
 */
export function flashLanded(key: string, ring: number): void {
  const born = performance.now();
  useSlotDrag.setState({ landed: { key, ring, born } });
  // over after its ticks (30 a second): unmounted then, unless another drop flashes meanwhile
  window.setTimeout(
    () => {
      if (useSlotDrag.getState().landed?.born === born) useSlotDrag.setState({ landed: null });
    },
    (SLOT_FLASH_TICKS * 1000) / 30 + 100,
  );
}

/**
 * The entry under a point of the window: a bar's or a ring's data-testid names its entry (and a
 * ring's, its ring: "ring:pick:4:2"). The dragged ring takes no pointer events, so it is never found.
 *
 * @param cx The point's window x.
 * @param cy Its window y.
 * @return The entry and ring, or null over none.
 */
function overAt(cx: number, cy: number): DragOver | null {
  const id = document
    .elementFromPoint(cx, cy)
    ?.closest('[data-testid^="bar:"], [data-testid^="ring:"]')
    ?.getAttribute('data-testid');
  if (!id) return null;
  const parts = id.split(':');
  const key = parts.slice(1, 3).join(':');
  return parts[0] === 'ring' ? { key, ring: Number(parts[3]) } : { key };
}

// set when a drag ends, so the click the release makes does not also open the picker
let dropped = false;

// ends the press under way, if any, dropping it nowhere (cancelSlotDrag)
let ending: (() => void) | null = null;

/** End a drag under way, if any, leaving the slot where it was (the build changed, or the overview went). */
export function cancelSlotDrag(): void {
  ending?.();
}

/** @return Whether the click now arriving is the end of a drag (and forget it). */
export function endOfDrag(): boolean {
  const was = dropped;
  dropped = false;
  return was;
}

/** What starting a drag needs. */
export interface DragStart {
  stage: { w: number; h: number }; // the stage's size, to turn window px into stage px
  key: string; // the entry the slot is on
  slot: number; // its ring there
  look: DraggedLook; // how it is drawn under the pointer
  targets: () => string[]; // the entries that can take it, worked out once the drag starts
  // the entry let go over (null: none, or Escape) and its ring, if over one
  onDrop: (toKey: string | null, toRing?: number) => void;
}

/**
 * Turn a mouse press on a slot ring into a drag once the pointer moves a little: the ring follows
 * the pointer, the powers that can take it glow, and on release the power under the pointer (its
 * bar or one of its rings) is handed to `onDrop`. Escape, a cancelled pointer, the window losing
 * focus or a release over no power drop it nowhere (it stays where it was).
 *
 * @param e The press on the ring.
 * @param start The slot, its look, its targets and the drop handler.
 */
export function startSlotDrag(e: ReactPointerEvent, start: DragStart): void {
  // a mouse or a pen drags; a finger's press is a tap (its picker has Move Slot)
  if (e.button !== 0 || e.pointerType === 'touch') return;
  // no text selection or picture drag of the browser's own while the slot is dragged
  e.preventDefault();
  // window px -> stage px, as usePointer does
  const toStage = (cx: number, cy: number) => {
    const r = document.querySelector('.stage')?.parentElement?.getBoundingClientRect();
    return r ? { x: ((cx - r.left) / r.width) * start.stage.w, y: ((cy - r.top) / r.height) * start.stage.h } : null;
  };
  if (!toStage(e.clientX, e.clientY)) return;
  ending?.();
  const from = { x: e.clientX, y: e.clientY };
  let on = false;
  /**
   * End the press either way: the listeners go, and a drag is forgotten and handed to onDrop.
   *
   * @param toKey The entry let go over (null: none).
   * @param toRing The ring of it let go over (absent: its bar).
   */
  const finish = (toKey: string | null, toRing?: number, released = false) => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('pointercancel', cancel, true);
    window.removeEventListener('blur', cancel);
    ending = null;
    if (!on) return;
    dropped = true;
    if (released) {
      // the release's click (if any) comes right after this; none comes when let go elsewhere
      window.setTimeout(() => (dropped = false), 0);
    } else {
      // ended with the button still down (Escape): the release still to come makes no click either
      // the end of the press: the click is forgotten, and so are these listeners
      const forget = () => {
        window.removeEventListener('pointerup', later, true);
        window.removeEventListener('pointerdown', forget, true);
        dropped = false;
      };
      // the release: forgotten after the click it makes
      const later = () => window.setTimeout(forget, 0);
      window.addEventListener('pointerup', later, true);
      // a release outside the window comes to nothing here: the next press forgets it
      window.addEventListener('pointerdown', forget, true);
    }
    useSlotDrag.setState({ drag: null, over: null });
    start.onDrop(toKey, toRing);
  };
  /**
   * Follow the pointer; past the threshold the press becomes a drag.
   *
   * @param ev The pointer's move.
   */
  const move = (ev: PointerEvent) => {
    const at = toStage(ev.clientX, ev.clientY);
    if (!at) return;
    if (!on) {
      if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < DRAG_START_PX) return;
      on = true;
      clearHover();
      useSlotDrag.setState({
        drag: { key: start.key, slot: start.slot, look: start.look, targets: start.targets() },
      });
    }
    const over = overAt(ev.clientX, ev.clientY);
    const was = useSlotDrag.getState().over;
    // a new entry or ring only: the drop marker redraws when it moves, not on every move
    const same = was?.key === over?.key && was?.ring === over?.ring;
    useSlotDrag.setState(same ? { x: at.x, y: at.y } : { x: at.x, y: at.y, over });
  };
  // the power under the pointer on release, and its ring when over one
  const up = (ev: PointerEvent) => {
    const over = overAt(ev.clientX, ev.clientY);
    finish(over?.key ?? null, over?.ring, /*released=*/ true);
  };
  // Escape lets the slot go where it was
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || !on) return;
    ev.stopPropagation();
    finish(null);
  };
  // the browser took the pointer (a menu, another window): the slot stays where it was
  const cancel = () => finish(null);
  ending = cancel;
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointercancel', cancel, true);
  window.addEventListener('blur', cancel);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('keydown', key, true);
}

/** The props of DragSource. */
interface DragSourceProps {
  entryKey: string; // the entry the ring is on
  slot: number; // the ring there
  style: CSSProperties; // the ring's placement
}

/**
 * A pulsing light around a ring while its slot is being dragged, so the slot that moves is plain to
 * see. Subscribes to that one fact: a drag redraws only the ring it starts from.
 */
export function DragSource({ entryKey, slot, style }: DragSourceProps) {
  const lit = useSlotDrag((s) => s.drag?.key === entryKey && s.drag.slot === slot);
  return lit ? <div className="abs drag-source" data-testid="drag-source" style={style} /> : null;
}

/** The props of DropMarker. */
interface DropMarkerProps {
  entryKey: string; // the entry the marker is on
  slots: number; // its rings, its own one included
  ringAt: (i: number) => number; // the center x of its ring i (stage px; one past the last for after it)
  y: number; // its rings' center y
  size: number; // a ring's width
}

/**
 * Where a dragged slot would land on a power that can take it: a pulsing upright bar before the ring
 * under the pointer (the slot takes that ring's place), or after the last ring over the power's bar
 * (it goes last). Subscribes to that one fact.
 */
export function DropMarker({ entryKey, slots, ringAt, y, size }: DropMarkerProps) {
  // the ring the slot would take the place of (slots: after the last), or null when not over this entry
  const place = useSlotDrag((s) => {
    if (!s.drag || s.over?.key !== entryKey || !s.drag.targets.includes(entryKey)) return null;
    const ring = s.over.ring;
    return ring === undefined ? slots : Math.min(Math.max(ring, 1), Math.max(slots - 1, 1));
  });
  if (place === null) return null;
  const x = (ringAt(place - 1) + ringAt(place)) / 2;
  const w = Math.max(4, size * 0.16);
  const h = size * 1.15;
  return (
    <div
      className="abs drop-marker"
      data-testid={`drop-marker:${entryKey}:${place}`}
      style={{ left: x - w / 2, top: y - h / 2, width: w, height: h, borderRadius: w / 2, zIndex: 30 }}
    />
  );
}

/** The props of LandFlash. */
interface LandFlashProps {
  entryKey: string; // the entry the ring is on
  slot: number; // the ring there
  x: number; // the ring's center x
  y: number; // its center y
  size: number; // its width
  skin: Skin; // the flash's textures
}

/** The slot screen's electric crackle on a ring a dragged slot just landed in (flashLanded). */
export function LandFlash({ entryKey, slot, x, y, size, skin }: LandFlashProps) {
  const born = useSlotDrag((s) => (s.landed?.key === entryKey && s.landed.ring === slot ? s.landed.born : null));
  return born === null ? null : (
    <ElectricFlash x={x} y={y} ring={size} born={born} duration={SLOT_FLASH_TICKS} skin={skin} />
  );
}

/** The props of DraggedRing. */
interface DraggedRingProps {
  skin: Skin; // the skin of the empty ring's textures
}

/** The dragged slot's ring under the pointer, above everything, taking no pointer events itself. */
export function DraggedRing({ skin }: DraggedRingProps) {
  // the landing crackle's art, before the first drop
  useEffect(() => preloadElectricFlash(skin), [skin]);
  const drag = useSlotDrag((s) => s.drag);
  const x = useSlotDrag((s) => s.x);
  const y = useSlotDrag((s) => s.y);
  if (!drag) return null;
  const { enhIcon, frames, pog, size } = drag.look;
  return (
    <div className="abs" style={{ left: 0, top: 0, pointerEvents: 'none', zIndex: 90 }}>
      <SlotRing skin={skin} x={x} y={y} size={size} enhIcon={enhIcon} frames={frames} pog={pog} />
    </div>
  );
}
