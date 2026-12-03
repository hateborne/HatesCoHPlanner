/** The Back / Next button (drawNextButton) and the cache of its joined glow images. */
import { useEffect, useState } from 'react';
import { FONTS, S, textWidth, vx, vy } from '../../skin/metrics.ts';
import { ui, type Skin } from '../../skin/skin.ts';
import { pressKeys } from '../../press.ts';
import { play } from '../../sound.ts';
import { GameText, useFontsReady } from '../GameText.tsx';
import { PHONE_NEXT_SCALE, PHONE_NEXT_X, phoneGeometry } from '../Phone.tsx';
import { Sprite } from '../Sprite.tsx';
import { useStage } from '../Stage.tsx';

/** The props of NextButton. */
interface NextButtonProps {
  skin: Skin; // the skin its colours and textures come from
  direction: 'left' | 'right'; // which side of the screen it sits on and which way its arrow points
  text: string; // its label
  locked?: boolean; // drawn locked (greyed, no hover, no click)
  glow?: boolean; // the pulsing glow behind the right (Next) button (not while locked)
  onClick?: () => void; // called on a click (after the back or next sound)
  y?: number; // its center y (default: the phone's or the desktop's Back / Next row)
  scale?: number; // the draw scale (default: the phone's or S)
}

/**
 * drawNextButton: 64x64 arrow, 216x36 fade tail and 64x36 after-image at scale s, label in
 * game_12 x 1.5 (Montreal-DemiBold, outlined) at x + 37s (left) or right-aligned to x - 32s,
 * baseline y + 7s. Called at (40*sx, 740*sy) and (980*sx, 740*sy).
 */
export function NextButton({ skin, direction, text, locked, glow, onClick, y: yIn, scale: scaleIn }: NextButtonProps) {
  useFontsReady();
  const [hover, setHover] = useState(false);
  const stage = useStage();
  const s = scaleIn ?? (stage.phone ? PHONE_NEXT_SCALE : S);
  const y = yIn ?? (stage.phone ? phoneGeometry(stage).nextY : vy(740));
  const x =
    direction === 'left' ? (stage.phone ? PHONE_NEXT_X : vx(40)) : stage.phone ? stage.w - PHONE_NEXT_X : vx(980);
  const d = direction === 'left' ? 'l' : 'r';
  const l = locked ? 'locked_' : '';
  const nb = 'creation/common/nextbuttons';
  const lit = hover && !locked;
  const praet = skin.name === 'praetorian';
  const colors: [string, string] = locked
    ? ['#ffffff', '#aaaaaa']
    : lit
      ? ['#ffffff', skin.name === 'villain' ? '#ff4444' : praet ? '#ffffff' : '#8888ff']
      : praet
        ? ['#e6daa4', '#e6daa4']
        : ['#ffff00', '#ffa500'];
  const textScale = 1.5 * s;
  const textW = textWidth(FONTS.game_12, FONTS.game_12.size * textScale, text);
  const arrowScale = lit ? 1.1 * s : s;
  const arrow = 64 * arrowScale;
  const boxL = direction === 'left' ? x - 32 * s : x - 216 * s;
  const glowTint = skin.name === 'hero' ? 'rgb(122,255,116)' : 'rgb(255,255,122)';
  // phones: the glow kit joined into one image, so the pulsing glow has no joints to seam
  const glowMiddle = Math.max(0, Math.round((textW - 20 * s) / s));
  const strip = useGlowStrip(
    stage.phone && glow && !locked ? glowMiddle : -1,
    skin.name === 'hero' ? [122, 255, 116] : [255, 255, 122],
  );
  const press = locked
    ? undefined
    : () => {
        play(direction === 'left' ? 'back' : 'next');
        onClick?.();
      };
  return (
    <div
      className="abs"
      style={{
        left: boxL,
        top: y - 32 * s,
        width: 248 * s,
        height: 64 * s,
        cursor: locked ? 'default' : 'pointer',
        zIndex: 20,
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={press}
      {...pressKeys(press, undefined, text)}
    >
      <div className="abs" style={{ left: -boxL, top: -(y - 32 * s), width: 0, height: 0 }}>
        {direction === 'left' ? (
          <>
            <Sprite source={ui(`${nb}/next_${l}fade_tail_l`, skin)} x={x} y={y - 18 * s} w={216 * s} h={36 * s} z={0} />
            <Sprite
              source={ui(`${nb}/next_${l}fade_afterimage_l`, skin)}
              x={x}
              y={y - 18 * s}
              w={64 * s}
              h={36 * s}
              z={1}
            />
          </>
        ) : (
          <>
            <Sprite
              source={ui(`${nb}/next_${l}fade_tail_r`, skin)}
              x={x - 216 * s}
              y={y - 18 * s}
              w={216 * s}
              h={36 * s}
              z={0}
            />
            <Sprite
              source={ui(`${nb}/next_${l}fade_afterimage_r`, skin)}
              x={x - 64 * s}
              y={y - 18 * s}
              w={64 * s}
              h={36 * s}
              z={1}
            />
            {glow && !locked ? (
              // one group whose alpha pulses 170 +/- 30 (timer += TIMESTEP * .1, a 2.09s sine);
              // the three pieces only fade, they never scale, so their joins stay closed
              <div
                className="abs"
                style={{
                  left: 0,
                  top: 0,
                  width: 0,
                  height: 0,
                  zIndex: 1,
                  animation: 'glowpulse 2.094s linear infinite',
                }}
              >
                {strip ? (
                  <Sprite
                    source={strip}
                    x={x - (textW + (20 + 32) * s)}
                    y={y - 28 * s}
                    w={(70 + glowMiddle) * s}
                    h={56 * s}
                  />
                ) : (
                  <>
                    <Sprite
                      source={ui(`${nb}/next_glowkit_l`)}
                      x={x - (textW + (20 + 32) * s)}
                      y={y - 28 * s}
                      w={35 * s}
                      h={56 * s}
                      tint={glowTint}
                    />
                    <Sprite
                      source={ui(`${nb}/next_glowkit_mid`)}
                      x={x + 35 * s - (textW + (20 + 32) * s)}
                      y={y - 28 * s}
                      w={Math.max(0, textW - 20 * s)}
                      h={56 * s}
                      tint={glowTint}
                    />
                    <Sprite
                      source={ui(`${nb}/next_glowkit_r`)}
                      x={x + 35 * s - (32 + 40) * s}
                      y={y - 28 * s}
                      w={35 * s}
                      h={56 * s}
                      tint={glowTint}
                    />
                  </>
                )}
              </div>
            ) : null}
          </>
        )}
        <Sprite
          source={ui(`${nb}/next_${lit ? '' : l}button_${d}${lit ? '_glow' : ''}`, skin)}
          x={x - arrow / 2}
          y={y - arrow / 2}
          w={arrow}
          h={arrow}
          z={2}
        />
        {direction === 'left' ? (
          <GameText font="game_12" scale={textScale} x={x + 37 * s} y={y + 7 * s} colors={colors} text={text} z={3} />
        ) : (
          <GameText
            font="game_12"
            scale={textScale}
            x={x - 32 * s}
            y={y + 7 * s}
            align="right"
            colors={colors}
            text={text}
            z={3}
          />
        )}
      </div>
    </div>
  );
}

// joined glow strips: (middle texels, tint) -> object URL, or the pending build
const glowStrips = new Map<string, string>();
const glowPending = new Map<string, Promise<void>>();

/** @return A UI texture loaded as an image (null when it can't load). */
function loadImage(source: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = source;
  });
}

/**
 * Join the Next button's glow kit (35-texel left end, the 2-texel middle stretched to `middle`
 * texels, 35-texel right end) into one texture, tinted like display_sprite (rgb x tint / 255).
 *
 * @param middle The middle's width in texels.
 * @param tint The glow color.
 */
function buildGlowStrip(middle: number, tint: readonly [number, number, number]): Promise<void> {
  const key = `${middle}|${tint.join(',')}`;
  let p = glowPending.get(key);
  if (p) return p;
  const nb = 'creation/common/nextbuttons';
  p = Promise.all(['l', 'mid', 'r'].map((part) => loadImage(ui(`${nb}/next_glowkit_${part}`)))).then(([l, m, r]) => {
    if (!l || !m || !r) return;
    const c = document.createElement('canvas');
    c.width = 70 + middle;
    c.height = 56;
    const canvas2d = c.getContext('2d');
    if (!canvas2d) return;
    canvas2d.drawImage(l, 0, 0, 35, 56);
    if (middle > 0) canvas2d.drawImage(m, 35, 0, middle, 56);
    canvas2d.drawImage(r, 35 + middle, 0, 35, 56);
    const d = canvas2d.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) {
      d.data[i] = (d.data[i]! * tint[0]) / 255;
      d.data[i + 1] = (d.data[i + 1]! * tint[1]) / 255;
      d.data[i + 2] = (d.data[i + 2]! * tint[2]) / 255;
    }
    canvas2d.putImageData(d, 0, 0);
    return new Promise<void>((done) =>
      c.toBlob((blob) => {
        if (blob) glowStrips.set(key, URL.createObjectURL(blob));
        done();
      }),
    );
  });
  glowPending.set(key, p);
  return p;
}

/**
 * @param middle The glow's middle width in texels, or -1 for no joined strip (desktop, no glow).
 * @param tint The glow color.
 * @return The joined glow texture once built (the caller re-renders when it arrives).
 */
function useGlowStrip(middle: number, tint: readonly [number, number, number]): string | undefined {
  const key = middle >= 0 ? `${middle}|${tint.join(',')}` : '';
  const ready = key ? glowStrips.get(key) : undefined;
  const [, force] = useState(0);
  useEffect(() => {
    if (!key || ready) return;
    let alive = true;
    void buildGlowStrip(middle, tint).then(() => {
      if (alive) force((n) => n + 1);
    });
    return () => {
      alive = false;
    };
    // middle and tint are folded into key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);
  return ready;
}
