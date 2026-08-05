import type { LinkValue } from './types';

/**
 * Link field helpers (Nominal Data brief §4.2): URL validation on entry, the
 * explicit (never automatic) title fetch, and display-text fallback.
 */

/** Rejects anything that isn't an absolute http(s) URL. */
export function isValidHttpUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** label → fetchedTitle → hostname, per §4.2's render rule. */
export function linkDisplayText(link: LinkValue): string {
  if (link.label !== undefined && link.label.trim() !== '') return link.label;
  if (link.fetchedTitle !== undefined && link.fetchedTitle.trim() !== '') return link.fetchedTitle;
  try {
    return new URL(link.url).hostname;
  } catch {
    return link.url;
  }
}

/**
 * Explicitly-triggered title fetch through the server's readability proxy.
 * Never throws — a network failure degrades to `status: 'unreachable'` with
 * no title, per §4.2 ("must degrade silently on failure").
 */
export async function fetchLinkTitle(url: string): Promise<{ title?: string; status: 'ok' | 'unreachable' }> {
  try {
    const res = await fetch(`/api/fetch-url?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return { status: 'unreachable' };
    const data = (await res.json()) as { title?: unknown };
    const title = typeof data.title === 'string' && data.title.trim() !== '' ? data.title : undefined;
    return { title, status: 'ok' };
  } catch {
    return { status: 'unreachable' };
  }
}
