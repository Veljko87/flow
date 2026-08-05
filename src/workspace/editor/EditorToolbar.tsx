import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, Highlighter,
  Image as ImageIcon, Indent, Italic, Link2, List, ListChecks, ListOrdered,
  Minus, Outdent, Pilcrow, Printer, Redo2, RemoveFormatting, SeparatorHorizontal,
  Table as TableIcon, Underline, Undo2,
} from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import type { FlowDocument } from '../schema';
import { HORIZONTAL_RULE_DEFAULTS } from './extensions';
import type { HorizontalRuleAttrs } from './extensions';

/**
 * Two-row document toolbar (spec §7).
 *
 * Row 1 — application/document menus. Row 2 — formatting controls.
 * Only commands that actually work are exposed; §7 explicitly forbids fake
 * controls, so menu entries that belong to later tasks are absent rather than
 * present-but-dead.
 */

const FONT_FAMILIES = ['Arial', 'Georgia', 'Times New Roman', 'Inter', 'Courier New', 'Verdana'];
const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 24, 30, 36, 48];
const ZOOM_LEVELS = [0.5, 0.75, 0.9, 1, 1.25, 1.5, 2];
const LINE_HEIGHTS = [
  { label: 'Single', value: '1' },
  { label: '1.15', value: '1.15' },
  { label: '1.5', value: '1.5' },
  { label: 'Double', value: '2' },
];

type ToolbarProps = {
  editor: Editor | null;
  document: FlowDocument;
  onPrintPreview: () => void;
};

export function EditorToolbar({ editor, document: doc, onPrintPreview }: ToolbarProps) {
  const updateDocumentSettings = useWorkspaceStore((s) => s.updateDocumentSettings);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [, forceRender] = useState(0);

  // The toolbar's active states derive from editor selection, which changes
  // without a React re-render — subscribe so B/I/U etc. stay accurate.
  useEffect(() => {
    if (!editor) return;
    const rerender = () => forceRender((n) => n + 1);
    editor.on('selectionUpdate', rerender);
    editor.on('transaction', rerender);
    return () => {
      editor.off('selectionUpdate', rerender);
      editor.off('transaction', rerender);
    };
  }, [editor]);

  if (!editor) {
    return <div className="h-[72px] shrink-0 border-b border-(--border-subtle)" />;
  }

  const settings = doc.settings;
  const setSettings = (patch: Parameters<typeof updateDocumentSettings>[1]) =>
    updateDocumentSettings(doc.id, patch);

  const closeMenus = () => {
    setOpenMenu(null);
    setTablePickerOpen(false);
  };

  return (
    <div className="app-chrome sticky top-0 z-10 shrink-0 border-b border-(--border-subtle) bg-(--panel-background)">
      {/* ---------------- Row 1: menus ---------------- */}
      <div className="flex items-center gap-0.5 px-2 py-1" role="menubar">
        <Menu label="File" open={openMenu === 'File'} onOpen={setOpenMenu} onClose={closeMenus}>
          <MenuItem onClick={() => { onPrintPreview(); closeMenus(); }} shortcut="Ctrl+P">
            Print preview
          </MenuItem>
        </Menu>

        <Menu label="Edit" open={openMenu === 'Edit'} onOpen={setOpenMenu} onClose={closeMenus}>
          <MenuItem onClick={() => { editor.chain().focus().undo().run(); closeMenus(); }} shortcut="Ctrl+Z">
            Undo
          </MenuItem>
          <MenuItem onClick={() => { editor.chain().focus().redo().run(); closeMenus(); }} shortcut="Ctrl+Shift+Z">
            Redo
          </MenuItem>
          <MenuItem onClick={() => { editor.chain().focus().selectAll().run(); closeMenus(); }} shortcut="Ctrl+A">
            Select all
          </MenuItem>
        </Menu>

        <Menu label="View" open={openMenu === 'View'} onOpen={setOpenMenu} onClose={closeMenus}>
          <MenuItem
            checked={settings.showNonPrintingCharacters}
            onClick={() => {
              setSettings({ showNonPrintingCharacters: !settings.showNonPrintingCharacters });
              closeMenus();
            }}
          >
            Non-printing characters
          </MenuItem>
          <MenuItem
            checked={settings.pageNumbering}
            onClick={() => { setSettings({ pageNumbering: !settings.pageNumbering }); closeMenus(); }}
          >
            Page numbers
          </MenuItem>
        </Menu>

        <Menu label="Insert" open={openMenu === 'Insert'} onOpen={setOpenMenu} onClose={closeMenus}>
          <MenuItem onClick={() => { editor.chain().focus().setHorizontalRule().run(); closeMenus(); }}>
            Horizontal rule
          </MenuItem>
          <MenuItem onClick={() => { editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); closeMenus(); }}>
            Table (3 × 3)
          </MenuItem>
          <MenuItem onClick={() => { editor.chain().focus().setPageBreak().run(); closeMenus(); }} shortcut="Ctrl+Enter">
            Page break
          </MenuItem>
          <MenuItem onClick={() => { insertImage(editor); closeMenus(); }}>Image…</MenuItem>
          <MenuItem onClick={() => { insertLink(editor); closeMenus(); }} shortcut="Ctrl+K">
            Link…
          </MenuItem>
        </Menu>

        <Menu label="Format" open={openMenu === 'Format'} onOpen={setOpenMenu} onClose={closeMenus}>
          <MenuItem onClick={() => { editor.chain().focus().toggleBold().run(); closeMenus(); }} shortcut="Ctrl+B">Bold</MenuItem>
          <MenuItem onClick={() => { editor.chain().focus().toggleItalic().run(); closeMenus(); }} shortcut="Ctrl+I">Italic</MenuItem>
          <MenuItem onClick={() => { editor.chain().focus().toggleUnderline().run(); closeMenus(); }} shortcut="Ctrl+U">Underline</MenuItem>
          <MenuItem onClick={() => { editor.chain().focus().unsetAllMarks().clearNodes().run(); closeMenus(); }}>
            Clear formatting
          </MenuItem>
        </Menu>

        <Menu label="Tools" open={openMenu === 'Tools'} onOpen={setOpenMenu} onClose={closeMenus}>
          <MenuItem onClick={closeMenus} disabled>Word count — Task F</MenuItem>
        </Menu>

        <Menu label="AI" open={openMenu === 'AI'} onOpen={setOpenMenu} onClose={closeMenus}>
          <MenuItem onClick={closeMenus} disabled>Topic Chat — Task D</MenuItem>
          <MenuItem onClick={closeMenus} disabled>Agent — Task E</MenuItem>
        </Menu>

        <Menu label="Help" open={openMenu === 'Help'} onOpen={setOpenMenu} onClose={closeMenus}>
          <MenuItem onClick={() => { window.alert('Ctrl+B/I/U format · Ctrl+Enter page break · Alt+←/→ switch document'); closeMenus(); }}>
            Keyboard shortcuts
          </MenuItem>
        </Menu>
      </div>

      {/* ---------------- Row 2: formatting ---------------- */}
      {/*
        Stays a single row at every width — §7 specifies a two-row toolbar, so
        it scrolls horizontally on narrow viewports (§28) rather than wrapping
        into a third row.
      */}
      <div className="h-strip thin-scroll flex items-center gap-0.5 border-t border-(--border-subtle) px-2 py-1">
        <Btn title="Undo (Ctrl+Z)" onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()}>
          <Undo2 size={14} />
        </Btn>
        <Btn title="Redo (Ctrl+Shift+Z)" onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()}>
          <Redo2 size={14} />
        </Btn>
        <Btn title="Print preview (Ctrl+P)" onClick={onPrintPreview}>
          <Printer size={14} />
        </Btn>

        <Sep />

        <Select
          title="Zoom"
          value={String(settings.zoom)}
          onChange={(v) => setSettings({ zoom: Number(v) })}
          options={ZOOM_LEVELS.map((z) => ({ value: String(z), label: `${Math.round(z * 100)}%` }))}
        />

        <Select
          title="Paragraph style"
          value={currentParagraphStyle(editor)}
          onChange={(v) => applyParagraphStyle(editor, v)}
          options={[
            { value: 'paragraph', label: 'Normal text' },
            { value: '1', label: 'Heading 1' },
            { value: '2', label: 'Heading 2' },
            { value: '3', label: 'Heading 3' },
            { value: '4', label: 'Heading 4' },
          ]}
        />

        <Select
          title="Font family"
          value={(editor.getAttributes('textStyle').fontFamily as string) ?? settings.fontFamily}
          onChange={(v) => editor.chain().focus().setFontFamily(v).run()}
          options={FONT_FAMILIES.map((f) => ({ value: f, label: f }))}
        />

        <Select
          title="Font size"
          value={String(parseInt(String(editor.getAttributes('textStyle').fontSize ?? `${settings.fontSize}pt`), 10))}
          onChange={(v) => editor.chain().focus().setFontSize(`${v}pt`).run()}
          options={FONT_SIZES.map((s) => ({ value: String(s), label: String(s) }))}
          width={52}
        />

        <Sep />

        <Btn title="Bold (Ctrl+B)" active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}>
          <Bold size={14} />
        </Btn>
        <Btn title="Italic (Ctrl+I)" active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}>
          <Italic size={14} />
        </Btn>
        <Btn title="Underline (Ctrl+U)" active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()}>
          <Underline size={14} />
        </Btn>

        <ColorInput
          title="Text colour"
          icon={<Baseline size={14} />}
          value={(editor.getAttributes('textStyle').color as string) ?? '#111111'}
          onChange={(c) => editor.chain().focus().setColor(c).run()}
        />
        <ColorInput
          title="Highlight"
          icon={<Highlighter size={14} />}
          value={(editor.getAttributes('highlight').color as string) ?? '#fff2a8'}
          onChange={(c) => editor.chain().focus().toggleHighlight({ color: c }).run()}
        />

        <Btn title="Link (Ctrl+K)" active={editor.isActive('link')} onClick={() => insertLink(editor)}>
          <Link2 size={14} />
        </Btn>
        <Btn title="Insert image" onClick={() => insertImage(editor)}>
          <ImageIcon size={14} />
        </Btn>

        <Sep />

        <Btn title="Align left" active={editor.isActive({ textAlign: 'left' })} onClick={() => editor.chain().focus().setTextAlign('left').run()}>
          <AlignLeft size={14} />
        </Btn>
        <Btn title="Align centre" active={editor.isActive({ textAlign: 'center' })} onClick={() => editor.chain().focus().setTextAlign('center').run()}>
          <AlignCenter size={14} />
        </Btn>
        <Btn title="Align right" active={editor.isActive({ textAlign: 'right' })} onClick={() => editor.chain().focus().setTextAlign('right').run()}>
          <AlignRight size={14} />
        </Btn>
        <Btn title="Justify" active={editor.isActive({ textAlign: 'justify' })} onClick={() => editor.chain().focus().setTextAlign('justify').run()}>
          <AlignJustify size={14} />
        </Btn>

        <Select
          title="Line spacing"
          value={(editor.getAttributes('textStyle').lineHeight as string) ?? '1.5'}
          onChange={(v) => editor.chain().focus().setLineHeight(v).run()}
          options={LINE_HEIGHTS}
          width={72}
        />

        <Sep />

        <Btn title="Checklist" active={editor.isActive('taskList')} onClick={() => editor.chain().focus().toggleTaskList().run()}>
          <ListChecks size={14} />
        </Btn>
        <Btn title="Bulleted list" active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()}>
          <List size={14} />
        </Btn>
        <Btn title="Numbered list" active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
          <ListOrdered size={14} />
        </Btn>
        <Btn title="Decrease indent" onClick={() => editor.chain().focus().liftListItem('listItem').run()} disabled={!editor.can().liftListItem('listItem')}>
          <Outdent size={14} />
        </Btn>
        <Btn title="Increase indent" onClick={() => editor.chain().focus().sinkListItem('listItem').run()} disabled={!editor.can().sinkListItem('listItem')}>
          <Indent size={14} />
        </Btn>

        <Sep />

        <Btn title="Clear formatting" onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}>
          <RemoveFormatting size={14} />
        </Btn>
        <Btn title="Horizontal rule" onClick={() => editor.chain().focus().setHorizontalRule().run()}>
          <Minus size={14} />
        </Btn>

        <div className="relative shrink-0">
          <Btn title="Insert table" active={tablePickerOpen} onClick={() => setTablePickerOpen((o) => !o)}>
            <TableIcon size={14} />
          </Btn>
          {tablePickerOpen && (
            <TablePicker
              onPick={(rows, cols) => {
                editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
                setTablePickerOpen(false);
              }}
              onClose={() => setTablePickerOpen(false)}
            />
          )}
        </div>

        <Btn title="Page break (Ctrl+Enter)" onClick={() => editor.chain().focus().setPageBreak().run()}>
          <SeparatorHorizontal size={14} />
        </Btn>

        <Btn
          title="Show non-printing characters"
          active={settings.showNonPrintingCharacters}
          onClick={() => setSettings({ showNonPrintingCharacters: !settings.showNonPrintingCharacters })}
        >
          <Pilcrow size={14} />
        </Btn>
      </div>

      {/* Contextual settings appear only for the relevant selection. */}
      {editor.isActive('horizontalRule') && <HorizontalRuleSettings editor={editor} />}
      {editor.isActive('table') && <TableSettings editor={editor} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Contextual panels                                                   */
/* ------------------------------------------------------------------ */

function HorizontalRuleSettings({ editor }: { editor: Editor }) {
  const attrs = { ...HORIZONTAL_RULE_DEFAULTS, ...editor.getAttributes('horizontalRule') } as HorizontalRuleAttrs;
  const update = (patch: Partial<HorizontalRuleAttrs>) =>
    editor.chain().focus().updateHorizontalRule(patch).run();

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-(--border-subtle) bg-(--panel-raised) px-3 py-1.5">
      <span className="label">Rule</span>
      <NumberField label="Width %" value={attrs.width} min={10} max={100} onChange={(v) => update({ width: v })} />
      <NumberField label="Thickness" value={attrs.thickness} min={1} max={12} onChange={(v) => update({ thickness: v })} />
      <NumberField label="Spacing" value={attrs.spacing} min={0} max={64} onChange={(v) => update({ spacing: v })} />
      <Select
        title="Rule alignment"
        value={attrs.alignment}
        onChange={(v) => update({ alignment: v as HorizontalRuleAttrs['alignment'] })}
        options={[
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Centre' },
          { value: 'right', label: 'Right' },
        ]}
        width={80}
      />
      <button className="row !py-0.5 ml-auto text-(--danger)" onClick={() => editor.chain().focus().deleteSelection().run()}>
        Delete rule
      </button>
    </div>
  );
}

function TableSettings({ editor }: { editor: Editor }) {
  const c = () => editor.chain().focus();
  return (
    <div className="flex flex-wrap items-center gap-1 border-t border-(--border-subtle) bg-(--panel-raised) px-3 py-1.5">
      <span className="label mr-1">Table</span>
      <MiniBtn onClick={() => c().addRowBefore().run()}>+ Row above</MiniBtn>
      <MiniBtn onClick={() => c().addRowAfter().run()}>+ Row below</MiniBtn>
      <MiniBtn onClick={() => c().deleteRow().run()}>− Row</MiniBtn>
      <Sep />
      <MiniBtn onClick={() => c().addColumnBefore().run()}>+ Col left</MiniBtn>
      <MiniBtn onClick={() => c().addColumnAfter().run()}>+ Col right</MiniBtn>
      <MiniBtn onClick={() => c().deleteColumn().run()}>− Col</MiniBtn>
      <Sep />
      <MiniBtn onClick={() => c().toggleHeaderRow().run()}>Header row</MiniBtn>
      <MiniBtn onClick={() => c().mergeCells().run()} disabled={!editor.can().mergeCells()}>Merge</MiniBtn>
      <MiniBtn onClick={() => c().splitCell().run()} disabled={!editor.can().splitCell()}>Split</MiniBtn>
      <MiniBtn className="ml-auto !text-(--danger)" onClick={() => c().deleteTable().run()}>Delete table</MiniBtn>
    </div>
  );
}

/** 10 × 10 dimension picker (spec §10: at least 2×2 through 10×10). */
function TablePicker({ onPick, onClose }: { onPick: (rows: number, cols: number) => void; onClose: () => void }) {
  const [hover, setHover] = useState({ r: 0, c: 0 });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as globalThis.Node)) onClose();
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="panel absolute top-8 left-0 z-30 p-2"
      style={{ boxShadow: 'var(--shadow-overlay)' }}
    >
      <div className="grid grid-cols-10 gap-0.5" onMouseLeave={() => setHover({ r: 0, c: 0 })}>
        {Array.from({ length: 100 }, (_, i) => {
          const r = Math.floor(i / 10) + 1;
          const c = (i % 10) + 1;
          const on = r <= hover.r && c <= hover.c;
          return (
            <button
              key={i}
              aria-label={`${r} by ${c}`}
              className={`h-3.5 w-3.5 border ${on ? 'border-(--accent-border) bg-(--selection-background)' : 'border-(--border-default) bg-(--input-background)'}`}
              onMouseEnter={() => setHover({ r, c })}
              onClick={() => onPick(r, c)}
            />
          );
        })}
      </div>
      <div className="label pt-1.5 text-center">
        {hover.r > 0 ? `${hover.r} × ${hover.c}` : 'Pick a size'}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

function Btn({
  title, onClick, active, disabled, children,
}: {
  title: string; onClick: () => void; active?: boolean; disabled?: boolean; children: React.ReactNode;
}) {
  return (
    <button
      className={`icon-btn shrink-0 ${active ? 'is-active' : ''}`}
      style={{ width: 26, height: 26 }}
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function MiniBtn({
  onClick, disabled, className = '', children,
}: { onClick: () => void; disabled?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <button
      className={`rounded border border-(--border-default) bg-(--input-background) px-1.5 py-0.5 text-[10.5px] text-ink-2 hover:border-(--accent-border) hover:text-ink disabled:opacity-40 ${className}`}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Sep() {
  return <span className="mx-1 h-4 w-px shrink-0 bg-(--border-default)" />;
}

function Select({
  title, value, onChange, options, width = 108,
}: {
  title: string; value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; width?: number;
}) {
  return (
    <select
      className="field shrink-0 !py-0.5 !text-[11px]"
      style={{ width, height: 26 }}
      title={title}
      aria-label={title}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

function NumberField({
  label, value, min, max, onChange,
}: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-1 text-[10.5px] text-ink-2">
      {label}
      <input
        type="number"
        className="field !w-14 !py-0.5"
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
        }}
      />
    </label>
  );
}

function ColorInput({
  title, icon, value, onChange,
}: { title: string; icon: React.ReactNode; value: string; onChange: (c: string) => void }) {
  return (
    <label className="icon-btn relative shrink-0" style={{ width: 26, height: 26 }} title={title}>
      {icon}
      <input
        type="color"
        aria-label={title}
        className="absolute inset-0 cursor-pointer opacity-0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function Menu({
  label, open, onOpen, onClose, children,
}: {
  label: string; open: boolean; onOpen: (l: string) => void; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <div className="relative shrink-0">
      <button
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`rounded px-2 py-1 text-[11.5px] transition-colors ${open ? 'bg-(--selection-background) text-ink' : 'text-ink-2 hover:bg-(--hover-background)'}`}
        onClick={() => (open ? onClose() : onOpen(label))}
      >
        {label}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={onClose} />
          <div
            role="menu"
            className="panel absolute top-7 left-0 z-30 flex w-56 flex-col p-1"
            style={{ boxShadow: 'var(--shadow-overlay)' }}
          >
            {children}
          </div>
        </>
      )}
    </div>
  );
}

function MenuItem({
  onClick, shortcut, checked, disabled, children,
}: {
  onClick: () => void; shortcut?: string; checked?: boolean; disabled?: boolean; children: React.ReactNode;
}) {
  return (
    <button
      role="menuitem"
      disabled={disabled}
      className="flex items-center gap-2 rounded px-2 py-1.5 text-left text-[11.5px] text-ink hover:bg-(--hover-background) disabled:text-ink-4 disabled:hover:bg-transparent"
      onClick={onClick}
    >
      <span className="w-3 shrink-0 text-accent">{checked ? '✓' : ''}</span>
      <span className="flex-1">{children}</span>
      {shortcut && <span className="text-[10px] text-ink-3">{shortcut}</span>}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Command helpers                                                     */
/* ------------------------------------------------------------------ */

function currentParagraphStyle(editor: Editor): string {
  for (const level of [1, 2, 3, 4]) {
    if (editor.isActive('heading', { level })) return String(level);
  }
  return 'paragraph';
}

function applyParagraphStyle(editor: Editor, value: string) {
  if (value === 'paragraph') {
    editor.chain().focus().setParagraph().run();
    return;
  }
  const level = Number(value) as 1 | 2 | 3 | 4;
  editor.chain().focus().setHeading({ level }).run();
}

function insertLink(editor: Editor) {
  const previous = (editor.getAttributes('link').href as string) ?? '';
  const url = window.prompt('Link URL:', previous);
  if (url === null) return;
  if (url.trim() === '') {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    return;
  }
  editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run();
}

function insertImage(editor: Editor) {
  const url = window.prompt('Image URL (or paste a data: URI):', '');
  if (url === null || url.trim() === '') return;
  editor.chain().focus().setImage({ src: url.trim() }).run();
}
