import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  FilePlus2,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Underline,
  Undo2,
} from 'lucide-react';

const FONT_FAMILIES = ['Inter', 'Georgia', 'JetBrains Mono', 'Times New Roman', 'Arial'];
const FONT_SIZES = [9, 10, 11, 12, 14, 16, 18, 24];

type EditorToolbarProps = {
  fontFamily: string;
  fontSize: number;
  onFontFamily: (family: string) => void;
  onFontSize: (size: number) => void;
  /** Runs `document.execCommand` on the focused editor selection. */
  exec: (command: string, value?: string) => void;
  onInsertPageBreak: () => void;
};

function ToolButton({
  icon: Icon,
  title,
  onClick,
}: {
  icon: typeof Bold;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      className="icon-btn !p-1.5"
      title={title}
      // mousedown (not click) so the editor's text selection survives the button press.
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
    >
      <Icon size={13} strokeWidth={1.9} />
    </button>
  );
}

/** Formatting toolbar for the full-page editor — all actions via execCommand on the live selection. */
export function EditorToolbar({
  fontFamily,
  fontSize,
  onFontFamily,
  onFontSize,
  exec,
  onInsertPageBreak,
}: EditorToolbarProps) {
  return (
    <div className="glass flex flex-wrap items-center gap-1 rounded-2xl p-1.5">
      <select
        className="field !w-32 nodrag"
        value={fontFamily}
        onChange={(e) => onFontFamily(e.target.value)}
      >
        {FONT_FAMILIES.map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
      </select>
      <select
        className="field !w-16 nodrag"
        value={fontSize}
        onChange={(e) => onFontSize(Number(e.target.value))}
      >
        {FONT_SIZES.map((s) => (
          <option key={s} value={s}>
            {s}pt
          </option>
        ))}
      </select>
      <span className="mx-0.5 h-4 w-px bg-(--border)" />
      <ToolButton icon={Bold} title="Bold (Ctrl+B)" onClick={() => exec('bold')} />
      <ToolButton icon={Italic} title="Italic (Ctrl+I)" onClick={() => exec('italic')} />
      <ToolButton icon={Underline} title="Underline (Ctrl+U)" onClick={() => exec('underline')} />
      <span className="mx-0.5 h-4 w-px bg-(--border)" />
      <ToolButton icon={AlignLeft} title="Align left" onClick={() => exec('justifyLeft')} />
      <ToolButton icon={AlignCenter} title="Align center" onClick={() => exec('justifyCenter')} />
      <ToolButton icon={AlignRight} title="Align right" onClick={() => exec('justifyRight')} />
      <span className="mx-0.5 h-4 w-px bg-(--border)" />
      <ToolButton icon={List} title="Bulleted list" onClick={() => exec('insertUnorderedList')} />
      <ToolButton icon={ListOrdered} title="Numbered list" onClick={() => exec('insertOrderedList')} />
      <span className="mx-0.5 h-4 w-px bg-(--border)" />
      <ToolButton icon={FilePlus2} title="Insert page break" onClick={onInsertPageBreak} />
      <span className="mx-0.5 h-4 w-px bg-(--border)" />
      <ToolButton icon={Undo2} title="Undo (Ctrl+Z)" onClick={() => exec('undo')} />
      <ToolButton icon={Redo2} title="Redo (Ctrl+Shift+Z)" onClick={() => exec('redo')} />
    </div>
  );
}
