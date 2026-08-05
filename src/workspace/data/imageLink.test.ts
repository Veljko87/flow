/**
 * Nominal Data brief §4 — image and link field types.
 *
 * Covers the parts that don't need a browser: URL validation and display
 * fallback (pure), the image upload pipeline's two synchronous rejection
 * paths (wrong type, over size — both return before touching
 * IndexedDB/createImageBitmap, so they're plain unit tests), and that a
 * network failure degrades the title fetch rather than throwing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchLinkTitle, isValidHttpUrl, linkDisplayText } from './linkUtils';
import { ACCEPTED_IMAGE_MIME_TYPES, MAX_IMAGE_BYTES, uploadImageFile } from './imageUpload';

describe('isValidHttpUrl', () => {
  it('accepts absolute http and https URLs', () => {
    expect(isValidHttpUrl('https://example.com')).toBe(true);
    expect(isValidHttpUrl('http://example.com/path?q=1')).toBe(true);
  });

  it('rejects non-http(s) schemes and malformed input', () => {
    expect(isValidHttpUrl('ftp://example.com')).toBe(false);
    expect(isValidHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isValidHttpUrl('not a url')).toBe(false);
    expect(isValidHttpUrl('')).toBe(false);
  });
});

describe('linkDisplayText', () => {
  it('prefers label, then fetchedTitle, then the hostname', () => {
    expect(linkDisplayText({ url: 'https://example.com/x', label: 'My Link' })).toBe('My Link');
    expect(linkDisplayText({ url: 'https://example.com/x', fetchedTitle: 'Example Page' })).toBe('Example Page');
    expect(
      linkDisplayText({ url: 'https://example.com/x', label: '', fetchedTitle: 'Example Page' }),
    ).toBe('Example Page');
    expect(linkDisplayText({ url: 'https://example.com/x' })).toBe('example.com');
  });
});

describe('uploadImageFile rejections', () => {
  it('rejects a disallowed mime type before touching storage', async () => {
    const file = new File(['%PDF-1.4'], 'doc.pdf', { type: 'application/pdf' });
    const result = await uploadImageFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('PNG, JPEG, WEBP, and SVG');
  });

  it('rejects a file over the size limit', async () => {
    const file = new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], 'big.png', { type: 'image/png' });
    const result = await uploadImageFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('MB');
  });

  it('accepts exactly the four types the brief lists', () => {
    expect(ACCEPTED_IMAGE_MIME_TYPES).toEqual(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
  });
});

describe('fetchLinkTitle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns the fetched title on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ title: 'Example Domain' }) }),
    );
    await expect(fetchLinkTitle('https://example.com')).resolves.toEqual({
      title: 'Example Domain',
      status: 'ok',
    });
  });

  it('degrades to unreachable rather than throwing when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    await expect(fetchLinkTitle('https://example.com')).resolves.toEqual({ status: 'unreachable' });
  });

  it('degrades to unreachable on a non-ok response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    await expect(fetchLinkTitle('https://example.com')).resolves.toEqual({ status: 'unreachable' });
  });
});
