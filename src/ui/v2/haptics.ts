/**
 * Haptic feedback for the drawer (3.4.0, iPhone 3.4.4).
 *
 * The web has exactly one haptics API, `navigator.vibrate`, and only Android
 * browsers (Chrome, Samsung Internet, Firefox) implement it. iOS Safari does
 * not expose it at all. There, since iOS 17.4, the native toggle switch
 * (`<input type="checkbox" switch>`) plays the system's light haptic when the
 * PERSON flips it — a programmatic `click()` plays nothing (3.4.3 tried that
 * and nobody felt it). So on iPhone every tappable element gets a transparent
 * label laid over it with a hidden switch inside ({@link attachTapHaptic}):
 * the real touch toggles the switch, the phone taps back, and the click still
 * bubbles to the element's own handler. That gives one light tap per press;
 * the outcome kinds (success, error, celebrate) have no iOS equivalent and
 * stay silent there. Nothing in this module can throw: a missing API, a
 * browser that refuses the call, or a frozen navigator all fall through quietly.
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

/** Class of the overlay {@link attachTapHaptic} adds; styled in v2-styles.ts. */
export const HAPTIC_TRIGGER_CLASS = 'wv2-haptic-trigger';

/**
 * True where the tap overlay is the way to a haptic: the gate is open, there
 * is no `navigator.vibrate` (Android handles taps programmatically), the
 * browser knows the `switch` attribute and the device is a touch screen
 * (desktop Safari knows the attribute but has nothing to buzz).
 */
export function tapOverlayWanted(): boolean {
  if (!enabled || vibrateSupported() || !switchHapticSupported()) return false;
  try {
    return typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  } catch {
    return false;
  }
}

/**
 * Give a tappable element a haptic on iPhone. Lays a transparent `<label>`
 * over it holding a hidden native switch: the person's touch lands on the
 * label, which toggles the switch (the system's light tap) and bubbles the
 * click up to the element's own listener. The switch's own synthetic click is
 * stopped so the listener runs once. A disabled element's overlay is inert
 * (`:disabled > .wv2-haptic-trigger { pointer-events: none }`). Returns the
 * element; a no-op everywhere the overlay is not wanted, and never throws.
 */
export function attachTapHaptic<T extends HTMLElement>(target: T): T {
  if (!tapOverlayWanted()) return target;
  try {
    for (const child of Array.from(target.children)) {
      if (child.classList.contains(HAPTIC_TRIGGER_CLASS)) return target;
    }
    const label = document.createElement('label');
    label.className = HAPTIC_TRIGGER_CLASS;
    label.setAttribute('aria-hidden', 'true');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    input.addEventListener('click', (event) => event.stopPropagation());
    label.appendChild(input);
    const position = getComputedStyle(target).position;
    if (!position || position === 'static') target.style.position = 'relative';
    target.appendChild(label);
  } catch {
    /* an element outside a document, or a frozen DOM: leave it as it was */
  }
  return target;
}

/**
 * Fire one haptic from script. Returns true when the browser accepted the
 * pattern, false when haptics are off, unsupported, or refused. Never throws.
 * Only `navigator.vibrate` can do this; on iPhone the taps come from
 * {@link attachTapHaptic} and this returns false.
 */
export function haptic(kind: HapticKind): boolean {
  if (!enabled || !vibrateSupported()) return false;
  try {
    return navigator.vibrate(HAPTIC_PATTERNS[kind]) === true;
  } catch {
    return false;
  }
}
