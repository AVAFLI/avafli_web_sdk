/**
 * Haptic feedback for the drawer (3.4.0).
 *
 * The web has exactly one haptics API, `navigator.vibrate`, and only Android
 * browsers (Chrome, Samsung Internet, Firefox) implement it. iOS Safari does
 * not expose it at all, so there every call here is a no-op — the drawer
 * looks and behaves the same, it just does not buzz. Nothing in this module
 * can throw: a missing API, a browser that refuses the call (vibrate must run
 * inside a user gesture in Chrome), or a frozen navigator all fall through
 * quietly.
 *
 * Kinds, and where the drawer uses them:
 *  - `tap`       — pills / CTAs, text buttons, the header's icon buttons
 *  - `select`    — checkbox toggles
 *  - `success`   — email accepted, code verified, prize claim recorded
 *  - `warning`   — reserved for soft notices
 *  - `error`     — a wrong code, a failed submit
 *  - `celebrate` — the daily-claim reveal on the dashboard
 *
 * Call it BEFORE the handler so it runs inside the gesture that caused it.
 * Publishers switch it off with `options.haptics: false` (see
 * {@link setHapticsEnabled}, set from the controller on construction).
 */

export type HapticKind = 'tap' | 'select' | 'success' | 'warning' | 'error' | 'celebrate';

/** Vibration patterns in ms (alternating on / off), kept short on purpose. */
export const HAPTIC_PATTERNS: Readonly<Record<HapticKind, number | number[]>> = {
  tap: 10,
  select: 6,
  success: [12, 40, 20],
  warning: [20, 40, 20],
  error: [40, 30, 40],
  celebrate: [15, 30, 15, 30, 40],
};

let enabled = true;

/** Publisher gate (`options.haptics`, default on). */
export function setHapticsEnabled(value: boolean): void {
  enabled = value;
}

/** Whether the publisher gate is open. Says nothing about device support. */
export function hapticsEnabled(): boolean {
  return enabled;
}

/**
 * True when this browser exposes `navigator.vibrate`. Checked on every call,
 * not cached — tests swap it in and out, and the cost is one property read.
 */
export function hapticsSupported(): boolean {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  } catch {
    return false;
  }
}

/**
 * Fire one haptic. Returns true when the browser accepted the pattern, false
 * when haptics are off, unsupported, or refused. Never throws.
 */
export function haptic(kind: HapticKind): boolean {
  if (!enabled || !hapticsSupported()) return false;
  try {
    return navigator.vibrate(HAPTIC_PATTERNS[kind]) === true;
  } catch {
    return false;
  }
}
