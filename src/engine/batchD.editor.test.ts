// @vitest-environment jsdom
/**
 * Batch D acceptance mechanics — D2: the rich full-page editor.
 *
 *  - image islands: template <-> editable DOM round-trip, which is what
 *    makes in-editor image selection/resize/alignment possible without
 *    changing the placeholder syntax CLAUDE.md locks (`{{image:name}}` /
 *    `{{image:H:name}}`).
 *  - rich-text sentinels: bold/italic/underline/lists/alignment/page-breaks
 *    survive `escapeHtml` untouched and only expand to real tags AFTER
 *    escaping — preserving the existing "escapes HTML in text and resolved
 *    values" security contract (engine.test.ts) while still rendering the
 *    editor's own formatting.
 */
import { describe, expect, it } from 'vitest';
import {
  editableDomToTemplate,
  templateToEditableHtml,
  PAGE_BREAK_HTML,
} from '../nodes/DocumentNode/richEditor';
import { escapeHtml, expandRichMarkers, renderTemplateHtml, resolveTemplate, RICH_MARK } from './template';
import type { ImageAsset } from './types';

const IMAGES: Record<string, ImageAsset> = {
  лого: { src: 'data:image/png;base64,AA==', w: 100, h: 50 },
};

describe('templateToEditableHtml', () => {
  it('replaces a resolved {{image:name}} token with a real, non-editable <img> island', () => {
    const html = templateToEditableHtml('Печат: {{image:лого}}', IMAGES);
    expect(html).toContain('<img src="data:image/png;base64,AA=="');
    expect(html).toContain('data-image-name="лого"');
    expect(html).toContain('contenteditable="false"');
  });

  it('carries the HEIGHT qualifier from {{image:H:name}} into a style height', () => {
    const html = templateToEditableHtml('{{image:80:лого}}', IMAGES);
    expect(html).toContain('data-height="80"');
    expect(html).toContain('style="height:80px"');
  });

  it('leaves an unresolved image ref as literal text (no matching asset)', () => {
    const html = templateToEditableHtml('{{image:непознато}}', IMAGES);
    expect(html).toBe('{{image:непознато}}');
  });

  it('leaves ordinary {{placeholders}} untouched — they stay directly editable as text', () => {
    const html = templateToEditableHtml('Инвеститор: {{МЕТА:Инвеститор}}', IMAGES);
    expect(html).toBe('Инвеститор: {{МЕТА:Инвеститор}}');
  });

  it('escapes raw <, >, & the user typed as plain text (not formatting)', () => {
    const html = templateToEditableHtml('5 < 10 & 10 > 5', {});
    expect(html).toBe('5 &lt; 10 &amp; 10 &gt; 5');
  });

  it('expands a rich-text sentinel (e.g. from a prior save) into a real tag for display', () => {
    const html = templateToEditableHtml(`${RICH_MARK.boldOpen}bold${RICH_MARK.boldClose}`, {});
    expect(html).toBe('<b>bold</b>');
  });
});

describe('editableDomToTemplate', () => {
  it('round-trips a left-aligned image island back to its {{image:name}} token', () => {
    const el = document.createElement('div');
    el.innerHTML = templateToEditableHtml('before {{image:лого}}', IMAGES);
    expect(editableDomToTemplate(el)).toBe('before {{image:лого}}');
  });

  it('round-trips the HEIGHT qualifier', () => {
    const el = document.createElement('div');
    el.innerHTML = templateToEditableHtml('{{image:80:лого}}', IMAGES);
    expect(editableDomToTemplate(el)).toBe('{{image:80:лого}}');
  });

  it('encodes a center/right-aligned image as an alignment sentinel on save, invisible to escapeHtml', () => {
    const el = document.createElement('div');
    el.innerHTML = templateToEditableHtml('{{image:лого}}', IMAGES);
    el.querySelector('.tpl-image-wrap')?.setAttribute('data-align', 'center');
    const out = editableDomToTemplate(el);
    expect(out.startsWith(RICH_MARK.alignCenter)).toBe(true);
    expect(out).toContain('{{image:лого}}');
    // The sentinel must survive escapeHtml untouched (it isn't one of &<>").
    expect(escapeHtml(out)).toBe(out);
  });

  it('does not mutate the live DOM it was given', () => {
    const el = document.createElement('div');
    el.innerHTML = templateToEditableHtml('{{image:лого}}', IMAGES);
    editableDomToTemplate(el);
    expect(el.querySelector('.tpl-image-wrap')).not.toBeNull();
  });

  it('round-trips bold/italic/underline through real DOM tags back to sentinels', () => {
    const el = document.createElement('div');
    el.innerHTML = '<b>bold</b> <i>italic</i> <u>underline</u>';
    const out = editableDomToTemplate(el);
    expect(out).toBe(
      `${RICH_MARK.boldOpen}bold${RICH_MARK.boldClose} ${RICH_MARK.italicOpen}italic${RICH_MARK.italicClose} ${RICH_MARK.underlineOpen}underline${RICH_MARK.underlineClose}`,
    );
  });

  it('round-trips a page-break marker div', () => {
    const el = document.createElement('div');
    el.innerHTML = `before${PAGE_BREAK_HTML}after`;
    const out = editableDomToTemplate(el);
    expect(out).toContain('before');
    expect(out).toContain(RICH_MARK.pageBreak);
    expect(out).toContain('after');
    expect(out.indexOf('before')).toBeLessThan(out.indexOf(RICH_MARK.pageBreak));
    expect(out.indexOf(RICH_MARK.pageBreak)).toBeLessThan(out.indexOf('after'));
    // Re-rendering produces the real page-break div, once.
    const rendered = expandRichMarkers(escapeHtml(out));
    expect(rendered).toContain('<div class="page-break"></div>');
    expect(rendered.split('page-break').length).toBe(2); // exactly one occurrence
  });

  it('unescapes HTML entities back to literal characters (no double-escaping on next render)', () => {
    const el = document.createElement('div');
    el.innerHTML = templateToEditableHtml('5 < 10 & 10 > 5', {});
    expect(editableDomToTemplate(el)).toBe('5 < 10 & 10 > 5');
  });
});

describe('expandRichMarkers (security: composes with escapeHtml, never bypasses it)', () => {
  it('is a no-op for text with no sentinels — zero risk for every pre-existing template', () => {
    const text = escapeHtml('<script>alert(1)</script>');
    expect(expandRichMarkers(text)).toBe(text);
  });

  it('renders bold/italic/underline sentinels as real tags', () => {
    const text = `${RICH_MARK.boldOpen}b${RICH_MARK.boldClose} ${RICH_MARK.italicOpen}i${RICH_MARK.italicClose}`;
    expect(expandRichMarkers(text)).toBe('<b>b</b> <i>i</i>');
  });

  it('groups consecutive bullet/number lines into <ul>/<ol>', () => {
    const text = `${RICH_MARK.bulletItem}one\n${RICH_MARK.bulletItem}two`;
    const html = expandRichMarkers(text);
    expect(html.startsWith('<ul>')).toBe(true);
    expect(html.endsWith('</ul>')).toBe(true);
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('<li>two</li>');
    expect(html).not.toContain('</ul>\n<ul>'); // one list, not two
  });

  it('full pipeline: a value containing a real <script> tag stays inertly escaped even inside a bold run', () => {
    // The template author applied bold; the VALUE substituted into it must
    // still render as harmless escaped text, never as an executable tag.
    const segments = resolveTemplate(`${RICH_MARK.boldOpen}{{x}}${RICH_MARK.boldClose}`, [
      { entries: { x: '<script>alert(1)</script>' } },
    ]);
    const html = renderTemplateHtml(segments);
    expect(html).toBe('<b>&lt;script&gt;alert(1)&lt;/script&gt;</b>');
    expect(html).not.toContain('<script>');
  });
});
