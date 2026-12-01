import type { MouseEvent } from 'react';
import { POPUP_LAYER } from '../floating.ts';
import { useStage } from './Stage.tsx';

/** The props of Backdrop. */
interface BackdropProps {
  zIndex: number; // its stack level, under its panel's
  dim?: string; // the colour laid over the stage, or none for a transparent layer
  onClick: (event: MouseEvent<HTMLDivElement>) => void; // what a click on it does (closes the pop-up)
  popup?: boolean; // whether it carries the pop-up mark (POPUP_LAYER, default true); the phone's long-press tooltip's does not
}

/**
 * The backdrop behind a pop-up: a layer over the whole stage, drawn as a sibling under the pop-up's
 * panel, that takes a click outside the panel (and the wheel, hovers and touches) so the click only
 * does what `onClick` says. It dims the stage when given a colour, and is otherwise transparent.
 */
export function Backdrop({ zIndex, dim, onClick, popup = true }: BackdropProps) {
  const stage = useStage();
  return (
    <div
      {...(popup ? POPUP_LAYER : {})}
      className="abs"
      style={{
        left: 0,
        top: 0,
        width: stage.w,
        height: stage.h,
        zIndex,
        ...(dim === undefined ? {} : { background: dim }),
      }}
      onClick={onClick}
    />
  );
}
