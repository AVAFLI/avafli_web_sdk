/**
 * Core types and interfaces for the Avafli Web SDK
 */

// ─── Configuration Types ───

export interface AvafliOptions {
  /** API environment */
  environment?: 'production';
  /**
   * Verbose SDK logging (3.3.1). The shipped bundles log at `warn` level and
   * above; `debug: true` raises the SDK's logger to `debug` on `configure()`
   * so its debug/info lines (registration, auto-open decisions, token
   * refresh, retries) reach the console, prefixed `[Avafli]`. Leave it off
   * in production — the lines include user and giveaway identifiers.
   * Absent or `false` changes nothing (a development build of the SDK keeps
   * its own default).
   */
  debug?: boolean;
  /**
   * Haptic feedback in the drawer (3.4.0). Default `true`: a short buzz on
   * buttons, text links and the header's icon buttons, a lighter one on
   * checkbox toggles, a two-beat pattern when an email or code is accepted,
   * a heavier one on a wrong code or failed submit, and a longer pattern on
   * the daily-claim celebration. Uses `navigator.vibrate`, which only
   * Android browsers implement — on iOS Safari and on desktop the SDK does
   * nothing, and nothing else changes. Set `false` to turn it off everywhere.
   */
  haptics?: boolean;
  /** Enable streak reminder push notifications */
  enablePushReminders?: boolean;
  /** Age gate minimum age */
  ageGateMinAge?: number;
  /** Enable age verification */
  enableAgeGate?: boolean;
  /** Custom analytics adapter */
  analyticsAdapter?: AnalyticsAdapter;
  /** Custom device fingerprint function */
  deviceFingerprintProvider?: () => Promise<string>;
}

/**
 * When the SDK may open the experience on its own (3.1.11).
 *
 * - `always` — the default, and today's behavior: auto-open once per calendar
 *   day when eligible.
 * - `returningUsersOnly` — skip the auto-open for the page load in which
 *   registration minted a brand-new user for this browser (the very first
 *   visit); every later load auto-opens as normal. Lets a publisher keep the
 *   drawer off a first-run onboarding and call {@link Avafli.present} when
 *   it ends. A backend that does not report `isNewUser` counts as returning.
 * - `never` — the SDK never auto-opens; the publisher calls
 *   {@link Avafli.present} from its own button, screen or onboarding.
 *
 * The dashboard can narrow this remotely (`experience.autoOpenMode`); the
 * most restrictive of the two wins. Registration and analytics run on
 * `configure()` in every mode — the mode only decides who opens the drawer.
 */
export type AvafliAutoOpen = 'always' | 'returningUsersOnly' | 'never';

export interface AvafliConfiguration {
  /** Publisher API key */
  apiKey: string;
  /** Application bundle/package identifier */
  bundleId: string;
  /**
   * When the SDK may open the experience by itself. Default `'always'`
   * (unchanged behavior). See {@link AvafliAutoOpen}.
   */
  autoOpen?: AvafliAutoOpen;
  /**
   * Current user. OMIT for a guest session (logged out / no account system) —
   * the SDK mints a stable per-install guest id (`avafli_guest_…`; guests
   * minted by 2.x installs keep their stored `winr_guest_…` id) and uses it
   * for attribution, so there is always a real identifier without your
   * integration fabricating one. The experience is fully functional for
   * guests; when your user signs in, call configure again with the real user
   * and attribution upgrades in place (the streak is device-anchored and
   * unaffected).
   */
  user?: AvafliUser;
  /** SDK configuration options */
  options?: AvafliOptions;
  /** Custom branding configuration */
  branding?: AvafliBranding;
  /**
   * Where the drawer's fonts and imagery are fetched from (3.2.1). Default
   * `https://sdk.avafli.com/sdk-assets/v2` — content-hashed files served
   * immutable for a year with CORS. Set it to self-host: copy the files
   * (names included) and give the directory's URL or same-origin path, e.g.
   * `'https://cdn.example.com/avafli'` or `'/vendor/avafli'`. A trailing
   * slash is ignored; blank falls back to the default.
   */
  assetBaseUrl?: string;
}

export interface AvafliBranding {
  /** Primary color (hex) */
  primaryColor?: string;
  /** Secondary color (hex) */
  secondaryColor?: string;
  /** Background color (hex) */
  backgroundColor?: string;
  /** Logo URL */
  logoUrl?: string;
  /** Custom font family */
  fontFamily?: string;
}

export interface AvafliUser {
  /** User ID (the only required field) */
  id: string;
  /** First name (optional — the SDK collects it at prize-claim if missing) */
  firstName?: string;
  /** Last name (optional — the SDK collects it at prize-claim if missing) */
  lastName?: string;
  /** Phone number */
  phone?: string;
  /**
   * The user's email from YOUR authenticated session (optional).
   *
   * When supplied, the Avafli capture screen shows it pre-filled and READ-ONLY —
   * the user cannot swap in a different address. Deliberate: Avafli links
   * accounts across devices by email, so a free-typed address lets a user
   * attach themselves to someone else's record. Supplying it never records any
   * consent — the user still ticks the boxes and submits inside the Avafli flow.
   * A malformed value is ignored and the field stays editable.
   */
  email?: string;
}

// ─── Domain Types ───

export interface StreakState {
  /** Current daily streak (1-6) */
  currentDay: number;
  /** Last claim date */
  lastClaimedDate?: Date;
  /** Total entries earned across all time */
  totalEntriesEarned: number;
  /** Weekly streak current count */
  weeklyCurrent: number;
  /** Week start date (YYYY-MM-DD) */
  weeklyStart?: string;
  /** Monthly streak current count */
  monthlyCurrent: number;
  /** Month start date (YYYY-MM-01) */
  monthlyStart?: string;
}

export interface MilestoneConfig {
  /** Day threshold for milestone */
  day: number;
  /** Bonus entries awarded */
  bonusEntries: number;
  /** Badge identifier */
  badge?: string;
}

export interface MilestoneAward {
  /** Day achieved */
  day: number;
  /** Bonus entries awarded */
  bonusEntries: number;
  /** Badge earned */
  badge?: string;
}

export interface Giveaway {
  /** Giveaway ID */
  id: string;
  /** Giveaway title */
  title: string;
  /** Prize description */
  prizeDescription: string;
  /** Prize value in dollars */
  prizeValue: number;
  /** Start date (ISO string) */
  startDate: string;
  /** End date (ISO string) */
  endDate: string;
  /** Base entries for streak days [day1, day2, ..., day6] */
  streakLadder: number[];
  /** Whether doubling is enabled */
  doublingEnabled: boolean;
  /** Maximum daily base entries */
  maxDailyBaseEntries: number;
  /** Rules URL */
  rulesUrl: string;
  /** Milestone configurations */
  milestones: MilestoneConfig[];
  /** Ad provider configuration */
  adConfig?: AdConfig;
  /**
   * Publisher-configurable prize art for the V2 prize card. Absent → the SDK
   * renders the bundled default cash hero with "WIN $X" overlay.
   */
  prizeImageUrl?: string;
  /**
   * 3.3.8: the prize art already carries the prize text, so the prize card
   * drops the headline band under it. Server sends it only alongside
   * prizeImageUrl and only for publisher-scoped giveaways; the SDK still
   * keeps the band whenever a sponsor line has to be shown.
   */
  hidePrizeHeadline?: boolean;
  /**
   * "daily" (default) = consecutive-day streak that resets on a miss.
   * "visit" = visit-count streak for low-frequency sites; never resets
   * ("VISIT N" + "Come back again" copy).
   */
  streakMode?: 'daily' | 'visit';
  /**
   * Most recent drawn winner for this giveaway chain — drives the
   * "WE HAVE A WINNER!" banner + winners dialog. Absent → no banner. The
   * banner also requires `sdkConfig.experience.winnerBannerEnabled === true`
   * (default hidden).
   */
  latestWinner?: GiveawayWinner;
  /**
   * 3.3.0: `"network"` when this is a shared giveaway — one shared prize
   * pool across many publisher apps, with Avafli LLC as Sponsor of Record.
   * Absent (or `"publisher"`) for a normal exclusive giveaway.
   */
  scope?: 'publisher' | 'network';
  /**
   * 3.3.0: short sponsor-of-record line (e.g. "Sponsored by Avafli LLC"),
   * present only for shared giveaways. Legally it MUST be shown wherever the
   * prize is presented, so the SDK renders it as a muted line directly under
   * the prize headline on the capture strip, the dashboard prize card and the
   * winner splash. Absent → nothing is rendered and no layout changes.
   */
  sponsorDisclosure?: string;
}

export interface GiveawayWinner {
  /** Display name, e.g. "Catherine C." */
  name: string;
  /** e.g. "Brooklyn, New York" */
  location?: string;
  avatarUrl?: string;
  /** "yyyy-MM-dd" */
  awardedAt?: string;
}

export interface AdConfig {
  /** Ad provider type */
  provider: 'applovin' | 'admob' | 'unity' | 'ironsource' | 'none';
  /** App key for the ad provider */
  appKey?: string;
  /** Ad unit ID */
  adUnitId?: string;
  /** Placement name */
  placementName?: string;
}

export interface DailyEntryGrant {
  /** Base entries granted */
  entries: number;
  /** Current streak day */
  streakDay: number;
  /** Total entries earned */
  totalEntries: number;
  /** Weekly bonus entries if awarded */
  weeklyBonusEntries?: number;
  /** Monthly bonus entries if awarded */
  monthlyBonusEntries?: number;
  /** Milestone if achieved */
  milestone?: MilestoneAward;
}

// ─── Network Types ───

export interface RegisterDeviceRequest {
  apiKey: string;
  deviceFingerprint: string;
  bundleId: string;
  timezone?: string;
  platformOS?: string;
  sdkVersion?: string;
  /**
   * The publisher's own id for this player (configure({ user: { id } })).
   * 3.3.6: sent on registration so a known player on a NEW device (cleared
   * storage, Safari's 7-day script-storage cap, another browser) resolves to
   * their existing account instead of a Day-1 stranger. Never a minted guest id.
   */
  publisherUserId?: string;
  /** reCAPTCHA Enterprise token (api.ts attaches it; absent when unavailable). */
  perimeterToken?: string;
}

export interface RegisterDeviceResponse {
  /** Firebase ID token */
  token: string;
  /** Refresh token */
  refreshToken: string;
  /** User UUID */
  uuid: string;
  /** Active giveaway */
  giveaway: Giveaway | null;
  /**
   * Whether this person is known under ANOTHER publisher. NOT "existed
   * before" — a perfectly real single-publisher user reports false here.
   */
  isReturningUser?: boolean;
  /**
   * 3.1.10: true ONLY when this call minted a brand-new user for the device
   * id. The one signal that may reset local state (email flag, streak cache).
   */
  isNewUser?: boolean;
  /**
   * Soft email-verification signal. `false` means this person typed a
   * brand-new email that hasn't been confirmed yet — drives the persistent
   * "Verify your email" chip. ABSENT/undefined for verified users,
   * partner-passed emails, adoption-verified users, and users with no email:
   * treat ONLY an explicit `false` as unverified. Never gates daily play —
   * verification only affects prize-draw eligibility (enforced server-side).
   */
  emailVerified?: boolean;
  /** Whether user claimed today */
  claimedToday: boolean;
  /** Current streak day */
  streakDay: number;
  /** Total entries */
  totalEntries: number;
  /** Whether this user has confirmed an email + consent */
  emailConsentStatus?: boolean;
  /** True when this person has opted out (RTD) — never show the experience. */
  optedOut?: boolean;
  /**
   * 3.2.0: ISO moment the opt-out block lifts (24 hours after "Delete my
   * data"). Present only while `optedOut === true`; absent on older backends.
   */
  optedOutUntil?: string;
  /** SDK configuration */
  sdkConfig?: SDKConfig | null;
  /**
   * Present only when this person is the drawn winner of one of this
   * publisher's giveaways (winner prize-claim flow).
   */
  prizeClaim?: PrizeClaimBlock;
  /**
   * True when this device started a cross-device adoption (typed an email
   * that matched an existing account) but never completed the 6-digit code —
   * the next drawer-open routes to the code screen after calling
   * `restageAdoption` (which re-sends a fresh code). OPTIONAL: absent on
   * production backends that don't emit it yet.
   */
  adoptionPending?: boolean;
}

export interface SDKCopy {
  // Nested per-screen
  emailCapture?: {
    prizeHeadline?: string;
    title?: string;
    subtitle?: string;
    emailLabel?: string;
    emailPlaceholder?: string;
    ageGateText?: string;
    submitButton?: string;
    rulesPrefix?: string;
    rulesLinkText?: string;
    /**
     * Label for the MARKETING-consent checkbox. The backend supplies a
     * publisher-named string ("I agree to receive marketing emails from
     * {PublisherName}"); the SDK renders it verbatim. Key name kept for wire
     * compatibility.
     */
    emailConsentText?: string;
  };
  streakDashboard?: {
    prizeHeadline?: string;
    streakMessage?: string;
    upcomingLabel?: string;
    claimButton?: string;
    dayRewardLabel?: string;
    claimDescription?: string;
    entriesLabel?: string;
    bonusProgressLabel?: string;
    weekLabel?: string;
    monthLabel?: string;
    bonusEarnedText?: string;
  };
  alreadyClaimed?: {
    title?: string;
    subtitle?: string;
    doneButton?: string;
  };
  bonusEntries?: {
    title?: string;
    subtitle?: string;
    watchButton?: string;
    skipText?: string;
  };
  milestone?: {
    title?: string;
    subtitle?: string;
    continueButton?: string;
  };
  completed?: {
    title?: string;
    subtitle?: string;
    closeButton?: string;
  };
  error?: {
    title?: string;
    subtitle?: string;
    closeButton?: string;
  };
  noActiveGiveaway?: {
    title?: string;
    subtitle?: string;
    closeButton?: string;
  };
  howItWorks?: {
    title?: string;
    subtitle?: string;
    step1Title?: string;
    step1Desc?: string;
    step2Title?: string;
    step2Desc?: string;
    step3Title?: string;
    step3Desc?: string;
    step4Title?: string;
    step4Desc?: string;
    tipText?: string;
    gotItButton?: string;
  };
  loading?: {
    text?: string;
  };
  // Flat backward compat
  welcomeTitle?: string;
  welcomeSubtitle?: string;
  dailyClaimButton?: string;
  streakMessage?: string;
  emailConsentText?: string;
  ageGateText?: string;
  rulesLinkText?: string;
}

/** Server-driven experience behavior flags (V2 auto-open flow). */
export interface ExperienceConfig {
  /** Auto-present the experience on the first visit of the day (default true). */
  autoOpenEnabled?: boolean;
  /**
   * 3.1.11: server-side auto-open mode (default `always`). Combined with the
   * publisher's client-side {@link AvafliConfiguration.autoOpen} — the most
   * restrictive wins (never > returningUsersOnly > always). Unknown values
   * are treated as `always`; `autoOpenEnabled === false` stays the hard kill
   * switch regardless of mode.
   */
  autoOpenMode?: AvafliAutoOpen;
  /**
   * How many times an unregistered (no-email) user sees the auto-presented
   * experience before it goes quiet (default 3 — MVP decision).
   */
  unregisteredImpressionCap?: number;
  /** Dismissal requires an explicit click; never auto-fade (default true). */
  requireDismissClick?: boolean;
  /**
   * Shows the "WE HAVE A WINNER!" banner on the dashboard; default OFF
   * (Aug 31 GTM decision — keeps the GOT IT button above the fold on
   * mobile). Admin flips it on per publisher when there's a winner worth
   * showcasing.
   */
  winnerBannerEnabled?: boolean;
}

export interface SDKConfig {
  /** Branding overrides (V2 uses ONLY logoUrl + primaryColor) */
  branding?: AvafliBranding;
  /**
   * Server-fed publisher/app display name (2.9.4). Used in user-facing legal
   * copy — the claim review screen's likeness consent names the actual app
   * ("I authorize Rumble and its promotional partners…"). OPTIONAL: absent
   * on backends that don't emit it yet — the UI falls back to the host
   * page's `document.title`, then to generic wording.
   */
  appName?: string;
  /**
   * Copy/text overrides. NOTE: the V2 experience hardcodes its copy to the
   * design; this survives on the payload for backward compatibility only.
   */
  copy?: SDKCopy;
  /** Rules URL override */
  rulesUrl?: string;
  /**
   * Publisher share link used by the winner share step's social actions
   * (X/Facebook intents, Web Share API). OPTIONAL: absent on production
   * backends that don't emit it yet — share actions degrade to text-only.
   */
  shareUrl?: string;
  /** Age gate enabled */
  ageGateEnabled?: boolean;
  /** Minimum age for age gate */
  ageGateMinAge?: number;
  /** Feature flag: bonus entries (parked for Phase 1 — unused by V2) */
  bonusEntriesEnabled?: boolean;
  /** Experience behavior (V2 auto-open flow). Absent → SDK defaults apply. */
  experience?: ExperienceConfig;
  /**
   * Google Places API (New) key enabling address autocomplete on the claim
   * form's street field. OPTIONAL — absent means the address step renders
   * exactly as plain fields (no Places calls are ever made).
   */
  placesApiKey?: string;
}

export interface RefreshTokenRequest {
  refreshToken: string;
}

export interface RefreshTokenResponse {
  /** New ID token */
  token: string;
  /** New refresh token */
  refreshToken: string;
}

export interface GetActiveGiveawayResponse {
  /** Active giveaway */
  giveaway: Giveaway | null;
  /** Whether user claimed today */
  claimedToday: boolean;
  /** Current streak day */
  streakDay: number;
  /** Total entries earned to date (backend is source of truth) */
  totalEntries?: number;
  /** Weekly / monthly bonus progress */
  weeklyCurrent?: number;
  monthlyCurrent?: number;
  /** Whether this user has confirmed an email + consent. Drives the email-capture
   * gate so a recognized user isn't asked to re-enter their email on reopen. */
  emailConsentStatus?: boolean;
  /**
   * Soft email-verification signal (see {@link RegisterDeviceResponse.emailVerified}).
   * ONLY an explicit `false` means "unverified" and shows the verify chip;
   * absent for verified/partner/adoption/no-email users. Never blocks play.
   */
  emailVerified?: boolean;
  /** Lifetime claim count */
  lifetimeCount?: number;
  /** True when this person has opted out (RTD) — never show the experience. */
  optedOut?: boolean;
  /**
   * 3.2.0: ISO moment the opt-out block lifts (24 hours after "Delete my
   * data"). Present only while `optedOut === true`; absent on older backends.
   */
  optedOutUntil?: string;
  /** SDK configuration */
  sdkConfig?: SDKConfig | null;
  /**
   * Present only when this person is the drawn winner of one of this
   * publisher's giveaways and the winner record is still claimable.
   * `status === "pending"` drives the winner splash → claim form flow;
   * `"submitted"` means the form was already sent (normal dashboard shows).
   */
  prizeClaim?: PrizeClaimBlock;
}

// ─── Prize Claim (winner flow) ───

/**
 * 3.2.0: the email-ownership step of a pending claim — a six-digit code sent
 * to the address on file, entered before the claim form opens. The SERVER
 * holds all of this state; the SDK persists none of it.
 */
export interface ClaimVerificationBlock {
  /** `false` → go straight to the claim form. */
  required: boolean;
  /** ISO. Present = a live code exists. */
  codeSentAt?: string;
  /** ISO. `codeSentAt` + 10 minutes. */
  codeExpiresAt?: string;
  /** ISO. `codeSentAt` + 60 seconds. */
  resendAvailableAt?: string;
}

/** Payload for `sendClaimVerificationCode`. */
export interface SendClaimVerificationCodeRequest {
  giveawayId: string;
  /** Absent/false: send only when there is no live code. True: always send. */
  resend?: boolean;
}

export interface SendClaimVerificationCodeResponse {
  /** False when a live code was re-used (nothing new was mailed). */
  sent: boolean;
  verification?: ClaimVerificationBlock;
}

/** Payload for `confirmClaimVerificationCode`. */
export interface ConfirmClaimVerificationCodeRequest {
  giveawayId: string;
  code: string;
}

export interface ConfirmClaimVerificationCodeResponse {
  verified: boolean;
  verification?: ClaimVerificationBlock;
}

/** FIXED API contract, mirroring `PrizeClaimBlock` in the backend's types.ts. */
export interface PrizeClaimBlock {
  status: 'pending' | 'submitted';
  giveawayId: string;
  prizeDescription: string;
  prizeValue: number;
  /**
   * Display-only masked winning email ("d********r@avafli.example.com") for
   * the claim form's locked field. Absent from older backends.
   */
  maskedEmail?: string;
  /** Present when submitted. */
  claimNumber?: string;
  /** ISO date, when submitted. */
  submittedAt?: string;
  /**
   * 3.2.0: email-ownership step, while `status === "pending"`. ABSENT on
   * older backends (or with the platform flag off) — the claim button then
   * opens the form directly, exactly as before.
   */
  verification?: ClaimVerificationBlock;
  /**
   * 3.3.0: `"network"` when the prize was won in a shared giveaway (shared
   * prize pool, Avafli LLC as Sponsor of Record). ABSENT for exclusive
   * giveaways. Carried on the claim itself because the draw clears the
   * publisher's network pointer — by the time the winner opens the page
   * there is usually no served giveaway to borrow it from.
   */
  scope?: 'network';
  /**
   * 3.3.0: the sponsor-of-record line ("Sponsored by Avafli LLC") that must
   * appear wherever this prize is presented — the winner splash sources it
   * from here first, falling back to the served giveaway only when the block
   * has none. ABSENT for exclusive giveaways.
   */
  sponsorDisclosure?: string;
}

/** Payload for `submitPrizeClaim` (exact backend field names). */
export interface SubmitPrizeClaimRequest {
  giveawayId: string;
  firstName: string;
  lastName: string;
  phone?: string;
  street: string;
  apt?: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  photoBase64?: string;
  /**
   * Winner story. LEGACY on this payload: 2.9+ clients no longer send it
   * here — the story is typed on the post-submit share step and attached via
   * the `attachClaimStory` callable instead. Kept typed for older callers.
   */
  story?: string;
  /**
   * The review screen's OPTIONAL likeness/promotion checkbox, exactly as the
   * user left it. Always sent by 2.9+ clients; typed optional so payloads
   * built elsewhere stay valid while the backend adds storage in parallel.
   */
  promoConsentGranted?: boolean;
  /**
   * 3.2.0: tells the backend this client knows the email-ownership step, so
   * an unverified submit is answered with `claim_verification_required`
   * instead of being accepted as a legacy-client claim. Added by the API
   * layer on every submit.
   */
  supportsClaimVerification?: boolean;
}

export interface SubmitPrizeClaimResponse {
  claimNumber: string;
  /** ISO date */
  submittedAt: string;
}

export interface ClaimDailyEntriesResponse {
  /** Entries granted */
  entries: number;
  /** Streak day */
  streakDay: number;
  /** Total entries */
  totalEntries: number;
  /** Weekly bonus entries if awarded */
  weeklyBonusEntries?: number;
  /** Monthly bonus entries if awarded */
  monthlyBonusEntries?: number;
  /** Milestone if achieved */
  milestone?: MilestoneAward;
  /** Monthly milestone if achieved */
  monthlyMilestone?: MilestoneAward;
  /** Weekly / monthly bonus progress + lifetime count after this claim */
  weeklyCurrent?: number;
  monthlyCurrent?: number;
  lifetimeCount?: number;
}

export interface SubmitEmailRequest {
  email: string;
  /**
   * The capture screen's age-gate checkbox ("I confirm I am 18 years of age or
   * older"), as the user left it. Stored server-side, and the flag the backend
   * keys off to detect a 2.4.0+ client — always sent.
   */
  ageConfirmed?: boolean;
  /**
   * The capture screen's MARKETING-consent checkbox — UNCHECKED by default
   * (consent must be an affirmative act), and leaving it unchecked does NOT
   * block entry. Marketing email only: winner contact is unaffected.
   */
  marketingConsent?: boolean;
  publisherUserId?: string;
}

export interface SubmitEmailResponse {
  success: boolean;
  /**
   * When the email matched an existing account under this publisher (another
   * device/SDK), the backend adopts that canonical user so the streak follows the
   * person across devices. If `adopted` is true, the SDK switches to these
   * credentials. Absent on a normal first-time submit.
   */
  adopted?: boolean;
  uuid?: string;
  token?: string;
  refreshToken?: string;
  /**
   * Soft email-verification signal for the address just submitted (see
   * {@link RegisterDeviceResponse.emailVerified}). `false` means the user
   * typed a brand-new, unconfirmed email → show the verify chip. Absent for
   * verified/partner/adoption users.
   */
  emailVerified?: boolean;
  /** True when this submit triggered a verification email to be sent. */
  emailVerificationSent?: boolean;
}

export interface SubmitUserProfileRequest {
  firstName?: string;
  lastName?: string;
  phone?: string;
  smsConsent: boolean;
  maidId?: string;
  publisherUserId?: string;
}

export interface SubmitUserProfileResponse {
  success: boolean;
}

// ─── Error Types ───

export enum AvafliErrorCode {
  NotConfigured = 'not_configured',
  InvalidState = 'invalid_state',
  AuthenticationRequired = 'authentication_required',
  NetworkError = 'network_error',
  IneligibleToday = 'ineligible_today',
  GiveawayNotActive = 'giveaway_not_active',
  InvalidEmail = 'invalid_email',
  AgeVerificationRequired = 'age_verification_required',
  RewardedVideoUnavailable = 'rewarded_video_unavailable',
  InvalidConfiguration = 'invalid_configuration',
  /**
   * The Avafli experience is not available for this publisher — e.g. the
   * publisher's account/API key has been suspended or revoked (billing lapse).
   * The SDK degrades gracefully: the default modal is not rendered, and custom
   * UI can query {@link Avafli.isAvailable} to show its own messaging.
   */
  ServiceUnavailable = 'service_unavailable',
}

/**
 * The `details` object of a callable error (3.2.0). `reason` is the
 * machine-readable cause; the other fields depend on it. Unknown keys pass
 * through untouched.
 */
export interface AvafliErrorDetails {
  reason?: string;
  /** `resend_cooldown` / `send_limit`. */
  retryAfterSeconds?: number;
  /** `code_mismatch`. */
  attemptsRemaining?: number;
  /** `fresh_code_sent`: the new code's block. */
  verification?: ClaimVerificationBlock;
  [key: string]: unknown;
}

export class AvafliError extends Error {
  /**
   * HTTP status of the backend response this error represents, when there WAS
   * a response. Undefined means the request never completed (offline, DNS,
   * abort/timeout) — the discriminator the offline retry queue keys off:
   * `NetworkError` alone is ambiguous (mapHttpStatusToErrorCode defaults
   * 5xx/unknown statuses to it too). Stamped by the network client.
   */
  public httpStatus?: number;

  /**
   * 3.2.0: the callable error's `details` object, when the backend sent one
   * (`{"error":{"status","message","details":{…}}}`) — the machine-readable
   * `reason` plus its fields (`retryAfterSeconds`, `attemptsRemaining`, …).
   * Undefined for errors without details. Stamped by the network client.
   */
  public details?: AvafliErrorDetails;

  constructor(
    public code: AvafliErrorCode,
    message: string,
    public originalError?: Error
  ) {
    super(message);
    this.name = 'AvafliError';
  }
}

// ─── Service Interfaces ───

export interface StorageProvider {
  /** Optional: false when values do not survive a page load (see LocalStorageProvider). */
  readonly isPersistent?: boolean;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
}

export interface AnalyticsAdapter {
  /** Track event */
  track(event: string, properties?: Record<string, unknown>): void;
  /** Identify user */
  identify(userId: string, traits?: Record<string, unknown>): void;
}

export interface Logger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

// ─── UI Types ───

export interface Theme {
  colors: {
    primary: string;
    secondary: string;
    background: string;
    surface: string;
    text: string;
    textSecondary: string;
    success: string;
    error: string;
    warning: string;
    /** Brand accent — drives CTAs, the active streak tile, highlights. Comes from
     * branding.primaryColor (publisher/admin config), not text. */
    accent: string;
    /** Secondary brand accent — drives the radial glow. From branding.secondaryColor. */
    accentGlow: string;
  };
  fonts: {
    family: string;
    sizes: {
      sm: string;
      base: string;
      lg: string;
      xl: string;
      '2xl': string;
      '3xl': string;
    };
    weights: {
      normal: string;
      medium: string;
      semibold: string;
      bold: string;
    };
  };
  spacing: {
    xs: string;
    sm: string;
    md: string;
    lg: string;
    xl: string;
    '2xl': string;
  };
  borderRadius: {
    sm: string;
    md: string;
    lg: string;
    xl: string;
    full: string;
  };
  shadows: {
    sm: string;
    md: string;
    lg: string;
    xl: string;
  };
}

/**
 * Options for the SDK-internal presentation flow (auto-open and
 * {@link Avafli.present}). Not part of the public API — the host opens the
 * experience through `Avafli.present()`, which takes no options.
 */
export interface PresentationOptions {
  /** Container element ID for inline presentation */
  containerId?: string;
  /** Close callback */
  onClose?: () => void;
  /** Completion callback */
  onComplete?: (result: DailyEntryGrant) => void;
  /** Error callback */
  onError?: (error: AvafliError) => void;
}

// ─── Constants ───

export const AVAFLI_CONSTANTS = {
  SDK_VERSION: '3.4.6',
  PLATFORM_OS: 'Web',
  /**
   * Canonical Avafli privacy policy. 2.9.3: every "Privacy Policy" link used to
   * open `rulesUrl` — a latent bug shared with the native SDKs, because no
   * privacy URL existed in config. This is the fallback; a config-supplied
   * privacy URL would take precedence if one is ever added.
   *
   * 2.9.5: in-experience this loads inside the legal overlay with `?app=1`
   * appended, which makes the page render its "Delete my data" section (the
   * page posts `{ type: "avafli-delete" }` — legacy `"winr-delete"` is still
   * accepted — back to the SDK via postMessage, origin-locked to this host).
   */
  PRIVACY_URL: 'https://sdk.avafli.com/sdk/privacy',
  getApiBaseUrl: (_environment: 'production' = 'production'): string => {
    return 'https://us-central1-winr-9c11f.cloudfunctions.net';
  },
  DEFAULT_STREAK_LADDER: [10, 30, 60, 130, 240, 300],
  STORAGE_KEYS: {
    TOKEN: 'winr_token',
    REFRESH_TOKEN: 'winr_refresh_token',
    UUID: 'winr_uuid',
    STREAK_STATE: 'winr_streak_state',
    EMAIL_SUBMITTED: 'winr_email_submitted',
    LAST_CLAIM_DATE: 'winr_last_claim_date',
    DEVICE_FINGERPRINT: 'winr_device_fingerprint',
    CACHED_GIVEAWAY: 'winr_cached_giveaway',
    // Auto-present persistence (suffixed with the bundleId at the call site so
    // multiple publisher integrations on one origin don't cross-contaminate).
    LAST_AUTO_PRESENT: 'winr_last_auto_present',
    // 3.2.0: when the experience was last shown for a PENDING prize claim
    // (ms since epoch) — the 30-minute foreground throttle. Its own key: the
    // once-per-day mark above is never used for that.
    LAST_CLAIM_AUTO_PRESENT: 'winr_last_claim_auto_present',
    // 3.4.5: local day ("YYYY-MM-DD") the drawer view was last reported to the
    // server (suffixed with the bundleId at the call site). Saves a network
    // call on later opens that day; the server dedupes by publisher day too.
    LAST_DRAWER_SEEN: 'winr_last_drawer_seen',
    GUEST_ID: 'winr_guest_id',
    UNREGISTERED_IMPRESSIONS: 'winr_unregistered_impressions',
    // Adoption re-entry: when the last 6-digit code was mailed for a parked
    // cross-device link (suffixed with the bundleId at the call site). Opens
    // inside the cooldown show the code screen without re-sending.
    ADOPTION_CODE_SENT_AT: 'winr_adoption_code_sent_at',
    OPTED_OUT: 'winr_opted_out',
    // 3.2.0: ISO moment the opt-out lifts (24 hours after the deletion);
    // suffixed with the bundleId at the call site, like OPTED_OUT.
    OPTED_OUT_UNTIL: 'winr_opted_out_until',
    // Offline resilience: pending same-day register/claim retry intents and
    // the bounded offline analytics ring buffer (suffixed with the bundleId
    // at the call site, like the auto-present keys).
    OFFLINE_PENDING_INTENTS: 'winr_offline_pending_intents',
    OFFLINE_ANALYTICS_BUFFER: 'winr_offline_analytics_buffer',
  },
  DEFAULT_MILESTONES: [
    { day: 5, bonusEntries: 10 },
    { day: 15, bonusEntries: 50, badge: 'silver' },
    { day: 25, bonusEntries: 200, badge: 'gold' },
  ] as MilestoneConfig[],
} as const;