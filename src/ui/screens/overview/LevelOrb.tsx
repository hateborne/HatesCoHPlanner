/** The level orbs of the overview's strip, and the light their hover casts on the powers and slots of their level. */
import type { CSSProperties, ReactNode } from 'react';
import { useHover } from '../../hover.ts';
import { pressKeys } from '../../press.ts';

/** The props of OrbLight. */
interface OrbLightProps {
  level: number; // the level of the orb whose hover lights the cover (0-based)
  style: CSSProperties; // the cover's placement
}

/**
 * A steady half-white cover over a power bar or slot ring, drawn only while the level orb `level`
 * is hovered (subscribes to that one fact). Same placement as the red LockFlash, without the blink.
 */
export function OrbLight({ level, style }: OrbLightProps) {
  const lit = useHover((h) => h.orb === level);
  return lit ? <div className="abs hover-light" style={style} /> : null;
}

/** The props of LevelOrb. */
interface LevelOrbProps {
  level: number; // the orb's level (0-based), matched against the hovered orb and the blinking level
  className: string; // the CSS class of the orb's box
  style: CSSProperties; // the orb's placement and look
  title: string; // the orb's native tooltip text
  onClick: () => void; // what a click or an Enter / Space press on the orb does
  face: ReactNode; // what the orb shows while not hovered
  bare?: boolean; // the face is drawn without the orb's ring and fill (until hovered)
  children: ReactNode; // what the orb shows while hovered (the level number)
}

/**
 * One level orb; it blinks once a second while a power or slot taken at its level is hovered.
 * It shows `face` (the powers picked there, or the slots added) and the level number while hovered;
 * a `bare` face (power icons) is drawn without the orb's ring and fill.
 */
export function LevelOrb({ level, className, style, title, onClick, face, bare, children }: LevelOrbProps) {
  const blinking = useHover((h) => h.blink === level);
  const hovered = useHover((h) => h.orb === level);
  return (
    <div
      onClick={onClick}
      {...pressKeys(onClick, undefined, `Level ${level + 1}`)}
      onMouseEnter={() => useHover.setState({ orb: level })}
      onMouseLeave={() => useHover.setState((h) => (h.orb === level ? { orb: null } : h))}
      title={title}
      className={className}
      style={bare && !hovered ? { ...style, border: '2px solid transparent', background: 'transparent' } : style}
    >
      {/* what it shows takes no pointer: hovering swaps the face for the number, and a press landing
          on a part that swap removes would lose its click (the pointer arriving and pressing at once) */}
      {/* under the number, so the number stays readable while the orb lights */}
      {blinking ? (
        <div
          className="abs hover-light orb-blink"
          style={{
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            borderRadius: '50%',
            zIndex: hovered ? 0 : 2,
            pointerEvents: 'none',
          }}
        />
      ) : null}
      {hovered ? (
        <span style={{ position: 'relative', zIndex: 1, pointerEvents: 'none' }}>{children}</span>
      ) : (
        <span style={{ display: 'contents', pointerEvents: 'none' }}>{face}</span>
      )}
    </div>
  );
}
