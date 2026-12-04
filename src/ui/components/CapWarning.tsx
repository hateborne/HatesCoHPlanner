/** The totals' stat-cap warning: a triangle beside the Out of Combat switch when a power's recharge or damage reaches its cap. */
import { useEffect, useRef } from 'react';
import type { CappedPower } from '../../engine/totals.ts';
import { useHover } from '../hover.ts';
import type { Skin } from '../skin/skin.ts';
import { ATTENTION, MUTED_TEXT, PLAIN_TEXT } from '../skin/palette.ts';
import { TOOLTIP_PX } from './PowerTooltip.tsx';
import { useStage } from './Stage.tsx';

/** @return A strength as a whole or one-decimal percent ("45", "12.5"). */
function percent(value: number): string {
  const p = value * 100;
  return Math.abs(p - Math.round(p)) < 0.05 ? p.toFixed(0) : p.toFixed(1);
}

// each cap's name and what adds up to it, in the warning's order
const CAPS: { stat: CappedPower['stat']; name: string; sum: string }[] = [
  { stat: 'rech', name: 'Recharge', sum: "global recharge plus a power's own recharge enhancement" },
  { stat: 'dmg', name: 'Damage', sum: "global damage plus a power's own damage enhancement" },
];

/**
 * The warning's groups: for each cap reached, its heading, then each power with what of its own
 * enhancement does nothing.
 *
 * @param capped The powers at or past a cap (strengthCapped), recharge first, each most wasted first.
 * @return One group a cap reached: its heading and one line per power.
 */
export function capLines(capped: readonly CappedPower[]): { heading: string; lines: [string, string][] }[] {
  return CAPS.flatMap(({ stat, name, sum }) => {
    const powers = capped.filter((c) => c.stat === stat);
    if (!powers.length) return [];
    return [
      {
        heading: `${name} cap (${percent(powers[0]!.waste.cap)}%): ${sum}`,
        lines: powers.map((c): [string, string] => [
          c.power.dn,
          c.waste.wasted > 0.0005 ? `${percent(c.waste.wasted)}% over` : 'at the cap',
        ]),
      },
    ];
  });
}

/** The props of CapWarning. */
interface CapWarningProps {
  skin: Skin; // the skin of the tooltip box
  capped: readonly CappedPower[]; // the powers at or past their recharge or damage cap; none: nothing is drawn
  scale: number; // the totals' text zoom (the phone's larger text)
  size: number; // the triangle's width and height before the zoom: the Out of Combat switch's orb
  tipWidth: number; // a phone's tooltip width (stage px): the switch's line
  tipText: number; // a phone's tooltip text size (stage px)
}

/**
 * A warning triangle at the left of the Out of Combat switch's line, shown while a power's own
 * recharge or damage enhancement plus the build's global bonus reaches its strength cap. Its
 * tooltip (hover; a tap on phones, closed by a tap anywhere) lists each such power, by cap, and
 * about how much is wasted.
 */
export function CapWarning({ skin, capped, scale, size, tipWidth, tipText }: CapWarningProps) {
  const open = useHover((h) => h.capWarning);
  // phones have no hover: a tap's emulated mouseenter would leave the tooltip open (a tap toggles it)
  const { phone } = useStage();
  const ref = useRef<HTMLDivElement>(null);
  // gone from under the pointer (the build changed, the panel closed): no mouseleave comes
  useEffect(() => () => useHover.setState({ capWarning: false }), []);
  // a phone's open tooltip closes on a tap anywhere else (the triangle's own tap toggles it)
  useEffect(() => {
    if (!phone || !open) return;
    // close unless the tap is on the triangle or its tooltip
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) useHover.setState({ capWarning: false });
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [phone, open]);
  if (!capped.length) return null;
  const groups = capLines(capped);
  return (
    <div
      ref={ref}
      data-testid="totals:capwarning"
      style={{ position: 'relative', zoom: scale, height: size, alignSelf: 'center' }}
      onMouseEnter={phone ? undefined : () => useHover.setState({ capWarning: true })}
      onMouseLeave={phone ? undefined : () => useHover.setState({ capWarning: false })}
      onClick={phone ? () => useHover.setState((h) => ({ capWarning: !h.capWarning })) : undefined}
    >
      {/* cropped to the triangle and its outline, so it spans the orb's width; lifted a tenth of its
          height, as its weight sits low and it read under the orb's centre */}
      <svg
        width={size}
        height={size}
        style={{ display: 'block', transform: 'translateY(-10%)' }}
        viewBox="0.2 1.2 23.6 20.6"
        aria-label="A power is at its recharge or damage cap"
      >
        <path d="M12 2 23 21H1z" fill={ATTENTION} stroke="#000" strokeWidth={1.2} strokeLinejoin="round" />
        <path d="M12 8v7" stroke="#000" strokeWidth={2.4} strokeLinecap="round" />
        <circle cx={12} cy={18.2} r={1.4} fill="#000" />
      </svg>
      {open ? (
        <div
          data-testid="totals:capwarning:tip"
          style={{
            position: 'absolute',
            left: 0,
            top: size + 6,
            // a phone's: the switch's line wide, in the totals' text size (both undone from the zoom)
            width: phone ? tipWidth / scale : 400,
            boxSizing: 'border-box',
            padding: `${TOOLTIP_PX * 0.6}px ${TOOLTIP_PX * 0.8}px`,
            background: skin.panel,
            border: `2px solid ${skin.panelBorder}`,
            borderRadius: TOOLTIP_PX * 0.6,
            fontFamily: "'Montreal'",
            fontSize: phone ? tipText / scale : 15,
            lineHeight: 1.3,
            color: PLAIN_TEXT,
            pointerEvents: 'none',
            zIndex: 5,
          }}
        >
          {groups.map(({ heading, lines }, g) => (
            <div key={heading} style={{ marginTop: g ? 8 : 0 }}>
              <div style={{ color: ATTENTION, marginBottom: 4 }}>{heading}</div>
              {lines.map(([power, wasted], i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span>{power}</span>
                  <span style={{ color: MUTED_TEXT, textAlign: 'right' }}>{wasted}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
