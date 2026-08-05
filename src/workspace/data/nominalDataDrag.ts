import type { EffectiveValue } from './resolve';

/**
 * Nominal Data → document/prompt drag-insert (audit B4, spec §13). Confirmed
 * genuinely missing during the Stage 0 audit — `insertNominalDataToken`
 * existed as a TipTap command, unit-tested directly, but nothing in the UI
 * ever called it. This module is the shared payload/resolution seam behind
 * both drop targets (the rich document editor and the plain-textarea chat
 * composers), so the two insertion paths agree on what a "dragged field"
 * carries.
 */

export const NOMINAL_DATA_DRAG_MIME = 'application/x-fluxdoc-nominal-data';

export type NominalDataDragPayload = {
  fieldId: string;
  namespace: string;
  key: string;
  /** Snapshotted at drag-start, for the "insert current value as editable text" alternative — the live token option re-resolves independently. */
  currentValueText: string;
};

export function serializeNominalDataDragPayload(payload: NominalDataDragPayload): string {
  return JSON.stringify(payload);
}

/** Tolerant — returns `null` (never throws) on malformed drag data, e.g. a drop from an unrelated source that happens to share the MIME type. */
export function parseNominalDataDragPayload(raw: string): NominalDataDragPayload | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const { fieldId, namespace, key, currentValueText } = parsed;
    if (typeof fieldId !== 'string' || fieldId === '') return null;
    if (typeof key !== 'string' || key === '') return null;
    if (typeof namespace !== 'string') return null;
    if (typeof currentValueText !== 'string') return null;
    return { fieldId, namespace, key, currentValueText };
  } catch {
    return null;
  }
}

const PLACEHOLDER_RE = /\{\{([^}]+)\}\}/g;

/**
 * Resolves `{{key}}` / `{{namespace:key}}` placeholders in prompt text
 * against the given effective fields, evaluated fresh at call time — the
 * caller is expected to pass a live snapshot, so a placeholder dropped into
 * a textarea earlier still resolves to whatever the field holds *now*
 * (spec §13: "must use the latest source value at execution time"), not
 * whatever it held when the user dropped it. An unresolved placeholder is
 * left exactly as written rather than silently blanked, mirroring the
 * `[NOT FOUND]` philosophy elsewhere in this codebase — losing text a human
 * typed is worse than leaving a literal `{{key}}` for them to notice.
 */
export function resolvePromptPlaceholders(text: string, effective: readonly EffectiveValue[]): string {
  const byKey = new Map<string, string>();
  const byNamespacedKey = new Map<string, string>();
  for (const item of effective) {
    if (item.value === undefined) continue;
    byKey.set(item.definition.key, item.text);
    if (item.definition.namespace) byNamespacedKey.set(`${item.definition.namespace}:${item.definition.key}`, item.text);
  }
  return text.replace(PLACEHOLDER_RE, (whole, ref: string) => {
    const trimmed = ref.trim();
    return byNamespacedKey.get(trimmed) ?? byKey.get(trimmed) ?? whole;
  });
}
