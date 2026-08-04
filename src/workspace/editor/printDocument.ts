import type { Editor } from '@tiptap/core';
import type { DocumentSettings } from '../schema';

/**
 * Print / print preview (spec §25).
 *
 * Renders ONLY the document's own content into an isolated iframe with its own
 * `@page` rules. Because the print document is built from scratch rather than
 * by hiding parts of the application, there is no way for the left panel,
 * right panel, toolbar, navigation, drag handles, selection outlines, or
 * non-printing characters to leak into the output — they simply do not exist
 * in that document.
 *
 * `print()` is called synchronously inside the user-gesture call stack so the
 * dialog is not treated as an unrequested popup and blocked.
 */

const PAGE_SIZE_CSS: Record<DocumentSettings['pageSize'], string> = {
  A4: 'A4',
  A3: 'A3',
  Letter: 'letter',
  Legal: 'legal',
};

/**
 * Build the complete standalone print document.
 *
 * Extracted from `printDocument` so the output can be asserted in tests —
 * "print contains only document content" is a claim worth proving rather than
 * assuming, and it cannot be checked by opening a real print dialog.
 */
export function buildPrintHtml(
  contentHtml: string,
  settings: DocumentSettings,
  title: string,
): string {
  const { margins } = settings;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${title.replace(/[<>]/g, '')}</title>
<style>
  @page {
    size: ${PAGE_SIZE_CSS[settings.pageSize] ?? 'A4'} ${settings.orientation};
    margin: ${margins.top}mm ${margins.right}mm ${margins.bottom}mm ${margins.left}mm;
    ${settings.pageNumbering ? '@bottom-center { content: counter(page); font: 9pt sans-serif; }' : ''}
  }
  body {
    margin: 0;
    background: #fff;
    color: #111;
    font-family: '${settings.fontFamily}', Arial, sans-serif;
    font-size: ${settings.fontSize}pt;
    line-height: 1.5;
  }
  p { margin: 0 0 8pt; }
  h1 { font-size: 1.7em; margin: 0 0 10pt; }
  h2 { font-size: 1.45em; margin: 0 0 9pt; }
  h3 { font-size: 1.2em; margin: 0 0 8pt; }
  h4 { font-size: 1.05em; margin: 0 0 8pt; }
  ul, ol { margin: 0 0 8pt; padding-left: 22pt; }
  ul[data-type='taskList'] { list-style: none; padding-left: 12pt; }
  ul[data-type='taskList'] li { display: flex; gap: 6pt; }
  table { border-collapse: collapse; width: 100%; margin: 8pt 0; table-layout: fixed; }
  th, td { border: 1px solid #999; padding: 4pt 6pt; vertical-align: top; }
  th { background: #f1f1f1; font-weight: 600; }
  img { max-width: 100%; }
  a { color: inherit; text-decoration: underline; }

  /* An explicit page break is a real break in print. */
  .page-break { break-after: page; page-break-after: always; height: 0; }

  /* Configurable horizontal rules keep their attributes on paper. */
  .flow-hr { width: 100%; }

  /* Live Nominal Data tokens print as their resolved value, never as chrome
     (§13). Task C supplies the resolution; the chrome is stripped here. */
  .flow-token { all: unset; }

  /* A linked response block's caption is CSS ::before content that this
     stylesheet never defines, so it is already absent — this only strips
     the border/spacing so no inherited style can leak onto paper. */
  .flow-response-block { border: none; margin: 0; padding: 0; }

  /* Decorations are view-only and never reach this document, but belt and
     braces: they must never render on paper (§11). */
  .npc { display: none !important; }
</style>
</head>
<body>${contentHtml}</body>
</html>`;
}

export function printDocument(editor: Editor, settings: DocumentSettings, title: string): void {
  // getHTML() serialises the document MODEL. ProseMirror decorations — the
  // non-printing characters — are view-only and are structurally absent here.
  const html = buildPrintHtml(editor.getHTML(), settings, title);

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = 'none';
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentDocument;
  if (!frameDoc) return;

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  iframe.contentWindow?.focus();
  iframe.contentWindow?.print();
  // Leave the frame around long enough for the dialog to read from it.
  setTimeout(() => iframe.remove(), 60_000);
}
