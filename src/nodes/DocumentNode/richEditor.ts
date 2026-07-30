import { RICH_MARK, escapeHtml, expandRichMarkers } from '../../engine/template';
import type { ImageAsset } from '../../engine/types';

/** Manual page-break marker, recognized by the editor, preview, and PDF/DOCX export. */
export const PAGE_BREAK_HTML = '<div class="page-break"></div>';

const IMAGE_TOKEN_RE = /\{\{(?:image|слика):(?:(\d+)\s*:\s*)?([^}]+)\}\}/gi;

/**
 * Turn a raw `data.template` string into HTML for the full-page editor's
 * contentEditable surface: plain text is escaped and rich-text sentinels are
 * expanded into real tags — exactly what the preview does — then resolved
 * `{{image[:HEIGHT]:name}}` refs become real, visually manipulable `<img>`
 * islands (wrapped `contenteditable="false"` so typing around them can't
 * corrupt the tag). Unresolved image refs are left as literal text so the
 * user still sees them.
 */
export function templateToEditableHtml(template: string, images: Record<string, ImageAsset>): string {
  const formatted = expandRichMarkers(escapeHtml(template));
  return formatted.replace(IMAGE_TOKEN_RE, (whole, height: string | undefined, rawName: string) => {
    const name = rawName.trim();
    const asset = images[name];
    if (!asset || asset.src === '') return whole;
    const heightAttr = height ? ` style="height:${height}px"` : '';
    return (
      `<div class="tpl-image-wrap" contenteditable="false" data-align="left">` +
      `<img src="${asset.src}" alt="${name}" data-image-name="${name}"${height ? ` data-height="${height}"` : ''}${heightAttr} />` +
      `<span class="tpl-image-handle" data-resize-handle="true"></span>` +
      `</div>`
    );
  });
}

const UNESCAPE_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
};

function unescapeHtml(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot);/g, (m) => UNESCAPE_MAP[m]);
}

/** Serialize one DOM node (and its children) into sentinel-marked template text. */
function serializeNode(node: ChildNode): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return unescapeHtml(node.textContent ?? '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (el.classList.contains('tpl-image-wrap')) {
    const img = el.querySelector('img');
    const name = img?.getAttribute('data-image-name') ?? '';
    const height = img?.getAttribute('data-height');
    const ref = height ? `{{image:${height}:${name}}}` : `{{image:${name}}}`;
    const align = el.getAttribute('data-align');
    if (align === 'center') return `${RICH_MARK.alignCenter}${ref}\n`;
    if (align === 'right') return `${RICH_MARK.alignRight}${ref}\n`;
    return `${ref}\n`;
  }
  if (tag === 'br') return '\n';
  if (tag === 'script' || tag === 'style') return ''; // never round-trip executable content
  // A leading \n guarantees the sentinel starts its own line regardless of
  // what precedes it — expandRichMarkers only recognizes it via startsWith.
  if (el.classList.contains('page-break')) return `\n${RICH_MARK.pageBreak}\n`;

  const inner = [...el.childNodes].map(serializeNode).join('');

  if (tag === 'b' || tag === 'strong') return `${RICH_MARK.boldOpen}${inner}${RICH_MARK.boldClose}`;
  if (tag === 'i' || tag === 'em') return `${RICH_MARK.italicOpen}${inner}${RICH_MARK.italicClose}`;
  if (tag === 'u') return `${RICH_MARK.underlineOpen}${inner}${RICH_MARK.underlineClose}`;
  if (tag === 'li') {
    const ordered = el.parentElement?.tagName.toLowerCase() === 'ol';
    return `${ordered ? RICH_MARK.numberItem : RICH_MARK.bulletItem}${inner}\n`;
  }
  if (tag === 'ul' || tag === 'ol') return inner; // each <li> already appends its own line break

  if (tag === 'div' || tag === 'p') {
    const align = el.style.textAlign;
    const prefix = align === 'center' ? RICH_MARK.alignCenter : align === 'right' ? RICH_MARK.alignRight : '';
    return `${prefix}${inner}\n`;
  }
  return inner;
}

/**
 * Inverse of `templateToEditableHtml`: walk the editor's live DOM and
 * serialize it back into a plain `data.template` string — real characters
 * (not HTML-escaped; escaping is re-applied at render time), rich-text
 * sentinels in place of the tags they came from, and image islands back to
 * `{{image[:HEIGHT]:name}}` tokens.
 */
export function editableDomToTemplate(root: HTMLElement): string {
  const out = [...root.childNodes].map(serializeNode).join('');
  return out.replace(/\n+$/, '');
}
