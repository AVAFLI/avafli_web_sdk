import { MilestoneConfig } from '../../types';
import { fontFaces } from './assets';

/**
 * Design system for the V2 experience — tokens, fonts, and ladder math ported
 * 1:1 from the iOS SDK (WINRV2Theme.swift). Everything is intentionally
 * HARDCODED to Joe's Figma design except the publisher-configurable primary
 * color: publishers can customize ONLY their logo, prize image, and primary
 * color.
 */

// ─── Colors (Figma design tokens) ───

export const V2_COLORS = {
  /** background/primary — the drawer + tile background ("gunmetal"). */
  gunmetal: '#1d2330',
  /** black (deep charcoal) — header circle buttons. */
  deepCharcoal: '#0b0d12',
  /** Modal panel background. */
  panel: '#141519',
  /** Modal hairline border. */
  panelBorder: '#515151',
  /** Avafli brand blue — the DEFAULT primary when a publisher hasn't set one. */
  avafliBlue: '#268fff',

  textSecondary: 'rgba(255,255,255,0.75)',
  textTertiary: 'rgba(255,255,255,0.6)',
  foregroundSecondary: 'rgba(255,255,255,0.5)',
} as const;

/**
 * The publisher's primary color (branding.primaryColor) with the Avafli-blue
 * default. Drives: CTA buttons, streak-tile outlines/glow, accent text,
 * power-up tiles.
 */
export function resolveAccent(hex?: string | null): string {
  if (!hex) return V2_COLORS.avafliBlue;
  let h = hex.trim();
  if (h.startsWith('#')) h = h.slice(1);
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return V2_COLORS.avafliBlue;
  return `#${h.toLowerCase()}`;
}

/** `rgba()` string for an accent hex at a given alpha (for glows/gradients). */
export function accentAlpha(accentHex: string, alpha: number): string {
  const h = accentHex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * White or near-black (gunmetal) — whichever contrasts against the accent.
 * Used for marks drawn ON an accent-filled surface (the consent checkboxes'
 * check strokes) so a light publisher primary doesn't produce a
 * white-on-white check. Relative-luminance cut at 0.6 — mirrors iOS
 * `AvafliV2Accent.contrastingMark` (and the Android/Flutter guards) exactly.
 */
export function contrastingMark(accentHex: string): string {
  const h = accentHex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.6 ? V2_COLORS.gunmetal : '#fff';
}

// ─── Fonts (Inter + Oswald, bundled) ───

export const V2_INTER =
  "'Avafli Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
export const V2_OSWALD = "'Avafli Oswald', 'Arial Narrow', Impact, sans-serif";

let fontsInjected = false;

/**
 * Registers the bundled Inter/Oswald faces with the document. Idempotent.
 *
 * NOTE: @font-face rules are ignored inside shadow roots in some engines, so
 * the faces are declared at DOCUMENT level (with Avafli-prefixed family names to
 * avoid colliding with a host page's own Inter/Oswald) while all other V2 CSS
 * stays isolated inside the shadow root.
 */
export function ensureV2Fonts(): void {
  if (fontsInjected) return;
  if (typeof document === 'undefined') return;
  fontsInjected = true;
  if (document.getElementById('avafli-v2-fonts')) return;

  // 3.2.1: the faces are fetched from the asset host (content-hashed,
  // immutable, CORS) instead of being embedded as data URIs. font-display:
  // swap keeps text visible in the fallback face until each file lands.
  const css = fontFaces().map(
    (f) =>
      `@font-face{font-family:'${f.family}';font-style:normal;font-weight:${f.weight};` +
      `font-display:swap;src:url(${f.url}) format('woff2')}`
  ).join('\n');

  const style = document.createElement('style');
  style.id = 'avafli-v2-fonts';
  style.textContent = css;
  document.head.appendChild(style);
}

// ─── Ladder math (mirrors the backend exactly) ───

/**
 * Explicit ladder values cover days 1..ladder.length; beyond that the daily
 * increment is the bonusEntries of the LATEST passed milestone (the
 * "+25 EVERY DAY!" accelerators). No milestones → flat at the ladder top.
 */
export function ladderEntries(
  day: number,
  ladder: number[],
  milestones?: MilestoneConfig[] | null
): number {
  if (!ladder || ladder.length === 0) return 10;
  if (day <= ladder.length) return ladder[Math.max(0, day - 1)] ?? 10;
  const ms = [...(milestones ?? [])].sort((a, b) => a.day - b.day);
  let value = ladder[ladder.length - 1] ?? 10;
  for (let d = ladder.length + 1; d <= day; d++) {
    let rate = 0;
    for (const m of ms) {
      if (m.day < d) rate = m.bonusEntries;
    }
    value += rate;
  }
  return value;
}

// ─── Formatting helpers ───

/** "1,000" — matches iOS `Int.formatted()`. */
export function formatInt(value: number): string {
  return Math.round(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

/**
 * "A"/"AN" article for the prize description, keyed off the LEADING token:
 * "$500 Amazon..." reads "a five-hundred...", so any non-letter start takes
 * "a"; only a leading vowel takes "an". No article at all ("") when the
 * description is a COUNT ("5,000 Gems", "100 Spins" → "Win 5,000 Gems") or
 * already carries one ("A Trip to Italy"). (Mirrors iOS.)
 */
export function prizeArticle(description: string, uppercase: boolean): string {
  const trimmed = description.trim();
  const firstWord = trimmed.split(/\s+/)[0] ?? '';
  if (/^(a|an|the)$/i.test(firstWord)) return '';
  if (/^\d[\d,.]*\+?$/.test(firstWord)) return '';
  const first = trimmed.charAt(0);
  const isLetter = /[a-zA-Z]/.test(first);
  const an = isLetter && 'AEIOU'.includes(first.toUpperCase());
  const article = an ? 'an' : 'a';
  return uppercase ? article.toUpperCase() : article;
}

/**
 * The prize's name on its own: the trimmed description with a leading
 * "Win " dropped, so a publisher who typed "Win a trip to Italy" never
 * renders "Win Win a trip…" or "You've won: Win a trip…".
 */
export function prizeName(description: string): string {
  return description.trim().replace(/^win\s+/i, '');
}

/** "Win a PlayStation 5" / "Win an iPhone" / "Win 5,000 Gems". */
export function winPrizeText(description: string): string {
  const name = prizeName(description);
  const article = prizeArticle(name, false);
  return article ? `Win ${article} ${name}` : `Win ${name}`;
}

/**
 * What follows "You've won:" on the winner splash — the prize named as a
 * thing, not as a call to action: "A Trip to Italy", "An iPhone 16",
 * "A $500 Amazon Gift Card", "15,000 GEMS"; cash keeps the
 * "$1,000.00 CASH PRIZE" lockup.
 */
export function wonHeadline(description: string, value: number): string {
  if (isCashPrize(description)) return `$${formatInt(value)}.00 CASH PRIZE`;
  const name = prizeName(description);
  const article = prizeArticle(name, false);
  if (article) return `${article.charAt(0).toUpperCase()}${article.slice(1)} ${name}`;
  // A name that carries its own article ("a trip to Italy") opens the line, so
  // that word is capitalised; a count ("15,000 GEMS") keeps its casing.
  return name.replace(/^(a|an|the)\b/i, (w) => w.charAt(0).toUpperCase() + w.slice(1));
}

/**
 * The share line's object — "I just won {this} in {app}!": "a $500 Amazon
 * Gift Card", "an iPhone 16", "15,000 GEMS"; cash → "$1,000.00 in cash".
 * A name that already opens with A/An/The has that word lowercased.
 */
export function wonShareText(description: string, value: number): string {
  if (isCashPrize(description)) return `$${formatInt(value)}.00 in cash`;
  const name = prizeName(description);
  const article = prizeArticle(name, false);
  if (article) return `${article} ${name}`;
  return name.replace(/^(a|an|the)\b/i, (w) => w.toLowerCase());
}

/** Cash prizes render the right-aligned "WIN $1,000 / CASH PRIZE" lockup. */
export function isCashPrize(description: string): boolean {
  return description.trim().length === 0 || description.toLowerCase().includes('cash');
}

/**
 * The value subtitle is redundant when the prize name already states the
 * amount ("$500 Amazon Gift Card"). (Mirrors iOS.)
 */
export function showsValueLine(description: string, value: number): boolean {
  if (value <= 0) return false;
  return (
    !description.includes(`$${formatInt(value)}`) && !description.includes(`$${Math.round(value)}`)
  );
}

/**
 * The white-strip headline (Day-1 capture + winner splash):
 * cash → "$1,000.00 CASH PRIZE"; other → "Win a $500 Amazon Gift Card".
 * (Mirrors iOS WINRV2PrizeText.stripHeadline.)
 */
export function stripHeadline(description: string, value: number): string {
  return isCashPrize(description)
    ? `$${formatInt(value)}.00 CASH PRIZE`
    : winPrizeText(description);
}

/** "August 20, 2026" from "2026-08-20" — falls back to the raw string. */
export function awardedAtDisplay(awardedAt?: string | null): string | null {
  if (!awardedAt) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(awardedAt);
  if (!m) return awardedAt;
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const month = months[parseInt(m[2]!, 10) - 1];
  if (!month) return awardedAt;
  return `${month} ${parseInt(m[3]!, 10)}, ${m[1]}`;
}
