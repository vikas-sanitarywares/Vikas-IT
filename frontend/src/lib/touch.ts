/** Is a finger the main pointer (phone, tablet)? There, giving a box the focus opens the
 *  keyboard over the page, so screens do it only where a mouse and scanner are used. */
export const isTouch = () => window.matchMedia("(pointer: coarse)").matches;
