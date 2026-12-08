// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { V2ControllerDeps, V2ExperienceController } from '../src/ui/v2/controller';
import { extractSixDigitCode, renderEmailVerify } from '../src/ui/v2/screens';
import { AvafliV2Strings } from '../src/ui/v2/strings';
import { Giveaway } from '../src/types';
import { AvafliAPI } from '../src/network/api';
import { LocalStorageProvider } from '../src/storage/local-storage';

/**
 * The 6-digit code screen (3.4.0): the busy state while a code is checked or
 * a resend is in flight, the "Paste code" shortcut, and the submit guard.
 * Rendered through the soft email-verification variant, which shares
 * renderCodeScreen with the adoption gate.
 */

const GIVEAWAY: Giveaway = {
  id: 'g1',
  title: 'Test Giveaway',
  prizeDescription: 'Cash Prize',
  prizeValue: 1000,
  startDate: '2026-01-01T00:00:00Z',
  endDate: '2027-01-01T00:00:00Z',
  streakLadder: [10, 30, 60, 130, 240, 300],
  doublingEnabled: false,
  maxDailyBaseEntries: 300,
  rulesUrl: 'https://example.com/rules',
  milestones: [],
};

function fakeStorage(): LocalStorageProvider {
  const store = new Map<string, string>();
  store.set('winr_email_submitted_com.test', 'true');
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  } as unknown as LocalStorageProvider;
}

type Deferred = { promise: Promise<unknown>; resolve: () => void; reject: (e: Error) => void };
function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<unknown>((res, rej) => {
    resolve = () => res({ verified: true });
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function onVerifyScreen(): Promise<{
  c: V2ExperienceController;
  confirm: ReturnType<typeof vi.fn>;
  resend: ReturnType<typeof vi.fn>;
}> {
  const confirm = vi.fn(async (_r: { code: string }) => ({ verified: true }));
  const resend = vi.fn(async () => ({ sent: true }));
  const api = {
    getActiveGiveaway: vi.fn(async () => ({
      giveaway: GIVEAWAY,
      claimedToday: true,
      streakDay: 3,
      totalEntries: 100,
      emailConsentStatus: true,
      emailVerified: false,
    })),
    claimDailyEntries: vi.fn(async () => ({ entries: 10, streakDay: 3, totalEntries: 110 })),
  };
  const deps: V2ControllerDeps = {
    api: api as unknown as AvafliAPI,
    storage: fakeStorage(),
    bundleId: 'com.test',
    submitEmailAndAdopt: vi.fn(async () => ({ success: true })),
    hasRegisteredUuid: () => true,
    confirmEmailVerification: confirm,
    resendEmailVerification: resend,
  };
  const c = new V2ExperienceController(deps);
  await c.load();
  c.showEmailVerify();
  expect(c.state.kind).toBe('emailVerify');
  return { c, confirm, resend };
}

const q = <T extends Element>(root: HTMLElement, sel: string): T => {
  const node = root.querySelector<T>(sel);
  if (!node) throw new Error(`missing ${sel}`);
  return node;
};
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const nav = navigator as Navigator & { clipboard?: unknown };
function setClipboard(readText: (() => Promise<string>) | null): void {
  Object.defineProperty(nav, 'clipboard', {
    value: readText ? { readText } : undefined,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => setClipboard(null));
afterEach(() => {
  setClipboard(null);
  vi.useRealTimers();
});

describe('code screen — busy state', () => {
  it('idle: VERIFY, editable field, live resend, no spinner', async () => {
    const { c } = await onVerifyScreen();
    const screen = renderEmailVerify(c, null);
    const cta = q<HTMLButtonElement>(screen, '.wv2-capture-form .wv2-pill');
    expect(cta.textContent).toBe('VERIFY');
    expect(cta.disabled).toBe(false);
    expect(cta.querySelector('.wv2-spinner')).toBeNull();
    const input = q<HTMLInputElement>(screen, '.wv2-code-input');
    expect(input.readOnly).toBe(false);
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('pattern')).toBe('[0-9]*');
    expect(input.getAttribute('enterkeyhint')).toBe('done');
    expect(q<HTMLButtonElement>(screen, '.wv2-code-resend').disabled).toBe(false);
  });

  it('while checking: spinner + CHECKING…, read-only field, resend disabled', async () => {
    const { c } = await onVerifyScreen();
    c.isVerifyingCode = true;
    const screen = renderEmailVerify(c, null);

    const cta = q<HTMLButtonElement>(screen, '.wv2-capture-form .wv2-pill');
    expect(cta.querySelector('.wv2-spinner')).not.toBeNull();
    expect(cta.textContent).toContain('CHECKING…');
    expect(cta.disabled).toBe(true);
    expect(cta.classList.contains('wv2-pill-busy')).toBe(true);
    expect(cta.getAttribute('aria-busy')).toBe('true');

    const input = q<HTMLInputElement>(screen, '.wv2-code-input');
    expect(input.readOnly).toBe(true);
    expect(input.disabled).toBe(false); // stays in the accessibility tree

    expect(q<HTMLButtonElement>(screen, '.wv2-code-resend').disabled).toBe(true);
  });

  it('while a resend is in flight: VERIFY dimmed, resend disabled, field editable', async () => {
    const { c, resend } = await onVerifyScreen();
    const gate = deferred();
    resend.mockReturnValueOnce(gate.promise);

    const pending = c.resendEmailVerificationCode();
    expect(c.isResendingCode).toBe(true);
    const screen = renderEmailVerify(c, null);
    const cta = q<HTMLButtonElement>(screen, '.wv2-capture-form .wv2-pill');
    expect(cta.disabled).toBe(true);
    expect(cta.classList.contains('wv2-pill-dim')).toBe(true);
    expect(cta.textContent).toBe('VERIFY');
    const resendBtn = q<HTMLButtonElement>(screen, '.wv2-code-resend');
    expect(resendBtn.disabled).toBe(true);
    expect(resendBtn.getAttribute('aria-busy')).toBe('true');
    expect(q<HTMLInputElement>(screen, '.wv2-code-input').readOnly).toBe(false);

    // A second tap while busy is ignored.
    resendBtn.dispatchEvent(new Event('click'));
    expect(resend).toHaveBeenCalledTimes(1);

    gate.resolve();
    await pending;
    expect(c.isResendingCode).toBe(false);
    expect(renderEmailVerify(c, null).querySelector<HTMLButtonElement>('.wv2-code-resend')!.disabled).toBe(false);
  });

  it('the sixth digit submits once; the controller re-check is guarded', async () => {
    const { c, confirm } = await onVerifyScreen();
    const gate = deferred();
    confirm.mockReturnValueOnce(gate.promise);
    const screen = renderEmailVerify(c, null);
    const input = q<HTMLInputElement>(screen, '.wv2-code-input');
    const cta = q<HTMLButtonElement>(screen, '.wv2-capture-form .wv2-pill');

    input.value = '12345';
    input.dispatchEvent(new Event('input'));
    expect(confirm).not.toHaveBeenCalled();
    input.value = '123456';
    input.dispatchEvent(new Event('input'));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith({ code: '123456' });
    expect(c.isVerifyingCode).toBe(true);

    // A VERIFY tap and another input event on the same digits do not go out again.
    cta.dispatchEvent(new Event('click'));
    input.dispatchEvent(new Event('input'));
    expect(confirm).toHaveBeenCalledTimes(1);

    gate.resolve();
    await flush();
    expect(c.isVerifyingCode).toBe(false);
    expect(c.state.kind).toBe('dashboard');
  });

  it('a wrong code re-renders with the error and the field focused and selected', async () => {
    vi.useFakeTimers();
    const { c, confirm } = await onVerifyScreen();
    confirm.mockRejectedValueOnce(new Error('mismatch'));
    await c.confirmEmailVerificationCode('000000');
    expect(c.codeError).toBe(AvafliV2Strings.codeIncorrect);

    const screen = renderEmailVerify(c, null);
    document.body.appendChild(screen);
    const input = q<HTMLInputElement>(screen, '.wv2-code-input');
    input.value = '000000';
    const select = vi.spyOn(input, 'select');
    const focus = vi.spyOn(input, 'focus');
    vi.advanceTimersByTime(60);
    expect(focus).toHaveBeenCalled();
    expect(select).toHaveBeenCalled();
    expect(screen.querySelector('.wv2-code-error')!.textContent).toBe(
      AvafliV2Strings.codeIncorrect
    );
    screen.remove();
  });

  it('does not pull focus during the busy frame', async () => {
    vi.useFakeTimers();
    const { c } = await onVerifyScreen();
    c.isVerifyingCode = true;
    const screen = renderEmailVerify(c, null);
    document.body.appendChild(screen);
    const input = q<HTMLInputElement>(screen, '.wv2-code-input');
    const focus = vi.spyOn(input, 'focus');
    vi.advanceTimersByTime(60);
    expect(focus).not.toHaveBeenCalled();
    screen.remove();
  });
});

describe('code screen — Paste code', () => {
  it('is hidden when navigator.clipboard.readText is absent', async () => {
    setClipboard(null);
    const { c } = await onVerifyScreen();
    expect(renderEmailVerify(c, null).querySelector('.wv2-code-paste')).toBeNull();
  });

  it('reads "Your code is 123 456", fills the field and submits', async () => {
    const readText = vi.fn(async () => 'Your code is 123 456');
    setClipboard(readText);
    const { c, confirm } = await onVerifyScreen();
    const screen = renderEmailVerify(c, null);
    const paste = q<HTMLButtonElement>(screen, '.wv2-code-paste');
    expect(paste.textContent).toBe(AvafliV2Strings.codePaste);
    expect(paste.disabled).toBe(false);

    paste.dispatchEvent(new Event('click'));
    await flush();
    expect(readText).toHaveBeenCalledTimes(1);
    expect(q<HTMLInputElement>(screen, '.wv2-code-input').value).toBe('123456');
    expect(confirm).toHaveBeenCalledWith({ code: '123456' });
    expect(screen.querySelector<HTMLElement>('.wv2-code-note')!.style.display).toBe('none');
  });

  it('shows the "no code" note for a moment, without touching codeError', async () => {
    vi.useFakeTimers();
    setClipboard(async () => 'see you at 7pm');
    const { c, confirm } = await onVerifyScreen();
    const screen = renderEmailVerify(c, null);

    q<HTMLButtonElement>(screen, '.wv2-code-paste').dispatchEvent(new Event('click'));
    await vi.advanceTimersByTimeAsync(0);
    const note = q<HTMLElement>(screen, '.wv2-code-note');
    expect(note.textContent).toBe(AvafliV2Strings.codePasteEmpty);
    expect(note.style.display).toBe('');
    expect(note.className).toBe('wv2-code-note');
    expect(c.codeError).toBeNull();
    expect(confirm).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2600);
    expect(note.style.display).toBe('none');
    expect(note.textContent).toBe('');
  });

  it('shows the same note when the clipboard read is refused', async () => {
    setClipboard(async () => {
      throw new DOMException('denied', 'NotAllowedError');
    });
    const { c } = await onVerifyScreen();
    const screen = renderEmailVerify(c, null);
    q<HTMLButtonElement>(screen, '.wv2-code-paste').dispatchEvent(new Event('click'));
    await flush();
    expect(q<HTMLElement>(screen, '.wv2-code-note').textContent).toBe(AvafliV2Strings.codePasteEmpty);
    expect(c.codeError).toBeNull();
  });

  it('is disabled while a code is being checked', async () => {
    setClipboard(async () => '123456');
    const { c } = await onVerifyScreen();
    c.isVerifyingCode = true;
    expect(renderEmailVerify(c, null).querySelector<HTMLButtonElement>('.wv2-code-paste')!.disabled).toBe(true);
  });
});

describe('extractSixDigitCode', () => {
  it('finds the code in the common shapes and rejects the rest', () => {
    expect(extractSixDigitCode('Your code is 123456')).toBe('123456');
    expect(extractSixDigitCode('123 456')).toBe('123456');
    expect(extractSixDigitCode('123-456')).toBe('123456');
    expect(extractSixDigitCode('  654321\n')).toBe('654321');
    expect(extractSixDigitCode('call 555 123 4567')).toBeNull(); // ten digits
    expect(extractSixDigitCode('12345')).toBeNull();
    expect(extractSixDigitCode('')).toBeNull();
  });
});
