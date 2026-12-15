export { AIM_HEIGHT, bulletHeight } from '@mech/shared';

/**
 * Three-quarter view: the ground is seen from above, while standing things (pilots, trees,
 * rocks, mechs) are drawn upright, so you see their sides and height. Things lower on the
 * screen are drawn in front of things higher up.
 */

/** Height of the pilot's gun above the ground (px). */
export const GUN_HEIGHT = 15;

/** Draw order for something standing at ground position y. */
export const depthFor = (y: number) => y;

/** Draw order for things that are always on top (effects, health bars). */
export const DEPTH_OVERLAY = 1_000_000;
export const DEPTH_GROUND = -100;
export const DEPTH_WATER_FX = -90;
export const DEPTH_GROUND_MARKINGS = -50;
export const DEPTH_SCORCH = -45;
export const DEPTH_SHADOWS = -40;

