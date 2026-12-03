import { ui } from '../skin/skin.ts';

// the set finder's name: on its button, its panel's title and the phone menu's row
export const FINDER_NAME = 'Set Finder';

/** The props of FinderIcon. */
interface FinderIconProps {
  size: number; // its width and height in stage px
}

/**
 * The set finder's button icon: the invention tutorial's badge, from the client's art
 * (gui/icons/badges/badge_invention_tutorial, 48 x 48). The owner's pick.
 */
export function FinderIcon({ size }: FinderIconProps) {
  return (
    <img
      src={ui('icons/badges/badge_invention_tutorial')}
      width={size}
      height={size}
      alt=""
      draggable={false}
      style={{ display: 'block' }}
    />
  );
}
