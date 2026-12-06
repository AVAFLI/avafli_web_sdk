// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * 3.3.6 — registerDevice carries the publisher's player id and the browser
 * perimeter token:
 *   - `configure({ user: { id } })` → the /registerDevice body has
 *     publisherUserId = id (so a known player on a new device resolves to their
 *     existing account server-side);
 *   - the guest path (no `user`) never sends the SDK's minted guest id as one;
 *   - registration goes through AvafliAPI, so a perimeter token, when
 *     available, is in the body (it used to bypass that path: every web
 *     registration reached the backend as "no_token").
 */
import { getPerimeterToken } from '../src/perimeter';

const BUNDLE = 'com.registerid.test';

function fakeJwt(): string {
  const b64 = (o: object): string => btoa(JSON.stringify(o)).replace(/=+$/, '');
  return `${b64({ alg: 'none' })}.${b64({ exp: 4102444800 })}.sig`;
}

/** Successful mock backend (registerDevice / getActiveGiveaway / profile). */
function okFetch() {
  const giveaway = {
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
  const userPayload = {
    claimedToday: false,
    streakDay: 1,
    totalEntries: 0,
    emailConsentStatus: false,
    optedOut: false,
  };
  return vi.fn(async (url: unknown) => {
    const respond = (result: unknown) =>
      ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ result }),
        text: async () => JSON.stringify({ result }),
      }) as unknown as Response;
    const u = String(url);
    if (u.includes('/registerDevice')) {
      return respond({
        token: fakeJwt(),
        refreshToken: 'rt',
        uuid: 'user-1',
        giveaway,
        isReturningUser: false,
        sdkConfig: { experience: { autoOpenEnabled: true, unregisteredImpressionCap: 3 } },
        ...userPayload,
      });
    }
    if (u.includes('/getActiveGiveaway')) {
      return respond({ giveaway, sdkConfig: null, ...userPayload });
    }
    return respond({ success: true });
  });
}


function registerBody(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  const call = fetchMock.mock.calls.find((c) => String(c[0]).includes('/registerDevice'));
  expect(call, 'registerDevice was called').toBeTruthy();
  const init = call![1] as RequestInit;
  const parsed = JSON.parse(String(init.body)) as { data?: Record<string, unknown> } & Record<string, unknown>;
  return (parsed.data ?? parsed) as Record<string, unknown>;
}

describe('registerDevice carries publisherUserId + perimeter token (3.3.6)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    sessionStorage.clear();
    document.querySelectorAll('[data-winr="v2"]').forEach((n) => n.remove());
    fetchMock = okFetch();
    (globalThis as unknown as Record<string, unknown>).fetch = fetchMock;
    vi.mocked(getPerimeterToken).mockResolvedValue('captcha-token-xyz');
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the publisher's player id on registration", async () => {
    const { Avafli } = await import('../src/index');
    await Avafli.configure({ apiKey: 'k', bundleId: BUNDLE, user: { id: 'g123-user-42' } });
    const body = registerBody(fetchMock);
    expect(body.publisherUserId).toBe('g123-user-42');
    expect(body.perimeterToken).toBe('captcha-token-xyz');
  });

  it('never sends the minted guest id as publisherUserId', async () => {
    const { Avafli } = await import('../src/index');
    await Avafli.configure({ apiKey: 'k', bundleId: BUNDLE });
    const body = registerBody(fetchMock);
    expect(body.publisherUserId).toBeUndefined();
    expect(body.perimeterToken).toBe('captcha-token-xyz');
  });
});
