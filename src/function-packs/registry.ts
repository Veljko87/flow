/**
 * Function pack registry — domain plugins callable from Formula nodes.
 *
 * A pack is a self-contained folder in `src/function-packs/<pack-id>/` whose
 * index module default-exports a FunctionPack. Adding a new industry pack is a
 * single-folder drop-in: create the folder, then register it in
 * `src/function-packs/index.ts`.
 */

export type PackFunction = (...args: never[]) => string | number;

export type FunctionPack = {
  /** Stable id referenced by .fluxdoc files (e.g. "serbian-aec"). */
  id: string;
  name: string;
  description: string;
  functions: Record<string, PackFunction>;
};

const packs = new Map<string, FunctionPack>();

export function registerPack(pack: FunctionPack): void {
  packs.set(pack.id, pack);
}

export function getPacks(): FunctionPack[] {
  return [...packs.values()];
}

export function getPackIds(): string[] {
  return [...packs.keys()];
}

/** Merged function scope injected into the formula sandbox. */
export function getFunctionScope(): Record<string, PackFunction> {
  const scope: Record<string, PackFunction> = {};
  for (const pack of packs.values()) {
    for (const [name, fn] of Object.entries(pack.functions)) scope[name] = fn;
  }
  return scope;
}

/** Pack ids whose functions appear in the given formula expressions (for .fluxdoc manifests). */
export function packsUsedIn(expressions: readonly string[]): string[] {
  const joined = expressions.join('\n');
  return getPacks()
    .filter((pack) => Object.keys(pack.functions).some((fn) => joined.includes(fn)))
    .map((pack) => pack.id);
}
