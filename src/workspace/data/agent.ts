import { describeDocumentBlocks } from './agentOps';

/**
 * Agent mode prompt assembly (brief §20). Two distinct Claude calls, never
 * one — "the Agent must not directly edit while reasoning":
 *
 *   1. Plan stage: instruction + full inspectable scope → a structured plan
 *      the user reviews and approves before anything else happens.
 *   2. Operations stage: the *approved* plan + the same scope → a Zod-
 *      validated list of structured operations (see `agentOps.ts`), shown as
 *      a diff before anything is applied.
 *
 * Both stages share the same context block so the model reasons over
 * identical grounding at both steps; only the trailing instruction differs.
 */

export type AgentScope = 'active-document' | 'selected-documents' | 'phase';

export type AgentTargetDocument = { id: string; name: string; content: unknown };
export type AgentTopicContext = { id: string; name: string; instructions: string; transcript: string };
export type AgentPlan = { summary: string; steps: string[] };

const SCOPE_LABEL: Record<AgentScope, string> = {
  'active-document': 'the active document only',
  'selected-documents': 'the selected documents',
  phase: 'every document in the current phase',
};

function buildSharedContext(
  project: { aiInstructions: string; aiInstructionsEnabled: boolean },
  scope: AgentScope,
  targetDocuments: readonly AgentTargetDocument[],
  topics: readonly AgentTopicContext[],
  nominalDataSnapshot: string,
  knowledgeContext: string,
  missingValueWarnings: readonly string[],
): string[] {
  const parts: string[] = [];
  if (project.aiInstructionsEnabled && project.aiInstructions.trim() !== '') {
    parts.push(`Project instructions:\n${project.aiInstructions.trim()}`);
  }
  parts.push(`Target scope: ${SCOPE_LABEL[scope]}.`);
  parts.push(`Current Nominal Data:\n${nominalDataSnapshot.trim() === '' ? '(none yet)' : nominalDataSnapshot}`);
  if (missingValueWarnings.length > 0) {
    parts.push(`Missing required data:\n${missingValueWarnings.join('\n')}`);
  }
  if (topics.length > 0) {
    const topicsBlock = topics
      .map((t) => `Topic "${t.name}" (id: ${t.id})${t.instructions.trim() !== '' ? `\nInstructions: ${t.instructions.trim()}` : ''}${t.transcript.trim() !== '' ? `\nRecent conversation:\n${t.transcript.trim()}` : ''}`)
      .join('\n\n');
    parts.push(`Selected Topics:\n${topicsBlock}`);
  }
  if (knowledgeContext.trim() !== '') {
    parts.push(`Global Knowledge (grounding material — cite it, don't just repeat it verbatim):\n${knowledgeContext.trim()}`);
  }
  const docsBlock = targetDocuments
    .map((d) => `Document "${d.name}" (id: ${d.id}), blocks:\n${describeDocumentBlocks(d.content)}`)
    .join('\n\n');
  parts.push(`Target document content (block indices below are exactly what "blockIndex"/"afterBlockIndex" must reference):\n${docsBlock}`);
  return parts;
}

const PLAN_INSTRUCTION =
  'Respond with ONLY a single fenced ```json code block containing ' +
  '{"summary": "one paragraph describing the overall approach", ' +
  '"steps": ["one short sentence per concrete step, in the order you would perform them"]}. ' +
  'No prose before or after the code block. Do not propose the actual operations yet — this is only the plan.';

export function buildAgentPlanSystemPrompt(
  project: { aiInstructions: string; aiInstructionsEnabled: boolean },
  scope: AgentScope,
  targetDocuments: readonly AgentTargetDocument[],
  topics: readonly AgentTopicContext[],
  nominalDataSnapshot: string,
  knowledgeContext: string,
  missingValueWarnings: readonly string[],
): string {
  const parts = [
    'You are the FluxDoc Agent, embedded in a professional technical-document authoring workspace. ' +
      'Given an instruction and full context (Nominal Data, Topics, knowledge, and the target document(s)), ' +
      'you first produce a short structured PLAN for how you would fill or update the target scope. ' +
      'You never edit anything directly while reasoning — the plan is reviewed by a human before you go further.',
    ...buildSharedContext(project, scope, targetDocuments, topics, nominalDataSnapshot, knowledgeContext, missingValueWarnings),
    PLAN_INSTRUCTION,
  ];
  return parts.join('\n\n');
}

/**
 * Parses a plan response — a fenced ```json block, a bare fence, or raw JSON,
 * same tolerance as the other structured parsers in this codebase. Returns
 * `null` (never throws) on anything that doesn't parse to a non-empty summary
 * and a non-empty step list, so the caller can show a clear error instead of
 * silently accepting a hollow plan.
 */
export function parseAgentPlan(text: string): AgentPlan | null {
  const fenced = /```json\s*([\s\S]*?)```/i.exec(text) ?? /```\s*([\s\S]*?)```/.exec(text);
  const candidate = (fenced ? fenced[1] : text).trim();
  if (candidate === '') return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { summary, steps } = parsed as Record<string, unknown>;
  if (typeof summary !== 'string' || summary.trim() === '') return null;
  if (!Array.isArray(steps) || steps.length === 0 || !steps.every((s) => typeof s === 'string' && s.trim() !== '')) return null;
  return { summary, steps: steps as string[] };
}

const OPERATIONS_INSTRUCTION_HEADER =
  'The plan below has been approved by the user. Now respond with ONLY a single fenced ```json code block ' +
  'containing a JSON array of operations that carry out the plan. Each entry must be one of exactly these shapes ' +
  '(the "op" field selects which):\n' +
  '{"op":"insertBlock","documentId":"...","afterBlockIndex":N,"text":"..."} — afterBlockIndex -1 means the very beginning\n' +
  '{"op":"replaceBlock","documentId":"...","blockIndex":N,"text":"..."}\n' +
  '{"op":"deleteBlock","documentId":"...","blockIndex":N}\n' +
  '{"op":"insertTable","documentId":"...","afterBlockIndex":N,"rows":[["header1","header2"],["a","b"]]}\n' +
  '{"op":"updateToken","documentId":"...","blockIndex":N,"fieldKey":"...","namespace":"..."} — inserts a live Nominal Data reference\n' +
  '{"op":"addSection","documentId":"...","afterBlockIndex":N,"title":"..."}\n' +
  '{"op":"addPageBreak","documentId":"...","afterBlockIndex":N}\n' +
  '{"op":"proposeDataUpdate","key":"<exact Nominal Data field key>","proposedValue":"...","source":"...","confidence":"high|medium|low"} — never edits data directly, only proposes it\n' +
  '{"op":"createTopic","documentId":"...","name":"...","instructions":"..."}\n' +
  'Only use documentId values from the target documents listed below. Only use blockIndex/afterBlockIndex values ' +
  'that make sense against the numbered blocks shown for that document. No prose before or after the code block.';

export function buildAgentOperationsSystemPrompt(
  project: { aiInstructions: string; aiInstructionsEnabled: boolean },
  scope: AgentScope,
  targetDocuments: readonly AgentTargetDocument[],
  topics: readonly AgentTopicContext[],
  nominalDataSnapshot: string,
  knowledgeContext: string,
  missingValueWarnings: readonly string[],
  plan: AgentPlan,
): string {
  const parts = [
    'You are the FluxDoc Agent, embedded in a professional technical-document authoring workspace.',
    ...buildSharedContext(project, scope, targetDocuments, topics, nominalDataSnapshot, knowledgeContext, missingValueWarnings),
    `Approved plan:\n${plan.summary}\n${plan.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
    OPERATIONS_INSTRUCTION_HEADER,
  ];
  return parts.join('\n\n');
}

/** Caps a Topic's transcript sent as Agent context — the plan/operations prompts already carry a lot. */
export function buildTopicTranscript(
  messages: readonly { role: string; contentType: string; content: unknown }[],
  charLimit = 4000,
): string {
  const lines = messages
    .filter((m) => m.contentType === 'text' && typeof m.content === 'string' && m.content.trim() !== '')
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content as string}`);
  const combined = lines.join('\n');
  return combined.length <= charLimit ? combined : `${combined.slice(-charLimit)}`;
}
