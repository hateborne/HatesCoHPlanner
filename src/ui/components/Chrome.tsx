/**
 * Shared front-end chrome, each ported from its client drawing function (uiUtilMenu.c unless
 * noted) with sizes from the source: positions in virtual 1024x768 units (vx/vy), sprites and
 * text at the uniform screen scale S.
 */
export { titleBarEnd, TitleBar } from './chrome/TitleBar.tsx';
export type { TitleAlt, TitleEdit } from './chrome/TitleBar.tsx';
export { FlatFrame, MenuFrame, PowerSetFrame } from './chrome/Frames.tsx';
export { NextButton } from './chrome/NextButton.tsx';
export { InfoButton, MenuBar } from './chrome/Buttons.tsx';
export { DescriptionBox, FadingText, gameText, SetTitle } from './chrome/Texts.tsx';
export { RespecCounter, SlotsAvailable } from './chrome/Counters.tsx';
export { PHONE_LEVEL_SCALE, SlotRing } from './chrome/SlotRing.tsx';
