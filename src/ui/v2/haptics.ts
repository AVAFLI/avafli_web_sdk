/**
 * Haptic feedback for the drawer (3.4.0, iOS fallback 3.4.3).
 *
 * The web has exactly one haptics API, `navigator.vibrate`, and only Android
 * browsers (Chrome, Samsung Internet, Firefox) implement it. iOS Safari does
 * not expose it at all. There, since iOS 17.4, the native toggle switch
 * (`<input type="checkbox" switch>`) plays the system's light haptic when it
 * flips, so this module keeps one hidden on the page and flips it inside the
 * tap handler. That is a single intensity: patterns become a short run of
 * flips, which reads as "one, two, three" rather than light/heavy. Nothing in
 * this module can throw: a missing API, a browser that refuses the call
 * (both need a user gesture), or a frozen navigator all fall through quietly.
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
export function vibrateSupported(): boolean {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  } catch {
    return false;
  }
}

/**
 * True when this browser implements the `switch` attribute on checkboxes
 * (WebKit, iOS 17.4+), which is the only thing on iOS that can make the
 * phone buzz from a page. Checked on every call for the same reason as above.
 */
export function switchHapticSupported(): boolean {
  try {
    return (
      typeof document !== 'undefined' &&
      typeof HTMLInputElement !== 'undefined' &&
      'switch' in HTMLInputElement.prototype
    );
  } catch {
    return false;
  }
}

/** True when either mechanism is available. */
export function hapticsSupported(): boolean {
  return vibrateSupported() || switchHapticSupported();
}

/**
 * How many switch flips stand in for each pattern on iOS, and the gap between
 * them. One flip is one light tap; the runs are short so the success and
 * error ones still land inside the gesture's activation window.
 */
export const SWITCH_FLIPS: Readonly<Record<HapticKind, { count: number; gapMs: number }>> = {
  tap: { count: 1, gapMs: 0 },
  select: { count: 1, gapMs: 0 },
  success: { count: 2, gapMs: 90 },
  warning: { count: 2, gapMs: 140 },
  error: { count: 3, gapMs: 70 },
  celebrate: { count: 3, gapMs: 120 },
};

const SWITCH_ID = 'avafli-haptic-switch';
let switchEl: HTMLInputElement | null = null;

/**
 * The hidden switch, created on first use and parked on `document.body`. It
 * has to be in the document for the flip to count; it is kept off-screen and
 * out of the accessibility tree rather than `display: none`, which WebKit
 * treats as not rendered and skips the haptic for.
 */
function hapticSwitch(): HTMLInputElement | null {
  if (switchEl && switchEl.isConnected) return switchEl;
  try {
    const existing = document.getElementById(SWITCH_ID);
    if (existing instanceof HTMLInputElement) {
      switchEl = existing;
      return switchEl;
    }
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.id = SWITCH_ID;
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    input.style.cssText =
      'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;margin:0;';
    (document.body ?? document.documentElement).appendChild(input);
    switchEl = input;
    return input;
  } catch {
    return null;
  }
}

/** Flip the hidden switch `count` times, `gapMs` apart. */
function flipSwitch(count: number, gapMs: number): boolean {
  const input = hapticSwitch();
  if (!input) return false;
  try {
    input.click();
  } catch {
    return false;
  }
  for (let i = 1; i < count; i++) {
    setTimeout(() => {
      try {
        input.click();
      } catch {
        /* the activation window closed; the first flip already played */
      }
    }, gapMs * i);
  }
  return true;
}

/**
 * Fire one haptic. Returns true when the browser accepted the pattern, false
 * when haptics are off, unsupported, or refused. Never throws. Prefers the
 * real vibration API; falls back to the iOS switch flip.
 */
export function haptic(kind: HapticKind): boolean {
  if (!enabled) return false;
  if (vibrateSupported()) {
    try {
      return navigator.vibrate(HAPTIC_PATTERNS[kind]) === true;
    } catch {
      return false;
    }
  }
  if (switchHapticSupported()) {
    const { count, gapMs } = SWITCH_FLIPS[kind];
    return flipSwitch(count, gapMs);
  }
  return false;
}

/** Test hook: forget the cached switch element. */
export function resetHapticSwitchForTests(): void {
  switchEl = null;
}
