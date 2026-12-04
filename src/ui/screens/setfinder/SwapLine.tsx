/** The set finder's line for what a swap places: the set, its levels, the power and the pieces. */
import type { GameData } from '../../../data/gamedata.ts';
import { setLevelRange, setRarity } from '../../../engine/enhance.ts';
import type { Swap } from '../../../engine/finder/pending.ts';
import { rarityStyle } from '../../components/PowerTooltip.tsx';
import { icon } from '../../skin/skin.ts';
import { BoostIcon } from '../EnhancementPicker.tsx';
import { pressText } from '../../hover.ts';
import { longPress } from '../../press.ts';
import { MUTED_TEXT, PLAIN_TEXT } from '../../skin/palette.ts';

/** The props of SwapLine. */
interface SwapLineProps {
  gd: GameData; // the game data
  swap: Swap; // the swap whose set, power and pieces are drawn
  phone: boolean; // the phone layout: larger text and icons
  pieces?: boolean; // draw the pieces under the line (default true; the gains and losses pane draws its own)
}

/**
 * What a swap places: the set's name in its rarity colour, its levels and the power it goes into on
 * one line, the pieces as small icons under it. An enhancement's name is its hover text; phones have
 * no hover, so a long press lists them.
 */
export function SwapLine({ gd, swap, phone, pieces = true }: SwapLineProps) {
  const boostSet = gd.boostSetById.get(swap.set);
  const [lo, hi] = boostSet ? setLevelRange(boostSet) : [0, 0];
  const power = gd.powerById.get(swap.power);
  const names = swap.boosts.map((b) => gd.powerById.get(b.enh.boost)?.dn ?? 'An enhancement').join('\n');
  return (
    <div {...longPress(phone && pieces ? pressText(names) : undefined)} style={{ minWidth: 0 }}>
      {/* one line where there is room: the set, its pieces, its levels, the power it goes into */}
      <div style={{ fontSize: phone ? 20 : 17, lineHeight: 1.2 }}>
        <span style={{ color: PLAIN_TEXT, ...rarityStyle(boostSet ? setRarity(boostSet) : undefined) }}>
          {boostSet?.dn ?? 'Unknown set'}
        </span>{' '}
        {/* the pieces the swap places, not the set's pieces the power ends up with */}
        <span style={{ color: '#fff' }}>x{swap.boosts.length}</span>{' '}
        <span style={{ color: MUTED_TEXT, fontSize: phone ? 15 : 13 }}>
          ({lo + 1}-{hi + 1})
        </span>{' '}
        {/* the power stands out as the set does: its icon, then its name as large, in white; "into" stays small.
            The icon is the planner's own size, not a client one: as tall as the line's text (17px desktop, 20px phone) and its leading */}
        {/* kept together on one line where it fits; wrapped where even a line of its own is too narrow (a long name on a phone) */}
        <span style={{ display: 'inline-block', maxWidth: '100%' }}>
          <span style={{ color: MUTED_TEXT, fontSize: phone ? 15 : 13 }}>into</span>{' '}
          {/* an icon file that is not there leaves its room empty, never a broken picture */}
          {power ? (
            <img
              src={icon('powers', power.icon || 'power_missing')}
              alt=""
              draggable={false}
              onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
              style={{
                width: phone ? 26 : 22,
                height: phone ? 26 : 22,
                verticalAlign: 'middle',
                marginRight: 4,
                position: 'relative',
                top: -1,
              }}
            />
          ) : null}
          <span style={{ color: '#fff', fontWeight: 700 }}>{power?.dn ?? 'a power'}</span>
        </span>
      </div>
      {pieces ? (
        <div style={{ display: 'flex', gap: 2, marginTop: 2 }}>
          {swap.boosts.map((swapBoost) => {
            const boost = gd.powerById.get(swapBoost.enh.boost);
            return boost ? (
              <div key={swapBoost.slot} title={boost.dn} style={{ flexShrink: 0 }}>
                <BoostIcon gd={gd} boost={boost} size={phone ? 34 : 28} lazy />
              </div>
            ) : null;
          })}
        </div>
      ) : null}
    </div>
  );
}
