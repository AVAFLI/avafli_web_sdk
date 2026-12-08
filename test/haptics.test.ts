// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  attachTapHaptic,
  HAPTIC_PATTERNS,
  HAPTIC_TRIGGER_CLASS,
  haptic,
  hapticsEnabled,
  hapticsSupported,
  setHapticsEnabled,
  switchHapticSupported,
  tapOverlayWanted,
} from '../src/ui/v2/haptics';
import { V2ControllerDeps, V2ExperienceController } from '../src/ui/v2/controller';
import { AvafliAPI } from '../src/network/api';
import { LocalStorageProvider } from '../src/storage/local-storage';

/**
 * Haptic feedback (3.4.0). The web has one API, navigator.vibrate, which only
 * Android browsers implement; everywhere else haptic() must be a quiet no-op.
 * The publisher gate is `options.haptics` (default on), carried to the
 * controller as a dep.
 */

const nav = navigator as Navigator & { vibrate?: unknown };

function withVibrate(impl?: (pattern: number | number[]) => boolean): ReturnType<typeof vi.fn> {
  const fn = vi.fn(impl ?? (() => true));
  Object.defineProperty(nav, 'vibrate', { value: fn, configurable: true, writable: true });
  return fn;
}

function withoutVibrate(): void {
  Object.defineProperty(nav, 'vibrate', { value: undefined, configurable: true, writable: true });
}

afterEach(() => {
  withoutVibrate();
  setHapticsEnabled(true);
});

describe('haptic()', () => {
  it('is a no-op (and never throws) when navigator.vibrate does not exist', () => {
    withoutVibrate();
    expect(hapticsSupported()).toBe(false);
    expect(() => haptic('tap')).not.toThrow();
    expect(haptic('celebrate')).toBe(false);
  });

  it('passes the pattern for each kind to navigator.vibrate', () => {
    const vibrate = withVibrate();
    expect(hapticsSupported()).toBe(true);

    expect(haptic('tap')).toBe(true);
    expect(vibrate).toHaveBeenLastCalledWith(10);
    haptic('select');
    expect(vibrate).toHaveBeenLastCalledWith(6);
    haptic('success');
    expect(vibrate).toHaveBeenLastCalledWith([12, 40, 20]);
    haptic('warning');
    expect(vibrate).toHaveBeenLastCalledWith([20, 40, 20]);
    haptic('error');
    expect(vibrate).toHaveBeenLastCalledWith([40, 30, 40]);
    haptic('celebrate');
    expect(vibrate).toHaveBeenLastCalledWith([15, 30, 15, 30, 40]);
    expect(vibrate).toHaveBeenCalledTimes(6);
    expect(vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.celebrate);
  });

  it('does nothing while the publisher gate is off', () => {
    const vibrate = withVibrate();
    setHapticsEnabled(false);
    expect(hapticsEnabled()).toBe(false);

    expect(haptic('tap')).toBe(false);
    expect(haptic('success')).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();

    setHapticsEnabled(true);
    expect(haptic('tap')).toBe(true);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('swallows a browser that refuses or throws', () => {
    const vibrate = withVibrate(() => {
      throw new Error('not allowed');
    });
    expect(haptic('tap')).toBe(false);
    expect(vibrate).toHaveBeenCalled();

    withVibrate(() => false); // Chrome outside a user gesture
    expect(haptic('tap')).toBe(false);
  });
});

describe('options.haptics → controller dep', () => {
  function deps(haptics?: boolean): V2ControllerDeps {
    return {
      api: {} as AvafliAPI,
      storage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
        clear: () => undefined,
      } as unknown as LocalStorageProvider,
      bundleId: 'com.test',
      submitEmailAndAdopt: vi.fn(async () => ({ success: true })),
      hasRegisteredUuid: () => true,
      ...(haptics === undefined ? {} : { haptics }),
    };
  }

  it('defaults to on when the dep is absent', () => {
    setHapticsEnabled(false);
    new V2ExperienceController(deps());
    expect(hapticsEnabled()).toBe(true);
  });

  it('haptics: false closes the gate', () => {
    new V2ExperienceController(deps(false));
    expect(hapticsEnabled()).toBe(false);
    const vibrate = withVibrate();
    haptic('tap');
    expect(vibrate).not.toHaveBeenCalled();
  });
});

describe('iPhone: tap overlay with a hidden native switch (3.4.4)', () => {
  const proto = HTMLInputElement.prototype as unknown as Record<string, unknown>;

  function withSwitch(touchPoints = 5): void {
    Object.defineProperty(proto, 'switch', { value: false, configurable: true, writable: true });
    Object.defineProperty(nav, 'maxTouchPoints', { value: touchPoints, configurable: true });
  }
  function withoutSwitch(): void {
    delete proto['switch'];
    Object.defineProperty(nav, 'maxTouchPoints', { value: 0, configurable: true });
  }

  afterEach(() => {
    withoutSwitch();
    withoutVibrate();
  });

  it('wants no overlay without the switch attribute, with vibrate, on a mouse-only Safari, or with the gate shut', () => {
    withoutVibrate();
    withoutSwitch();
    expect(switchHapticSupported()).toBe(false);
    expect(hapticsSupported()).toBe(false);
    expect(tapOverlayWanted()).toBe(false);

    withSwitch(0); // desktop Safari knows the attribute, has nothing to buzz
    expect(switchHapticSupported()).toBe(true);
    expect(tapOverlayWanted()).toBe(false);

    withSwitch();
    expect(tapOverlayWanted()).toBe(true);
    withVibrate(); // Android: taps come from navigator.vibrate instead
    expect(tapOverlayWanted()).toBe(false);
    withoutVibrate();
    setHapticsEnabled(false);
    expect(tapOverlayWanted()).toBe(false);
  });

  it('lays a label with a hidden switch over the element, once, and makes it a positioning context', () => {
    withoutVibrate();
    withSwitch();
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    expect(attachTapHaptic(btn)).toBe(btn);
    attachTapHaptic(btn);
    const labels = btn.querySelectorAll(`:scope > .${HAPTIC_TRIGGER_CLASS}`);
    expect(labels).toHaveLength(1);
    const label = labels[0] as HTMLLabelElement;
    expect(label.getAttribute('aria-hidden')).toBe('true');
    const input = label.querySelector('input') as HTMLInputElement;
    expect(input.type).toBe('checkbox');
    expect(input.hasAttribute('switch')).toBe(true);
    expect(input.tabIndex).toBe(-1);
    expect(btn.style.position).toBe('relative');
    btn.remove();
  });

  it("a touch on the overlay reaches the element's own click listener exactly once", () => {
    withoutVibrate();
    withSwitch();
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    const onClick = vi.fn();
    attachTapHaptic(btn);
    btn.addEventListener('click', onClick);
    const label = btn.querySelector(`.${HAPTIC_TRIGGER_CLASS}`) as HTMLLabelElement;
    const input = label.querySelector('input') as HTMLInputElement;
    // The person's tap lands on the label …
    label.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // … and the label's activation clicks the switch, which must not bubble.
    input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onClick).toHaveBeenCalledTimes(1);
    btn.remove();
  });

  it('is a no-op where the overlay is not wanted, and haptic() reports false on iPhone', () => {
    withoutVibrate();
    withSwitch();
    setHapticsEnabled(false);
    const btn = document.createElement('button');
    attachTapHaptic(btn);
    expect(btn.querySelector(`.${HAPTIC_TRIGGER_CLASS}`)).toBeNull();
    setHapticsEnabled(true);
    expect(haptic('tap')).toBe(false); // nothing to call from script on iOS
  });
});
