import { evaluateFormula } from '../../engine/formula';

/**
 * Rule Chat (brief §14) — a compact, per-field assistant that turns a
 * natural-language description into a deterministic JS expression, using the
 * exact same sandboxed evaluator (`engine/formula.ts`) and function-pack
 * registry the Phase 1 Formula node already relies on. "Rules must reuse the
 * safe formula/reactive infrastructure. Never execute unrestricted arbitrary
 * JavaScript" — there is no separate execution path here, only a different
 * front door to `evaluateFormula`.
 *
 * The workflow is chat-shaped but never write-shaped: Rule Chat proposes an
 * expression and a client-side test result; only an explicit confirm turns
 * that proposal into a saved `Rule`, and only an explicit Apply on that saved
 * rule ever writes a Nominal Data value (as a `computed` source, so the
 * existing dependency-invalidation machinery in `data/values.ts` picks it up
 * for free the moment an input changes).
 */

export type RuleAvailableField = { key: string; varName: string; valueText: string };

export type RuleProposal = { explanation: string; expression: string; usesFieldKeys: string[] };

export type RuleTestResult = { ok: true; value: string } | { ok: false; error: string };

export type RuleProposalMessageContent = RuleProposal & {
  testResult: RuleTestResult;
  confirmed?: boolean;
};

/** Persisted `Rule.executableDefinition` shape — schema keeps it `unknown`, this is the boundary cast. */
export type RuleExecutableDefinition = { expression: string; inputFieldIds: string[] };

const RULE_INSTRUCTION =
  'Respond with ONLY a single fenced ```json code block containing ' +
  '{"explanation": "one sentence describing what the rule computes, in plain language", ' +
  '"expression": "a single JS expression using ONLY the variable and function names listed above — never any other identifier or any unlisted global", ' +
  '"usesFieldKeys": ["<a field key from the Available fields list above, one entry per variable your expression actually reads>"]}. ' +
  'No prose before or after the code block. You never write a value yourself — a human must test and confirm before this becomes an active rule.';

export function buildRuleChatSystemPrompt(
  project: { aiInstructions: string; aiInstructionsEnabled: boolean },
  field: { key: string; valueText: string },
  availableFields: readonly RuleAvailableField[],
  availableFunctionNames: readonly string[],
  knowledgeContext: string,
): string {
  const parts = [
    'You are FluxDoc Rule Chat, an assistant that turns a natural-language description into a ' +
      'deterministic JS expression computing a value for one Nominal Data field. The expression runs ' +
      'in a sandboxed evaluator with no network, DOM, or unrestricted JavaScript access — only the ' +
      'variables and functions explicitly listed below exist.',
  ];
  if (project.aiInstructionsEnabled && project.aiInstructions.trim() !== '') {
    parts.push(`Project instructions:\n${project.aiInstructions.trim()}`);
  }
  parts.push(
    `Field this rule computes a value for: "${field.key}" (current value: ${field.valueText.trim() === '' ? '(empty)' : field.valueText}).`,
  );
  parts.push(
    availableFields.length > 0
      ? `Available fields (reference by variable name):\n${availableFields
          .map((f) => `${f.key} → variable ${f.varName} = ${f.valueText.trim() === '' ? '(empty)' : f.valueText}`)
          .join('\n')}`
      : 'No other Nominal Data fields are available to reference.',
  );
  parts.push(
    availableFunctionNames.length > 0
      ? `Available functions: ${availableFunctionNames.join(', ')}.`
      : 'No function packs are registered.',
  );
  if (knowledgeContext.trim() !== '') {
    parts.push(`Global Knowledge (grounding material — cite it, don't just repeat it verbatim):\n${knowledgeContext.trim()}`);
  }
  parts.push(RULE_INSTRUCTION);
  return parts.join('\n\n');
}

/**
 * Parses a fenced/bare-fenced/raw JSON proposal, same tolerance as every
 * other structured parser in this codebase. Returns `null` (never throws) on
 * anything that isn't a non-empty explanation + non-empty expression +
 * a `usesFieldKeys` string array (possibly empty, for a rule with no inputs).
 */
export function parseRuleProposal(text: string): RuleProposal | null {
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
  const { explanation, expression, usesFieldKeys } = parsed as Record<string, unknown>;
  if (typeof explanation !== 'string' || explanation.trim() === '') return null;
  if (typeof expression !== 'string' || expression.trim() === '') return null;
  if (!Array.isArray(usesFieldKeys) || !usesFieldKeys.every((k) => typeof k === 'string')) return null;
  return { explanation, expression, usesFieldKeys: usesFieldKeys as string[] };
}

/** Runs an expression through the real sandboxed evaluator; never throws — failure is data, not an exception the caller must catch. */
export function testRuleExpression(
  expression: string,
  vars: Record<string, string | number>,
  funcs: Record<string, unknown>,
): RuleTestResult {
  try {
    return { ok: true, value: String(evaluateFormula(expression, vars, funcs)) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Evaluation failed.' };
  }
}
