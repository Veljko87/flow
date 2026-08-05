/**
 * Nominal Data Chat (brief §19) — an assistant grounded in the project's
 * current Nominal Data, always in context (that's the whole point of this
 * surface), with Global Knowledge as an optional addition on top, same as
 * Topic Chat. "The chat cannot overwrite data automatically" (§19): a
 * generate/correct request gets a structured proposal a human applies —
 * never a value written directly from a chat turn.
 */

export type DataProposal = {
  /** The field definition's stable `key`, matched against the snapshot the model was given. */
  key: string;
  currentValue?: string;
  proposedValue: string;
  source?: string;
  confidence?: string;
  applied?: boolean;
  rejected?: boolean;
};

export type ProposalMessageContent = { proposals: DataProposal[] };

const PROPOSE_INSTRUCTION =
  'Respond with ONLY a single fenced ```json code block containing ' +
  '{"proposals": [{"key": "<the exact field key from the Nominal Data snapshot above>", ' +
  '"proposedValue": "...", "source": "...", "confidence": "high" | "medium" | "low"}]}. ' +
  'One entry per field you are proposing a value for. No prose before or after the code block.';

export function buildNominalDataChatSystemPrompt(
  project: { aiInstructions: string; aiInstructionsEnabled: boolean },
  nominalDataSnapshot: string,
  knowledgeContext: string,
  proposeMode: boolean,
): string {
  const parts = [
    'You are FluxDoc Nominal Data Chat, an assistant grounded in this project\'s structured project data ' +
      '("Nominal Data"). You answer questions about it, identify missing required data, detect ' +
      'contradictions between values, and compare values across phases. You never change data yourself — ' +
      'every change goes through a proposal a human reviews and applies.',
  ];
  if (project.aiInstructionsEnabled && project.aiInstructions.trim() !== '') {
    parts.push(`Project instructions:\n${project.aiInstructions.trim()}`);
  }
  parts.push(`Current Nominal Data:\n${nominalDataSnapshot.trim() === '' ? '(none yet)' : nominalDataSnapshot}`);
  if (knowledgeContext.trim() !== '') {
    parts.push(`Global Knowledge (grounding material — cite it, don't just repeat it verbatim):\n${knowledgeContext.trim()}`);
  }
  if (proposeMode) parts.push(PROPOSE_INSTRUCTION);
  return parts.join('\n\n');
}

/**
 * Parses a propose-mode response. Mirrors parseTableResponse's tolerance —
 * a fenced ```json block, a bare fence, or raw JSON with no fence — and
 * returns `null` (never throws) rather than losing the response on a
 * malformed reply; the caller falls back to showing the raw text.
 */
export function parseProposalResponse(text: string): ProposalMessageContent | null {
  const fenced = /```json\s*([\s\S]*?)```/i.exec(text) ?? /```\s*([\s\S]*?)```/.exec(text);
  const candidate = (fenced ? fenced[1] : text).trim();
  if (candidate === '') return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || !('proposals' in parsed)) return null;
  const rawProposals = (parsed as { proposals: unknown }).proposals;
  if (!Array.isArray(rawProposals) || rawProposals.length === 0) return null;

  const proposals: DataProposal[] = [];
  for (const item of rawProposals) {
    if (typeof item !== 'object' || item === null) return null;
    const { key, proposedValue, currentValue, source, confidence } = item as Record<string, unknown>;
    if (typeof key !== 'string' || key.trim() === '' || typeof proposedValue !== 'string') return null;
    proposals.push({
      key,
      proposedValue,
      currentValue: typeof currentValue === 'string' ? currentValue : undefined,
      source: typeof source === 'string' ? source : undefined,
      confidence: typeof confidence === 'string' ? confidence : undefined,
    });
  }
  return { proposals };
}
