/**
 * The power info's markup and strings: the client's tiny markup parsed into colored runs, its
 * number and duration formats, and its strings and colors (menuMessages.ms).
 */
import type { Seg } from './types.ts';

/** Color of the row labels (the client's #aaaaaa). */
export const INFO_LABEL_COLOR = '#aaaaaa';

/** @return The plain text of a run list; line breaks (from `<br>`) become single spaces. */
export function segText(segs: readonly Seg[]): string {
  return segs
    .map((s) => s.text)
    .join('')
    .replace(/\n/g, ' ');
}

// ---- markup ------------------------------------------------------------------------------------

/** Parse the client's tiny markup (`<color #x>`, `<i>`, `<br>`, `&nbsp;`) into colored runs. */
export function parseMarkup(s: string, startColor?: string): Seg[] {
  const out: Seg[] = [];
  let color = startColor;
  let italic = false;
  const re = /<([^>]*)>/g;
  let last = 0;
  /**
   * Adds text in the current color and italic, joining it to the last run when they match.
   *
   * @param t The text (`&nbsp;` becomes a space).
   */
  const push = (t: string) => {
    const text = t.replace(/&nbsp;/g, ' ');
    if (!text) return;
    const previous = out[out.length - 1];
    if (previous && previous.color === color && !!previous.italic === italic) previous.text += text;
    else {
      const seg: Seg = { text };
      if (color) seg.color = color;
      if (italic) seg.italic = true;
      out.push(seg);
    }
  };
  for (let m = re.exec(s); m; m = re.exec(s)) {
    push(s.slice(last, m.index));
    last = m.index + m[0].length;
    const tag = (m[1] ?? '').trim();
    const cm = /^color\s+(#[0-9a-fA-F]{6})/i.exec(tag);
    if (cm) color = cm[1]?.toLowerCase();
    else if (tag === '/color') color = startColor;
    else if (tag === 'i') italic = true;
    else if (tag === '/i') italic = false;
    else if (tag === 'br') push('\n');
  }
  push(s.slice(last));
  return out;
}

/** @return A number with two decimals. */
export const f2 = (value: number): string => value.toFixed(2);
/** @return A number with two decimals and its sign, "+" or "-". */
export const sf2 = (value: number): string => (value < 0 ? '-' : '+') + Math.abs(value).toFixed(2);

/** getPrettyDuration (uiPowerInfo.c), including its day/hour branch order. */
export function prettyDuration(time: number): string {
  if (time < 60) return `${f2(time)}s`;
  if (time < 3600) {
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time - minutes * 60);
    return `${minutes}m ${seconds}s`;
  }
  if (time > 86400) {
    const hours = Math.floor(time / 3600);
    const minutes = Math.floor((time - hours * 3600) / 60);
    return `${hours}h ${minutes}m`;
  }
  const days = Math.floor(time / 86400);
  const hours = Math.floor((time - days * 86400) / 3600);
  return `${days}d ${hours}h`;
}

// ---- strings (menuMessages.ms) -----------------------------------------------------------------

export const TEXT = {
  title: '<color #ffffff>{PowerName} <color #aaaaaa>as used by level {level} <color #80e080>{className}',
  totalDamage: 'Average Damage:',
  activationTime: 'Activation Time:',
  rechargeTime: 'Recharge Time:',
  damagePerAct: 'Damage Per Activation Time:',
  damagePerCast: 'Damage Per Cast Cycle:',
  enduranceCost: 'Endurance Cost:',
  accuracy: 'Accuracy:',
  interruptTime: 'Interrupt Time:',
  availableLevel: 'Available Level:',
  powerType: 'Power Type:',
  targetType: 'Target Type:',
  powerRange: 'Power Range:',
  effectArea: 'Effect Area:',
  attackTypes: 'Attack Types:',
  ticksOf: '<color #ffffff>{ticks} <color #aaaaaa>Ticks of ',
  chanceForMiss: '<color #ffffff>{chance}% <color #aaaaaa>chance for ',
  forDuration: '<color #aaaaaa> for <color #ffffff>{duration}<color #aaaaaa>',
  overTime: '<color #aaaaaa> over <color #ffffff>{duration}<color #aaaaaa>',
  forDurationBoosted: '<color #aaaaaa> for <color #ffffff>{boostedDuration}',
  onSelf: ' on self',
  onTarget: ' on target',
  afterDelay: ' after <color #ffffff>{seconds}<color #aaaaaa> delay',
  ignoresBuffs: 'Ignores buffs and enhancements',
  unresistable: 'Unresistable',
  singleTarget: 'Single Target',
  locationTarget: 'Location',
  maxTargets: '({max} targets max)',
  powerGrant: 'Grants power {powerName}',
} as const;

export const NOTE_COLOR = '#aaaa88';
