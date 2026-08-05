import { useEffect, useRef, useState } from 'react';
import { Send, SquarePlus, Table2 } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import type { ChatStreamStatus } from '../useWorkspaceStore';
import type { TableMessageContent } from '../data/topicChat';
import type { ChatMessage, Topic } from '../schema';
import { usePromptDropTarget } from '../usePromptDropTarget';

/**
 * Topic Chat (Phase 2A §16) — the chat and generation workspace for one
 * selected Topic. Responses render as editorial blocks, not chat bubbles,
 * per §16's explicit steer away from "heavy chat bubbles".
 *
 * The GK checkbox includes enabled project-level Global Knowledge sources
 * (§21) — managed from the project menu's "Global Knowledge" dialog, not
 * here; this composer only decides whether *this* turn uses them. File/
 * webpage/text/web-search *attachment from the composer itself*, and the
 * Agent entry point, remain a follow-up — the `+` source menu stays a
 * disabled, honestly-labelled placeholder until then.
 */
const MODELS = [
  { value: 'claude-sonnet-5', label: 'Sonnet 5' },
  { value: 'claude-haiku-4-5', label: 'Haiku 4.5' },
  { value: 'claude-opus-4-8', label: 'Opus 4.8' },
];

/** Custom drag payload MIME type — DocumentEditor.tsx's drop handler reads this same constant. */
export const RESPONSE_DRAG_MIME = 'application/x-fluxdoc-response';

function modelLabel(provenance: unknown): string {
  if (typeof provenance === 'object' && provenance !== null && 'model' in provenance) {
    const model = (provenance as { model: unknown }).model;
    if (typeof model === 'string' && model.trim() !== '') return model;
  }
  return 'assistant';
}

export function TopicChatView({ topic }: { topic: Topic }) {
  const messagesMap = useWorkspaceStore((s) => s.messages);
  const chatStreamState = useWorkspaceStore((s) => s.chatStreamState);
  const sendTopicMessage = useWorkspaceStore((s) => s.sendTopicMessage);
  const regenerateTopicMessage = useWorkspaceStore((s) => s.regenerateTopicMessage);
  const cancelTopicMessage = useWorkspaceStore((s) => s.cancelTopicMessage);
  const insertTopicMessageIntoDocument = useWorkspaceStore((s) => s.insertTopicMessageIntoDocument);
  const insertTopicMessageAsLinkedContent = useWorkspaceStore((s) => s.insertTopicMessageAsLinkedContent);
  const setTableMessageRows = useWorkspaceStore((s) => s.setTableMessageRows);
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);
  const knowledgeSources = useWorkspaceStore((s) => s.knowledgeSources);

  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState<string>('claude-sonnet-5');
  const [asTable, setAsTable] = useState(false);
  const [useGlobalKnowledge, setUseGlobalKnowledge] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const promptDrop = usePromptDropTarget(promptRef, setPrompt);

  // §21: "show the active source list before execution" — the checkbox's own
  // tooltip is that list, so a user can see exactly what "on" means right now.
  const enabledGlobalSources = (project?.globalKnowledgeSourceIds ?? [])
    .map((id) => knowledgeSources[id])
    .filter((s): s is NonNullable<typeof s> => s !== undefined && s.enabled);

  const messages = topic.messageIds
    .map((id) => messagesMap[id])
    .filter((m): m is ChatMessage => m !== undefined);

  const anyStreaming = messages.some((m) => {
    const status = chatStreamState[m.id]?.status;
    return status === 'pending' || status === 'streaming';
  });

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, chatStreamState]);

  const submit = () => {
    const trimmed = prompt.trim();
    if (trimmed === '' || anyStreaming) return;
    sendTopicMessage(topic.id, trimmed, model, asTable ? 'table' : 'text', useGlobalKnowledge);
    setPrompt('');
  };

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2.5">
        {messages.length === 0 ? (
          <p className="p-2 text-[11px] text-ink-3">
            Ask this Topic to research, draft, rewrite, extract, structure, calculate, or summarize —
            grounded in {topic.instructions.trim() === '' ? 'its instructions once you set them' : 'its instructions'}.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {messages.map((message) => (
              <MessageBlock
                key={message.id}
                message={message}
                stream={chatStreamState[message.id]}
                onRegenerate={() => regenerateTopicMessage(message.id)}
                onCancel={() => cancelTopicMessage(message.id)}
                onInsert={() => insertTopicMessageIntoDocument(message.id)}
                onInsertLinked={() => insertTopicMessageAsLinkedContent(message.id)}
                onEditTable={(rows) => setTableMessageRows(message.id, rows)}
              />
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-(--border-subtle) p-2">
        <div
          className={`rounded-lg border border-(--border-default) bg-(--input-background) p-2 ${promptDrop.dragOver ? 'ring-2 ring-(--accent-border)' : ''}`}
        >
          <textarea
            ref={promptRef}
            className="min-h-[64px] w-full resize-none bg-transparent text-[11.5px] text-ink outline-none placeholder:text-ink-4"
            placeholder={asTable ? 'Describe the table to generate…' : 'Ask Topic Chat… (Ctrl/Cmd+Enter to send) — drag a Nominal Data field in'}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onDragOver={promptDrop.onDragOver}
            onDragLeave={promptDrop.onDragLeave}
            onDrop={promptDrop.onDrop}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="mt-1 flex items-center gap-1.5">
            <button
              className="icon-btn !p-1"
              title="Files, webpage, and web search sources arrive in a follow-up — attach Global Knowledge sources via the project menu for now"
              disabled
            >
              <SquarePlus size={13} />
            </button>
            <button
              className="icon-btn !p-1"
              title={asTable ? 'Generating a table — click to switch back to text' : 'Generate a structured table instead of text'}
              aria-pressed={asTable}
              onClick={() => setAsTable((v) => !v)}
            >
              <Table2 size={13} />
            </button>
            <label
              className="flex items-center gap-1 text-[10px] text-ink-3"
              title={
                enabledGlobalSources.length === 0
                  ? 'No Global Knowledge sources yet — add some from the project menu'
                  : `Includes: ${enabledGlobalSources.map((s) => s.name || s.reference).join(', ')}`
              }
            >
              <input
                type="checkbox"
                checked={useGlobalKnowledge}
                disabled={enabledGlobalSources.length === 0}
                onChange={(e) => setUseGlobalKnowledge(e.target.checked)}
              />
              GK
            </label>
            <select
              className="field !w-auto !py-1 !text-[10px]"
              aria-label="Model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              {MODELS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              className="icon-btn ml-auto !bg-accent !text-white hover:!bg-(--accent-hover) disabled:!bg-(--border-default) disabled:!text-ink-4"
              title="Send"
              disabled={prompt.trim() === '' || anyStreaming}
              onClick={submit}
            >
              <Send size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MessageBlock({
  message,
  stream,
  onRegenerate,
  onCancel,
  onInsert,
  onInsertLinked,
  onEditTable,
}: {
  message: ChatMessage;
  stream: ChatStreamStatus | undefined;
  onRegenerate: () => void;
  onCancel: () => void;
  onInsert: () => void;
  onInsertLinked: () => void;
  onEditTable: (rows: string[][]) => void;
}) {
  const isBusy = stream?.status === 'pending' || stream?.status === 'streaming';
  const isError = stream?.status === 'error';
  const isTable = !isBusy && !isError && message.contentType === 'table';
  const tableRows = isTable ? (message.content as TableMessageContent).rows : null;
  const liveText = isBusy ? (stream?.text ?? '') : typeof message.content === 'string' ? message.content : '';
  const hasInsertableContent = isTable ? (tableRows?.length ?? 0) > 0 : liveText.trim() !== '';

  if (message.role === 'user') {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="label">You</span>
        <p className="text-[11.5px] whitespace-pre-wrap text-ink">
          {typeof message.content === 'string' ? message.content : ''}
        </p>
      </div>
    );
  }

  const copy = () => {
    const text = isTable && tableRows ? tableRows.map((row) => row.join('\t')).join('\n') : liveText;
    void navigator.clipboard.writeText(text);
  };

  return (
    <div
      className="group flex flex-col gap-1"
      // Dragging into the document (§16) — disabled while streaming, since
      // there is no final content yet to hand over.
      draggable={hasInsertableContent && !isBusy}
      onDragStart={(e) => {
        if (!hasInsertableContent) return;
        e.dataTransfer.setData(RESPONSE_DRAG_MIME, message.id);
        e.dataTransfer.setData('text/plain', isTable && tableRows ? tableRows.map((row) => row.join('\t')).join('\n') : liveText);
        e.dataTransfer.effectAllowed = 'copy';
      }}
    >
      <div className="flex items-center gap-1.5">
        <span className="label">{modelLabel(message.provenance)}</span>
        {isBusy && <span className="font-mono text-[9px] text-accent">generating…</span>}
        {isError && <span className="font-mono text-[9px] text-(--danger)">error</span>}
      </div>

      {isError ? (
        <p className="text-[11px] text-(--danger)">{stream?.error}</p>
      ) : isTable && tableRows ? (
        <TableGrid rows={tableRows} onChange={onEditTable} />
      ) : (
        <p className="text-[11.5px] leading-relaxed whitespace-pre-wrap text-ink">
          {liveText === '' && isBusy ? '…' : liveText}
        </p>
      )}

      <div className="flex items-center gap-2 text-[10px] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {isBusy ? (
          <button className="hover:text-ink" onClick={onCancel}>
            Stop
          </button>
        ) : (
          <>
            <button
              className="hover:text-accent disabled:pointer-events-none disabled:text-ink-4"
              disabled={!hasInsertableContent}
              onClick={onInsert}
              title="Plain content at the cursor — no live link back to this response"
            >
              Insert as editable copy
            </button>
            <button
              className="hover:text-accent disabled:pointer-events-none disabled:text-ink-4"
              disabled={!hasInsertableContent}
              onClick={onInsertLinked}
              title="Same content, wrapped with its source Topic, prompt, model, and timestamp"
            >
              Insert as linked content
            </button>
            <button className="hover:text-ink" onClick={onRegenerate}>
              Regenerate
            </button>
            <button
              className="hover:text-ink disabled:pointer-events-none disabled:text-ink-4"
              disabled={!hasInsertableContent}
              onClick={copy}
            >
              Copy
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Compact editable table preview (§16: "must remain a real editable table,
 * not an image or flattened text" — and "edit before insertion"). Every
 * keystroke commits straight to the message's stored rows so the eventual
 * insert always reflects exactly what's on screen.
 */
function TableGrid({ rows, onChange }: { rows: string[][]; onChange: (rows: string[][]) => void }) {
  const setCell = (rowIndex: number, cellIndex: number, value: string) => {
    const next = rows.map((row) => [...row]);
    next[rowIndex][cellIndex] = value;
    onChange(next);
  };

  return (
    <div className="thin-scroll overflow-x-auto rounded border border-(--border-subtle)">
      <table className="w-full border-collapse text-[10.5px]">
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="border border-(--border-subtle) p-0">
                  <input
                    className={`w-full min-w-[64px] bg-transparent px-1.5 py-1 outline-none focus:bg-(--accent-soft) ${
                      rowIndex === 0 ? 'font-medium text-ink' : 'text-ink-2'
                    }`}
                    value={cell}
                    onChange={(e) => setCell(rowIndex, cellIndex, e.target.value)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
