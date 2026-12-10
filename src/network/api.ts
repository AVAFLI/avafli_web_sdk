import { AVAFLI_CONSTANTS } from '../types';
import {
  RegisterDeviceRequest,
  RegisterDeviceResponse,
  RefreshTokenRequest,
  RefreshTokenResponse,
  GetActiveGiveawayResponse,
  ClaimDailyEntriesResponse,
  SubmitEmailRequest,
  SubmitEmailResponse,
  SubmitUserProfileRequest,
  SubmitUserProfileResponse,
  SubmitPrizeClaimRequest,
  SubmitPrizeClaimResponse,
  SendClaimVerificationCodeRequest,
  SendClaimVerificationCodeResponse,
  ConfirmClaimVerificationCodeRequest,
  ConfirmClaimVerificationCodeResponse,
} from '../types';
import { NetworkClient } from './client';
import { getPerimeterToken } from '../perimeter';

/**
 * Avafli API client with typed endpoints
 */
/** Longest registration waits for a reCAPTCHA token before going without one. */
const PERIMETER_BUDGET_MS = 2000;

export class AvafliAPI {
  constructor(private client: NetworkClient) {}

  /**
   * Register device and get initial auth tokens
   */
  public async registerDevice(data: RegisterDeviceRequest): Promise<RegisterDeviceResponse> {
    // Browser perimeter token. Undefined whenever reCAPTCHA is unavailable — a
    // publisher CSP that blocks Google, an offline first load, a slow network —
    // and registration proceeds regardless. The backend grades its absence; the
    // SDK never withholds the experience over it.
    // Budgeted (3.3.6): the token wait is capped at PERIMETER_BUDGET_MS so a
    // slow or blocked Google script never holds the drawer's first paint for
    // the loader's full 4 s + 4 s. Past the budget we register without a token
    // — the backend grades absence, it does not refuse it.
    const perimeterToken = await Promise.race([
      getPerimeterToken('register'),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), PERIMETER_BUDGET_MS)),
    ]);
    return this.client.post<RegisterDeviceResponse>(
      '/registerDevice',
      perimeterToken ? { ...data, perimeterToken } : data,
      { requiresAuth: false },
    );
  }

  /**
   * Refresh auth token using refresh token
   */
  public async refreshToken(data: RefreshTokenRequest): Promise<RefreshTokenResponse> {
    return this.client.post<RefreshTokenResponse>('/refreshToken', data, {
      requiresAuth: false,
    });
  }

  /**
   * Get active giveaway configuration
   */
  public async getActiveGiveaway(): Promise<GetActiveGiveawayResponse> {
    // 3.4.6: the open call names its build so the backend's per-week "players
    // who opened the SDK" tally can be split by platform + version.
    return this.client.post<GetActiveGiveawayResponse>('/getActiveGiveaway', {
      platformOS: AVAFLI_CONSTANTS.PLATFORM_OS,
      sdkVersion: AVAFLI_CONSTANTS.SDK_VERSION,
    });
  }

  /**
   * Claim daily entries
   */
  public async claimDailyEntries(): Promise<ClaimDailyEntriesResponse> {
    // 3.4.6: the claim record carries the build, like the app SDKs' claims do.
    return this.client.post<ClaimDailyEntriesResponse>('/claimDailyEntries', {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      platformOS: AVAFLI_CONSTANTS.PLATFORM_OS,
      sdkVersion: AVAFLI_CONSTANTS.SDK_VERSION,
    });
  }

  /**
   * Submit user email
   */
  public async submitEmail(data: SubmitEmailRequest): Promise<SubmitEmailResponse> {
    return this.client.post<SubmitEmailResponse>('/submitEmail', data);
  }

  /**
   * Submit user profile data
   */
  public async submitUserProfile(data: SubmitUserProfileRequest): Promise<SubmitUserProfileResponse> {
    return this.client.post<SubmitUserProfileResponse>('/submitUserProfile', data);
  }

  /**
   * Submit the drawn winner's prize-claim form (winner flow). Same POST
   * `{data}`/`{result}` callable envelope as every other endpoint.
   */
  public async submitPrizeClaim(data: SubmitPrizeClaimRequest): Promise<SubmitPrizeClaimResponse> {
    // 3.2.0: every submit declares that this client knows the
    // email-ownership step (see SubmitPrizeClaimRequest).
    return this.client.post<SubmitPrizeClaimResponse>('/submitPrizeClaim', {
      ...data,
      supportsClaimVerification: true,
    });
  }

  /**
   * Sends (or re-uses) the winner's six-digit claim code (3.2.0). Without
   * `resend` it is idempotent — a live code is re-used and `sent` is false —
   * so it is safe to call every time the code screen opens.
   *
   * One automatic retry only (the 401 → token-refresh path needs it): a
   * failed send surfaces inline with its own Retry instead of being re-sent
   * behind the person's back.
   */
  public async sendClaimVerificationCode(
    data: SendClaimVerificationCodeRequest
  ): Promise<SendClaimVerificationCodeResponse> {
    return this.client.post<SendClaimVerificationCodeResponse>(
      '/sendClaimVerificationCode',
      data,
      { retries: 2 }
    );
  }

  /**
   * Checks the six-digit claim code (3.2.0). Failures carry a machine-readable
   * `details.reason` on the thrown AvafliError (`code_mismatch`,
   * `fresh_code_sent`, …).
   */
  public async confirmClaimVerificationCode(
    data: ConfirmClaimVerificationCodeRequest
  ): Promise<ConfirmClaimVerificationCodeResponse> {
    return this.client.post<ConfirmClaimVerificationCodeResponse>(
      '/confirmClaimVerificationCode',
      data,
      { retries: 2 }
    );
  }

  /**
   * The giveaway drawer is on the visitor's screen (3.4.5). The server counts
   * one view per player per publisher day; the SDK sends it at most once per
   * local day.
   */
  public async recordDrawerView(): Promise<{ recorded?: boolean; day?: string }> {
    return this.client.post<{ recorded?: boolean; day?: string }>('/recordDrawerView', {});
  }

  /**
   * Register push notification token
   */
  public async registerPushToken(data: { token: string; platform: 'web' }): Promise<{ success: boolean }> {
    return this.client.post<{ success: boolean }>('/registerPushToken', data);
  }

  /**
   * Delete all user data (GDPR compliance)
   */
  /**
   * Health check endpoint
   */
  public async healthCheck(): Promise<{ status: 'ok'; timestamp: number }> {
    return this.client.get<{ status: 'ok'; timestamp: number }>('/health', {
      requiresAuth: false,
      timeout: 5000,
    });
  }
}

/**
 * Factory function to create Avafli API client
 */
export function createAvafliAPI(client: NetworkClient): AvafliAPI {
  return new AvafliAPI(client);
}