import { V2_COLORS, V2_INTER, V2_OSWALD } from './v2-theme';

/**
 * V2 experience stylesheet — pixel values ported 1:1 from the iOS SwiftUI
 * implementation (WINRV2Components/Screens/Winner/Effects.swift; 1pt = 1px).
 *
 * Injected inside the experience's SHADOW ROOT so host-page CSS can't leak in
 * and V2 CSS can't leak out. The publisher accent flows through the
 * `--wv2-accent` custom property (plus pre-computed alpha variants) set on the
 * overlay element.
 *
 * Responsive split:
 *  - < 768px: bottom drawer exactly like iOS — flush to bottom/sides, top
 *    corners rounded 30px, ~90% viewport height, dim backdrop, slide-up.
 *  - >= 768px: the SAME content as a centered modal card (max-width 440px,
 *    rounded 24px, vertically centered, subtle scale/fade in).
 */
export function v2Styles(): string {
  const c = V2_COLORS;
  return `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
button { background: none; border: none; cursor: pointer; font: inherit; color: inherit; -webkit-tap-highlight-color: transparent; }
img { display: block; }

/* ═══ Overlay + sheet (drawer < 768px, centered modal >= 768px) ═══ */

.wv2-overlay {
  position: fixed;
  inset: 0;
  z-index: 2147482998;
  overflow: hidden;
  /* 3.3.6: H5 game shells (G123) set touch-action:none on body/html so the
     canvas owns every gesture. Re-enable taps on the drawer and vertical
     panning inside its scroll regions, else the dashboard cannot scroll
     on iOS Safari when embedded in such a page. */
  touch-action: manipulation;
  font-family: ${V2_INTER};
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-rendering: optimizeLegibility;
}
.wv2-overlay.wv2-inline { position: absolute; }

.wv2-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  opacity: 0;
  transition: opacity 0.35s ease;
}
.wv2-open .wv2-backdrop { opacity: 1; }

.wv2-sheet {
  position: absolute;
  left: 0; right: 0; bottom: 0;
  /* 3.3.4: taller drawer (was 90dvh) — the publisher-art prize card made the
     dashboard too tall for 90% of a phone with Safari's chrome; 24px of page
     stays visible above the rounded top. dvh tracks Safari's toolbar. */
  height: calc(100vh - 24px);
  height: calc(100dvh - 24px);
  background: ${c.gunmetal};
  border-radius: 30px 30px 0 0;
  overflow: hidden;
  transform: translateY(105%);
  transition: transform 0.45s cubic-bezier(0.32, 0.72, 0.28, 1);
}
.wv2-open .wv2-sheet { transform: translateY(0); }
.wv2-closing .wv2-sheet { transform: translateY(105%); }
.wv2-closing .wv2-backdrop { opacity: 0; }

@media (min-width: 768px) {
  .wv2-sheet {
    left: 50%; top: 50%; right: auto; bottom: auto;
    width: min(440px, calc(100vw - 48px));
    height: min(760px, calc(100vh - 64px));
    height: min(760px, calc(100dvh - 64px));
    border-radius: 24px;
    transform: translate(-50%, -50%) scale(0.94);
    opacity: 0;
    transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.3, 1), opacity 0.3s ease;
  }
  .wv2-open .wv2-sheet { transform: translate(-50%, -50%) scale(1); opacity: 1; }
  .wv2-closing .wv2-sheet { transform: translate(-50%, -50%) scale(0.94); opacity: 0; }
  /* The grab handle is a drawer affordance — hide it on the centered modal. */
  .wv2-grabber { visibility: hidden; height: 0; margin-top: 8px; }
}

/* ═══ Shared screen scaffolding ═══ */

.wv2-screen { position: relative; height: 100%; display: flex; flex-direction: column; background: ${c.gunmetal}; }
/* min-height: 0 (3.3.4): a flex child's min-height defaults to its content, so
   without it the scroll region could never shrink — a dashboard taller than the
   drawer pushed the pinned footer (GOT IT) out of the sheet and overflow:hidden
   clipped it under Safari's toolbar. Now the body scrolls and the footer stays. */
.wv2-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; -ms-overflow-style: none; overscroll-behavior: contain; touch-action: pan-y; }
.wv2-scroll::-webkit-scrollbar { display: none; }

/* Software-keyboard inset (keyboard.ts publishes --wv2-kb on the overlay):
   the keyboard's overlap with the sheet becomes extra scrollable bottom
   padding on every screen-level scroll container, so nothing — CTAs,
   "Send a new code", legal footers — is ever trapped behind the keyboard.
   Zero (default) whenever the keyboard is closed, so no stale gap remains.
   scroll-padding keeps native ensure-visible (autofill, tab focus) clear of
   the keyboard too. */
.wv2-scroll, .wv2-claim-page {
  padding-bottom: calc(var(--wv2-kb, 0px) + env(safe-area-inset-bottom, 0px));
  scroll-padding-bottom: calc(var(--wv2-kb, 0px) + env(safe-area-inset-bottom, 0px) + 16px);
}
/* 3.3.6: home-screen (standalone PWA) pages on iPhone have no browser chrome,
   so the bottom-anchored sheet's last row would sit under the home indicator.
   The pinned dashboard footer carries the inset itself (its scroll region is
   zeroed below). */
.wv2-dash-footer { padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px)); }

/* 2.9: the capture screen's radial accent glow (.wv2-top-glow) was removed —
   email capture now sits on the same flat gunmetal as the dashboard drawer. */

/* Confetti canvases fill their positioned parent. NOTE: canvas is a replaced
   element, so "inset: 0" alone does NOT stretch it — explicit width/height
   are required (otherwise the draw loop would feed its own attribute size
   back into itself). */
.wv2-confetti {
  position: absolute; inset: 0;
  width: 100%; height: 100%;
  display: block;
  pointer-events: none;
}

/* Grab handle (Figma "TAB"). */
.wv2-grabber { width: 51px; height: 5px; border-radius: 999px; background: rgba(255,255,255,0.4); margin: 15px auto 0; flex: none; }

/* TOP UI: "?" circle • publisher logo • "X" circle. */
.wv2-header { display: flex; align-items: center; justify-content: space-between; padding: 0 20px; gap: 8px; flex: none; }
.wv2-circle-btn {
  width: 36px; height: 36px; border-radius: 50%;
  background: ${c.deepCharcoal};
  color: #fff;
  display: flex; align-items: center; justify-content: center;
  flex: none;
}
.wv2-circle-btn .wv2-ic { display: block; }
.wv2-circle-btn-q { font-family: ${V2_INTER}; font-size: 16px; font-weight: 400; }
.wv2-header-logo { height: 60px; max-width: 210px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.wv2-header-logo img { max-height: 60px; max-width: 210px; object-fit: contain; }
.wv2-header-logo-fallback { font-size: 28px; font-weight: 900; color: #fff; letter-spacing: -0.5px; }

/* CTA pill. */
.wv2-pill {
  display: flex; align-items: center; justify-content: center;
  width: 100%; height: 60px; border-radius: 999px;
  background: var(--wv2-accent);
  color: #fff;
  font-size: 24px; font-weight: 800; letter-spacing: -0.72px;
  white-space: nowrap; overflow: hidden;
  transition: filter 0.15s ease, opacity 0.15s ease;
}
/* 3.4.4 iPhone haptics: a transparent label over every tappable element holds
   a hidden native switch; the real touch toggles it (one light tap) and the
   click bubbles on to the element's own handler. Inert while disabled. */
.wv2-haptic-trigger { position: absolute; inset: 0; touch-action: manipulation; -webkit-tap-highlight-color: transparent; cursor: inherit; }
.wv2-haptic-trigger input { position: absolute; width: 1px; height: 1px; margin: 0; visibility: hidden; }
:disabled > .wv2-haptic-trigger, [aria-disabled="true"] > .wv2-haptic-trigger { pointer-events: none; }
.wv2-pill:not(:disabled):hover { filter: brightness(1.07); }
.wv2-pill:not(:disabled):active { filter: brightness(0.93); }
/* pointer-events: none lets a tap on a dimmed CTA reach its wrapper, which
   answers with the inline field errors explaining WHY it is dimmed. */
.wv2-pill:disabled { cursor: default; pointer-events: none; }
.wv2-pill.wv2-pill-dim { opacity: 0.5; }

/* Inline field-level validation error — same red/size family as
   .wv2-code-error, left-aligned under its field (see renderFieldError). */
.wv2-field-error {
  display: none; color: #ff6b63; font-size: 13px; font-weight: 600;
  line-height: 1.4; text-align: left; padding: 0 4px;
}
.wv2-field-error.wv2-visible { display: block; }
.wv2-spinner {
  width: 22px; height: 22px; border-radius: 50%;
  border: 3px solid rgba(255,255,255,0.35); border-top-color: #fff;
  animation: wv2-spin 0.8s linear infinite;
}
@keyframes wv2-spin { to { transform: rotate(360deg); } }

/* Legal links. */
.wv2-legal { display: flex; flex-direction: column; align-items: center; gap: 3px; }
.wv2-legal-row { display: flex; align-items: center; gap: 8px; }
.wv2-legal-row a { font-size: 12px; color: ${c.textSecondary}; text-decoration: none; }
.wv2-legal-row a:hover { text-decoration: underline; }
.wv2-legal-dot { width: 4px; height: 4px; border-radius: 50%; background: ${c.textSecondary}; }
.wv2-powered { font-size: 12px; color: ${c.textTertiary}; }
.wv2-recaptcha-notice { font-size: 10px; color: ${c.textTertiary}; opacity: 0.75; margin-top: 4px; text-align: center; line-height: 1.35; }

/* ═══ New-user capture ("VISIT. EARN. WIN.") ═══ */

.wv2-capture-stack { display: flex; flex-direction: column; gap: 18px; padding-top: 18px; min-height: 100%; }
.wv2-capture-titles { padding: 0 22px; text-align: center; color: #fff; display: flex; flex-direction: column; gap: 4px; }
.wv2-capture-title { font-size: 40px; font-weight: 900; letter-spacing: -1.2px; white-space: nowrap; }
/* 2.9.4 (Ryan): "EARN." in the publisher's primary color; VISIT./WIN. white. */
.wv2-capture-title-earn { color: var(--wv2-accent); }
.wv2-capture-sub { font-size: 15px; font-weight: 700; white-space: pre; }
@media (max-width: 379px) { .wv2-capture-title { font-size: 34px; } }

/* PRIZE-derived white strip. */
.wv2-prize-strip { background: #fff; color: ${c.gunmetal}; text-align: center; padding: 8px 12px; }
.wv2-prize-strip-cash { font-size: 24px; font-weight: 900; letter-spacing: -0.7px; white-space: nowrap; }
.wv2-prize-strip-title { font-size: 23px; font-weight: 900; letter-spacing: -0.7px; white-space: nowrap; }
.wv2-prize-strip-value { font-size: 16px; font-weight: 400; }
@media (max-width: 379px) {
  .wv2-prize-strip-cash, .wv2-prize-strip-title { font-size: 19px; }
}

/* 3.3.0: shared giveaway sponsor-of-record line, one muted line directly
   under the prize headline. Rendered ONLY when the giveaway carries
   sponsorDisclosure; exclusive giveaways never emit the element. */
.wv2-sponsor {
  font-size: 12px; font-weight: 500; line-height: 1.3; letter-spacing: 0;
  white-space: normal; text-align: inherit; margin-top: 3px;
}
/* On the white strips (capture + winner splash): muted gunmetal. */
.wv2-sponsor-strip { color: ${c.gunmetal}; opacity: 0.72; }
/* On the prize card's dark scrim: muted white (AA on the 55–90% black ramp). */
.wv2-sponsor-card { color: rgba(255,255,255,0.82); font-weight: 600; text-shadow: 0 1px 2px rgba(0,0,0,0.6); }

.wv2-capture-form { display: flex; flex-direction: column; gap: 14px; padding: 0 22px; }
.wv2-email-field {
  display: flex; align-items: center; gap: 10px;
  height: 54px; padding: 0 20px;
  background: #fff; border-radius: 10px;
  border: 2px solid rgba(255,255,255,0.75);
}
.wv2-email-field .wv2-ic { width: 22px; height: 18px; color: rgba(29,35,48,0.6); flex: none; }
.wv2-email-field .wv2-ic-lock { width: 14px; height: 14px; color: rgba(29,35,48,0.45); flex: none; }
.wv2-email-locked { pointer-events: none; }
.wv2-code-input { text-align: center; letter-spacing: 0.5em; font-size: 22px; font-weight: 700; }
.wv2-code-sub { font-size: 14px; line-height: 1.55; color: rgba(255,255,255,0.75); padding: 0 8px; max-width: 42ch; margin: 0 auto; }
.wv2-code-error, .wv2-code-note { color: #ff6b63; font-size: 13px; text-align: center; }
.wv2-code-resend { background: none; border: none; cursor: pointer; margin-top: 6px; font-size: 14px; color: rgba(255,255,255,0.65); font-family: inherit; }
.wv2-code-resend-action { color: #7fb0ff; text-decoration: underline; text-underline-offset: 3px; font-weight: 700; }
.wv2-code-resend:hover .wv2-code-resend-action { color: #a9c9ff; }
/* 3.2.0 claim email-ownership step: resend countdown, inline send status,
   information-toned message, contact help line. */
.wv2-code-resend:disabled { cursor: default; }
.wv2-code-resend:disabled .wv2-code-resend-action,
.wv2-code-resend:disabled:hover .wv2-code-resend-action { color: rgba(255,255,255,0.45); text-decoration: none; }
/* 3.4.0: the busy code screen. The VERIFY pill keeps its label next to the
   spinner; the field is read-only (not disabled, so screen readers keep it)
   and dims with the resend. */
.wv2-pill-busy { gap: 10px; opacity: 0.7; }
.wv2-pill-busy .wv2-spinner { flex: none; }
.wv2-code-input[readonly] { opacity: 0.6; }
.wv2-code-status { font-size: 13px; line-height: 1.45; text-align: center; color: rgba(255,255,255,0.75); }
.wv2-code-status.wv2-code-status-error { color: #ff6b63; }
.wv2-code-retry { background: none; border: none; padding: 0; cursor: pointer; font: inherit; font-weight: 700; color: #7fb0ff; text-decoration: underline; text-underline-offset: 3px; }
.wv2-code-retry:hover { color: #a9c9ff; }
.wv2-code-error.wv2-code-info { color: rgba(255,255,255,0.85); }
.wv2-code-help { font-size: 13px; line-height: 1.45; color: rgba(255,255,255,0.65); }
.wv2-code-help-link { color: #7fb0ff; text-decoration: underline; text-underline-offset: 3px; font-weight: 700; }
.wv2-code-help-link:hover { color: #a9c9ff; }
/* Pin the legal footer to the bottom of the code screen's scrolling stack
   (min-height:100% + margin-top:auto — same treatment as the capture
   screen's legal block) so it never trails off into a void yet stays
   scroll-reachable when the keyboard is up. */
.wv2-code-legal { margin-top: auto; padding: 18px 22px 24px; text-align: center; }
.wv2-email-input {
  flex: 1; min-width: 0; border: none; outline: none; background: transparent;
  font-family: ${V2_INTER}; font-size: 16px; color: ${c.gunmetal};
}
.wv2-email-input::placeholder { color: rgba(29,35,48,0.45); }

/* Consent checkbox row — shared by BOTH capture-screen checkboxes (the 18+
   age gate and the marketing consent below it), so they stay
   pixel-identical. See renderConsentRow(). */
.wv2-age-row { display: flex; align-items: center; gap: 10px; color: #fff; text-align: left; }
.wv2-age-row .wv2-ic { width: 20px; height: 20px; flex: none; }
.wv2-age-row span { font-size: 14px; }

/* Bottom-anchored legal block: the stack stretches to the full scroll
   viewport (min-height: 100%) and margin-top: auto absorbs the free space
   between the CTA and the legal block, pinning it to the bottom padding.
   When the viewport is short (keyboard open, small phones) there is no free
   space — the auto margin resolves to 0, the stack's own 18px gap keeps a
   minimum breathing room, and the screen simply scrolls. */
.wv2-capture-legal { display: flex; flex-direction: column; gap: 3px; padding-bottom: 24px; margin-top: auto; }
.wv2-capture-disclaimer {
  font-size: 12px; color: ${c.textTertiary}; text-align: center;
  padding: 0 30px; margin-bottom: 3px;
}
/* Inline Official Rules / Privacy Policy links inside the disclaimer sentence:
   same size and color as the surrounding copy, underline as the only
   affordance — replaces the separate links row on this screen (2.9.3). */
.wv2-inline-legal {
  color: inherit; font-size: inherit;
  text-decoration: underline; text-underline-offset: 2px;
  cursor: pointer;
}

/* ═══ Return-user dashboard ═══ */

.wv2-dash-stack { display: flex; flex-direction: column; gap: 15px; padding-top: 15px; }
.wv2-dash-body { display: flex; flex-direction: column; gap: 15px; }

/* Non-blocking dashboard notices (already-entered / claim-failed + RETRY).
   The slot collapses to nothing when empty so the layout is untouched. */
.wv2-notice-slot { display: contents; }
.wv2-dash-notice {
  display: flex; align-items: center; justify-content: center; gap: 12px;
  margin: 0 22px; padding: 10px 14px;
  border: none; border-radius: 10px;
  background: rgba(255,255,255,0.08);
  font-family: inherit; font-size: 13px; line-height: 1.4; color: #fff;
  text-align: left; transition: opacity 0.4s ease;
}
button.wv2-dash-notice { cursor: pointer; }
.wv2-dash-notice-retry {
  border: 1px solid rgba(255,107,99,0.55);
  background: rgba(255,107,99,0.12);
}
.wv2-dash-notice-text { flex: 1; min-width: 0; }
.wv2-dash-notice-action {
  flex: none; font-weight: 800; letter-spacing: 0.5px; color: #ff6b63;
  text-decoration: underline; text-underline-offset: 3px;
}
.wv2-notice-fade { opacity: 0; }

/* Soft email-verification chip: subtle accent-tinted pill, self-sized and
   centered so it reads as a gentle nudge, never a full-width error bar. */
.wv2-verify-chip {
  display: inline-flex; align-self: center; align-items: center; gap: 8px;
  margin: 0 22px 4px; padding: 8px 14px;
  border: 1px solid var(--wv2-accent-45); border-radius: 999px;
  background: var(--wv2-accent-35);
  font-family: inherit; font-size: 13px; font-weight: 700; letter-spacing: 0.2px;
  color: #fff; cursor: pointer; transition: background 0.2s ease, border-color 0.2s ease;
}
.wv2-verify-chip:hover { background: var(--wv2-accent-55); border-color: var(--wv2-accent-75); }
.wv2-verify-chip-ic { width: 16px; height: 13px; color: var(--wv2-accent); flex: none; display: inline-flex; }
.wv2-verify-chip-ic svg { width: 100%; height: 100%; }

/* Prize card (Joe's Aug-2026 dark full-bleed revision): the art fills the
   whole card, a solid black stats strip sits inside the top edge, and the
   prize headline rides the bottom over a black→transparent scrim. */
.wv2-prize-card {
  position: relative;
  margin: 0 22px; height: 200px;
  border-radius: 10px; overflow: hidden;
  background: ${c.deepCharcoal};
}
/* The hero carries the card's own deep charcoal so a cold/erroring remote
   image never flashes blank or white behind it. */
.wv2-prize-hero {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
  background: ${c.deepCharcoal};
}
/* Applied ONLY when the bytes weren't already warm (see renderPrizeHero):
   a short fade instead of a hard pop. A prewarmed image never gets this
   class, so it paints with the rest of the card. */
.wv2-prize-hero.wv2-img-fade { opacity: 0; transition: opacity 200ms ease-out; }
.wv2-prize-hero.wv2-img-fade.wv2-img-ready { opacity: 1; }
/* Publisher prize art: shown whole at 3:1 (the recommended upload shape —
   other shapes are cropped to the centre), stats strip above, headline in a
   solid band below. Nothing is drawn over the art. */
.wv2-prize-card.wv2-prize-card-art { height: auto; display: flex; flex-direction: column; background: #000; }
.wv2-prize-card-art .wv2-stats-strip { position: relative; order: 0; flex: none; }
.wv2-prize-card-art .wv2-prize-hero { position: relative; inset: auto; order: 1; height: auto; aspect-ratio: 3 / 1; display: block; }
.wv2-prize-card-art .wv2-prize-headline { position: relative; order: 2; padding: 8px 14px 10px; background: #000; }
/* 3.3.8: no headline band — the art is the last thing in the card. */
.wv2-prize-card-noheadline .wv2-prize-hero { order: 1; }
.wv2-stats-strip { position: absolute; top: 0; left: 0; right: 0; display: flex; height: 46px; background: #000; }
.wv2-stat { flex: 1; display: flex; align-items: center; justify-content: center; gap: 7px; }
.wv2-stat .wv2-ic-flame { width: 18px; height: 22px; color: var(--wv2-accent); flex: none; }
.wv2-stat .wv2-ic-ticket { width: 22px; height: 15px; color: var(--wv2-accent); transform: rotate(-25deg); flex: none; }
.wv2-stat-col { display: flex; flex-direction: column; align-items: flex-start; }
.wv2-stat-num { font-size: 15px; font-weight: 900; letter-spacing: -0.3px; color: var(--wv2-accent); line-height: 1.2; position: relative; }
/* Joe's one-shot Figma confetti-burst GIF popped over the total as the
   count-up lands (54x44, per the iOS frame). */
.wv2-count-burst {
  position: absolute;
  left: 50%; top: 50%;
  width: 54px; height: 44px;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.wv2-stat-label { font-size: 12px; font-weight: 500; color: #fff; line-height: 1.2; }

.wv2-prize-headline {
  position: absolute; left: 0; right: 0; bottom: 0;
  padding: 34px 14px 10px;
  background: linear-gradient(to bottom, rgba(0,0,0,0) 0, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0.9) 100%);
}
.wv2-ph-cash { display: flex; flex-direction: column; align-items: flex-end; color: #fff; }
.wv2-ph-cash-win { font-size: 44px; font-weight: 900; letter-spacing: -2.2px; line-height: 1; white-space: nowrap; }
.wv2-ph-cash-sub { font-size: 19px; font-weight: 900; letter-spacing: -0.57px; margin-top: -2px; }
.wv2-ph-prize { text-align: center; }
.wv2-ph-prize-title { font-size: 28px; font-weight: 900; letter-spacing: -1px; line-height: 1.05; color: #fff; }
.wv2-ph-prize-value { font-size: 15px; font-weight: 900; color: var(--wv2-accent); }
@media (max-width: 379px) { .wv2-ph-cash-win { font-size: 38px; } .wv2-ph-prize-title { font-size: 24px; } }

/* Streak rail (horizontal scroll; internal scroll, hidden scrollbars). */
.wv2-rail {
  display: flex; align-items: flex-end; gap: 12px;
  overflow-x: auto; overflow-y: hidden;
  padding: 0 24px 12px;
  scrollbar-width: none; -ms-overflow-style: none;
  cursor: grab;
}
.wv2-rail::-webkit-scrollbar { display: none; }
.wv2-rail.wv2-dragging { cursor: grabbing; scroll-behavior: auto; }
.wv2-rail-item { display: flex; flex-direction: column; align-items: center; flex: none; }

/* The "DAILY PROGRESS ▾" pointer rides ABOVE the current tile. */
.wv2-pointer { display: flex; flex-direction: column; align-items: center; padding-bottom: 8px; visibility: hidden; }
.wv2-rail-item.wv2-current .wv2-pointer { visibility: visible; }
.wv2-pointer-label { font-family: ${V2_OSWALD}; font-weight: 500; font-size: 12px; color: #fff; white-space: nowrap; }
.wv2-pointer .wv2-ic { width: 10px; height: 6px; color: #fff; margin-top: 2px; }

/* Streak tile. */
.wv2-tile-box { position: relative; }
.wv2-tile {
  position: relative;
  z-index: 1;
  width: 106px; height: 134px;
  border-radius: 10px;
  border: 2px solid var(--wv2-accent);
  background: ${c.gunmetal};
  display: flex; flex-direction: column; align-items: center; justify-content: space-between;
  padding: 8px 3px;
}
.wv2-tile-day {
  font-size: 12px; font-weight: 700; color: #fff;
  background: #000; border-radius: 999px; padding: 5px 10px;
  white-space: nowrap;
}
.wv2-tile-mid { display: flex; flex-direction: column; align-items: center; }
.wv2-tile-num { font-size: 30px; font-weight: 900; letter-spacing: -1.5px; color: #fff; line-height: 1.1; white-space: nowrap; }
.wv2-tile-entries { font-size: 15px; font-weight: 700; color: #fff; line-height: 1.1; }
.wv2-tile-icon { width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; }
.wv2-tile-icon .wv2-ic-lock { width: 16px; height: 20px; color: ${c.foregroundSecondary}; }
.wv2-tile-icon img { width: 20px; height: 20px; }
.wv2-tile-icon .wv2-animated-check { width: 20px; height: 20px; }

.wv2-tile.wv2-completed .wv2-tile-num { color: var(--wv2-accent); }
.wv2-tile.wv2-locked .wv2-tile-num,
.wv2-tile.wv2-locked .wv2-tile-entries { color: ${c.foregroundSecondary}; }
.wv2-tile.wv2-active,
.wv2-tile.wv2-ready {
  background: radial-gradient(150px at 50% 0,
    var(--wv2-accent) 0,
    var(--wv2-accent-45) 45%,
    ${c.gunmetal} 100%);
}
.wv2-tile.wv2-active {
  animation: wv2-pulse-glow 1.1s ease-in-out infinite alternate;
}
/* "ready" (pre-reveal) is CALM — the active tile's radial accent bg with a
   STATIC glow (no pulse, no icon, no confetti). Every moving element waits
   for the single reveal beat. */
.wv2-tile.wv2-ready {
  box-shadow: 0 0 10px 0 var(--wv2-accent-75);
}
/* Joe's active-tile motion: the accent glow breathes. */
@keyframes wv2-pulse-glow {
  from { box-shadow: 0 0 7px 0 var(--wv2-accent-55); }
  to   { box-shadow: 0 0 14px 2px var(--wv2-accent-95); }
}
/* Confetti specks scattered around the active tile. */
.wv2-tile-confetti {
  position: absolute;
  width: 152px; height: 176px;
  left: 50%; top: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
/* Joe's one-shot confetti-burst GIF: centered on the active tile at ~150%
   of its size so the explosion overflows the tile bounds (.wv2-tile-box
   never clips), above the tile (z-index 1). */
.wv2-tile-burst {
  position: absolute;
  width: 200px; height: 200px;
  left: 50%; top: 50%;
  transform: translate(-50%, -50%);
  z-index: 2;
  pointer-events: none;
}

/* The "STREAK BONUS!" accelerator tile. */
.wv2-powerup {
  width: 106px; height: 134px; flex: none;
  border-radius: 10px; background: var(--wv2-accent); color: #fff;
  display: flex; flex-direction: column; align-items: center;
  padding: 10px 3px; text-align: center;
}
.wv2-powerup .wv2-ic-flame { width: 18px; height: 24px; color: #fff; flex: none; }
.wv2-powerup-body { display: flex; flex-direction: column; gap: 7px; margin-top: auto; align-items: center; }
.wv2-powerup-label { font-size: 9px; font-weight: 700; line-height: 1.2; white-space: pre-line; }
.wv2-powerup-bonus { font-size: 26px; font-weight: 900; letter-spacing: -0.8px; line-height: 1; }
.wv2-powerup-every { font-size: 14px; font-weight: 900; margin-top: -2px; }
.wv2-powerup-footnote { font-family: ${V2_OSWALD}; font-weight: 700; font-size: 8px; }

/* Confirmation ("come back tomorrow") bar — on a CELEBRATION open the
   "YOU'RE ON A ROLL!" toast is the bar's FIRST visible state
   (.wv2-toast-start, static — no slide-in), and after the ~2.5s hold it
   slides ONCE to the come-back pitch (.wv2-untoasting), the bar's resting
   state. Non-celebration opens rest on the pitch from the start. */
.wv2-comeback {
  position: relative;
  height: 71px; background: #000;
  overflow: hidden;
}
.wv2-cb-come, .wv2-cb-claimed {
  position: absolute; inset: 0;
  display: flex; align-items: center; justify-content: center;
}
.wv2-cb-come { gap: 14px; }
.wv2-cb-claimed { gap: 16px; padding: 0 16px; transform: translateX(100%); opacity: 0; }
/* Toast-first: the toast sits at rest and the pitch waits off-screen left —
   statically, so the very first painted frame is the toast. */
.wv2-comeback.wv2-toast-start .wv2-cb-come { transform: translateX(-100%); opacity: 0; }
.wv2-comeback.wv2-toast-start .wv2-cb-claimed { transform: translateX(0); opacity: 1; }
/* The single slide to the pitch: the toast exits LEFT while the pitch
   enters from the right — one continuous forward direction, no rewind. */
.wv2-comeback.wv2-untoasting .wv2-cb-claimed {
  animation: wv2-cb-out-left 0.5s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
.wv2-comeback.wv2-untoasting .wv2-cb-come {
  animation: wv2-cb-in-right 0.5s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
@keyframes wv2-cb-in-right {
  from { transform: translateX(100%); opacity: 0; }
  to   { transform: translateX(0); opacity: 1; }
}
@keyframes wv2-cb-out-left {
  from { transform: translateX(0); opacity: 1; }
  to   { transform: translateX(-100%); opacity: 0; }
}
.wv2-comeback .wv2-ic-cal { width: 26px; height: 28px; color: var(--wv2-accent); flex: none; }
.wv2-comeback-col { display: flex; flex-direction: column; gap: 1px; text-align: center; color: #fff; }
.wv2-comeback-line { font-size: 12px; white-space: pre-line; }
.wv2-comeback-line strong { font-weight: 700; }
.wv2-comeback-entries { font-size: 16px; font-weight: 900; color: var(--wv2-accent); }
.wv2-cb-check { width: 38px; height: 38px; flex: none; }
.wv2-cb-check .wv2-animated-check { width: 38px; height: 38px; }
.wv2-cb-claimed-col { display: flex; flex-direction: column; text-align: center; min-width: 0; }
.wv2-cb-added {
  font-size: 20px; font-weight: 900; letter-spacing: -0.6px;
  color: var(--wv2-accent);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.wv2-cb-roll { font-size: 13px; font-weight: 700; color: #fff; }
.wv2-comeback .wv2-confetti { position: absolute; inset: 0; }

.wv2-dash-footer { flex: none; display: flex; flex-direction: column; gap: 6px; padding-top: 10px; padding-bottom: 16px; background: ${c.gunmetal}; }
.wv2-dash-body { padding-bottom: 6px; }
.wv2-dash-footer .wv2-pill-wrap { padding: 0 30px; }

/* 3.3.11 — ONE sizing rule for every screen on phones, the rule the desktop
   card has always used: the drawer is exactly as tall as its content, capped
   at the viewport, and the body scrolls under the cap. Dashboard (3.3.5),
   how-it-works (3.3.9) and the email form (3.3.10) got there one at a time;
   the code screen, the status screens and the loading skeleton still took
   the full fixed height, so the drawer changed height from screen to screen
   and the code screen opened with a void under "Send a new code". Height
   changes between screens are animated by root.ts (wv2-sheet-resizing).
   EXCEPTIONS keep the fixed height they are designed around: the stepped
   claim form (absolutely-positioned sliding pages need a definite height)
   and the in-experience legal page (a full-surface iframe). :has() — Safari
   15.4+/Chrome 105+; older browsers fall back to the fixed height above. */
@media (max-width: 767px) {
  .wv2-sheet {
    height: auto;
    max-height: calc(100vh - 24px);
    max-height: calc(100dvh - 24px);
    display: flex; flex-direction: column;
  }
  .wv2-sheet > .wv2-screen { height: auto; flex: 1 1 auto; min-height: 0; }
  .wv2-sheet:has(.wv2-claim-flow), .wv2-sheet.wv2-claim-open,
  .wv2-sheet:has(.wv2-legal-overlay), .wv2-sheet.wv2-legal-open {
    height: calc(100vh - 24px);
    height: calc(100dvh - 24px);
  }
  /* The centred status screens (nothing to show / region / session) have
     little content; a floor keeps them a credible drawer, not a strip. */
  .wv2-sheet > .wv2-screen:has(.wv2-center-state) { min-height: 300px; }
  /* Height change between two screens: root.ts pins the old height, swaps
     the screen, then transitions to the new one and clears the pin. */
  .wv2-sheet.wv2-sheet-resizing { transition: transform 0.45s cubic-bezier(0.32, 0.72, 0.28, 1), height 0.32s cubic-bezier(0.2, 0.8, 0.3, 1); }
  /* The dashboard has no text field, so a stale keyboard inset must never pad it. */
  .wv2-sheet:has(.wv2-dash-footer) .wv2-scroll { padding-bottom: var(--wv2-kb, 0px); }
  .wv2-sheet:has(.wv2-hiw) .wv2-scroll { padding-bottom: env(safe-area-inset-bottom, 0px); }
  /* Legal blocks sit under their form instead of at the bottom of a
     fixed-height drawer (margin-top:auto resolves to 0 in a content-sized
     stack anyway; the explicit value keeps the spacing deliberate). */
  .wv2-capture-legal { margin-top: 6px; }
  .wv2-code-legal { margin-top: 6px; }
}

/* 3.3.4 — compact dashboard on short phone viewports (iPhone with Safari's
   chrome: ~675px visible). The Day-2 dashboard with a publisher-art prize card
   is ~790px at the regular metrics, so GOT IT (now pinned) and the come-back
   strip sat below the fold. Everything tightens a little — header, gaps, card
   band, tiles, strip, footer — so the whole dashboard fits without scrolling
   on a 675px viewport. Taller viewports keep the regular metrics. */
@media (max-width: 767px) and (max-height: 860px) {
  .wv2-sheet { max-height: calc(100vh - 12px); max-height: calc(100dvh - 12px); }
  .wv2-sheet:has(.wv2-claim-flow), .wv2-sheet.wv2-claim-open,
  .wv2-sheet:has(.wv2-legal-overlay), .wv2-sheet.wv2-legal-open { height: calc(100vh - 12px); height: calc(100dvh - 12px); }
  .wv2-grabber { margin-top: 10px; }
  .wv2-dash-stack { gap: 8px; padding-top: 8px; }
  .wv2-header-logo { height: 44px; }
  .wv2-header-logo img { max-height: 44px; }
  .wv2-header-logo-fallback { font-size: 24px; }
  .wv2-dash-stack + .wv2-scroll { margin-top: 8px !important; }
  .wv2-dash-body { gap: 10px; padding-bottom: 0; }
  .wv2-stats-strip { height: 40px; }
  .wv2-prize-card-art .wv2-prize-hero { aspect-ratio: auto; height: 100px; object-fit: cover; }
  .wv2-prize-card-art .wv2-prize-headline { padding: 5px 14px 7px; }
  /* 3.3.8: with the headline band gone the card has the height to spare, so the art stays whole at 3:1 on short phones too. */
  .wv2-prize-card-noheadline .wv2-prize-hero { aspect-ratio: 3 / 1; height: auto; object-fit: contain; }
  .wv2-ph-prize-title { font-size: 24px; }
  .wv2-ph-prize-value { font-size: 14px; }
  .wv2-pointer { padding-bottom: 5px; }
  .wv2-tile { height: 112px; padding: 6px 3px; }
  .wv2-tile-num { font-size: 26px; }
  .wv2-rail { padding-bottom: 4px; }
  .wv2-comeback { height: 56px; }
  .wv2-comeback-line { font-size: 11px; }
  .wv2-comeback-entries { font-size: 15px; }
  .wv2-dash-footer { gap: 4px; padding-top: 6px; padding-bottom: 8px; }
  .wv2-dash-footer .wv2-pill { height: 52px; }
  .wv2-dash-footer .wv2-legal-row a { font-size: 11px; }
}

/* ═══ Winner banner + dialog ═══ */

.wv2-winner-banner {
  display: flex; align-items: center;
  width: 100%; height: 70px;
  background: ${c.deepCharcoal};
  padding: 8px 20px;
  color: #fff;
}
.wv2-winner-banner-trophy { width: 41px; height: 54px; object-fit: cover; transform: scaleX(-1); flex: none; }
.wv2-winner-banner-col { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 0 8px; }
.wv2-winner-banner-title { font-size: 17px; font-weight: 800; letter-spacing: -0.85px; }
.wv2-winner-banner-sub { font-size: 12px; letter-spacing: -0.6px; }
.wv2-winner-banner-plus {
  width: 36px; height: 36px; border-radius: 50%; background: ${c.gunmetal};
  display: flex; align-items: center; justify-content: center; flex: none;
}
.wv2-winner-banner-plus .wv2-ic { width: 18px; height: 18px; color: #fff; }

.wv2-modal-layer {
  position: absolute; inset: 0;
  display: flex; align-items: center; justify-content: center;
  z-index: 10;
}
.wv2-modal-dim { position: absolute; inset: 0; background: rgba(0,0,0,0.55); }

.wv2-winner-card {
  position: relative;
  width: calc(100% - 32px); max-width: 380px;
  border-radius: 20px; overflow: hidden;
  border: 2px solid var(--wv2-accent);
  animation: wv2-modal-in 0.4s cubic-bezier(0.2, 0.8, 0.3, 1);
}
@keyframes wv2-modal-in {
  from { transform: scale(0.9); opacity: 0; }
  to   { transform: scale(1); opacity: 1; }
}
.wv2-winner-bg { position: absolute; inset: 0; background: ${c.deepCharcoal}; }
.wv2-winner-bg img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0.9; }
.wv2-winner-bg-grad {
  position: absolute; inset: 0;
  background: linear-gradient(to bottom right, rgba(0,0,0,0) 0%, rgba(0,0,0,0.75) 100%);
}
.wv2-winner-bg .wv2-confetti { position: absolute; inset: 0; }
.wv2-winner-content { position: relative; display: flex; flex-direction: column; gap: 7px; padding: 24px 0 22px; }
.wv2-winner-top { display: flex; align-items: center; }
.wv2-winner-trophy-wrap { width: 129px; display: flex; justify-content: center; flex: none; }
.wv2-winner-trophy { width: 114px; height: 153px; object-fit: contain; transform: rotate(-5.96deg); }
.wv2-winner-heading { flex: 1; display: flex; flex-direction: column; align-items: center; }
.wv2-winner-wehavea { font-size: 23px; font-weight: 700; letter-spacing: -1.15px; color: #fff; }
.wv2-winner-winner { font-size: 44px; font-weight: 900; letter-spacing: -2.2px; color: var(--wv2-accent); line-height: 1; white-space: nowrap; }
.wv2-winner-congrats { font-size: 15px; letter-spacing: -0.75px; color: #fff; text-align: center; width: 160px; margin-top: 4px; }
.wv2-winner-bottom { display: flex; flex-direction: column; align-items: center; gap: 8px; }
.wv2-winner-latest { font-size: 19px; font-weight: 700; color: #fff; }
.wv2-winner-pill {
  display: flex; align-items: center; gap: 11px;
  height: 72px; padding: 0 20px 0 13px;
  border-radius: 999px;
  background: ${c.gunmetal};
  border: 2px solid var(--wv2-accent);
  max-width: calc(100% - 40px);
}
.wv2-winner-avatar { width: 51px; height: 51px; border-radius: 50%; object-fit: cover; flex: none; }
.wv2-winner-initials {
  width: 51px; height: 51px; border-radius: 50%; flex: none;
  background: var(--wv2-accent-35);
  display: flex; align-items: center; justify-content: center;
  font-size: 24px; font-weight: 700; color: #fff;
}
.wv2-winner-id { display: flex; flex-direction: column; gap: 2px; color: #fff; overflow: hidden; }
.wv2-winner-name { font-size: 20px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wv2-winner-loc { font-size: 20px; font-weight: 400; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wv2-winner-meta { display: flex; flex-direction: column; gap: 3px; text-align: center; color: #fff; }
.wv2-winner-awarded { font-size: 16px; }
.wv2-winner-keepgoing { font-size: 16px; font-weight: 700; }
.wv2-modal-close {
  position: absolute; top: 12px; right: 12px;
  width: 36px; height: 36px; border-radius: 50%;
  background: ${c.gunmetal};
  display: flex; align-items: center; justify-content: center;
  z-index: 3;
}
.wv2-modal-close .wv2-ic { width: 11px; height: 11px; color: #fff; }

/* Draw-on checkmark strokes. */
.wv2-check-circle {
  stroke-dasharray: 1; stroke-dashoffset: 1;
  animation: wv2-draw 0.5s ease-in-out forwards;
}
.wv2-check-mark {
  stroke-dasharray: 1; stroke-dashoffset: 1;
  animation: wv2-draw 0.35s ease-out 0.4s forwards;
}
@keyframes wv2-draw { to { stroke-dashoffset: 0; } }

/* ═══ How it works ═══ */

/* 3.3.9: sits on the same gunmetal as the dashboard drawer (was the near-black
   panel colour, which read as a different surface when the two screens swapped). */
.wv2-hiw { background: ${c.gunmetal}; }
.wv2-hiw-stack { display: flex; flex-direction: column; gap: 12px; padding-top: 18px; }
.wv2-hiw-strip {
  height: 39px; background: rgba(255,255,255,0.5);
  display: flex; align-items: center; justify-content: center;
  font-size: 26px; font-weight: 900; letter-spacing: -0.78px; color: ${c.gunmetal};
}
.wv2-hiw-items { display: flex; flex-direction: column; gap: 14px; padding: 0 26px; }
.wv2-hiw-item { display: flex; gap: 9px; color: #fff; }
.wv2-hiw-item-num { font-size: 18px; font-weight: 900; flex: none; }
.wv2-hiw-item-col { display: flex; flex-direction: column; gap: 2px; }
.wv2-hiw-item-title { font-size: 18px; font-weight: 900; }
.wv2-hiw-item-body { font-size: 16px; }
.wv2-hiw-tagline {
  font-size: 20px; font-weight: 700; letter-spacing: -0.6px; color: #fff;
  text-align: center; padding: 22px 40px 0;
}
/* 2.9.6: the CTA carries its own bottom padding — the removed "Privacy
   choices" fine print (margin: 18px auto 30px) had been supplying ALL the
   spacing under the button. */
.wv2-hiw-cta { padding: 20px 28px 30px; }

/* Delete-my-data confirmation dialog (raised by the privacy page's delete
   bridge — see renderOptOutDialog). */
.wv2-optout-card {
  position: relative;
  width: calc(100% - 48px); max-width: 340px;
  border-radius: 20px;
  background: ${c.deepCharcoal};
  border: 1px solid rgba(255,255,255,0.12);
  padding: 22px;
  display: flex; flex-direction: column; align-items: center; gap: 14px;
  text-align: center;
  animation: wv2-modal-in 0.2s ease;
}
.wv2-optout-title { font-size: 18px; font-weight: 900; color: #fff; }
.wv2-optout-body { font-size: 14px; color: rgba(255,255,255,0.75); }
.wv2-optout-error { font-size: 13px; color: #ff6b63; }
.wv2-optout-success { font-size: 18px; font-weight: 700; color: #fff; padding: 24px 0; }
.wv2-pill-destructive { background: #ff6b63; margin-top: 4px; }
.wv2-optout-cancel {
  background: none; border: none; cursor: pointer; padding: 6px 10px;
  font-size: 14px; color: ${c.textTertiary}; text-decoration: underline;
}
.wv2-optout-cancel:disabled { cursor: default; opacity: 0.5; }

/* ═══ In-experience legal overlay (Official Rules / Privacy Policy) ═══
   2.9.5: legal documents load in an iframe INSIDE the drawer/lightbox
   instead of a new tab. Full-surface layer, slim gunmetal header, white
   document area; the veil covers the frame while it loads and becomes the
   "Open in new tab" fallback if the load never lands (publisher CSP). */
.wv2-legal-overlay {
  position: absolute; inset: 0; z-index: 14;
  display: flex; flex-direction: column;
  background: ${c.gunmetal};
  animation: wv2-legal-in 0.25s ease;
}
@keyframes wv2-legal-in {
  from { transform: translateY(24px); opacity: 0; }
  to   { transform: none; opacity: 1; }
}
.wv2-legal-overlay-header {
  flex: none;
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px; padding: 14px 16px 12px 20px;
}
.wv2-legal-overlay-title {
  font-size: 17px; font-weight: 800; letter-spacing: -0.4px; color: #fff;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.wv2-legal-overlay-body { position: relative; flex: 1; min-height: 0; background: #fff; }
.wv2-legal-overlay-frame { display: block; width: 100%; height: 100%; border: 0; }
.wv2-legal-overlay-veil {
  position: absolute; inset: 0; z-index: 1;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 14px; padding: 24px; text-align: center;
  background: ${c.gunmetal};
}
.wv2-legal-overlay-fallback-text { font-size: 14px; color: rgba(255,255,255,0.75); }
.wv2-legal-overlay-fallback-link {
  font-size: 15px; font-weight: 700; color: var(--wv2-accent); text-decoration: underline;
}

/* ═══ Winner prize-claim flow (splash → form → confirmation) ═══
   Ported from iOS WINRV2Claim.swift (Joe's Light variant, 1pt = 1px). */

.wv2-claim-screen { background: ${c.deepCharcoal}; }
.wv2-claim-stack { display: flex; flex-direction: column; padding-top: 18px; }

/* Claim-flow header: publisher logo centered, X close only (no "?"). */
.wv2-claim-header {
  position: relative; flex: none;
  display: flex; align-items: center; justify-content: center;
  padding: 0 56px; min-height: 60px;
}
.wv2-claim-close { position: absolute; right: 20px; top: 50%; transform: translateY(-50%); }

/* Splash: trophy over the gold-sparkle art. */
.wv2-claim-trophy-art {
  position: relative; height: 280px; margin-top: 4px;
  display: flex; align-items: center; justify-content: center;
}
.wv2-claim-trophy-bg {
  position: absolute; left: 50%; top: 50%;
  width: 300px; height: 260px; object-fit: cover;
  transform: translate(-50%, -50%) rotate(-2deg);
}
.wv2-claim-trophy { position: relative; height: 230px; object-fit: contain; }

.wv2-claim-congrats {
  font-size: 34px; font-weight: 900; letter-spacing: -1px; color: #fff;
  text-align: center; padding: 2px 20px 0; white-space: nowrap;
}
@media (max-width: 379px) { .wv2-claim-congrats { font-size: 28px; } }
.wv2-claim-latest {
  font-size: 17px; font-weight: 900; letter-spacing: -0.4px;
  color: var(--wv2-accent); text-align: center;
}
.wv2-claim-youve-won { font-size: 14px; color: #fff; text-align: center; margin: 18px 0 8px; }

/* Full-width white strip with the prize-derived headline. */
.wv2-claim-strip {
  background: #fff; color: ${c.gunmetal};
  font-size: 28px; font-weight: 900; letter-spacing: -0.8px;
  text-align: center; padding: 14px 16px;
}
@media (max-width: 379px) { .wv2-claim-strip { font-size: 22px; } }

.wv2-claim-body-copy { font-size: 15px; color: #fff; text-align: center; padding: 16px 30px 0; }

/* Dark info card with a leading icon (shield/mail) — splash + confirmation. */
.wv2-claim-info-card {
  display: flex; align-items: center; gap: 14px;
  margin: 14px 22px 0; padding: 14px 18px;
  border-radius: 12px; background: rgba(255,255,255,0.08);
  text-align: left;
}
.wv2-claim-shield { width: 24px; height: 28px; color: var(--wv2-accent); flex: none; }
.wv2-claim-shield svg { width: 100%; height: 100%; }
.wv2-claim-info-text { font-size: 13px; color: #fff; }

.wv2-claim-cta { padding: 20px 30px 30px; }

/* 2.9.4 celebration burst (Joe's frames): the one-shot confetti-burst GIF
   centered on its positioned parent — the splash mounts it on the trophy
   art, the confirmation on the gold keepsake card. The looping field itself
   is the shared .wv2-confetti canvas appended at screen level (absolute
   inset 0, pointer-events none). */
.wv2-splash-burst {
  position: absolute; left: 50%; top: 50%;
  width: 300px; height: 300px;
  transform: translate(-50%, -50%);
  pointer-events: none; z-index: 1;
}

/* Stepped form (WINRV2ClaimSteps): gold-sparkle full-bleed backdrop (406px)
   fading into the dark body, per the frames. */
.wv2-claim-form-bg { position: absolute; top: 0; left: 0; right: 0; height: 406px; overflow: hidden; }
.wv2-claim-form-bg img { width: 100%; height: 100%; object-fit: cover; }
.wv2-claim-form-bg-grad {
  position: absolute; inset: 0;
  background: linear-gradient(to bottom,
    rgba(11, 13, 18, 0.1) 5%,
    rgba(11, 13, 18, 0.6) 60%,
    ${c.deepCharcoal} 100%);
}

.wv2-claim-flow { position: relative; height: 100%; display: flex; flex-direction: column; padding-top: 18px; }
.wv2-claim-back { position: absolute; left: 20px; top: 50%; transform: translateY(-50%); background: rgba(11, 13, 18, 0.85); }

/* "STEP N OF 3" + the row of 3 dots connected by accent lines: filled up to
   the current step, outlined after it. Removed on the review screen. */
.wv2-step-indicator { display: flex; flex-direction: column; align-items: center; gap: 12px; padding-top: 8px; flex: none; }
.wv2-step-indicator.wv2-step-indicator-hidden { display: none; }
.wv2-step-label { font-size: 17px; font-weight: 600; letter-spacing: -0.85px; color: #fff; }
.wv2-step-dots { display: flex; align-items: center; }
.wv2-step-dot {
  width: 14px; height: 14px; border-radius: 50%;
  border: 1.5px solid var(--wv2-accent);
  background: rgba(11, 13, 18, 0.6);
  transition: background 0.3s ease;
}
.wv2-step-dot.wv2-filled { background: var(--wv2-accent); }
.wv2-step-line { width: 29px; height: 1.5px; background: var(--wv2-accent); }

/* Pages viewport: steps slide horizontally beneath the fixed chrome (push
   left on advance, push right on back). */
.wv2-claim-pages { position: relative; flex: 1; overflow: hidden; }
.wv2-claim-page {
  position: absolute; inset: 0;
  overflow-y: auto; overflow-x: hidden;
  scrollbar-width: none; -ms-overflow-style: none;
  overscroll-behavior: contain;
}
.wv2-claim-page::-webkit-scrollbar { display: none; }
.wv2-page-in-right { animation: wv2-slide-in-right 0.3s ease-in-out; }
.wv2-page-in-left { animation: wv2-slide-in-left 0.3s ease-in-out; }
.wv2-page-out-left { animation: wv2-slide-out-left 0.3s ease-in-out forwards; pointer-events: none; }
.wv2-page-out-right { animation: wv2-slide-out-right 0.3s ease-in-out forwards; pointer-events: none; }
@keyframes wv2-slide-in-right { from { transform: translateX(100%); } to { transform: translateX(0); } }
@keyframes wv2-slide-in-left { from { transform: translateX(-100%); } to { transform: translateX(0); } }
@keyframes wv2-slide-out-left { from { transform: translateX(0); } to { transform: translateX(-100%); } }
@keyframes wv2-slide-out-right { from { transform: translateX(0); } to { transform: translateX(100%); } }

/* Step page scaffold: Inter-Black 27 title, Inter-Medium 18 subtitle,
   content, accent CTA pill (50% while the step is invalid). */
.wv2-step-stack { display: flex; flex-direction: column; padding: 0 28px 34px; }
.wv2-step-title {
  font-size: 27px; font-weight: 900; letter-spacing: -0.81px; color: #fff;
  text-align: center; padding-top: 24px;
}
.wv2-step-subtitle { font-size: 18px; font-weight: 500; letter-spacing: -0.54px; color: #fff; text-align: center; padding-top: 7px; }
.wv2-step-cta { padding: 21px 12px 0; }

/* Claim-step fields per the frames: #212832 fill, #3D424B 1px border, r10,
   59px box, 20px input text, 12px label. */
.wv2-step-fields { display: flex; flex-direction: column; gap: 21px; padding: 34px 12px 0; }
.wv2-step-fields-address { padding-top: 28px; }
.wv2-sf { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.wv2-sf-label { font-size: 12px; color: #fff; padding-left: 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wv2-sf-input {
  height: 59px; padding: 0 25px; border-radius: 10px;
  background: #212832; border: 1px solid #3d424b;
  font-family: ${V2_INTER}; font-size: 20px; color: #fff;
  outline: none; width: 100%;
}
.wv2-sf-input:focus { border-color: rgba(255,255,255,0.45); }
.wv2-sf-locked {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  height: 59px; padding: 0 25px; border-radius: 10px;
  background: #212832; border: 1px solid #3d424b;
}
.wv2-sf-locked-value { font-size: 20px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wv2-sf-dim { color: rgba(255,255,255,0.3); }
.wv2-sf-row { display: flex; align-items: flex-start; gap: 13px; }
.wv2-sf-state { flex: 1 1 auto; min-width: 0; }
/* Zip fix (2.9): the old 101px box minus the shared 25px input padding left
   ~51px of content — five digits at 20px were clipped. A slightly wider
   fixed basis + reduced padding gives the digits room without letting the
   state select starve it. */
.wv2-sf-zip { flex: 0 0 118px; width: 118px; }
.wv2-sf-zip .wv2-sf-input { padding: 0 16px; }
.wv2-sf-select-wrap { position: relative; }
.wv2-sf-select {
  appearance: none; -webkit-appearance: none;
  height: 59px; width: 100%; padding: 0 44px 0 25px; border-radius: 10px;
  background: #212832; border: 1px solid #3d424b;
  font-family: ${V2_INTER}; font-size: 20px; color: #fff;
  outline: none; cursor: pointer;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.wv2-sf-select.wv2-placeholder { color: rgba(255,255,255,0.3); }
/* The dropdown list renders natively (light) — keep its options legible. */
.wv2-sf-select option { color: ${c.gunmetal}; background: #fff; }
.wv2-sf-chevron { width: 13px; height: 9px; color: rgba(255,255,255,0.7); flex: none; }
.wv2-sf-select-wrap .wv2-sf-chevron { position: absolute; right: 25px; top: 50%; transform: translateY(-50%); pointer-events: none; }

/* Places address-autocomplete dropdown (only when sdkConfig.placesApiKey is
   set): anchored under the street field, same dark fill/border family as the
   claim fields, with the required "powered by Google" attribution line. */
.wv2-places-anchor { position: relative; }
.wv2-places-dd {
  position: absolute; top: calc(100% + 4px); left: 0; right: 0; z-index: 40;
  background: #212832; border: 1px solid #3d424b; border-radius: 10px;
  overflow: hidden; box-shadow: 0 10px 24px rgba(0,0,0,0.5);
}
.wv2-places-item {
  padding: 13px 25px; font-size: 15px; color: #fff; cursor: pointer;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.wv2-places-item:hover, .wv2-places-item.wv2-active { background: rgba(255,255,255,0.08); }
.wv2-places-attrib {
  padding: 6px 25px 9px; font-size: 11px; color: rgba(255,255,255,0.45);
  text-align: right;
}

/* Step 3: 242px circular preview with accent ring + camera badge breaking
   the bottom-right edge, UPLOAD/TAKE PHOTO outline buttons. */
.wv2-step3 { display: flex; flex-direction: column; align-items: center; padding-top: 26px; }
.wv2-claim-avatar {
  position: relative; width: 242px; height: 242px; border-radius: 50%;
  background: ${c.gunmetal};
  border: 2px solid var(--wv2-accent);
  margin-bottom: 19px;
}
.wv2-claim-avatar-img { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
.wv2-claim-avatar-person {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: 110px; height: 110px; color: rgba(255,255,255,0.18);
}
.wv2-claim-avatar-badge {
  position: absolute; right: -6px; bottom: -2px;
  width: 80px; height: 80px; border-radius: 50%;
  background: ${c.deepCharcoal};
  border: 2.2px solid var(--wv2-accent);
  display: flex; align-items: center; justify-content: center;
}
.wv2-claim-badge-camera { width: 40px; height: 32px; color: #fff; }
.wv2-photo-btns { display: flex; flex-direction: column; gap: 12px; width: 277px; max-width: 100%; }
.wv2-photo-btn {
  display: flex; align-items: center; gap: 20px;
  height: 47px; padding-left: 30px; border-radius: 10px;
  border: 1px solid rgba(255,255,255,0.6); color: #fff;
  font-size: 22px; font-weight: 600; letter-spacing: -0.66px;
  text-align: left; white-space: nowrap;
}
.wv2-photo-btn-ic { width: 22px; height: 24px; flex: none; }
.wv2-photo-note { font-size: 12px; color: #fff; text-align: center; padding-top: 9px; line-height: 1.5; }

/* Step 4: story text area + "Share on Social Media:" glyph row. */
.wv2-step4 { display: flex; flex-direction: column; padding-top: 29px; }
.wv2-story-input {
  width: 100%; height: 215px; padding: 16px 25px; border-radius: 10px;
  background: #212832; border: 1px solid #3d424b;
  font-family: ${V2_INTER}; font-size: 20px; color: #fff; line-height: 1.35;
  outline: none; resize: none; display: block;
}
.wv2-story-input::placeholder { color: rgba(255,255,255,0.6); }
.wv2-story-input:focus { border-color: rgba(255,255,255,0.45); }
.wv2-social { display: flex; flex-direction: column; align-items: center; gap: 15px; padding: 38px 0 17px; }
.wv2-social-title { font-size: 18px; font-weight: 500; letter-spacing: -0.54px; color: #fff; }
.wv2-social-row { display: flex; justify-content: center; gap: clamp(12px, 4vw, 26px); }
.wv2-social-btn { width: 48px; height: 48px; color: #fff; flex: none; }
.wv2-social-glyph { display: block; width: 100%; height: 100%; }

/* "Copied! Paste it in your post" toast — the honest clipboard fallback on
   the post-submit share step (no Web Share API available). */
.wv2-share-toast {
  position: absolute; left: 50%; bottom: 28px;
  transform: translate(-50%, 8px);
  padding: 10px 18px; border-radius: 999px;
  background: rgba(0,0,0,0.85); color: #fff;
  font-size: 14px; font-weight: 700; white-space: nowrap;
  opacity: 0; pointer-events: none;
  transition: opacity 0.25s ease, transform 0.25s ease;
  z-index: 5;
}
.wv2-share-toast.wv2-visible { opacity: 1; transform: translate(-50%, 0); }

/* Review ("ALMOST DONE!", 2.9.4): ONE optional likeness consent, inline
   error, and the gunmetal "secure and encrypted" lock note under the CTA.
   The "Official Rules • Privacy Policy" links row is GONE (Joe's updated
   frames) — the capture screen's inline disclaimer links carry the legal
   surface. */
.wv2-review { display: flex; flex-direction: column; padding: 44px 12px 12px; }
.wv2-consents { display: flex; flex-direction: column; gap: 32px; }
.wv2-consent-row { display: flex; align-items: flex-start; gap: 12px; text-align: left; }
.wv2-consent-box {
  width: 24px; height: 24px; border-radius: 5px; flex: none;
  background: rgba(255,255,255,0.07);
  border: 1.5px solid rgba(255,255,255,0.4);
  display: flex; align-items: center; justify-content: center;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.wv2-consent-box svg { opacity: 0; transition: opacity 0.15s ease; }
.wv2-consent-box.wv2-consent-on { background: var(--wv2-accent); border-color: var(--wv2-accent); }
.wv2-consent-box.wv2-consent-on svg { opacity: 1; }
.wv2-consent-text { font-size: 16px; color: #fff; line-height: 1.35; }
.wv2-consent-em { text-decoration: underline; font-weight: 700; }
.wv2-claim-error {
  font-size: 13px; font-weight: 600; color: #ff7366;
  text-align: center; padding: 14px 12px 0;
}
.wv2-review-lock {
  display: flex; align-items: center; gap: 20px;
  margin: 30px 12px 0; padding: 16px 25px;
  border-radius: 10px; background: ${c.gunmetal};
  font-size: 14px; color: #fff; text-align: left;
}
.wv2-review-lock-ic { width: 20px; height: 26px; color: var(--wv2-accent); flex: none; }

/* Confirmation — gold-sparkle backdrop behind the header/title fading into
   the dark body (shorter than the stepped form's), accent-ringed mail
   circle on the "3-5 Business Days" card. */
.wv2-claim-done-bg { height: 250px; }
.wv2-claim-done-title {
  font-size: 26px; font-weight: 900; letter-spacing: -0.7px; color: #fff;
  text-align: center; padding: 20px 30px 0;
}
.wv2-claim-done-sub { font-size: 15px; color: rgba(255,255,255,0.85); text-align: center; padding: 8px 34px 0; }
/* 2.9.4 (Joe's frame 5386:5807): the "3-5 Business Days" card is a SOLID
   dark gunmetal card with a subtle border (the shared translucent info-card
   look stays on the splash's shield card). */
.wv2-claim-done-card {
  background: ${c.gunmetal};
  border: 1px solid rgba(255,255,255,0.12);
}
.wv2-claim-mail-ring {
  width: 54px; height: 54px; border-radius: 50%; flex: none;
  border: 2px solid var(--wv2-accent);
  background: rgba(255,255,255,0.05);
  display: flex; align-items: center; justify-content: center;
}
.wv2-claim-info-card .wv2-claim-mail { width: 28px; height: 22px; color: var(--wv2-accent); flex: none; }
.wv2-claim-mail svg { display: block; width: 100%; height: 100%; }
.wv2-claim-mail-col { display: flex; flex-direction: column; gap: 1px; }
.wv2-claim-mail-line { font-size: 14px; color: #fff; }
.wv2-claim-mail-days { font-size: 18px; font-weight: 900; color: var(--wv2-accent); }

/* The gold OFFICIAL WINNER keepsake card: cream/gold gradient, small trophy
   breaking the top border, serif name, award month + claim number. */
.wv2-gold-card {
  position: relative; margin: 40px 34px 0;
  border-radius: 14px;
  background: linear-gradient(to bottom, #fffaeb, #f2e0ad);
  border: 2px solid #d4ad47;
}
.wv2-gold-trophy {
  position: absolute; top: -27px; left: 50%; transform: translateX(-50%);
  height: 54px; object-fit: contain;
}
.wv2-gold-official {
  display: flex; justify-content: space-between;
  padding: 18px 26px 0;
  /* 2.9.4: OFFICIAL / WINNER in the publisher accent (was fixed gold). */
  font-size: 16px; font-weight: 900; letter-spacing: 0.5px; color: var(--wv2-accent);
}
.wv2-gold-name {
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 30px; font-weight: 900; color: #1a1712;
  text-align: center; padding: 6px 20px 0;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.wv2-gold-loc { font-size: 14px; color: #737373; text-align: center; margin-top: 4px; }
.wv2-gold-meta {
  font-size: 11px; font-weight: 700; letter-spacing: 1.1px; color: #b88c29;
  text-align: center; padding: 8px 12px 20px;
}
.wv2-claim-done-cta { padding: 30px 30px 34px; }

/* ═══ Loading / empty states ═══ */

.wv2-center-state {
  flex: 1; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 12px;
  padding: 24px; text-align: center;
}
.wv2-empty-title { font-size: 20px; font-weight: 700; color: #fff; }
.wv2-empty-sub { font-size: 14px; color: ${c.textTertiary}; }
.wv2-empty-cta { width: 220px; margin-top: 12px; }
/* Longer body copy on the dedicated failure states (geo / session expired). */
.wv2-state-body { max-width: 40ch; line-height: 1.5; }

/* Cold-start SKELETON — a pulsing block-out of the real dashboard layout in
   the drawer's own gunmetal, replacing the old spinner + "Loading…".
   ONE shared pulse on the wrapper (not per block) so the whole thing reads as
   a single surface breathing rather than a field of blinking rectangles. */
.wv2-skeleton { overflow: hidden; }
.wv2-sk-pulse {
  display: flex; flex-direction: column; gap: 15px;
  animation: wv2-sk-breathe 900ms ease-in-out infinite alternate;
}
@keyframes wv2-sk-breathe { from { opacity: 0.45; } to { opacity: 0.85; } }
@media (prefers-reduced-motion: reduce) {
  .wv2-sk-pulse { animation: none; opacity: 0.65; }
}
.wv2-sk-block { background: rgba(255,255,255,0.08); border-radius: 6px; flex: none; }
.wv2-sk-header { display: flex; align-items: center; justify-content: space-between; padding: 0 20px; }
.wv2-sk-circle { width: 36px; height: 36px; border-radius: 50%; }
.wv2-sk-logo { width: 140px; height: 34px; }
.wv2-sk-card { height: 200px; margin: 15px 22px 0; border-radius: 10px; }
.wv2-sk-rail { display: flex; justify-content: space-between; padding: 0 22px; }
.wv2-sk-tile { width: 106px; height: 134px; border-radius: 10px; }
.wv2-sk-bar { height: 71px; border-radius: 0; }
.wv2-sk-pill-wrap { padding: 0 30px; }
.wv2-sk-pill { height: 54px; border-radius: 27px; }

/* ═══ Desktop lightbox (>= 900px), 2.9.2 ═══
   Ported 1:1 from Joe's Figma (lV9ySLxVv4rQIxqVU19FpB, page "Prototypes -
   Desktop Web"): frame "WINR LIGHTBOX DAY 1" 5530:19715 (748x598, email
   capture) + frame "Modal" 5521:12279 (748x696, how-it-works).
   Card spec: 748px wide, radius 30, 4px border in the PUBLISHER accent
   (--wv2-accent — never a hard-coded color), 0 0 40px rgba(0,0,0,0.5)
   shadow, auto height (content-sized) over the dimmed backdrop.
   Everything below 900px is untouched. */
@media (min-width: 900px) {
  .wv2-sheet {
    width: min(748px, calc(100vw - 64px));
    height: auto;
    max-height: calc(100vh - 64px);
    max-height: calc(100dvh - 64px);
    min-height: 460px;
    display: flex; flex-direction: column;
    border-radius: 30px;
    border: 4px solid var(--wv2-accent);
    box-shadow: 0 0 40px rgba(0, 0, 0, 0.5);
  }
  /* Screens size to their content inside the auto-height card. */
  .wv2-sheet > .wv2-screen { height: auto; flex: 1 1 auto; min-height: 0; }
  /* EXCEPTION: the stepped claim form slides absolutely-positioned pages
     inside a flex:1 viewport, which needs a definite height — that screen
     keeps a fixed card height (the 696px Figma modal frame). */
  .wv2-sheet:has(.wv2-claim-flow),
  .wv2-sheet.wv2-claim-open {
    height: min(696px, calc(100vh - 64px));
    height: min(696px, calc(100dvh - 64px));
  }

  /* TOP UI inset per the Figma frames. */
  .wv2-header { padding: 0 31px; }

  /* Capture ("Avafli LIGHTBOX DAY 1" 5530:19715): 49px Inter-Black title,
     18px semibold sub, full-width 49px white prize strip at 27px, the form
     a centered 374px column, 360px CTA pill. */
  .wv2-capture-stack { gap: 20px; padding-top: 22px; }
  .wv2-capture-titles { gap: 15px; }
  .wv2-capture-title { font-size: 49px; letter-spacing: -1.47px; line-height: 0.91; }
  .wv2-capture-sub { font-size: 18px; font-weight: 600; letter-spacing: -0.54px; }
  .wv2-prize-strip { padding: 10px 12px; }
  .wv2-prize-strip-cash { font-size: 27px; letter-spacing: -0.81px; }
  .wv2-prize-strip-title { font-size: 27px; letter-spacing: -0.81px; }
  .wv2-prize-strip-value { font-size: 18px; }
  .wv2-sponsor { font-size: 13px; }
  .wv2-capture-form { width: 374px; padding: 0; margin: 0 auto; gap: 15px; }
  .wv2-capture-form .wv2-pill { width: 360px; margin: 0 auto; }
  .wv2-capture-disclaimer { padding: 0 52px; }
  /* The lightbox card is content-sized (height: auto), so the mobile drawer's
     margin-top: auto bottom-anchor resolves to 0 here — no huge void. Give
     the legal block deliberate breathing room under the CTA instead. */
  .wv2-capture-legal { margin-top: 14px; padding-bottom: 30px; }

  /* Dashboard — scaled for the 748px card (no dedicated Figma frame; same
     proportional widening as 2.9, margins matched to the 31px header). */
  .wv2-dash-body { gap: 18px; }
  .wv2-prize-card { margin: 0 31px; height: 236px; }
  .wv2-prize-card.wv2-prize-card-art { height: auto; }
  .wv2-ph-cash-win { font-size: 50px; }
  .wv2-ph-prize-title { font-size: 32px; }
  .wv2-rail { padding: 0 34px 12px; gap: 14px; }
  .wv2-dash-notice { margin: 0 31px; }
  .wv2-dash-footer .wv2-pill-wrap { padding: 0 48px; }

  /* How it works ("Modal" 5521:12279): 70px strip at 35px Inter-Black,
     656px item column (36px titles / 20px body), 28px ACCENT tagline,
     343px CTA pill. */
  .wv2-hiw-strip { height: 70px; font-size: 35px; letter-spacing: -1.05px; }
  /* 2.9.6: vertical rhythm restored after the "Privacy choices" fine print
     was removed (its margins had been supplying the bottom spacing, and the
     auto-height card ended nearly flush with the CTA): roomier gaps between
     the numbered steps, clear air around the tagline warning line, and
     generous bottom padding under the CTA — matching the capture screen's
     breathing room (.wv2-capture-legal) in the same lightbox. */
  .wv2-hiw-items { padding: 0 46px; gap: 22px; }
  .wv2-hiw-item { gap: 9px; }
  .wv2-hiw-item-num, .wv2-hiw-item-title { font-size: 36px; letter-spacing: -1.08px; line-height: 1.31; }
  .wv2-hiw-item-body { font-size: 20px; line-height: 1.31; }
  .wv2-hiw-tagline { font-size: 28px; letter-spacing: -0.84px; color: var(--wv2-accent); padding: 40px 17px 8px; }
  .wv2-hiw-cta { padding: 22px 44px 40px; }
  .wv2-hiw-cta .wv2-pill { width: 343px; margin: 0 auto; }

  /* Winner claim flow */
  .wv2-step-stack { padding: 0 44px 40px; }
  .wv2-step-title { font-size: 30px; }
  .wv2-claim-strip { font-size: 32px; }
  .wv2-claim-congrats { font-size: 38px; }
  .wv2-claim-cta { padding: 20px 44px 34px; }
  .wv2-claim-done-cta { padding: 30px 44px 34px; }

  /* Skeleton mirrors the dashboard's wider margins. */
  .wv2-sk-card { margin: 15px 31px 0; height: 236px; }
  .wv2-sk-rail { padding: 0 31px; }
}
`;
}
