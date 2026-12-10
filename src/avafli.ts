import {
  PrizeClaimBlock,
  AvafliAutoOpen,
  AvafliConfiguration,
  AvafliUser,
  AvafliError,
  AvafliErrorCode,
  PresentationOptions,
  RegisterDeviceRequest,
  RegisterDeviceResponse,
  GetActiveGiveawayResponse,
  SubmitEmailRequest,
  SubmitEmailResponse,
  SubmitUserProfileRequest,
  Giveaway,
  StreakState,
  SDKConfig,
  AVAFLI_CONSTANTS,
} from './types';
import { NetworkClient } from './network/client';
import { AvafliAPI, createAvafliAPI } from './network/api';
// 3.2.1: the drawer UI (src/ui/v2/**) is a lazily imported chunk — only
// TYPES are imported here; the classes arrive through loadExperienceModule().
import type { AvafliV2Experience } from './ui/v2/root';
import type { V2ExperienceController } from './ui/v2/controller';
import { loadExperienceModule } from './experience-loader';
import { adoptionCodeSentAtStorageKey, emailSubmittedStorageKey } from './storage/keys';
import { prewarmImage } from './services/image-warmer';
import { setAssetBaseUrl } from './assets';
import { StreakEngine } from './domain/streak-engine';
import { LocalStorageProvider } from './storage/local-storage';
import { SessionStorageProvider } from './storage/session-storage';
import { logger, LogLevel } from './services/logger';
import { analyticsAdapter } from './services/analytics';
import {
  BufferingAnalyticsAdapter,
  OfflineRetryCoordinator,
  PendingIntentKind,
  RetryOutcome,
  isAlreadyClaimedRejection,
  isRetriableNetworkError,
} from './offline/offline-resilience';

/** Name validation regex (first_name / last_name per spec). */
const NAME_REGEX = /^[a-zA-Z '-]{1,50}$/;

/** US 10-digit phone regex (applied after stripping non-digits). */
const PHONE_REGEX = /^\+?1?\d{10}$/;

/**
 * Validate a JWT's structure and expiry without verifying the signature.
 * Signature verification happens server-side; the SDK only needs to know
 * whether the token is well-formed and still valid so it can proactively
 * refresh rather than wait for a 401.
 */
function isJwtValid(token: string | null): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const payloadPart = parts[1];
  if (!payloadPart) return false;
  try {
    const base64 = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
    const payloadJson =
      typeof atob === 'function'
        ? atob(base64)
        : Buffer.from(base64, 'base64').toString('utf-8');
    const payload = JSON.parse(payloadJson) as { exp?: number };
    if (typeof payload.exp === 'number') {
      // exp is seconds since epoch. 3.1.11: a token within 60 s of expiry
      // counts as expired so a slow request can't cross the line in flight.
      if (Date.now() >= payload.exp * 1000 - 60_000) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Main Avafli Web SDK class
 * Singleton pattern for global access
 */
export class Avafli {
  private static instance: Avafli | null = null;
  private static isConfigured = false;
  /**
   * Cached service-unavailable error captured during a failed configure() when
   * the publisher is suspended/revoked. Held at the static level because a
   * failed configure() tears down the instance — custom-UI publishers still
   * need to query {@link Avafli.isAvailable}/{@link Avafli.unavailableReason}.
   */
  private static serviceUnavailable: AvafliError | null = null;
  /** An auto-open is on screen but not yet settled — no second one may start. */
  private static autoPresentPending = false;
  /** presentExperience() is between its guard and currentExperience being set (3.2.1 lazy UI). */
  private static experienceMounting = false;
  /**
   * 3.1.11: {@link Avafli.holdAutoOpen} is in effect. Static so a publisher
   * can hold BEFORE configure(); while held the auto-open check backs out
   * before anything is burned (no day mark, no impression).
   */
  private static autoOpenHeld = false;
  /**
   * 3.1.11: the configure() currently running, so {@link Avafli.present}
   * can wait for registration instead of racing it.
   */
  private static configureInFlight: Promise<void> | null = null;

  // ─── Offline resilience (launch item 15) ───
  // Persisted same-day retry queue + offline analytics buffering. Static:
  // a transport-failed configure() tears the instance down, yet the queued
  // registration retry must survive to re-run it.
  private static offlineCoordinator: OfflineRetryCoordinator | null = null;
  private static offlineBundleId: string | null = null;
  private static offlineAnalytics: BufferingAnalyticsAdapter | null = null;
  private static offlineListenersAttached = false;
  /**
   * The configuration to replay when a transport-failed configure() left the
   * SDK unconfigured — the registration retry re-runs configure() with it.
   */
  private static pendingConfigForRetry: AvafliConfiguration | null = null;

  private client: NetworkClient;
  private api: AvafliAPI;
  private config: AvafliConfiguration;
  private currentUser: AvafliUser | null = null;
  private currentGiveaway: Giveaway | null = null;
  // Authoritative per-user state from the backend (getActiveGiveaway). The modal
  // is gated on these so a recognized user isn't re-prompted for email and can't
  // re-claim after reopening — the web stores tokens in sessionStorage, so each
  // reopen re-registers, but registerDevice reuses the user by device fingerprint.
  private currentClaimedToday = false;
  private currentEmailConsentStatus = false;
  /**
   * Adoption RE-ENTRY (2.9): the register response reported an adoption that
   * was started (email typed, code mailed) but never completed on this
   * device. While true, the next drawer-open routes to the 6-digit code
   * screen after restaging the adoption. Cleared when the code is verified.
   */
  private currentAdoptionPending = false;
  /**
   * 3.2.0: the latest registerDevice / getActiveGiveaway response carried a
   * prize claim that is still `pending`. While true the auto-open ignores
   * the once-per-day mark, the impression cap and `returningUsersOnly` — a
   * winner who closed the drawer must always be able to get back to their
   * claim (see {@link Avafli.autoPresentIfEligible}).
   */
  private currentClaimPending = false;
  /**
   * 3.2.0: that pending block, in MEMORY only — the drawer paints the winner
   * splash from it as its first frame. Null whenever nothing is pending.
   */
  private currentPrizeClaim: PrizeClaimBlock | null = null;
  /**
   * 3.2.0: the giveaway whose claim the backend refused during this page
   * load ("Not the winner" / "Already submitted" / expired). A block that
   * still reports it as pending is not believed.
   */
  private refusedClaimGiveawayId: string | null = null;
  /**
   * 3.2.0: this page load has already shown the experience for the pending
   * claim. The FIRST check of a page load opens it; later ones (tab
   * foreground/focus) wait out {@link CLAIM_REOPEN_INTERVAL_MS}.
   */
  private claimShownThisLoad = false;
  /**
   * 3.1.11: registration minted a brand-new user for this browser on THIS
   * page load (`isNewUser: true`). The `returningUsersOnly` auto-open mode
   * skips the auto-open for the rest of this session; the next load
   * registers as a known user and auto-opens as normal.
   */
  private registeredAsNewUser = false;
  /**
   * 3.1.11: the one refresh in flight. Concurrent callers (the proactive
   * pre-check, parallel 401s) share it — never two `/refreshToken` calls
   * with the same refresh token.
   */
  private refreshInFlight: Promise<string | null> | null = null;
  private streakEngine: StreakEngine;
  /**
   * Non-sensitive preferences (device fingerprint, cached giveaway, streak
   * state, last claim date). Persisted in localStorage.
   */
  private storage: LocalStorageProvider;
  /**
   * Sensitive auth material (session_token, refresh token, user_uid).
   *
   * SECURITY: These are stored in sessionStorage rather than localStorage to
   * limit persistence and exposure window. The ideal is httpOnly cookies set
   * by the backend (not readable by JS, immune to XSS token theft); production
   * deployments SHOULD prefer that. Within the SDK's control, sessionStorage is
   * the least-persistent option available and is self-documented for secrets.
   */
  private secureStorage: SessionStorageProvider;
  private deviceFingerprint: string | null = null;
  private currentExperience: AvafliV2Experience | null = null;
  /**
   * The live experience's controller, while the drawer is on screen — lets a
   * background offline-claim retry reconcile the open dashboard through the
   * controller's existing load path (no new UI).
   */
  private currentController: V2ExperienceController | null = null;
  private serverSDKConfig: SDKConfig | null = null;
  /**
   * RTD opt-out — from the backend or the persisted local flag. While true the
   * experience is never presented. 3.2.0: it lifts 24 hours after the
   * deletion (see {@link liftOptOutIfDue}).
   */
  private currentOptedOut = false;
  /** 3.2.0: the one post-opt-out re-registration in flight (foreground path). */
  private rejoinInFlight: Promise<void> | null = null;
  /**
   * 3.2.0: the opt-out was lifted but the re-registration that follows it
   * failed — the next foreground trigger tries the registration again.
   */
  private rejoinRegistrationPending = false;
  private autoOpenListenersAttached = false;
  /**
   * Cached "publisher suspended / service unavailable" state. Set when device
   * registration fails because the publisher's API key has been suspended or
   * revoked (billing lapse). Once set, the auto-open engine short-circuits
   * without rendering the modal, and {@link Avafli.isAvailable} reports false.
   */
  private serviceUnavailableError: AvafliError | null = null;

  private constructor(config: AvafliConfiguration) {
    this.config = config;
    // 3.2.1: fonts/imagery come from the asset host; a self-hosting publisher
    // points the SDK at its copy.
    setAssetBaseUrl(config.assetBaseUrl);
    this.storage = new LocalStorageProvider();
    this.secureStorage = new SessionStorageProvider();
    this.streakEngine = new StreakEngine();

    // Initialize network client
    this.client = new NetworkClient({
      baseURL: AVAFLI_CONSTANTS.getApiBaseUrl(config.options?.environment),
      apiKey: config.apiKey,
      tokenProvider: () => this.getValidToken(),
      refreshHandler: () => this.refreshToken(),
      logger: logger,
    });
    this.api = createAvafliAPI(this.client);
  }

  /**
   * Internal accessor for the authed, typed API client bound to the singleton.
   * Used by UI components so they route through the authenticated network
   * client instead of constructing their own unauthenticated one.
   *
   * Public on the class for the drawer's sake, not a stable host-page API —
   * the publisher-facing surface is `configure` / `present` / `holdAutoOpen` /
   * `releaseAutoOpen` / `dismiss` / `isAvailable` / `unavailableReason` /
   * `refreshConfig` / `registerForPushNotifications`. Throws `not_configured`
   * before `configure()` has succeeded.
   *
   * 3.3.1: stripped from the published typings (`stripInternal`).
   * @internal
   */
  public static getAPI(): AvafliAPI {
    Avafli.ensureConfigured();
    return Avafli.instance!.api;
  }

  /**
   * Submit the user's email and, if the backend adopts an existing account under
   * this publisher (cross-device streak unification), switch this session to that
   * canonical user's credentials so the streak follows the person across devices.
   * Tokens are read fresh on each request, so persisting them here is sufficient.
   *
   * Internal (the drawer's capture screen calls it); not a stable host-page API.
   * 3.3.1: stripped from the published typings (`stripInternal`).
   * @internal
   */
  public static async submitEmailAndAdopt(request: SubmitEmailRequest): Promise<SubmitEmailResponse> {
    Avafli.ensureConfigured();
    const response = await Avafli.instance!.api.submitEmail(request);
    Avafli.adoptSessionIfMerged(response);
    // The cached consent flag is otherwise only refreshed by getActiveGiveaway.
    // Set it here too so the auto-open engine's impression-cap check reads the
    // truth it just created rather than depending on the once-per-day mark
    // being evaluated first.
    Avafli.instance!.currentEmailConsentStatus = true;
    return response;
  }

  /**
   * When the backend merged this device onto the person's canonical account
   * (`adopted` + fresh credentials), switch the session to those credentials
   * so every later call runs as the canonical user. Shared by the direct
   * submitEmail path and — 3.1.10 — the 6-digit verifyAdoptionCode path,
   * which used to keep the shell user's token (native SDKs already switch).
   */
  private static adoptSessionIfMerged(response: SubmitEmailResponse | null | undefined): void {
    if (!response || !response.adopted || !response.token || !response.uuid) return;
    const store = Avafli.instance!.secureStorage;
    store.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.TOKEN, response.token);
    if (response.refreshToken) {
      store.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.REFRESH_TOKEN, response.refreshToken);
    }
    store.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.UUID, response.uuid);
    logger.info('Adopted existing account — streak unified across devices');
  }

  /**
   * Expose the resolved consent / age-gate config to UI components.
   * Internal; not a stable host-page API. (The drawer currently receives the
   * config through its `resolveSdkConfig` dependency instead; nothing in the
   * SDK, the demo page or the website calls this.)
   * 3.3.1: stripped from the published typings (`stripInternal`).
   * @internal
   */
  public static getResolvedSDKConfig(): SDKConfig {
    Avafli.ensureConfigured();
    return Avafli.instance!.getCurrentSDKConfig();
  }

  /**
   * Whether the Avafli experience is currently available for this publisher.
   *
   * Returns false when the SDK has not been configured, or when device
   * registration determined the publisher's account/API key is suspended or
   * revoked. Publishers can poll this to know whether the once-a-day
   * auto-open can occur, or to show their own "no longer available" message
   * elsewhere on the page.
   */
  public static get isAvailable(): boolean {
    if (Avafli.serviceUnavailable) return false;
    if (!Avafli.isConfigured || !Avafli.instance) return false;
    return Avafli.instance.serviceUnavailableError === null;
  }

  /**
   * The service-unavailable error, if the publisher has been suspended/revoked,
   * otherwise null. Lets custom-UI publishers read the message/code without
   * triggering an exception. Returns null until the SDK is configured.
   */
  public static get unavailableReason(): AvafliError | null {
    if (Avafli.serviceUnavailable) return Avafli.serviceUnavailable;
    if (!Avafli.isConfigured || !Avafli.instance) return null;
    return Avafli.instance.serviceUnavailableError;
  }

  /**
   * Detect whether an error from the backend indicates the publisher's account
   * has been suspended or revoked. The backend surfaces these as messages
   * containing "suspended" (e.g. "API key suspended or revoked",
   * "Publisher account suspended").
   */
  private static isSuspendedError(error: unknown): boolean {
    if (error instanceof AvafliError && error.code === AvafliErrorCode.ServiceUnavailable) {
      return true;
    }
    const message =
      error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    return /suspend|revok/i.test(message);
  }

  /**
   * Return the stored session token, proactively refreshing it if it is
   * structurally invalid or expired (or within 60 s of it). The network
   * client only reacted to a 401; this validates `exp` up front.
   *
   * 3.1.11: the refresh is AWAITED. It used to be fire-and-forget while the
   * request went out with the dead token anyway — a guaranteed 401, a second
   * refresh from the 401 path, and on a cold open several authed calls doing
   * that in parallel (the Sept 24 Skape cold-open failure). Now the request
   * waits for the single-flight refresh and carries the new token.
   */
  private async getValidToken(): Promise<string | null> {
    const token = this.secureStorage.getItem(AVAFLI_CONSTANTS.STORAGE_KEYS.TOKEN);
    if (token && isJwtValid(token)) {
      return token;
    }
    if (this.secureStorage.getItem(AVAFLI_CONSTANTS.STORAGE_KEYS.REFRESH_TOKEN)) {
      try {
        return await this.refreshToken();
      } catch (err) {
        // Fall through with whatever we had; the 401 path reports the
        // authoritative failure (refreshToken() already dropped the tokens).
        logger.debug('Proactive token refresh failed:', err);
      }
    }
    return token;
  }

  /**
   * Configure the Avafli SDK
   */
  public static configure(config: AvafliConfiguration): Promise<void> {
    // 3.1.11: publish the in-flight run so present() can wait for
    // registration. The promise the publisher gets settles exactly as before.
    const run = Avafli.runConfigure(config);
    Avafli.configureInFlight = run;
    return run.finally(() => {
      if (Avafli.configureInFlight === run) Avafli.configureInFlight = null;
    });
  }

  private static async runConfigure(config: AvafliConfiguration): Promise<void> {
    // 3.3.1: `options.debug` is honoured. Shipped bundles log at `warn`;
    // the publisher's explicit opt-in raises the shared logger to `debug` so
    // the SDK's debug/info lines (registration, auto-open decisions, token
    // refresh, retries) reach the console. Only ever RAISES verbosity — a
    // development build of the SDK already logs at debug, and `debug: false`
    // (or absent) leaves the level exactly where it was.
    if (config.options?.debug) {
      logger.setLevel(LogLevel.Debug);
      logger.debug('Debug logging enabled (options.debug)');
    }

    if (Avafli.isConfigured) {
      // Documented upgrade path: "when your user signs in, call configure
      // again with the real user". A repeat call with a DIFFERENT signed-in
      // user identity re-runs configuration so registration/adoption attaches
      // this device to the real account (the guest→user upgrade). A repeat
      // call with no user / the same identity stays a no-op.
      const newUserId = config.user?.id?.trim();
      const currentUserId = Avafli.instance?.currentUserIdForReconfigure();
      if (!newUserId || newUserId === currentUserId) {
        logger.warn('Avafli already configured, skipping reconfiguration');
        return;
      }
      logger.info('Reconfiguring with a signed-in user (guest→user upgrade)');
      Avafli.isConfigured = false;
    }

    // Clear any service-unavailable state from a prior failed attempt so this
    // configure() starts clean.
    Avafli.serviceUnavailable = null;

    try {
      // Validate configuration
      if (!config.apiKey || !config.bundleId) {
        throw new AvafliError(
          AvafliErrorCode.InvalidConfiguration,
          'API key and bundle ID are required'
        );
      }

      // Guest session: no user supplied. Mint (or re-load) the stable guest id
      // so attribution always carries a real identifier — bundle-scoped, same
      // persistence as the auto-open marks.
      if (!config.user) {
        // The Avafli instance doesn't exist yet (it's constructed from this
        // config), so mint through a standalone provider — same class, same
        // backing store as the instance will use.
        const guestStore = new LocalStorageProvider();
        const guestKey = `${AVAFLI_CONSTANTS.STORAGE_KEYS.GUEST_ID}_${config.bundleId}`;
        let guestId = guestStore.getItem(guestKey);
        if (!guestId) {
          // crypto.randomUUID is missing in insecure contexts (plain-http
          // publisher sites) and Safari < 15.4 — inside our advertised browser
          // floor. Never let the guest path throw over an id.
          const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
          guestId = `avafli_guest_${uuid}`;
          guestStore.setItem(guestKey, guestId);
        }
        config = { ...config, user: { id: guestId, firstName: '', lastName: '' } };
      }

      if (!config.user || !config.user.id) {
        throw new AvafliError(
          AvafliErrorCode.InvalidConfiguration,
          'User with an id is required'
        );
      }

      // Validate name characters/length (first_name / last_name per spec), but
      // ONLY if a name was supplied — firstName/lastName are optional; pass just
      // the identity data you have and the SDK captures the name at prize-claim.
      // Guests likewise have deliberately empty names — nothing to validate.
      if ((config.user.firstName && !NAME_REGEX.test(config.user.firstName)) ||
          (config.user.lastName && !NAME_REGEX.test(config.user.lastName))) {
        throw new AvafliError(
          AvafliErrorCode.InvalidConfiguration,
          'First and last name may only contain letters, spaces, hyphens, or apostrophes (max 50 chars)'
        );
      }

      // Validate phone (optional). Strip non-digits, then check US 10-digit format.
      if (config.user.phone) {
        const normalizedPhone = config.user.phone.replace(/\D/g, '');
        if (!PHONE_REGEX.test(normalizedPhone)) {
          throw new AvafliError(
            AvafliErrorCode.InvalidConfiguration,
            'Please enter a valid 10-digit mobile number'
          );
        }
        config.user.phone = normalizedPhone;
      }

      // Create singleton instance
      Avafli.instance = new Avafli(config);

      // Offline resilience machinery (retry queue + analytics buffer +
      // connectivity/foreground listeners) — built BEFORE the registration
      // attempt so a transport failure below can queue its retry.
      Avafli.ensureOfflineMachinery(config, Avafli.instance.storage);

      // Attach the publisher's analytics adapter BEFORE registration (3.3.1)
      // — routed through the offline buffering wrapper so events emitted
      // while offline are queued (bounded, persisted) and flushed with their
      // original timestamps. Until 3.3.0 this ran after registerDevice(), so
      // `avafli_device_registered` went to the default console adapter on
      // the very configure() that installed the publisher's adapter and was
      // never delivered to it. Every other event keeps its order
      // (device_registered → identify → modal_presented → …).
      if (config.options?.analyticsAdapter) {
        analyticsAdapter.setAdapter(
          Avafli.offlineAnalytics ?? config.options.analyticsAdapter
        );
      }

      // Initialize device fingerprint
      await Avafli.instance.initializeDeviceFingerprint();

      // 3.2.0: a "Delete my data" older than 24 hours no longer blocks this
      // browser — drop the opt-out and the old session (the device id stays)
      // so the registration below starts a brand-new participant.
      const rejoining = Avafli.instance.liftOptOutIfDue();

      // Register device
      await Avafli.instance.registerDevice(rejoining);
      
      Avafli.isConfigured = true;
      logger.info('Avafli SDK configured successfully');

      // Auto-setup user from configuration
      const user = config.user;
      Avafli.instance.currentUser = user;

      // Submit user profile to server
      // 3.1.9: fire-and-forget. Nothing downstream needs the profile write to
      // have landed, and awaiting it held the first-visit auto-open back by a
      // full round-trip.
      // 3.1.10: only when there is a profile to send. A minted guest has no
      // name, and the backend rejects an empty first name — every page load
      // was logging a 400 for nothing.
      if (user.firstName || user.lastName || user.phone) {
        void Avafli.instance.client
          .post<{ success: boolean }>('/submitUserProfile', {
            firstName: user.firstName,
            lastName: user.lastName,
            phone: user.phone,
            smsConsent: false,
            publisherUserId: user.id,
          } as SubmitUserProfileRequest)
          .catch((profileError) => logger.warn('Failed to submit user profile:', profileError));
      }

      // Identify user in analytics
      analyticsAdapter.identify(user.id, {
        firstName: user.firstName,
        lastName: user.lastName,
      });

      logger.debug('User set from configuration:', { userId: user.id });

      // V2 auto-open: the experience opens automatically on the first visit of
      // each calendar day (default on; the server-driven
      // sdkConfig.experience.autoOpenEnabled is the kill switch and, 3.1.11,
      // the publisher's `autoOpen` mode / server `autoOpenMode` can narrow it
      // — see autoPresentIfEligible). Also re-checks when the tab becomes
      // visible again, covering the "tab stayed open overnight" case. Note
      // that registration above ran regardless of mode: tracking is never
      // deferred to presentation time.
      if (typeof document !== 'undefined') {
        Avafli.instance.attachAutoOpenListeners();
        void Avafli.autoPresentIfEligible();
      }

      // Registration is definitively on the backend — drop any queued retry,
      // then fire the launch trigger for a same-day claim intent persisted
      // before a reload.
      Avafli.pendingConfigForRetry = null;
      Avafli.offlineCoordinator?.clear('registration');
      Avafli.offlineCoordinator?.noteLaunch();

    } catch (error) {
      // NETWORK-class (transport) failure: keep the config and queue a
      // same-day registration retry — connectivity regain / foreground /
      // capped backoff will re-run configure(). Backend rejections are NOT
      // queued; they'd only be rejected again. The configure() promise still
      // rejects exactly as before (publisher-facing contract unchanged).
      if (isRetriableNetworkError(error)) {
        Avafli.pendingConfigForRetry = config;
        Avafli.offlineCoordinator?.enqueue('registration');
        logger.info('Registration failed offline — same-day automatic retry queued');
      }
      Avafli.instance = null;
      Avafli.isConfigured = false;

      // Preserve a service-unavailable (publisher suspended) error verbatim and
      // cache it at the static level so isAvailable / unavailableReason still
      // report it after the instance is torn down. Detect both the typed error
      // (thrown from registerDevice) and any raw suspended message.
      if (
        (error instanceof AvafliError && error.code === AvafliErrorCode.ServiceUnavailable) ||
        Avafli.isSuspendedError(error)
      ) {
        const avafliError =
          error instanceof AvafliError && error.code === AvafliErrorCode.ServiceUnavailable
            ? error
            : new AvafliError(
                AvafliErrorCode.ServiceUnavailable,
                'Avafli is no longer available',
                error instanceof Error ? error : undefined
              );
        Avafli.serviceUnavailable = avafliError;
        logger.warn('Avafli configuration failed — publisher account suspended or revoked');
        throw avafliError;
      }

      const avafliError = error instanceof AvafliError
        ? error
        : new AvafliError(
            AvafliErrorCode.InvalidConfiguration,
            'Failed to configure Avafli SDK',
            error instanceof Error ? error : undefined
          );

      logger.error('Avafli configuration failed:', avafliError);
      throw avafliError;
    }
  }

  // ─── Offline resilience machinery ───

  /**
   * Builds (or reuses) the offline retry coordinator + buffering analytics
   * adapter, and attaches the connectivity/foreground listeners once. Reused
   * across re-configures of the same bundleId so the hard per-session
   * attempt caps aren't reset.
   */
  private static ensureOfflineMachinery(
    config: AvafliConfiguration,
    storage: LocalStorageProvider
  ): void {
    if (!Avafli.offlineCoordinator || Avafli.offlineBundleId !== config.bundleId) {
      Avafli.offlineCoordinator?.shutdown();
      const coordinator = new OfflineRetryCoordinator({
        store: storage,
        bundleId: config.bundleId,
      });
      coordinator.retryHandler = (kind) => Avafli.performOfflineRetry(kind);
      Avafli.offlineCoordinator = coordinator;
      Avafli.offlineBundleId = config.bundleId;
      Avafli.offlineAnalytics = null;
    }

    const publisherAdapter = config.options?.analyticsAdapter;
    if (publisherAdapter && Avafli.offlineAnalytics?.inner !== publisherAdapter) {
      Avafli.offlineAnalytics = new BufferingAnalyticsAdapter({
        inner: publisherAdapter,
        store: storage,
        bundleId: config.bundleId,
      });
    }

    if (!Avafli.offlineListenersAttached && typeof window !== 'undefined') {
      Avafli.offlineListenersAttached = true;
      // Connectivity-regain trigger: the browser's own `online` event.
      window.addEventListener('online', () => {
        Avafli.offlineCoordinator?.noteConnectivityRegained();
        Avafli.offlineAnalytics?.flushIfOnline();
      });
      // Foreground triggers (mirrors the auto-open listeners).
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            Avafli.offlineCoordinator?.noteForeground();
            Avafli.offlineAnalytics?.flushIfOnline();
          }
        });
      }
      window.addEventListener('focus', () => {
        Avafli.offlineCoordinator?.noteForeground();
      });
    }

    // Next-load flush of analytics buffered during a previous offline run.
    Avafli.offlineAnalytics?.flushIfOnline();
  }

  /**
   * A claim transport failure in the experience — queues a same-day
   * automatic retry when (and only when) it was a NETWORK-class failure;
   * backend rejections never queue.
   */
  private static enqueueOfflineClaimRetry(error: unknown): void {
    if (!isRetriableNetworkError(error)) return;
    Avafli.offlineCoordinator?.enqueue('claim');
  }

  /** Today's claim is definitively on the backend — drop any queued retry. */
  private static clearOfflineClaimRetry(): void {
    Avafli.offlineCoordinator?.clear('claim');
  }

  /**
   * Executes one queued offline retry.
   *
   * Duplicate-claim safety (verified in the backend claim transaction):
   * `claimDailyEntries` dedups server-side by the canonical user's local-day
   * entry window and `daily_last_claimed === today`, throwing an
   * `already-exists` callable error — so a duplicate retry can never
   * double-grant, and an already-claimed rejection is treated as SUCCESS.
   */
  private static async performOfflineRetry(
    kind: PendingIntentKind
  ): Promise<RetryOutcome> {
    if (kind === 'registration') {
      if (Avafli.isConfigured) return 'success';
      const config = Avafli.pendingConfigForRetry;
      if (!config) return 'permanentFailure';
      try {
        // Re-runs the whole configure() (a transport-failed configure tears
        // the instance down) — success re-arms auto-open and the listeners.
        await Avafli.configure(config);
        return 'success';
      } catch (error) {
        return isRetriableNetworkError(error)
          ? 'retriableFailure'
          : 'permanentFailure';
      }
    }

    // kind === 'claim'
    const instance = Avafli.instance;
    if (!instance || !Avafli.isConfigured) return 'retriableFailure';
    if (!instance.secureStorage.getItem(AVAFLI_CONSTANTS.STORAGE_KEYS.TOKEN)) {
      // Registration has to land first — its own retry restores the session;
      // keep the claim queued for the next trigger.
      return 'retriableFailure';
    }
    try {
      const response = await instance.api.claimDailyEntries();
      // Persist the claimed state the same way the controller does (server
      // truth verbatim — never recompute totals client-side).
      instance.currentClaimedToday = true;
      const existing = instance.getStreakState();
      instance.setStreakState({
        currentDay: response.streakDay,
        lastClaimedDate: new Date(),
        totalEntriesEarned: response.totalEntries,
        weeklyCurrent: response.weeklyCurrent ?? existing?.weeklyCurrent ?? 0,
        monthlyCurrent: response.monthlyCurrent ?? existing?.monthlyCurrent ?? 0,
      } as StreakState);
      // Publisher-facing analytics for the recovered claim (the global
      // adapter already routes through the buffering wrapper).
      analyticsAdapter.track('avafli_daily_entry_claimed', {
        day: response.streakDay,
        entries: response.entries,
        recovered_offline: true,
      });
      logger.info(`Offline claim retry recorded today's entry (+${response.entries})`);
      // An open experience reconciles via its existing load path.
      instance.currentController?.noteOfflineClaimRecovered();
      return 'success';
    } catch (error) {
      if (isAlreadyClaimedRejection(error)) {
        // Server-side daily dedup already holds today's entry — the original
        // attempt (or another device) landed.
        instance.currentClaimedToday = true;
        logger.info('Offline claim retry: already claimed — treating as success');
        return 'success';
      }
      return isRetriableNetworkError(error)
        ? 'retriableFailure'
        : 'permanentFailure';
    }
  }

  /**
   * Open the experience now, from the host page — a button, a screen, the end
   * of your onboarding. Pair it with `autoOpen: 'never'` or
   * `'returningUsersOnly'` on {@link AvafliConfiguration} to decide when the
   * drawer appears (3.1.11).
   *
   * Applies the same guards as the auto-open (configured, not opted out, not
   * suspended, an active giveaway exists, not already on screen) but
   * BYPASSES the once-per-day mark and the unregistered impression cap — an
   * explicit call always opens — and does not count an impression. On close
   * it writes the same once-per-day mark the auto-open writes, so the
   * auto-open does not pop a second time that day. Works while
   * {@link Avafli.holdAutoOpen} is in effect.
   *
   * If `configure()` is still registering, waits for it rather than racing
   * registration. Never throws to the host over eligibility: resolves `true`
   * once the experience was shown (after the visitor closes it) or was
   * already on screen, `false` when it could not be shown (not configured,
   * registration failed, no active giveaway, opted out, suspended).
   */
  public static async present(): Promise<boolean> {
    const inFlight = Avafli.configureInFlight;
    if (inFlight) {
      try {
        await inFlight;
      } catch {
        logger.info('present() skipped: registration failed');
        return false;
      }
    }
    if (!Avafli.isConfigured || !Avafli.instance) {
      logger.info('present() skipped: Avafli is not configured');
      return false;
    }
    const instance = Avafli.instance;
    if (Avafli.unavailableReason) {
      logger.info('present() skipped: Avafli is unavailable for this publisher');
      return false;
    }
    // 3.2.0: an opt-out older than 24 hours lifts here.
    if (instance.rejoinCheckDue) await instance.rejoinIfOptOutLapsed();
    if (instance.isOptedOut()) {
      logger.info('present() skipped: user opted out (RTD)');
      return false;
    }
    if (instance.currentExperience || Avafli.autoPresentPending) {
      logger.debug('present(): experience already on screen');
      return true;
    }
    // A pending prize claim can outlive its giveaway — the winner flow still
    // opens (3.2.0).
    if (!instance.currentGiveaway && !instance.currentClaimPending) {
      logger.info('present() skipped: no active giveaway');
      return false;
    }
    if (typeof document === 'undefined' || !document.body) {
      logger.info('present() skipped: no document body to mount into');
      return false;
    }

    // Same day-mark contract as the auto-open: written when the visitor
    // closes the drawer (presentExperience settles on close), never up front.
    const today = Avafli.dayString(new Date());
    try {
      await Avafli.presentExperience();
    } catch {
      // presentExperience already logged it; nothing was written.
      return false;
    }
    instance.storage.setItem(instance.lastAutoPresentKey, today);
    instance.noteClaimShownIfPending();
    return true;
  }

  /**
   * Defer the once-a-day auto-open until {@link Avafli.releaseAutoOpen} is
   * called (3.1.11). May be called before `configure()`. Nothing is burned
   * while held — no day mark, no impression — and {@link Avafli.present}
   * still works. Typical use: hold during a first-run onboarding, release
   * when it ends.
   */
  public static holdAutoOpen(): void {
    if (Avafli.autoOpenHeld) return;
    Avafli.autoOpenHeld = true;
    logger.debug('Auto-open held');
  }

  /**
   * Clear a {@link Avafli.holdAutoOpen} and immediately re-run the auto-open
   * eligibility check (which applies the effective auto-open mode, the
   * once-per-day mark and the impression cap as usual). Safe before
   * `configure()` and idempotent.
   */
  public static releaseAutoOpen(): void {
    if (!Avafli.autoOpenHeld) return;
    Avafli.autoOpenHeld = false;
    logger.debug('Auto-open released');
    void Avafli.autoPresentIfEligible();
  }

  /**
   * Present the Avafli experience as a modal.
   *
   * Internal: opened by the once-a-day auto-open engine
   * ({@link Avafli.autoPresentIfEligible}) and by the public
   * {@link Avafli.present}, which adds the host-facing guards and settlement.
   */
  private static async presentExperience(options?: PresentationOptions): Promise<void> {
    // If the publisher has been suspended, do NOT render the modal. Checked
    // before ensureConfigured() because a suspended configure() tears down the
    // instance.
    const unavailable = Avafli.unavailableReason;
    if (unavailable) {
      logger.warn('presentExperience() called while Avafli is unavailable — not rendering modal');
      options?.onError?.(unavailable);
      throw unavailable;
    }

    if (!Avafli.ensureConfigured()) return;

    // RTD: an opted-out person never sees the experience again.
    if (Avafli.instance!.isOptedOut()) {
      logger.info('presentExperience() suppressed: user opted out (RTD)');
      return;
    }

    // Don't stack on top of an already-presented experience — or one whose
    // UI chunk is still on its way (3.2.1: the first open awaits the lazy
    // import, so "on screen" starts a tick before currentExperience is set).
    if (Avafli.instance!.currentExperience || Avafli.experienceMounting) {
      logger.debug('presentExperience() skipped: experience already on screen');
      return;
    }

    let experience: AvafliV2Experience | null = null;
    Avafli.experienceMounting = true;
    try {
      // Track presentation (the controller fetches fresh giveaway/claim state
      // itself in a single getActiveGiveaway round-trip after mount).
      analyticsAdapter.track('avafli_modal_presented', {
        giveawayId: Avafli.instance!.currentGiveaway?.id,
      });

      experience = await Avafli.instance!.createExperience(options);
      // present() mounts the drawer synchronously and resolves only when it
      // closes, so the view is reported right after the mount is kicked off.
      const shown = experience.present();
      Avafli.instance!.reportDrawerShown();
      await shown;

    } catch (error) {
      // The mount failed before anything reached the screen — release the
      // "already on screen" guard so a later (re-)check can present again.
      // (Read through a local to sidestep TS's stale narrowing from the
      // pre-try guard above.)
      const current = Avafli.instance
        ? (Avafli.instance.currentExperience as AvafliV2Experience | null)
        : null;
      if (experience && current === experience) {
        Avafli.instance!.currentExperience = null;
      }
      const avafliError = error instanceof AvafliError
        ? error
        : new AvafliError(
            AvafliErrorCode.InvalidState,
            'Failed to present Avafli modal',
            error instanceof Error ? error : undefined
          );

      logger.error('Failed to present modal:', avafliError);
      options?.onError?.(avafliError);
      throw avafliError;
    } finally {
      Avafli.experienceMounting = false;
    }
  }

  /**
   * Dismiss any currently presented modal from the host page.
   *
   * 3.3.1: `avafli_modal_dismissed` is emitted by the experience itself on
   * EVERY dismissal path, with `reason: 'host'` for this call, `'user'` when
   * the visitor closes the drawer (X, GOT IT, backdrop, Escape) and
   * `'deleted'` when it closes after an in-drawer "Delete my data". Exactly
   * once per dismissal — a drawer that is already closing emits nothing.
   */
  public static dismiss(): void {
    if (!Avafli.ensureConfigured()) return;

    if (Avafli.instance!.currentExperience) {
      Avafli.instance!.currentExperience.dismiss('host');
      Avafli.instance!.currentExperience = null;
      Avafli.instance!.currentController = null;
      logger.debug('Modal dismissed by the host page');
    }
  }

  // ─── V2 experience wiring ───

  /**
   * Builds the V2 experience (state-machine controller + shadow-DOM root).
   * The controller re-fetches getActiveGiveaway on mount, auto-claims when
   * eligible, and keeps this instance's caches in sync via the refresh hook.
   */
  private async createExperience(options?: PresentationOptions): Promise<AvafliV2Experience> {
    // 3.2.1: the drawer's code is a separate chunk in the ESM build, fetched
    // on the first open; later opens resolve from the cached module.
    const { AvafliV2Experience, V2ExperienceController } = await loadExperienceModule();
    const controller = new V2ExperienceController({
      api: this.api,
      storage: this.storage,
      bundleId: this.config.bundleId,
      // 3.4.0: `options.haptics` — default on; only Android can act on it.
      haptics: this.config.options?.haptics !== false,
      submitEmailAndAdopt: (request) =>
        Avafli.submitEmailAndAdopt({ ...request, publisherUserId: this.resolvedUser.id }),
      verifyAdoptionCode: async (request) => {
        const response = await this.client.post<SubmitEmailResponse>('/verifyAdoptionCode', request);
        Avafli.adoptSessionIfMerged(response);
        // The code proved the inbox: this device is through the email gate.
        this.currentEmailConsentStatus = true;
        return response;
      },
      confirmEmailVerification: (request) =>
        this.client.post('/confirmEmailVerification', request),
      resendEmailVerification: () =>
        this.client.post('/resendEmailVerification', {}),
      // Adoption re-entry (2.9): restageAdoption re-sends the 6-digit code
      // for an adoption this device started but never finished.
      adoptionPending: this.currentAdoptionPending,
      restageAdoption: () => this.client.post<{ sent?: boolean }>('/restageAdoption', {}),
      onAdoptionResolved: () => {
        this.currentAdoptionPending = false;
      },
      // 2.9: attaches the post-submit share step's story to the already
      // submitted claim ({ story } → { saved }); best-effort by contract.
      attachClaimStory: (request) =>
        this.client.post<{ saved?: boolean }>('/attachClaimStory', request),
      // 3.2.0: the pending-claim flag follows what happens inside the drawer.
      cachedPrizeClaim: this.currentPrizeClaim,
      onPrizeClaimSubmitted: () => this.notePrizeClaim(undefined),
      onPrizeClaimUnavailable: (giveawayId) => {
        this.refusedClaimGiveawayId = giveawayId;
        this.notePrizeClaim(undefined);
      },
      optOut: () => Avafli.optOutFromExperience(),
      hasRegisteredUuid: () =>
        this.secureStorage.getItem(AVAFLI_CONSTANTS.STORAGE_KEYS.UUID) !== null,
      userPrefill: {
        firstName: this.resolvedUser.firstName,
        lastName: this.resolvedUser.lastName,
        ...(this.resolvedUser.phone ? { phone: this.resolvedUser.phone } : {}),
        ...(this.resolvedUser.email ? { email: this.resolvedUser.email } : {}),
      },
      cachedGiveaway: this.currentGiveaway,
      cachedSdkConfig: this.getCurrentSDKConfig(),
      cachedClaimedToday: this.currentClaimedToday,
      onGiveawayRefreshed: (response) => this.onGiveawayResponse(response),
      resolveSdkConfig: () => this.getCurrentSDKConfig(),
      // Offline resilience: transport-failed claims queue a same-day
      // automatic retry; settled claims (success or server-side dedup)
      // clear it.
      onClaimTransportFailure: (error) => Avafli.enqueueOfflineClaimRetry(error),
      onClaimSettled: () => Avafli.clearOfflineClaimRetry(),
    });

    const wrappedOptions: PresentationOptions = {
      ...(options ?? {}),
      onClose: () => {
        this.currentExperience = null;
        this.currentController = null;
        options?.onClose?.();
      },
    };

    const experience = new AvafliV2Experience(controller, wrappedOptions);
    this.currentExperience = experience;
    this.currentController = controller;
    return experience;
  }

  /** Keeps instance caches in sync with each getActiveGiveaway response. */
  private onGiveawayResponse(response: GetActiveGiveawayResponse): void {
    if (response.giveaway === null) {
      this.currentGiveaway = null;
      this.storage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.CACHED_GIVEAWAY);
    } else {
      this.currentGiveaway = response.giveaway;
      this.storage.setItem(
        AVAFLI_CONSTANTS.STORAGE_KEYS.CACHED_GIVEAWAY,
        JSON.stringify(response.giveaway)
      );
    }

    this.currentClaimedToday = response.claimedToday === true;
    this.currentEmailConsentStatus = response.emailConsentStatus === true;
    if (response.optedOut === true) this.markOptedOut(response.optedOutUntil);
    this.notePrizeClaim(response.prizeClaim);
    if (response.sdkConfig) this.serverSDKConfig = response.sdkConfig;

    // Backend is the source of truth for the streak — seed the local state so
    // it follows the person across sessions and devices.
    if (typeof response.streakDay === 'number') {
      const existing = this.getStreakState();
      this.setStreakState({
        currentDay: response.streakDay,
        lastClaimedDate: response.claimedToday ? new Date() : existing?.lastClaimedDate,
        totalEntriesEarned: response.totalEntries ?? existing?.totalEntriesEarned ?? 0,
        weeklyCurrent: response.weeklyCurrent ?? existing?.weeklyCurrent ?? 0,
        monthlyCurrent: response.monthlyCurrent ?? existing?.monthlyCurrent ?? 0,
      } as StreakState);
    }

    this.prewarmPublisherArt();
  }

  /**
   * Pulls the publisher's remote art (prize hero + logo) into the browser's
   * image cache as soon as the SDK learns the giveaway config — at
   * registration AND on every giveaway refresh — so the drawer paints the
   * prize card complete on its first frame instead of the art popping in
   * after everything else. Fire-and-forget; failures just fall back to
   * loading at display time (see prewarmImage).
   */
  private prewarmPublisherArt(): void {
    prewarmImage(this.currentGiveaway?.prizeImageUrl);
    prewarmImage(this.getCurrentSDKConfig().branding?.logoUrl);
  }

  // ─── Auto-present (V2 experience: open once per day) ───

  /**
   * The configured user. configure() always resolves one — a supplied user or
   * the minted guest — before storing config, so this never throws in practice;
   * the throw documents the invariant rather than handling a real path.
   */
  private get resolvedUser(): AvafliUser {
    const u = this.config.user;
    if (!u) throw new AvafliError(AvafliErrorCode.InvalidConfiguration, 'configure() has not run');
    return u;
  }

  /** The active identity, for configure()'s re-entry check (guest→user upgrade). */
  public currentUserIdForReconfigure(): string | undefined {
    return this.config.user?.id;
  }

  private get lastAutoPresentKey(): string {
    return `${AVAFLI_CONSTANTS.STORAGE_KEYS.LAST_AUTO_PRESENT}_${this.config.bundleId}`;
  }

  private get lastClaimAutoPresentKey(): string {
    return `${AVAFLI_CONSTANTS.STORAGE_KEYS.LAST_CLAIM_AUTO_PRESENT}_${this.config.bundleId}`;
  }

  /**
   * 3.2.0: how long a tab foreground/focus waits after the experience was
   * last shown for a pending prize claim before opening it again — a winner
   * can always get back to the claim, without it becoming a nag.
   */
  private static readonly CLAIM_REOPEN_INTERVAL_MS = 30 * 60 * 1000;

  /**
   * Records what the latest response (or the drawer) says about the prize
   * claim: pending only while the block says so AND the backend has not
   * refused that claim during this page load.
   */
  private notePrizeClaim(claim: PrizeClaimBlock | undefined): void {
    const pending =
      claim?.status === 'pending' && claim.giveawayId !== this.refusedClaimGiveawayId;
    this.currentClaimPending = pending;
    this.currentPrizeClaim = pending && claim ? claim : null;
  }

  /**
   * The experience just closed. If a prize claim is still pending, stamp the
   * reopen throttle (its own key — never the once-per-day mark).
   */
  private noteClaimShownIfPending(): void {
    if (!this.currentClaimPending) return;
    this.claimShownThisLoad = true;
    this.storage.setItem(this.lastClaimAutoPresentKey, String(Date.now()));
  }

  private get lastDrawerSeenKey(): string {
    return `${AVAFLI_CONSTANTS.STORAGE_KEYS.LAST_DRAWER_SEEN}_${this.config.bundleId}`;
  }

  /**
   * Whether today's drawer view still has to be reported (nothing stored, or
   * the stored mark is another day). Pure, for tests.
   */
  public static drawerViewReportDue(lastReportedDay: string | null | undefined, today: string): boolean {
    return lastReportedDay !== today;
  }

  /**
   * 3.4.5: the drawer is on screen — tell the server once per local day so the
   * dashboards can separate "opened the page with the SDK" from "actually saw
   * the drawer". Fire and forget: nothing the visitor sees waits on it, and a
   * failure leaves the mark unset so the next open tries again. Skipped before
   * registration (no session for the server to file it under).
   */
  private reportDrawerShown(): void {
    try {
      const today = Avafli.dayString(new Date());
      if (!Avafli.drawerViewReportDue(this.storage.getItem(this.lastDrawerSeenKey), today)) return;
      if (!this.secureStorage.getItem(AVAFLI_CONSTANTS.STORAGE_KEYS.TOKEN)) return;
      void this.api.recordDrawerView()
        .then(() => { this.storage.setItem(this.lastDrawerSeenKey, today); })
        .catch((error) => { logger.debug('Drawer view not reported:', error); });
    } catch (error) {
      logger.debug('Drawer view not reported:', error);
    }
  }

  private get unregisteredImpressionsKey(): string {
    return `${AVAFLI_CONSTANTS.STORAGE_KEYS.UNREGISTERED_IMPRESSIONS}_${this.config.bundleId}`;
  }

  private get optedOutKey(): string {
    return `${AVAFLI_CONSTANTS.STORAGE_KEYS.OPTED_OUT}_${this.config.bundleId}`;
  }

  private get optedOutUntilKey(): string {
    return `${AVAFLI_CONSTANTS.STORAGE_KEYS.OPTED_OUT_UNTIL}_${this.config.bundleId}`;
  }

  /** How long "Delete my data" keeps this browser from joining again. */
  private static readonly OPT_OUT_BLOCK_MS = 24 * 60 * 60 * 1000;

  /**
   * After a lift attempt the server answered "still opted out" with a time
   * that is not in the future by this device's clock (clock skew, sweep lag):
   * wait this long before asking again, so the attempt can never loop.
   */
  private static readonly OPT_OUT_RECHECK_MS = 15 * 60 * 1000;

  private isOptedOut(): boolean {
    return this.currentOptedOut || this.storage.getItem(this.optedOutKey) === 'true';
  }

  /** When the cached opt-out lifts (ms since epoch); null when no time is stored. */
  private optedOutUntilMs(): number | null {
    const stored = this.storage.getItem(this.optedOutUntilKey);
    const parsed = stored ? Date.parse(stored) : NaN;
    return Number.isFinite(parsed) ? parsed : null;
  }

  /**
   * Persist the RTD flag so the suppression holds on future loads, offline
   * too — together with the moment it lifts (3.2.0). `until` is the server's
   * `optedOutUntil` when a response carried one; without it a time already
   * stored is kept, and an opt-out with no time at all gets "now + 24 hours".
   */
  private markOptedOut(until?: string | null): void {
    this.currentOptedOut = true;
    this.storage.setItem(this.optedOutKey, 'true');
    const parsed = until ? Date.parse(until) : NaN;
    if (Number.isFinite(parsed)) {
      this.storage.setItem(this.optedOutUntilKey, new Date(parsed).toISOString());
    } else if (this.optedOutUntilMs() === null) {
      this.storage.setItem(
        this.optedOutUntilKey,
        new Date(Date.now() + Avafli.OPT_OUT_BLOCK_MS).toISOString()
      );
    }
  }

  /**
   * 3.2.0 — rejoin 24 hours after "Delete my data" (Rules §9).
   *
   * While the block is running nothing changes. Once it has lapsed the local
   * opt-out AND every piece of the old session are dropped — the device id is
   * kept — so the registration that follows starts a brand-new participant
   * who sees the normal email-capture flow. A cached opt-out from before
   * 3.2.0 carries no time: it is stamped "first seen + 24 hours" here and
   * lifts then.
   *
   * Returns true when the opt-out was lifted (the caller registers next).
   */
  private liftOptOutIfDue(now: number = Date.now()): boolean {
    if (!this.isOptedOut()) return false;
    const until = this.optedOutUntilMs();
    if (until === null) {
      this.storage.setItem(
        this.optedOutUntilKey,
        new Date(now + Avafli.OPT_OUT_BLOCK_MS).toISOString()
      );
      return false;
    }
    if (now < until) return false;

    logger.info('Opt-out lapsed (24 hours) — clearing the old session to register as new');
    const bundleId = this.config.bundleId;
    this.currentOptedOut = false;
    this.storage.removeItem(this.optedOutKey);
    this.storage.removeItem(this.optedOutUntilKey);

    this.secureStorage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.TOKEN);
    this.secureStorage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.REFRESH_TOKEN);
    this.secureStorage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.UUID);

    this.storage.removeItem(emailSubmittedStorageKey(bundleId));
    this.storage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.CACHED_GIVEAWAY);
    this.storage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.STREAK_STATE);
    this.storage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.LAST_CLAIM_DATE);
    this.storage.removeItem(this.lastAutoPresentKey);
    this.storage.removeItem(this.lastClaimAutoPresentKey);
    this.storage.removeItem(this.lastDrawerSeenKey);
    this.storage.removeItem(this.unregisteredImpressionsKey);
    this.storage.removeItem(adoptionCodeSentAtStorageKey(bundleId));
    // A claim retry queued by the old session belongs to the erased account.
    Avafli.offlineCoordinator?.clear('claim');

    this.currentGiveaway = null;
    this.currentClaimedToday = false;
    this.currentEmailConsentStatus = false;
    this.currentAdoptionPending = false;
    this.currentClaimPending = false;
    this.currentPrizeClaim = null;
    this.refusedClaimGiveawayId = null;
    this.claimShownThisLoad = false;
    this.registeredAsNewUser = false;
    return true;
  }

  /** Whether {@link rejoinIfOptOutLapsed} has anything to look at. */
  private get rejoinCheckDue(): boolean {
    return this.isOptedOut() || this.rejoinRegistrationPending || this.rejoinInFlight !== null;
  }

  /**
   * Foreground half of the 24-hour rejoin: when the block lapsed while the
   * page stayed open, lift it and register again. Single-flight (focus and
   * visibilitychange fire together). Never throws — a registration that
   * failed in transit is retried on the next foreground trigger.
   */
  private rejoinIfOptOutLapsed(): Promise<void> {
    if (this.rejoinInFlight) return this.rejoinInFlight;
    const lifted = this.liftOptOutIfDue();
    if (!lifted && !this.rejoinRegistrationPending) return Promise.resolve();
    const run = this.registerDevice(true)
      .then(() => {
        this.rejoinRegistrationPending = false;
      })
      .catch((error) => {
        // Only a transport failure is worth another try; a definitive
        // rejection would just be rejected again.
        this.rejoinRegistrationPending = isRetriableNetworkError(error);
        logger.warn('Registration after the opt-out lapsed failed:', error);
      })
      .finally(() => {
        this.rejoinInFlight = null;
      });
    this.rejoinInFlight = run;
    return run;
  }

  private static dayString(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  /** Auto-open re-checks on tab visibility/focus (day-rollover while open). */
  private attachAutoOpenListeners(): void {
    if (this.autoOpenListenersAttached || typeof document === 'undefined') return;
    this.autoOpenListenersAttached = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void Avafli.autoPresentIfEligible();
    });
    window.addEventListener('focus', () => void Avafli.autoPresentIfEligible());
  }

  /** Restrictiveness order for the auto-open mode merge (higher wins). */
  private static readonly AUTO_OPEN_RANK: Record<AvafliAutoOpen, number> = {
    always: 0,
    returningUsersOnly: 1,
    never: 2,
  };

  /** Unknown/absent values (older backends, typos) fall back to `always`. */
  private static parseAutoOpen(value: unknown): AvafliAutoOpen {
    return value === 'never' || value === 'returningUsersOnly' ? value : 'always';
  }

  /**
   * 3.1.11: the most restrictive of the publisher's `autoOpen` and the
   * server's `experience.autoOpenMode` (never > returningUsersOnly > always).
   * The server's `autoOpenEnabled === false` kill switch is checked
   * separately and always wins.
   */
  private effectiveAutoOpenMode(): AvafliAutoOpen {
    const client = Avafli.parseAutoOpen(this.config.autoOpen);
    const server = Avafli.parseAutoOpen(this.serverSDKConfig?.experience?.autoOpenMode);
    return Avafli.AUTO_OPEN_RANK[client] >= Avafli.AUTO_OPEN_RANK[server] ? client : server;
  }

  /**
   * Presents the experience automatically, at most once per calendar day, when
   * all conditions allow. Runs after configure() completes and on each tab
   * foreground. All short-circuits are silent by design. Mirrors iOS:
   *  - server kill switch: sdkConfig.experience.autoOpenEnabled
   *  - 3.1.11: the effective auto-open mode (publisher `autoOpen` merged with
   *    server `autoOpenMode`): `never` backs out; `returningUsersOnly` backs
   *    out for the load that minted a brand-new user
   *  - 3.1.11: a publisher hold (holdAutoOpen) defers the whole check
   *  - unregistered (no confirmed email) users are capped at
   *    experience.unregisteredImpressionCap auto-opens (default 3)
   *  - RTD opted-out users never see it (3.2.0: until the 24-hour block
   *    lapses — then the old session is cleared and the device re-registers)
   *
   * 3.2.0 — a PENDING prize claim: a winner who closed the drawer must be
   * able to get back to the claim without waiting for tomorrow. While the
   * latest response reports one, the check BYPASSES the once-per-day mark,
   * the unregistered impression cap (no impression is counted) and the
   * `returningUsersOnly` mode. It still RESPECTS the hold, the opt-out,
   * service-unavailable, the server kill switch and mode `never` (that
   * publisher owns the timing and opens the winner flow with present()).
   * So it is not a nag: it opens on every page load, and on a tab
   * foreground/focus only when 30 minutes have passed since it was last shown.
   */
  private static async autoPresentIfEligible(): Promise<void> {
    if (!Avafli.isConfigured || !Avafli.instance) return;
    if (typeof document === 'undefined') return;
    const instance = Avafli.instance;

    if (Avafli.serviceUnavailable || instance.serviceUnavailableError) return;
    // 3.2.0: an opt-out older than 24 hours lifts here (tab foreground/focus).
    if (instance.rejoinCheckDue) await instance.rejoinIfOptOutLapsed();
    if (instance.isOptedOut()) return;

    const experience = instance.serverSDKConfig?.experience;
    if (experience?.autoOpenEnabled === false) return; // server kill switch
    const claimPending = instance.currentClaimPending;
    const mode = instance.effectiveAutoOpenMode();
    if (mode === 'never') return; // the publisher opens it via present()
    if (mode === 'returningUsersOnly' && instance.registeredAsNewUser && !claimPending) {
      logger.debug('Auto-present skipped: first visit (autoOpen: returningUsersOnly)');
      return;
    }
    if (Avafli.autoOpenHeld) return; // releaseAutoOpen() re-runs this check
    // A pending prize claim can outlive its giveaway.
    if (!instance.currentGiveaway && !claimPending) return;

    // configure() is typically called from a <head> script — before the parser
    // has created <body>. Mounting the shadow-DOM host would throw, so defer
    // the WHOLE check (no eligibility marks are written) until the DOM is
    // ready, then re-run it.
    if (!document.body) {
      document.addEventListener(
        'DOMContentLoaded',
        () => void Avafli.autoPresentIfEligible(),
        { once: true }
      );
      return;
    }

    const today = Avafli.dayString(new Date());

    if (claimPending) {
      // Don't stack on top of an already-presented experience.
      if (instance.currentExperience || Avafli.autoPresentPending) return;
      // The first check of a page load always opens (a check deferred by a
      // hold or a missing <body> is still that first check); after that, a
      // foreground/focus waits out the interval.
      if (instance.claimShownThisLoad) {
        const last = Number(instance.storage.getItem(instance.lastClaimAutoPresentKey));
        const elapsed = Date.now() - last;
        // A stamp from the FUTURE (the device clock moved back) counts as
        // expired — it must never lock a winner out.
        if (Number.isFinite(last) && last > 0 && elapsed >= 0 &&
            elapsed < Avafli.CLAIM_REOPEN_INTERVAL_MS) {
          return;
        }
      }
      logger.info('Auto-presenting Avafli experience (pending prize claim)');
      Avafli.autoPresentPending = true;
      try {
        await Avafli.presentExperience();
        // Same contract as present(): written on close, and no impression.
        instance.storage.setItem(instance.lastAutoPresentKey, today);
        instance.noteClaimShownIfPending();
      } catch {
        // Mount failed: nothing was written, so the next re-check simply retries.
      } finally {
        Avafli.autoPresentPending = false;
      }
      return;
    }

    // Once per calendar day.
    if (instance.storage.getItem(instance.lastAutoPresentKey) === today) return;

    // Don't stack on top of an already-presented experience.
    if (instance.currentExperience || Avafli.autoPresentPending) return;

    // Unregistered users (no confirmed email) see the auto-open at most N
    // times, then the SDK goes quiet until they register or the publisher
    // opens it manually.
    const emailConsent =
      instance.currentEmailConsentStatus ||
      instance.storage.getItem(emailSubmittedStorageKey(instance.config.bundleId)) === 'true';
    let seen = 0;
    if (!emailConsent) {
      const cap = experience?.unregisteredImpressionCap ?? 3;
      seen = parseInt(
        instance.storage.getItem(instance.unregisteredImpressionsKey) ?? '0',
        10
      );
      if (seen >= cap) {
        logger.debug(`Auto-present skipped: unregistered impression cap (${cap}) reached`);
        return;
      }
    }

    // 3.1.8: nothing is burned up front. presentExperience() settles when the
    // visitor closes the drawer or completes a claim, and ONLY THEN is the day
    // mark (and the unregistered impression) written. A visitor who taps a
    // link while the register → giveaway round-trips are still in flight
    // tears the page down before that, so the NEXT page load opens it again
    // instead of "capped at one attempt" (Sept 7 field report). While it is
    // on screen the in-flight flag (and currentExperience) hold off a second
    // open; a failed mount writes nothing, so the re-checks simply retry.
    logger.info('Auto-presenting Avafli experience (first visit of the day)');
    Avafli.autoPresentPending = true;
    try {
      await Avafli.presentExperience();
      instance.storage.setItem(instance.lastAutoPresentKey, today);
      if (!emailConsent) {
        instance.storage.setItem(instance.unregisteredImpressionsKey, String(seen + 1));
      }
      // The drawer's own refresh may have found a pending claim (3.2.0).
      instance.noteClaimShownIfPending();
    } catch {
      // Mount failed: nothing was written, so the next re-check simply retries.
    } finally {
      Avafli.autoPresentPending = false;
    }
  }

  /**
   * Refresh SDK configuration from server
   */
  public static async refreshConfig(): Promise<void> {
    if (!Avafli.ensureConfigured()) return;
    
    try {
      await Avafli.instance!.refreshConfig();
      logger.info('SDK config refreshed successfully');
    } catch (error) {
      const avafliError = error instanceof AvafliError 
        ? error 
        : new AvafliError(
            AvafliErrorCode.NetworkError,
            'Failed to refresh SDK config',
            error instanceof Error ? error : undefined
          );
      
      logger.error('Failed to refresh config:', avafliError);
      throw avafliError;
    }
  }

  // ─── Right-To-Delete ("Delete my data") ───
  //
  // 3.3.1: the public `Avafli.optOut()` is REMOVED (product decision): a host
  // page must not be able to erase a person's Avafli data. Deletion is
  // self-serve from the Privacy Policy screen inside the experience — the
  // legal overlay's delete bridge raises the destructive confirmation, and
  // optOutFromExperience() below performs the erasure. There is nothing for
  // the host page to call; the 24-hour rejoin is unchanged.

  /** The server's `optedOutUntil` when it sent one, else the call's moment + 24 hours. */
  private static optOutLiftTime(serverUntil: string | undefined, requestedAt: number): string {
    const parsed = serverUntil ? Date.parse(serverUntil) : NaN;
    return new Date(
      Number.isFinite(parsed) ? parsed : requestedAt + Avafli.OPT_OUT_BLOCK_MS
    ).toISOString();
  }

  /**
   * The in-experience RTD opt-out (2.9.5: the privacy page's "Delete my
   * data" section inside the legal overlay bridges into the destructive
   * confirmation). 3.3.1: the ONLY erasure path — the public `optOut()` is
   * gone. The erasure is identity-wide (every device of that person), PII is
   * anonymised everywhere including prize-claim records, the account is
   * tombstoned, and the browser is marked opted out until the server's
   * `optedOutUntil` (else the call's moment + 24 hours), after which the
   * person may join again as a brand-new participant.
   *
   * A right-to-delete request MUST reach the backend: a failed call THROWS
   * and marks NOTHING locally — silencing the client on a failed erasure
   * would drop the request forever — so the experience shows an honest error
   * and the user can retry; the deletion is only announced once the backend
   * has actually tombstoned the person. Only a confirmed erasure marks the
   * browser opted out and emits `avafli_opted_out`.
   */
  private static async optOutFromExperience(): Promise<void> {
    if (!Avafli.ensureConfigured()) throw new Error('Avafli is not configured');
    const requestedAt = Date.now();
    const res = await Avafli.instance!.client.post<{ success?: boolean; optedOutUntil?: string }>(
      '/optOut',
      {}
    );
    Avafli.instance!.markOptedOut(Avafli.optOutLiftTime(res?.optedOutUntil, requestedAt));
    analyticsAdapter.track('avafli_opted_out');
    logger.info('User opted out via in-experience privacy choices — experience suppressed for 24 hours');
  }

  /**
   * Right-to-be-Forgotten (GDPR/CCPA)
   *
   * `deleteUserData()` was REMOVED. It called a backend hard-delete that wiped the
   * user's entries, leaving no tombstone — so delete -> re-register -> claim again
   * the same day farmed unlimited entries. It also destroyed the records proving the
   * drawing was fair, and left prize-claim PII orphaned.
   *
   * The in-experience "Delete my data" ({@link optOutFromExperience}) is the
   * correct erasure: identity-wide, PII scrubbed everywhere including prize
   * claims, and tombstoned so it survives a reinstall. The experience stays
   * silenced on the device for 24 hours (3.2.0), after which the person may
   * join again as a brand-new participant. 3.3.1: no host-page entry point.
   */

  /**
   * Register for push notifications
   */
  public static async registerForPushNotifications(): Promise<void> {
    if (!Avafli.ensureConfigured()) return;

    // Gate on the publisher opt-in, exactly like the mobile SDKs: with
    // `enablePushReminders` unset we never prompt for notification permission.
    if (!Avafli.instance!.config.options?.enablePushReminders) {
      logger.debug(
        'Push reminders not enabled (options.enablePushReminders) — skipping registration'
      );
      return;
    }

    // HONEST NO-OP. Functional web push needs a VAPID application-server key
    // AND a registered service worker to mint a PushSubscription the backend
    // can deliver to — neither is shipped or exposed as config in this SDK
    // build. The previous implementation only requested Notification
    // permission and never called `api.registerPushToken`, so it produced a
    // permission prompt but no registered token: the reminder could never
    // actually be sent. Rather than fake it, we do nothing here (beyond
    // respecting the opt-in flag) until VAPID + a service worker are wired up
    // and the resulting subscription is POSTed via api.registerPushToken.
    logger.info(
      'web push not configured (no VAPID key / service worker) — push registration is a no-op'
    );
  }

  // ─── Private Methods ───

  private static ensureConfigured(): boolean {
    if (!Avafli.isConfigured || !Avafli.instance) {
      logger.error('Avafli not configured. Call Avafli.configure() first.');
      throw new AvafliError(
        AvafliErrorCode.NotConfigured,
        'Avafli SDK must be configured before use'
      );
    }
    return true;
  }

  /** `web_` + 24 hex chars from the CSPRNG (Math.random only if crypto is absent). */
  private static randomDeviceId(): string {
    const bytes = new Uint8Array(12);
    const c = typeof crypto !== 'undefined' ? crypto : undefined;
    if (c?.getRandomValues) {
      c.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    let hex = '';
    for (const b of bytes) hex += b.toString(16).padStart(2, '0');
    return `web_${hex}`;
  }

  /** Cookie that mirrors the localStorage device id (see initializeDeviceFingerprint). */
  private static readonly DEVICE_ID_COOKIE = 'avafli_did';

  private static readDeviceIdCookie(): string | null {
    try {
      if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null;
      const match = document.cookie
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${Avafli.DEVICE_ID_COOKIE}=`));
      if (!match) return null;
      const value = decodeURIComponent(match.slice(Avafli.DEVICE_ID_COOKIE.length + 1));
      // Only ids this SDK minted — never trust arbitrary cookie content.
      return /^web_[A-Za-z0-9_]{4,64}$/.test(value) ? value : null;
    } catch {
      return null;
    }
  }

  private static mirrorDeviceIdCookie(deviceId: string): void {
    try {
      if (typeof document === 'undefined' || typeof document.cookie !== 'string') return;
      if (Avafli.readDeviceIdCookie() === deviceId) return;
      const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
      // 400 days = the longest lifetime browsers honour.
      document.cookie = `${Avafli.DEVICE_ID_COOKIE}=${encodeURIComponent(deviceId)}; Max-Age=${400 * 24 * 60 * 60}; Path=/; SameSite=Lax${secure}`;
    } catch {
      // Cookies blocked — localStorage remains the only copy.
    }
  }

  private async initializeDeviceFingerprint(): Promise<void> {
    // Check if we have a cached fingerprint
    const cached = this.storage.getItem(AVAFLI_CONSTANTS.STORAGE_KEYS.DEVICE_FINGERPRINT);
    if (cached) {
      this.deviceFingerprint = cached;
      Avafli.mirrorDeviceIdCookie(cached);
      return;
    }

    // 3.1.10: a second copy of the id rides in a first-party cookie. When
    // localStorage comes back empty but the cookie survived (storage cleared
    // by the browser, a partitioned/ephemeral storage bucket, a quota wipe),
    // the person keeps their account instead of being minted a new one and
    // re-asked for their email (Sept 9 2026, iPhone Safari field report).
    const mirrored = Avafli.readDeviceIdCookie();
    if (mirrored) {
      this.deviceFingerprint = mirrored;
      this.storage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.DEVICE_FINGERPRINT, mirrored);
      logger.info('Device id restored from cookie mirror');
      return;
    }

    try {
      let fingerprint: string;
      
      // Use custom provider if available
      if (this.config.options?.deviceFingerprintProvider) {
        fingerprint = await this.config.options.deviceFingerprintProvider();
      } else {
        // Generate basic fingerprint
        fingerprint = await this.generateBasicFingerprint();
      }
      
      this.deviceFingerprint = fingerprint;
      this.storage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.DEVICE_FINGERPRINT, fingerprint);
      Avafli.mirrorDeviceIdCookie(fingerprint);
      
      logger.debug('Device fingerprint generated');
      
    } catch (error) {
      // Fallback to timestamp-based ID
      const fallback = `web_${Date.now()}_${Math.random().toString(36).substring(2)}`;
      this.deviceFingerprint = fallback;
      this.storage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.DEVICE_FINGERPRINT, fallback);
      Avafli.mirrorDeviceIdCookie(fallback);
      
      logger.warn('Using fallback device fingerprint:', error);
    }
  }

  /**
   * The browser's identity, minted ONCE per site and then reused from storage
   * (see initializeDeviceFingerprint).
   *
   * 3.1.8: a random id, not a hash of browser signals. The hash
   * (user agent + language + screen + colour depth + timezone) was brittle —
   * an iOS update, "Request Desktop Website", or a link opened inside another
   * app's browser changed it and the same phone became a new person — and it
   * was not unique: two people on the same phone model, OS version, language
   * and timezone hashed to the same value and were treated as ONE account by
   * registerDevice's fingerprint + publisher lookup. Browsers that already
   * hold a hashed id keep it (storage is read first), so nobody's identity
   * changes on upgrade; only brand-new browsers get random ids. Cross-device
   * continuity is the email code flow's job, not the fingerprint's.
   *
   * Storage-blocked browsers (in-memory fallback) keep the deterministic hash:
   * a random id there would mint a new person on every page load.
   */
  private async generateBasicFingerprint(): Promise<string> {
    if ((this.storage as { isPersistent?: boolean }).isPersistent !== false) {
      return Avafli.randomDeviceId();
    }
    const components = [
      navigator.userAgent,
      navigator.language,
      screen.width,
      screen.height,
      screen.colorDepth,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    ];
    
    const fingerprint = components.join('|');
    
    // Create a simple hash
    let hash = 0;
    for (let i = 0; i < fingerprint.length; i++) {
      const char = fingerprint.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    
    return `web_${Math.abs(hash).toString(36)}`;
  }

  /**
   * @param rejoining 3.2.0: this registration follows a lifted opt-out
   *   (see {@link liftOptOutIfDue}).
   */
  private async registerDevice(rejoining = false): Promise<void> {
    if (!this.deviceFingerprint) {
      throw new AvafliError(
        AvafliErrorCode.InvalidState,
        'Device fingerprint not initialized'
      );
    }

    try {
      // The publisher's player id rides on registration (3.3.6) — but never the
      // SDK's own minted guest id, which identifies an install, not a person.
      const publisherUserId = this.config.user?.id && !this.config.user.id.startsWith('avafli_guest_')
        ? this.config.user.id
        : undefined;
      const request: RegisterDeviceRequest = {
        apiKey: this.config.apiKey,
        deviceFingerprint: this.deviceFingerprint,
        bundleId: this.config.bundleId,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        platformOS: AVAFLI_CONSTANTS.PLATFORM_OS,
        sdkVersion: AVAFLI_CONSTANTS.SDK_VERSION,
        ...(publisherUserId ? { publisherUserId } : {}),
      };

      // Through AvafliAPI, not the raw client: that is where the browser
      // perimeter (reCAPTCHA) token is attached. Registration used to bypass it,
      // so every web registration reached the backend as "no_token" (3.3.6).
      const response = await this.api.registerDevice(request);

      // The backend returns the user identifier from the handshake. It is currently a
      // Firestore document ID (not a UUID v4), so accept any non-empty identifier rather
      // than enforcing a v4 shape that the server doesn't emit. (If user_uid is migrated
      // to UUID v4 server-side per spec #22, tighten this back up.)
      if (!response.uuid || typeof response.uuid !== 'string') {
        logger.error('registerDevice returned no user identifier:', response.uuid);
        throw new AvafliError(
          AvafliErrorCode.InvalidState,
          'Device registration returned an invalid user identifier'
        );
      }

      // Store authentication tokens + uuid in sessionStorage (sensitive).
      this.secureStorage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.TOKEN, response.token);
      this.secureStorage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.REFRESH_TOKEN, response.refreshToken);
      this.secureStorage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.UUID, response.uuid);

      // Store giveaway data and server SDK config
      if (response.giveaway === null) {
        // Clear cached giveaway data when no active giveaway
        this.currentGiveaway = null;
        this.storage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.CACHED_GIVEAWAY);
      } else {
        // Store and cache the active giveaway
        this.currentGiveaway = response.giveaway;
        this.storage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.CACHED_GIVEAWAY, JSON.stringify(response.giveaway));
      }
      
      if (response.sdkConfig) {
        this.serverSDKConfig = response.sdkConfig;
      }

      // Registration is the EARLIEST moment the SDK knows the prize art /
      // logo URLs — start the download now, long before the drawer opens.
      this.prewarmPublisherArt();

      // Per-user backend truth used by the auto-open engine (impression cap,
      // RTD suppression) before the first getActiveGiveaway round-trip.
      this.currentClaimedToday = response.claimedToday === true;
      // 2.9: an unfinished cross-device adoption routes the next drawer-open
      // to the code screen (optional field — absent on older backends).
      this.currentAdoptionPending = response.adoptionPending === true;
      // 3.2.0: a pending prize claim keeps the auto-open available.
      this.notePrizeClaim(response.prizeClaim);
      if (response.emailConsentStatus === true) {
        this.currentEmailConsentStatus = true;
        this.storage.setItem(emailSubmittedStorageKey(this.config.bundleId), 'true');
      }
      if (response.optedOut === true) {
        let until = response.optedOutUntil;
        if (rejoining) {
          // 3.2.0: the local time had passed but the server still reports the
          // opt-out (clock skew, sweep lag). Adopt the server's time and try
          // again after it — and when that time is not in the future by this
          // device's clock, wait a fixed interval instead. Never a loop.
          const serverUntil = until ? Date.parse(until) : NaN;
          const earliest = Date.now() + Avafli.OPT_OUT_RECHECK_MS;
          if (!Number.isFinite(serverUntil) || serverUntil <= Date.now()) {
            until = new Date(earliest).toISOString();
          }
          logger.info('Server still reports the opt-out — will check again after', until);
        }
        this.markOptedOut(until);
      }

      // 3.1.10: reset local state ONLY when the backend says it just MINTED
      // this user. Until now this keyed off `!isReturningUser`, which means
      // "not known under another publisher" — false for every ordinary
      // single-publisher person — so the email-captured flag was wiped on
      // EVERY page load, the capture screen flashed as the first frame, and
      // when the giveaway reconcile lost a race it stuck there (Sept 9 2026,
      // iPhone Safari on a publisher page). Backends that predate `isNewUser`
      // leave local state alone; `emailConsentStatus: false` from a current
      // backend self-heals a stale flag explicitly.
      if (response.emailConsentStatus === false) {
        this.storage.removeItem(emailSubmittedStorageKey(this.config.bundleId));
        this.currentEmailConsentStatus = false;
      } else if (response.emailConsentStatus === undefined) {
        this.currentEmailConsentStatus =
          this.storage.getItem(emailSubmittedStorageKey(this.config.bundleId)) === 'true';
      }
      // 3.1.11: remembered for the `returningUsersOnly` auto-open mode.
      // Absent on older backends → false → treated as returning.
      this.registeredAsNewUser = response.isNewUser === true;
      if (response.isNewUser === true) {
        // The server just created a FRESH user for this device, so any cached
        // "email submitted" flag is provably stale (the previous account was
        // deleted/reset server-side). Clear it so the capture screen shows
        // instead of an auto-claim that the backend will refuse.
        this.storage.removeItem(emailSubmittedStorageKey(this.config.bundleId));
        this.currentEmailConsentStatus = false;

        const initialState: StreakState = {
          currentDay: response.streakDay,
          totalEntriesEarned: response.totalEntries,
          weeklyCurrent: 0,
          monthlyCurrent: 0,
        };
        this.setStreakState(initialState);
      }

      analyticsAdapter.track('avafli_device_registered', {
        isReturningUser: response.isReturningUser,
        giveawayId: response.giveaway?.id,
      });

      logger.info('Device registered successfully', {
        isReturningUser: response.isReturningUser,
        giveawayId: response.giveaway?.id,
      });
      
    } catch (error) {
      // Publisher billing lapse: the backend rejects registration with a
      // "suspended"/"revoked" message. Cache this as a dedicated
      // service-unavailable state so repeat calls short-circuit and custom UI
      // can query Avafli.isAvailable, then surface it as a typed AvafliError.
      if (Avafli.isSuspendedError(error)) {
        const avafliError = new AvafliError(
          AvafliErrorCode.ServiceUnavailable,
          'Avafli is no longer available',
          error instanceof Error ? error : undefined
        );
        this.serviceUnavailableError = avafliError;
        logger.warn('Avafli unavailable — publisher account suspended or revoked');
        throw avafliError;
      }

      logger.error('Device registration failed:', error);
      throw error;
    }
  }

  /**
   * Single-flight token refresh (3.1.11): the proactive pre-check and the
   * network client's 401 path both land here, and on a cold open several
   * authed calls can hit a dead token at once — they all await the ONE
   * `/refreshToken` round-trip instead of each spending the refresh token.
   */
  private refreshToken(): Promise<string | null> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const run = this.performTokenRefresh().finally(() => {
      this.refreshInFlight = null;
    });
    this.refreshInFlight = run;
    return run;
  }

  private async performTokenRefresh(): Promise<string | null> {
    const refreshToken = this.secureStorage.getItem(AVAFLI_CONSTANTS.STORAGE_KEYS.REFRESH_TOKEN);
    if (!refreshToken) {
      throw new AvafliError(
        AvafliErrorCode.AuthenticationRequired,
        'No refresh token available'
      );
    }

    try {
      const response = await this.client.post<{token: string, refreshToken: string}>('/refreshToken', 
        { refreshToken },
        { requiresAuth: false }
      );

      // Update stored tokens
      this.secureStorage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.TOKEN, response.token);
      this.secureStorage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.REFRESH_TOKEN, response.refreshToken);

      logger.debug('Token refreshed successfully');
      return response.token;

    } catch (error) {
      logger.error('Token refresh failed:', error);
      // Clear invalid tokens
      this.secureStorage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.TOKEN);
      this.secureStorage.removeItem(AVAFLI_CONSTANTS.STORAGE_KEYS.REFRESH_TOKEN);
      throw error;
    }
  }

  private async refreshConfig(): Promise<void> {
    try {
      // Fetch fresh SDK config from getActiveGiveaway endpoint
      // This ensures the latest branding, copy, and settings are loaded
      const response = await this.client.get<GetActiveGiveawayResponse>('/getActiveGiveaway');
      if (response.sdkConfig) {
        this.serverSDKConfig = response.sdkConfig;
      }
      
      logger.debug('SDK config refreshed');
      
    } catch (error) {
      logger.warn('Failed to refresh SDK config:', error);
      // Continue with cached config
    }
  }

  private getStreakState(): StreakState | null {
    const stored = this.storage.getItem(AVAFLI_CONSTANTS.STORAGE_KEYS.STREAK_STATE);
    if (!stored) return null;
    
    try {
      const parsed = JSON.parse(stored);
      // Convert lastClaimedDate string back to Date
      if (parsed.lastClaimedDate) {
        parsed.lastClaimedDate = new Date(parsed.lastClaimedDate);
      }
      return parsed;
    } catch {
      return null;
    }
  }

  private setStreakState(state: StreakState): void {
    this.storage.setItem(AVAFLI_CONSTANTS.STORAGE_KEYS.STREAK_STATE, JSON.stringify(state));
  }

  private getCurrentSDKConfig(): SDKConfig {
    // Merge client config with server-provided overrides (server wins)
    const serverBranding = this.serverSDKConfig?.branding;
    const clientBranding = this.config.branding;

    return {
      // V2 uses ONLY logoUrl + primaryColor from branding — the design is
      // hardcoded otherwise. Other fields survive for API compatibility.
      branding: {
        primaryColor: serverBranding?.primaryColor || clientBranding?.primaryColor,
        secondaryColor: serverBranding?.secondaryColor || clientBranding?.secondaryColor,
        backgroundColor: serverBranding?.backgroundColor || clientBranding?.backgroundColor,
        logoUrl: serverBranding?.logoUrl || clientBranding?.logoUrl,
        fontFamily: serverBranding?.fontFamily || clientBranding?.fontFamily,
      },
      copy: this.serverSDKConfig?.copy || {},
      // 2.9.4: publisher display name for legal copy (server-only).
      appName: this.serverSDKConfig?.appName,
      bonusEntriesEnabled: this.serverSDKConfig?.bonusEntriesEnabled,
      rulesUrl: this.serverSDKConfig?.rulesUrl,
      // 2.9: publisher share link for the winner share step (server-only).
      shareUrl: this.serverSDKConfig?.shareUrl,
      // 2.9.4 fix: this merge is field-by-field, and placesApiKey was never
      // copied — address autocomplete silently stayed off in any integration
      // that reads the merged config (all of them, via resolveSdkConfig).
      placesApiKey: this.serverSDKConfig?.placesApiKey,
      ageGateEnabled: this.serverSDKConfig?.ageGateEnabled ?? this.config.options?.enableAgeGate ?? true,
      ageGateMinAge: this.serverSDKConfig?.ageGateMinAge ?? this.config.options?.ageGateMinAge ?? 18,
      experience: this.serverSDKConfig?.experience,
    };
  }
}