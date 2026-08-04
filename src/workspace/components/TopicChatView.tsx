import { useEffect, useRef, useState } from 'react';
import { Send, SquarePlus } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import type { ChatStreamStatus } from '../useWorkspaceStore';
import type { ChatMessage, Topic } from '../schema';

/**
 * Topic Chat (Phase 2A §16) — the chat and generation workspace for one
 * selected Topic. Responses render as editorial blocks, not chat bubbles,
 * per §16's explicit steer away from "heavy chat bubbles".
 *
 * Global Knowledge, file/webpage/text/web-search sources, and the Agent
 * entry point are Task E (§21/§22) — the composer's `+` source menu is a
 * disabled, honestly-labelled placeholder until then rather than a dead menu
 * that looks live.
 */
const MODELS = [
  { value: 'claude-sonnet-5', label: 'Sonnet 5' },
  { value: 'claude-haiku-4-5', label: 'Haiku 4.5' },
  { value: 'claude-opus-4-8', label: 'Opus 4.8' },
];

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

  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState<string>('claude-sonnet-5');
  const scrollRef = useRef<HTMLDivElement>(null);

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
    sendTopicMessage(topic.id, trimmed, model);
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
              />
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-(--border-subtle) p-2">
        <div className="rounded-lg border border-(--border-default) bg-(--input-background) p-2">
          <textarea
            className="min-h-[64px] w-full resize-none bg-transparent text-[11.5px] text-ink outline-none placeholder:text-ink-4"
            placeholder="Ask Topic Chat… (Ctrl/Cmd+Enter to send)"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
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
              title="Files, webpage, text, web search, and Global Knowledge arrive in Task E"
              disabled
            >
              <SquarePlus size={13} />
            </button>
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
}: {
  message: ChatMessage;
  stream: ChatStreamStatus | undefined;
  onRegenerate: () => void;
  onCancel: () => void;
  onInsert: () => void;
  onInsertLinked: () => void;
}) {
  const isBusy = stream?.status === 'pending' || stream?.status === 'streaming';
  const isError = stream?.status === 'error';
  const liveText = isBusy ? (stream?.text ?? '') : typeof message.content === 'string' ? message.content : '';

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
    void navigator.clipboard.writeText(liveText);
  };

  return (
    <div className="group flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <span className="label">{modelLabel(message.provenance)}</span>
        {isBusy && <span className="font-mono text-[9px] text-accent">generating…</span>}
        {isError && <span className="font-mono text-[9px] text-(--danger)">error</span>}
      </div>

      {isError ? (
        <p className="text-[11px] text-(--danger)">{stream?.error}</p>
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
              disabled={liveText.trim() === ''}
              onClick={onInsert}
              title="Plain paragraphs at the cursor — no live link back to this response"
            >
              Insert as editable copy
            </button>
            <button
              className="hover:text-accent disabled:pointer-events-none disabled:text-ink-4"
              disabled={liveText.trim() === ''}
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
              disabled={liveText.trim() === ''}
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
