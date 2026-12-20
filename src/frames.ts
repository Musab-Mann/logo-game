// Shared by the server and the screens. While a question runs the logo is shown as FRAME_STEPS pictures that the
// server renders already hidden, each a little clearer than the last. A phone can only download the steps whose
// time has come, and the clean logo only from the reveal on, so there is no clean picture to peek at early.
import type { Effect } from './types';

export const FRAME_STEPS = 12;
/** Frame size in pixels (same shape as the logo card on the screens, 1 : 0.82). */
export const FRAME_W = 640;
export const FRAME_H = 524;
export const EFFECT_NAMES: Record<Effect, string> = { pixel: 'Pixelated', tiles: 'Scrambled tiles', zoom: 'Extreme close-up', silhouette: 'Blurry shadow' };
