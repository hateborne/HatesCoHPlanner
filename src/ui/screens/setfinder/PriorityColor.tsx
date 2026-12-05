/** The set finder's priority colours: a row's colour box and the palette it opens, with the row's Glow switch. */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { shownColors, usePriorityColors } from '../../../state/findercolors.ts';
import { SwitchBox } from '../../components/CheckBar.tsx';
import { Sprite } from '../../components/Sprite.tsx';
import { useEscape } from '../../escape.ts';
import { pressKeys } from '../../press.ts';
import type { Skin } from '../../skin/skin.ts';
import { ui } from '../../skin/skin.ts';
import { boxGlow, colorFill, TEXT_COLORS } from '../../skin/textcolors.ts';
import { play } from '../../sound.ts';

// the character creator's colour panel pieces (uiCostume.c drawCostumeFrame, drawColorRing)
const ART = 'creation/hybridui/charectercreationui/';
const SWATCH = ui(`${ART}costume_color_ring_background_square`);
const PICKED_3D = ui(`${ART}costume_color_selected_3d_square`);
const PICKED = ui(`${ART}costume_color_selected_square`);
const FRAME_W = 329; // colorframe_top_0's width (texture px)
const FRAME_TOP = 41; // colorframe_top_0's height (texture px)
// where the frame's edge starts in its top piece (texture px): above it is the room its tabs take
const EDGE_TOP = 28;
const BASE_TOP = 31; // where the base's solid part starts in its top piece (texture px)
// drawColorPalette: 10 a row, 25 apart at the palette's 0.92 scale; a swatch drawn at 0.8 of its
// texture, its full size under the pointer
const PALETTE_W = 10;
const PITCH = 25 * 0.92;
const REST = 0.8 * 0.92;
const SWATCH_PX = 30; // costume_color_ring_background_square's size (texture px)
const PICKED_PX = 64; // costume_color_selected_square's size (texture px), glow included
const GRID_TOP = 50; // the palette's first row below the frame's top (py = y + 50)

/** The props of Swatch. */
interface SwatchProps {
  color: string; // its colour ("#rrggbb" or "#top>#bottom")
  x: number; // its centre (panel px)
  y: number; // its centre (panel px)
  k: number; // the panel's scale (stage px a creator unit)
  picked: boolean; // the row's colour now: it wears the selection glow
  onPick: () => void; // called when it is clicked
  onHover: (on: boolean) => void; // called when the pointer comes onto it (true) and leaves it (false)
}

/**
 * One colour of the palette: the creator's square, filled with the colour (multiplied into the
 * white square, so its shadow stays dark), growing under the pointer as drawColorRing grows it.
 */
function Swatch({ color, x, y, k, picked, onPick, onHover }: SwatchProps) {
  const [hover, setHover] = useState(false);
  const size = SWATCH_PX * k * (hover ? 0.92 : REST);
  const rest = SWATCH_PX * k * REST;
  const square: CSSProperties = {
    position: 'absolute',
    left: x - size / 2,
    top: y - size / 2,
    width: size,
    height: size,
  };
  const mask: CSSProperties = {
    WebkitMaskImage: `url(${SWATCH})`,
    maskImage: `url(${SWATCH})`,
    WebkitMaskSize: '100% 100%',
    maskSize: '100% 100%',
  };
  const glow = PICKED_PX * k * REST;
  return (
    <>
      <div className="sprite" style={{ ...square, backgroundImage: `url(${SWATCH})` }} />
      <div
        style={{ ...square, ...mask, background: colorFill(color), mixBlendMode: 'multiply', pointerEvents: 'none' }}
      />
      {picked ? (
        <>
          <div className="sprite" style={{ ...square, backgroundImage: `url(${PICKED_3D})` }} />
          <div
            className="sprite"
            style={{
              left: x - glow / 2,
              top: y - glow / 2,
              width: glow,
              height: glow,
              backgroundImage: `url(${PICKED})`,
            }}
          />
        </>
      ) : null}
      {/* the hit box keeps the resting size (drawColorRing's collision box) */}
      <div
        data-testid={`finder:color:${color}`}
        aria-pressed={picked}
        onPointerEnter={() => {
          setHover(true);
          onHover(true);
          play('n_pophover');
        }}
        onPointerLeave={() => {
          setHover(false);
          onHover(false);
        }}
        onClick={onPick}
        {...pressKeys(onPick, undefined, `Colour ${color.replace(/[>|]/, ' to ')}`)}
        style={{
          position: 'absolute',
          left: x - rest / 2,
          top: y - rest / 2,
          width: rest,
          height: rest,
          cursor: 'pointer',
          pointerEvents: 'auto',
        }}
      />
    </>
  );
}

/** The props of ColorPanel. */
interface ColorPanelProps {
  row: number; // the priority row whose colour is picked
  k: number; // stage px a creator unit
  skin: Skin; // the skin: its frame and backing take the panels' colours, and the Glow switch
  phone: boolean; // the phone layout: a larger switch
  onClose: () => void; // closes the panel
}

/**
 * The palette a colour box opens, drawn like the character creator's colour panel (its frame,
 * fading out at the bottom, and its squares): every text colour the planner writes in, the skins'
 * title and heading gradients and the set rarities' first, then the row's Glow switch. The colour
 * under the pointer shows in the gains and losses until it leaves; a pick sets the row's colour and
 * closes the panel.
 */
function ColorPanel({ row, k, skin, phone, onClose }: ColorPanelProps) {
  const { color, setColor, setPreview } = usePriorityColors(
    useShallow((c) => ({ color: c.colors[row], setColor: c.setColor, setPreview: c.setPreview })),
  );
  // the preview goes with the panel
  useEffect(() => () => setPreview(null), [setPreview]);
  const w = FRAME_W * k;
  const rows = Math.ceil(TEXT_COLORS.length / PALETTE_W);
  const glowTop = (GRID_TOP + rows * PITCH) * k;
  const h = glowTop + (phone ? 56 : 44) + 24 * k;
  const top = FRAME_TOP * k;
  // the creator's centre line (cx = x + 175) and first column (cx - 25 * 9 / 2)
  const cx = 175 * k;
  // a pick: the colour, the creator's small select sound, and the panel goes
  const pick = (c: string) => {
    play('n_selectsmall');
    setColor(row, c);
    onClose();
  };
  // the bottom part fades out, as drawCostumeFrame draws it (FADE_PART)
  const fade = `linear-gradient(#000 ${100 - 35 * ((h - top) / h)}%, transparent)`;
  return (
    <div
      data-testid={`finder:colors:${row}`}
      style={{
        position: 'absolute',
        right: 0,
        top: '100%',
        marginTop: 4 - EDGE_TOP * k,
        width: w,
        height: h,
        zIndex: 30,
        pointerEvents: 'none',
      }}
    >
      <div style={{ position: 'absolute', inset: 0, WebkitMaskImage: fade, maskImage: fade }}>
        <Sprite source={ui(`${ART}colorbase_top_0`)} x={0} y={0} w={w} h={top} tint={skin.panel} />
        <Sprite source={ui(`${ART}colorbase_mid_0`)} x={0} y={top} w={w} h={h - top} tint={skin.panel} />
        {/* a solid backing under the see-through base, so the form doesn't show through the squares */}
        <div
          style={{
            position: 'absolute',
            left: 2 * k,
            right: 2 * k,
            top: BASE_TOP * k,
            bottom: 0,
            background: skin.panel,
            zIndex: -1,
          }}
        />
        <Sprite source={ui(`${ART}colorframe_top_0`)} x={0} y={0} w={w} h={top} tint={skin.panelBorder} />
        <Sprite source={ui(`${ART}colorframe_mid_0`)} x={0} y={top} w={w} h={h - top} tint={skin.panelBorder} />
      </div>
      {TEXT_COLORS.map((c, i) => (
        <Swatch
          key={c}
          color={c}
          x={cx - ((25 * (PALETTE_W - 1)) / 2) * k + (i % PALETTE_W) * PITCH * k}
          y={(GRID_TOP + Math.floor(i / PALETTE_W) * PITCH) * k}
          k={k}
          picked={c === color}
          onPick={() => pick(c)}
          onHover={(on) =>
            usePriorityColors.setState((p) =>
              on ? { preview: { row, color: c } } : p.preview?.color === c ? { preview: null } : p,
            )
          }
        />
      ))}
      <div style={{ position: 'absolute', left: 24 * k, right: 24 * k, top: glowTop, pointerEvents: 'auto' }}>
        <GlowSwitch row={row} skin={skin} phone={phone} />
      </div>
    </div>
  );
}

/** The props of ColorBox. */
interface ColorBoxProps {
  row: number; // the priority row
  size: number; // its width and height (stage px)
  skin: Skin; // the skin of the panel's Glow switch
  phone: boolean; // the phone layout: a larger panel
}

/**
 * A priority row's colour box: the colour its lines' labels take in the gains and losses. A click
 * opens the palette (ColorPanel) under it; Escape, a pick or a click elsewhere closes it.
 */
export function ColorBox({ row, size, skin, phone }: ColorBoxProps) {
  const color = usePriorityColors((c) => shownColors(c)[row]!);
  const glow = usePriorityColors((c) => c.glows[row]!);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEscape(() => setOpen(false), open);
  // a press anywhere outside the box and its panel closes the panel
  useEffect(() => {
    if (!open) return;
    // closes the panel for a press outside the box and its panel
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);
  // opens or closes the panel, with the creator's small select sound
  const toggle = () => {
    play('n_selectsmall');
    setOpen(!open);
  };
  return (
    <div ref={box} style={{ position: 'relative', flex: 'none', width: size, height: size, alignSelf: 'center' }}>
      <div
        data-testid={`finder:colorbox:${row}`}
        aria-expanded={open}
        title="The colour of this priority's stats in the net gains and losses"
        onClick={toggle}
        {...pressKeys(toggle, undefined, `Colour of priority ${row + 1}`)}
        style={{
          width: size,
          height: size,
          boxSizing: 'border-box',
          border: '2px solid #ffffff',
          borderRadius: 3,
          background: colorFill(color),
          // the row's Glow on: the box glows in its colour too
          boxShadow: glow ? boxGlow(color) : undefined,
          cursor: 'pointer',
        }}
      />
      {open ? (
        <ColorPanel row={row} k={phone ? 1.4 : 1.25} skin={skin} phone={phone} onClose={() => setOpen(false)} />
      ) : null}
    </div>
  );
}

/** The props of GlowSwitch. */
interface GlowSwitchProps {
  row: number; // the priority row
  skin: Skin; // the skin of the switch
  phone: boolean; // the phone layout: a larger switch
}

/** A row's Glow switch, at the foot of its palette: its lines' labels glow in its colour (the picker's Max Slot/Build Level switch, its look). */
function GlowSwitch({ row, skin, phone }: GlowSwitchProps) {
  const { glow, setGlow } = usePriorityColors(useShallow((c) => ({ glow: c.glows[row]!, setGlow: c.setGlow })));
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
      <label
        title="Make this priority's stats glow in their colour in the net gains and losses"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', minHeight: phone ? 44 : 28 }}
      >
        Glow
        <SwitchBox
          skin={skin}
          on={glow}
          size={phone ? 34 : 24}
          onChange={() => setGlow(row, !glow)}
          testId={`finder:glow:${row}`}
        />
      </label>
    </div>
  );
}
