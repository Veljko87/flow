const IDENT_RE = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

/** Globals shadowed with `undefined` inside the formula sandbox. */
const BLOCKED_GLOBALS = [
  'globalThis',
  'window',
  'self',
  'document',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'navigator',
  'location',
  'history',
  'alert',
  'confirm',
  'prompt',
  'setTimeout',
  'setInterval',
  'queueMicrotask',
  'process',
  'require',
  'module',
  'exports',
  'Function',
] as const;

/**
 * Coerce arbitrary user text into a valid JS identifier. Unicode letters
 * (incl. Cyrillic) are preserved — `Име улице` → `Име_улице`.
 */
export function sanitizeVarName(raw: string): string {
  let name = raw.trim().replace(/[^\p{L}\p{N}_$]/gu, '_');
  if (name === '') name = 'value';
  if (/^\p{N}/u.test(name)) name = '_' + name;
  return name;
}

/**
 * Evaluate a JS expression against an allowlisted scope: the provided upstream
 * variables, `Math`, and registered function-pack functions. Common browser
 * globals are shadowed to `undefined`. Returns a number or string; throws
 * (with a readable message) on anything else.
 */
export function evaluateFormula(
  expression: string,
  vars: Record<string, number | string>,
  funcs: Record<string, unknown> = {},
): number | string {
  const expr = expression.trim();
  if (expr === '') throw new Error('Empty expression');
  const blocked = BLOCKED_GLOBALS as readonly string[];
  const isUsable = (n: string) => IDENT_RE.test(n) && n !== 'Math' && !blocked.includes(n);
  const names = Object.keys(vars).filter(isUsable);
  // Upstream variables shadow pack functions on name collision.
  const funcNames = Object.keys(funcs).filter((n) => isUsable(n) && !names.includes(n));
  let fn: (...args: unknown[]) => unknown;
  try {
    fn = new Function(
      ...names,
      ...funcNames,
      'Math',
      ...blocked,
      `"use strict"; return (${expr});`,
    ) as (...args: unknown[]) => unknown;
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : 'Invalid expression', { cause: err });
  }
  const result = fn(
    ...names.map((n) => vars[n]),
    ...funcNames.map((n) => funcs[n]),
    Math,
    ...blocked.map(() => undefined),
  );
  if (typeof result === 'number') {
    if (!Number.isFinite(result)) throw new Error('Result is not a finite number');
    return result;
  }
  if (typeof result === 'string') return result;
  if (typeof result === 'boolean') return String(result);
  throw new Error(`Expression returned ${result === null ? 'null' : typeof result}; expected number or string`);
}
