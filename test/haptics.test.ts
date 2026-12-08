// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HAPTIC_PATTERNS,
  haptic,
  hapticsEnabled,
  hapticsSupported,
  resetHapticSwitchForTests,
  setHapticsEnabled,
  SWITCH_FLIPS,
  switchHapticSupported,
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

describe('iOS fallback: hidden <input type="checkbox" switch> (3.4.3)', () => {
  const proto = HTMLInputElement.prototype as unknown as Record<string, unknown>;

  function withSwitch(): void {
    Object.defineProperty(proto, 'switch', { value: false, configurable: true, writable: true });
  }
  function withoutSwitch(): void {
    delete proto['switch'];
  }

  afterEach(() => {
    withoutSwitch();
    withoutVibrate();
    document.getElementById('avafli-haptic-switch')?.remove();
    resetHapticSwitchForTests();
    vi.useRealTimers();
  });

  it('is unsupported when neither vibrate nor the switch attribute exists', () => {
    withoutVibrate();
    withoutSwitch();
    expect(switchHapticSupported()).toBe(false);
    expect(hapticsSupported()).toBe(false);
    expect(haptic('tap')).toBe(false);
    expect(document.getElementById('avafli-haptic-switch')).toBeNull();
  });

  it('flips one hidden switch on the page for a tap', () => {
    withoutVibrate();
    withSwitch();
    expect(switchHapticSupported()).toBe(true);
    expect(hapticsSupported()).toBe(true);

    expect(haptic('tap')).toBe(true);
    const input = document.getElementById('avafli-haptic-switch') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.type).toBe('checkbox');
    expect(input.hasAttribute('switch')).toBe(true);
    expect(input.getAttribute('aria-hidden')).toBe('true');
    expect(input.style.display).not.toBe('none');
    expect(input.checked).toBe(true);

    haptic('select');
    expect(input.checked).toBe(false);
    expect(document.querySelectorAll('#avafli-haptic-switch')).toHaveLength(1);
  });

  it('runs a short series of flips for the patterned kinds', () => {
    vi.useFakeTimers();
    withoutVibrate();
    withSwitch();
    haptic('tap');
    const input = document.getElementById('avafli-haptic-switch') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');

    haptic('error');
    expect(click).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(70);
    expect(click).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(70);
    expect(click).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1000);
    expect(click).toHaveBeenCalledTimes(SWITCH_FLIPS.error.count);
  });

  it('prefers navigator.vibrate when both exist', () => {
    const vibrate = withVibrate();
    withSwitch();
    expect(haptic('tap')).toBe(true);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(document.getElementById('avafli-haptic-switch')).toBeNull();
  });

  it('respects the publisher gate', () => {
    withoutVibrate();
    withSwitch();
    setHapticsEnabled(false);
    expect(haptic('tap')).toBe(false);
    expect(document.getElementById('avafli-haptic-switch')).toBeNull();
  });
});
