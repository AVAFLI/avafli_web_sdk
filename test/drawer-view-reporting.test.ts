// @vitest-environment happy-dom
/**
 * 3.4.5: the drawer-on-screen report. Opening the drawer sends recordDrawerView
 * once per local day (the mark is `winr_last_drawer_seen_<bundle>`); a second
 * open the same day sends nothing; the mark clears on rejoin.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const BUNDLE = 'com.drawerview.test';
const SEEN_KEY = `winr_last_drawer_seen_${BUNDLE}`;
const AUTO_KEY = `winr_last_auto_present_${BUNDLE}`;
const VALID_USER = { id: 'u-1', firstName: 'Ada', lastName: 'Lovelace' };

function todayString(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fakeJwt(): string {
  const b64 = (o: object): string => btoa(JSON.stringify(o)).replace(/=+$/, '');
  return `${b64({ alg: 'none' })}.${b64({ exp: 4102444800 })}.sig`;
}
const giveaway = {
  id: 'g1', title: 'Test Giveaway', prizeDescription: 'Cash Prize', prizeValue: 1000,
  startDate: '2026-01-01T00:00:00Z', endDate: '2027-01-01T00:00:00Z',
  streakLadder: [10, 30, 60, 130, 240, 300], doublingEnabled: false, maxDailyBaseEntries: 300,
  rulesUrl: 'https://example.com/rules', milestones: [],
};
const userPayload = { claimedToday: false, streakDay: 1, totalEntries: 0, emailConsentStatus: false, optedOut: false };

let calls: string[];
function install(): void {
  calls = [];
  (globalThis as unknown as Record<string, unknown>).fetch = vi.fn(async (url: unknown) => {
    const respond = (result: unknown) => ({
      ok: true, status: 200, headers: { get: () => 'application/json' },
      json: async () => ({ result }), text: async () => JSON.stringify({ result }),
    }) as unknown as Response;
    const u = String(url);
    calls.push(u);
    if (u.includes('/registerDevice')) {
      return respond({
        token: fakeJwt(), refreshToken: 'rt', uuid: 'user-1', giveaway, isReturningUser: false, isNewUser: false,
        sdkConfig: { experience: { autoOpenEnabled: true, unregisteredImpressionCap: 3 } }, ...userPayload,
      });
    }
    if (u.includes('/getActiveGiveaway')) return respond({ giveaway, sdkConfig: null, ...userPayload });
    if (u.includes('/recordDrawerView')) return respond({ recorded: true, day: todayString() });
    return respond({ success: true });
  });
}
const drawerViewCalls = (): number => calls.filter((u) => u.includes('/recordDrawerView')).length;

async function sdk() {
  const { Avafli } = await import('../src/index');
  return Avafli;
}
const host = (): Element | null => document.querySelector('[data-winr="v2"]');
const closeButton = (): HTMLButtonElement | null =>
  host()?.shadowRoot?.querySelector('button[aria-label="Close"]') as HTMLButtonElement | null;
const closeDrawer = async (): Promise<void> => {
  await vi.waitFor(() => expect(closeButton()).not.toBeNull());
  closeButton()!.click();
};

describe('3.4.5 drawer view reporting', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    sessionStorage.clear();
    document.querySelectorAll('[data-winr="v2"]').forEach((n) => n.remove());
    install();
    // Earlier tests' instances share the window; a same-day mark on their
    // bundle keeps their focus listeners quiet (see presentation-control).
    localStorage.setItem('winr_last_auto_present_com.presentation.test', todayString());
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('the day gate is pure: due with no mark or another day, not twice a day', async () => {
    const Avafli = await sdk();
    expect(Avafli.drawerViewReportDue(null, '2026-12-10')).toBe(true);
    expect(Avafli.drawerViewReportDue('2026-12-09', '2026-12-10')).toBe(true);
    expect(Avafli.drawerViewReportDue('2026-12-10', '2026-12-10')).toBe(false);
  });

  it('opening the drawer reports the view once and stamps today; a second open the same day sends nothing', async () => {
    localStorage.setItem(AUTO_KEY, todayString()); // no auto-open: present() drives the test
    const Avafli = await sdk();
    await Avafli.configure({ apiKey: 'k', bundleId: BUNDLE, user: { ...VALID_USER } });
    expect(drawerViewCalls()).toBe(0);

    const first = Avafli.present();
    await vi.waitFor(() => expect(host()).not.toBeNull());
    await vi.waitFor(() => expect(drawerViewCalls()).toBe(1));
    await vi.waitFor(() => expect(localStorage.getItem(SEEN_KEY)).toBe(todayString()));
    await closeDrawer();
    await expect(first).resolves.toBe(true);

    const second = Avafli.present();
    await vi.waitFor(() => expect(host()).not.toBeNull());
    await closeDrawer();
    await expect(second).resolves.toBe(true);
    expect(drawerViewCalls()).toBe(1);
  });

  it('a stale mark from another day is replaced by a fresh report', async () => {
    localStorage.setItem(AUTO_KEY, todayString());
    localStorage.setItem(SEEN_KEY, '2020-01-01');
    const Avafli = await sdk();
    await Avafli.configure({ apiKey: 'k', bundleId: BUNDLE, user: { ...VALID_USER } });
    const presented = Avafli.present();
    await vi.waitFor(() => expect(drawerViewCalls()).toBe(1));
    await vi.waitFor(() => expect(localStorage.getItem(SEEN_KEY)).toBe(todayString()));
    await closeDrawer();
    await presented;
  });
});
