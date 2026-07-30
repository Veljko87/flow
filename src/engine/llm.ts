/**
 * Pure LLM-node helpers: model catalog, prompt assembly, skip-if-cached hash.
 * The async runner lives in src/store/llmRunner.ts; the API call itself is
 * server-side only (/api/claude) — no key ever reaches this bundle.
 */

export const LLM_MODELS = ['claude-sonnet-5', 'claude-haiku-4-5', 'claude-opus-4-8'] as const;
export type LlmModel = (typeof LLM_MODELS)[number];

export type LlmPayload = { system: string; prompt: string };

export type LlmTextInput = { name: string; text: string };

function inputBlock(inputs: readonly LlmTextInput[]): string {
  if (inputs.length === 0) return '';
  if (inputs.length === 1) return inputs[0].text;
  return inputs.map((i) => `--- ${i.name} ---\n${i.text}`).join('\n\n');
}

/** Instruction node: custom prompt directive over inputs, grounded by context. */
export function buildInstructionPayload(
  instruction: string,
  textInputs: readonly LlmTextInput[],
  contexts: readonly string[],
): LlmPayload {
  const parts: string[] = [];
  if (contexts.length > 0) {
    parts.push(`<context>\n${contexts.join('\n\n')}\n</context>`);
  }
  parts.push(`<instruction>\n${instruction.trim()}\n</instruction>`);
  const inputs = inputBlock(textInputs);
  if (inputs !== '') parts.push(`<input>\n${inputs}\n</input>`);
  return {
    system:
      'You are FluxDoc, a document-processing transformer inside a node-based pipeline. ' +
      'Apply the instruction to the input, using the context as grounding material when present. ' +
      'Reply with the transformed content only — no preamble, no commentary, no code fences. ' +
      'Preserve {{placeholders}} verbatim when they appear.',
    prompt: parts.join('\n\n'),
  };
}

/** Translator node: target language + formatting preservation. */
export function buildTranslatorPayload(
  targetLang: string,
  textInputs: readonly LlmTextInput[],
  contexts: readonly string[],
): LlmPayload {
  const parts: string[] = [];
  if (contexts.length > 0) {
    parts.push(`<context>\n${contexts.join('\n\n')}\n</context>`);
  }
  parts.push(`<text>\n${inputBlock(textInputs)}\n</text>`);
  return {
    system:
      'You are a precise professional translator. ' +
      'Preserve the original formatting exactly: line breaks, lists, headings, punctuation, numbers ' +
      'and any {{placeholders}} stay untouched. Reply with the translation only.',
    prompt: `Translate the following into ${targetLang.trim() || 'English'}.\n\n${parts.join('\n\n')}`,
  };
}

/**
 * Skip-if-cached key: if none of these change, re-running must not call the API.
 * (String comparison — inputs are small enough that a real digest is unnecessary.)
 */
export function computeLlmHash(
  config: { model: string; temperature: number; maxTokens: number },
  payload: LlmPayload,
): string {
  return JSON.stringify([config.model, config.temperature, config.maxTokens, payload.system, payload.prompt]);
}
