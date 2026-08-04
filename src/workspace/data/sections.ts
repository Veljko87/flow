import type { FieldDefinition } from './types';

/**
 * Pack-supplied sections and labels.
 *
 * Task brief §1: "section labels come from the workflow pack, never from core
 * code", and AC 9: "changing the pack's label file changes the UI with no code
 * change". This module is therefore a registry, not a table of strings — core
 * code knows that sections exist and how to look one up, and knows nothing
 * about `individuals`, `plans`, or `Пројекат`.
 *
 * The existing `FunctionPack` carries formula functions only, so this is a
 * second, independent pack capability rather than an extension of that type.
 * A pack registers whichever it has.
 */

export type SectionDefinition = {
  /** Stable key stored on `FieldDefinition.sectionKey`. */
  key: string;
  /** Label lookup key resolved through `labels`. */
  labelKey: string;
  order: number;
};

/**
 * `labels[locale][labelKey]`. `defaultLocale` is used when the requested
 * locale has no entry — the fallback chain never produces an empty string.
 */
export type PackDataContribution = {
  packId: string;
  packVersion: string;
  defaultLocale: string;
  sections: SectionDefinition[];
  labels: Record<string, Record<string, string>>;
  /** Field definitions the pack ships with. */
  fields?: FieldDefinition[];
};

const contributions = new Map<string, PackDataContribution>();

export function registerPackData(contribution: PackDataContribution): void {
  contributions.set(contribution.packId, contribution);
}

export function getPackData(packId: string): PackDataContribution | undefined {
  return contributions.get(packId);
}

export function getPackDataContributions(): PackDataContribution[] {
  return [...contributions.values()];
}

/** Test seam — packs are module-level singletons otherwise. */
export function clearPackData(): void {
  contributions.clear();
}

/**
 * Every registered section, in order. Duplicate keys across packs resolve
 * first-wins: silently letting a later pack shadow an earlier one would move a
 * user's fields under a different heading without warning.
 */
export function getSections(): SectionDefinition[] {
  const seen = new Map<string, SectionDefinition>();
  for (const contribution of contributions.values()) {
    for (const section of contribution.sections) {
      if (!seen.has(section.key)) seen.set(section.key, section);
    }
  }
  return [...seen.values()].sort((a, b) => a.order - b.order);
}

export function getSection(key: string): SectionDefinition | undefined {
  return getSections().find((s) => s.key === key);
}

/**
 * Resolve a label key: requested locale → pack default locale → the key itself.
 * Returning the raw key (rather than an empty string) keeps a missing
 * translation visible instead of blanking a row.
 */
export function resolveLabel(labelKey: string, locale = 'sr'): string {
  for (const contribution of contributions.values()) {
    const exact = contribution.labels[locale]?.[labelKey];
    if (exact !== undefined) return exact;
  }
  for (const contribution of contributions.values()) {
    const fallback = contribution.labels[contribution.defaultLocale]?.[labelKey];
    if (fallback !== undefined) return fallback;
  }
  return labelKey;
}

/** Section heading for the DATA view and the dashboard. */
export function sectionLabel(sectionKey: string, locale = 'sr'): string {
  const section = getSection(sectionKey);
  return section ? resolveLabel(section.labelKey, locale) : sectionKey;
}

/** A field's display label: pack label if it declares one, else its raw key. */
export function fieldLabel(field: FieldDefinition, locale = 'sr'): string {
  return field.labelKey === undefined ? field.key : resolveLabel(field.labelKey, locale);
}

/**
 * Section every v1 field lands in, per brief §1.3 ("existing fields move into
 * this section"). Also the home for any field whose section key no longer
 * resolves, so a removed pack cannot make fields disappear from the UI.
 */
export const FALLBACK_SECTION_KEY = 'project';
