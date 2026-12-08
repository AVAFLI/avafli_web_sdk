import { DailyEntryGrant, PresentationOptions } from '../../types';
import { logger } from '../../services/logger';
import { analyticsAdapter } from '../../services/analytics';
import { DismissReason, V2ExperienceController, V2State } from './controller';
import {
  renderCapture,
  renderCodeEntry,
  renderEmailVerify,
  renderClaimCode,
  renderClaimConfirmation,
  renderClaimSteps,
  renderDashboard,
  renderEmpty,
  renderGeoBlocked,
  renderHowItWorks,
  renderLegalOverlay,
  renderLoading,
  renderOptOutDialog,
  renderSessionExpired,
  renderWinnerModal,
  renderWinnerShare,
  renderWinnerSplash,
} from './screens';
import { v2Styles } from './v2-styles';
import { accentAlpha, contrastingMark, ensureV2Fonts, resolveAccent } from './v2-theme';
import { attachKeyboardAvoidance, KeyboardAvoidanceHandle } from './keyboard';

/**
 * Root of the V2 experience — the web equivalent of iOS WINRV2ExperienceRoot.
 *
 * Renders everything inside a SHADOW ROOT so host-page CSS can't break the
 * experience (and V2 CSS can't leak out). Responsive presentation:
 *  - < 768px: bottom drawer (flush to bottom/sides, top corners 30px, ~90%
 *    viewport height, dim backdrop, slide-up) — exactly like iOS.
 *  - >= 768px: the SAME content as a centered modal card (max-width ~440px,
 *    rounded 24px, scale/fade in). Handled purely in CSS (v2-styles.ts).
 */
export class AvafliV2Experience {
  private host: HTMLElement | null = null;
  private previousBodyOverflow = '';
  private overlay: HTMLElement | null = null;
  private sheet: HTMLElement | null = null;
  private modalHost: HTMLElement | null = null;
  private escapeHandler: ((e: KeyboardEvent) => void) | null = null;
  private keyboard: KeyboardAvoidanceHandle | null = null;

  private winnerOpen = false;

  // present() settlement: resolves with the grant when a claim succeeded, or
  // null when the user dismissed without one. Never rejects on plain dismissal.
  private settled = false;
  private resolvePresent?: (value: DailyEntryGrant | null) => void;
  private lastGrant: DailyEntryGrant | null = null;

  constructor(
    private controller: V2ExperienceController,
    private options: PresentationOptions = {}
  ) {}

  /** Mount + animate in, then run the controller's load/auto-claim flow. */
  public present(container?: HTMLElement): Promise<DailyEntryGrant | null> {
    return new Promise((resolve) => {
      this.resolvePresent = resolve;
      ensureV2Fonts();
      this.mount(container);

      this.controller.onChange = (state) => this.renderState(state);
      this.controller.onDismissRequest = (reason) => this.dismiss(reason ?? 'user');
      this.controller.onComplete = (grant) => {
        this.lastGrant = grant;
        this.options.onComplete?.(grant);
      };

      // One more chance to have the prize art decoded before the card paints
      // — normally already warm (the SDK warms it at registration/refresh),
      // but a drawer opened before that landed still benefits.
      this.controller.prewarmPublisherArt();

      // Cache-first render: when a cached giveaway + persisted streak exist
      // (and the user has consented), paint the REAL dashboard as the very
      // first frame instead of sitting on the skeleton for the sequential
      // registerDevice → getActiveGiveaway → claim round-trips. load() then
      // reconciles in place. Synchronous, and it mutates state without
      // transitioning, so the renderState() below is still the only paint.
      this.controller.hydrateFromCache();

      this.renderState(this.controller.state);
      void this.controller.load();
    });
  }

  /**
   * Tear the experience down. Every dismissal path funnels through here —
   * the controller's X / GOT IT / RETURN TO APP (`'user'`), the backdrop and
   * Escape (`'user'`), the empty / geo-blocked close buttons (`'user'`), the
   * post-deletion auto-close (`'deleted'`) and `Avafli.dismiss()` (`'host'`)
   * — and `avafli_modal_dismissed` is emitted here, exactly once: the guard
   * below makes a second call on a closing drawer a no-op.
   */
  public dismiss(reason: DismissReason = 'user'): void {
    if (!this.host || !this.overlay) return;
    logger.debug('Dismissing Avafli V2 experience', { reason });
    analyticsAdapter.track('avafli_modal_dismissed', { reason });
    // A pending Day 2+ auto-reveal must not fire against a torn-down DOM.
    this.controller.cancelAutoReveal();
    // 2.9: a story typed on the post-submit share step is never lost — every
    // dismissal path (X, backdrop, Escape) funnels through here, and the
    // flush is a guarded no-op when nothing was typed or it already went.
    this.controller.flushClaimStory();
    // 2.9.5: detach the legal overlay's delete bridge (window message
    // listener) so nothing outlives the experience. No-op when closed.
    this.controller.closeLegalOverlay();
    this.overlay.classList.remove('wv2-open');
    this.overlay.classList.add('wv2-closing');
    if (this.escapeHandler) {
      document.removeEventListener('keydown', this.escapeHandler);
      this.escapeHandler = null;
    }
    // Detach the visualViewport/focus listeners so nothing outlives the
    // experience and no stale keyboard inset survives a re-present.
    this.keyboard?.detach();
    this.keyboard = null;
    const host = this.host;
    this.host = null;
    document.body.style.overflow = this.previousBodyOverflow;
    setTimeout(() => {
      host.remove();
      if (!this.settled) {
        this.settled = true;
        this.resolvePresent?.(this.lastGrant);
      }
      this.options.onClose?.();
    }, 400);
  }

  // ─── Mounting ───

  private mount(container?: HTMLElement): void {
    // Lock the host page's scroll while the experience is open — without this,
    // wheel/keyboard scrolling moves the page behind the lightbox (desktop
    // especially). Restored in dismiss() after the close animation.
    this.previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const host = document.createElement('div');
    host.setAttribute('data-winr', 'v2');
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = v2Styles();
    shadow.appendChild(style);

    const overlay = document.createElement('div');
    overlay.className = 'wv2-overlay';
    this.applyAccent(overlay);

    const backdrop = document.createElement('div');
    backdrop.className = 'wv2-backdrop';
    backdrop.addEventListener('click', () => this.dismiss());
    overlay.appendChild(backdrop);

    const sheet = document.createElement('div');
    sheet.className = 'wv2-sheet';
    overlay.appendChild(sheet);

    const modalHost = document.createElement('div');
    overlay.appendChild(modalHost);

    shadow.appendChild(overlay);

    if (container) {
      overlay.classList.add('wv2-inline');
      const position = getComputedStyle(container).position;
      if (position === 'static') container.style.position = 'relative';
      container.appendChild(host);
    } else {
      document.body.appendChild(host);
    }

    this.host = host;
    this.overlay = overlay;
    this.sheet = sheet;
    this.modalHost = modalHost;

    // Software-keyboard avoidance (mobile Safari especially): publishes the
    // keyboard overlap as --wv2-kb on the overlay and keeps the focused
    // field scrolled visible above the keyboard. See keyboard.ts.
    this.keyboard = attachKeyboardAvoidance(overlay);

    // Animate in on the next frame so the initial transform applies first.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => overlay.classList.add('wv2-open'));
    });

    this.escapeHandler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Innermost surface first: legal overlay, then winner modal, then the
      // whole experience.
      if (this.controller.legalOverlay) {
        this.controller.closeLegalOverlay();
        return;
      }
      if (this.winnerOpen) {
        this.closeWinnerModal();
        return;
      }
      this.dismiss();
    };
    document.addEventListener('keydown', this.escapeHandler);
  }

  /** Publisher accent (branding.primaryColor) + pre-computed alpha variants. */
  private applyAccent(overlay: HTMLElement): void {
    const accent = resolveAccent(this.controller.sdkConfig?.branding?.primaryColor);
    overlay.style.setProperty('--wv2-accent', accent);
    // Marks drawn ON accent fills (checkbox check strokes): white, or
    // gunmetal over a light publisher primary — the same luminance guard the
    // iOS/Android/Flutter checkboxes already apply.
    overlay.style.setProperty('--wv2-on-accent', contrastingMark(accent));
    overlay.style.setProperty('--wv2-accent-95', accentAlpha(accent, 0.95));
    overlay.style.setProperty('--wv2-accent-75', accentAlpha(accent, 0.75));
    overlay.style.setProperty('--wv2-accent-55', accentAlpha(accent, 0.55));
    overlay.style.setProperty('--wv2-accent-45', accentAlpha(accent, 0.45));
    overlay.style.setProperty('--wv2-accent-35', accentAlpha(accent, 0.35));
  }

  // ─── State rendering ───

  private renderState(state: V2State): void {
    if (!this.sheet || !this.modalHost || !this.overlay) return;

    // The sdkConfig (branding) may only arrive with the load() response.
    this.applyAccent(this.overlay);
    const logoUrl = this.controller.sdkConfig?.branding?.logoUrl;

    // 3.3.11: the drawer is content-sized on phones, so two screens are two
    // heights. Pin the outgoing height, swap, then transition to the new one
    // so the drawer glides instead of snapping (see .wv2-sheet-resizing).
    const sheet = this.sheet;
    const prevHeight = this.overlay.classList.contains('wv2-open') ? sheet.getBoundingClientRect().height : 0;

    this.sheet.innerHTML = '';
    this.modalHost.innerHTML = '';
    this.winnerOpen = false;

    const c = this.controller;
    switch (state.kind) {
      case 'loading':
        this.sheet.appendChild(renderLoading());
        break;
      case 'empty':
        this.sheet.appendChild(renderEmpty(() => this.dismiss()));
        break;
      case 'geoBlocked':
        this.sheet.appendChild(renderGeoBlocked(() => this.dismiss()));
        break;
      case 'sessionExpired':
        this.sheet.appendChild(renderSessionExpired(() => c.retryLoad()));
        break;
      case 'codeEntry':
        this.sheet.appendChild(renderCodeEntry(c, logoUrl));
        break;
      case 'emailVerify':
        this.sheet.appendChild(renderEmailVerify(c, logoUrl));
        break;
      case 'emailCapture':
        this.sheet.appendChild(renderCapture(c, logoUrl));
        break;
      case 'dashboard':
        // Every celebration (Day 1 included) is the dashboard's own
        // first-frame in-place reveal — there is no celebration modal.
        this.sheet.appendChild(renderDashboard(c, logoUrl, () => this.openWinnerModal()));
        break;
      case 'howItWorks':
        this.sheet.appendChild(renderHowItWorks(c, logoUrl));
        break;
      case 'winnerClaim': {
        // Winner prize-claim flow (2.9): splash → stepped form (3 steps +
        // review/submit) → non-blocking SHARE step → confirmation, routed by
        // the controller's winnerClaimStep sub-state.
        const step = c.winnerClaimStep;
        if (step.kind === 'splash') {
          this.sheet.appendChild(renderWinnerSplash(c, state.claim, logoUrl));
        } else if (step.kind === 'code') {
          // 3.2.0: the six-digit email-ownership code, before the form.
          this.sheet.appendChild(renderClaimCode(c, state.claim, logoUrl));
        } else if (step.kind === 'form') {
          this.sheet.appendChild(renderClaimSteps(c, state.claim, logoUrl));
        } else if (step.kind === 'share') {
          this.sheet.appendChild(renderWinnerShare(c, state.claim, logoUrl));
        } else {
          this.sheet.appendChild(
            renderClaimConfirmation(c, step.claimNumber, step.submittedAt, logoUrl)
          );
        }
        break;
      }
    }

    // Destructive delete-my-data confirmation — mounted at root level so the
    // privacy page's delete bridge can raise it over ANY screen (2.9.5); it
    // used to live inside the how-it-works screen only.
    if (c.optOutPhase !== 'idle') {
      this.sheet.appendChild(renderOptOutDialog(c));
    }

    // In-experience legal overlay (Official Rules / Privacy Policy iframe) —
    // full-surface over the drawer/lightbox, above everything else.
    if (c.legalOverlay) {
      this.sheet.appendChild(renderLegalOverlay(c));
    }

    // :has() fallback (Chrome < 105 / Safari < 15.4 / Firefox < 121, inside
    // our advertised floor): the claim flow needs the sheet's definite-height
    // rule, selected via .wv2-sheet:has(.wv2-claim-flow) on modern engines and
    // via this class everywhere else.
    this.sheet.classList.toggle('wv2-claim-open', !!this.sheet.querySelector('.wv2-claim-flow'));
    this.sheet.classList.toggle('wv2-legal-open', !!c.legalOverlay);

    this.animateSheetHeight(sheet, prevHeight);
  }

  /**
   * Glide the drawer from `prevHeight` to the height the new screen wants.
   * Only on phones (the drawer; the desktop card has its own fixed floor and
   * rarely changes) and only when the height actually differs. The pin is an
   * inline height, cleared on transitionend so the keyboard inset and later
   * content changes go back to driving the auto height.
   */
  private animateSheetHeight(sheet: HTMLElement, prevHeight: number): void {
    if (!prevHeight || !window.matchMedia('(max-width: 767px)').matches) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    sheet.style.height = '';
    sheet.classList.remove('wv2-sheet-resizing');
    const nextHeight = sheet.getBoundingClientRect().height;
    if (!nextHeight || Math.abs(nextHeight - prevHeight) < 1) return;
    sheet.style.height = `${prevHeight}px`;
    void sheet.offsetHeight; // commit the pinned start height
    sheet.classList.add('wv2-sheet-resizing');
    const done = (e?: TransitionEvent) => {
      if (e && e.propertyName !== 'height') return;
      sheet.removeEventListener('transitionend', done);
      sheet.classList.remove('wv2-sheet-resizing');
      sheet.style.height = '';
    };
    sheet.addEventListener('transitionend', done);
    sheet.style.height = `${nextHeight}px`;
    // Safety: never leave a stale pin if transitionend is swallowed.
    window.setTimeout(() => done(), 450);
  }

  private openWinnerModal(): void {
    const winner = this.controller.giveaway?.latestWinner;
    if (!winner || !this.modalHost) return;
    this.winnerOpen = true;
    this.modalHost.appendChild(renderWinnerModal(winner, () => this.closeWinnerModal()));
  }

  private closeWinnerModal(): void {
    if (!this.modalHost) return;
    this.winnerOpen = false;
    this.modalHost.innerHTML = '';
  }
}
