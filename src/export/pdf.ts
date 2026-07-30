export type PageMargins = { top: number; right: number; bottom: number; left: number };

export type PdfOptions = {
  orientation: 'portrait' | 'landscape';
  margins: PageMargins;
  fontFamily: string;
  fontSize: number;
  pageNumbering: boolean;
  filename: string;
};

/**
 * PDF export via print CSS: renders the merged document HTML into a hidden
 * iframe with `@page` rules and opens the browser print dialog. The iframe
 * title becomes the suggested PDF filename. The document is always paper —
 * white background regardless of app theme.
 *
 * The print() call happens synchronously within this function (not inside an
 * async `iframe.onload` callback) so it stays inside the same user-gesture
 * call stack that triggered the export — otherwise some browsers treat the
 * later, async-triggered dialog as an unrequested popup and block it.
 * `doc.write`/`doc.close()` populate the iframe's DOM synchronously, so no
 * load event needs to be awaited first.
 */
export function printDocument(html: string, opts: PdfOptions): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = 'none';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  if (!doc) return;
  const { top, right, bottom, left } = opts.margins;
  doc.open();
  doc.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${opts.filename.replace(/[<>]/g, '')}</title>
<style>
  @page {
    size: A4 ${opts.orientation};
    margin: ${top}mm ${right}mm ${bottom}mm ${left}mm;
    ${opts.pageNumbering ? '@bottom-center { content: counter(page); font-family: sans-serif; font-size: 9pt; }' : ''}
  }
  body {
    font-family: '${opts.fontFamily}', 'Segoe UI', sans-serif;
    font-size: ${opts.fontSize}pt;
    line-height: 1.6;
    color: #1e293b;
    background: #ffffff;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0;
  }
  p { margin: 0 0 8px; }
  ul, ol { margin: 0 0 8px; padding-left: 24px; }
  .page-break { break-after: page; }
  table { border-collapse: collapse; margin: 8px 0; white-space: normal; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 12px; font-size: 10pt; text-align: left; }
  th { font-weight: 600; background: #f1f5f9; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  tr.doc-footer td { font-weight: 600; border-top: 2px solid #64748b; }
  img { max-width: 100%; vertical-align: middle; }
  .chip-missing {
    padding: 0 6px; border-radius: 6px; background: #fef3c7;
    border: 1px solid #fcd34d; color: #92400e; font-family: monospace; font-size: 9pt;
  }
</style>
</head>
<body class="doc-print">${html}</body>
</html>`);
  doc.close();

  iframe.contentWindow?.focus();
  iframe.contentWindow?.print();
  setTimeout(() => iframe.remove(), 60_000);
}
