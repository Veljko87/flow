# Architecture-impact report — Nominal Data task

Required by `claude-code-nominal-data-task.md` §"Read before writing any code".
Branch `feature/page-editor-redesign`, HEAD `b687928`. **No implementation has started.**

Note: `AGENTS.md` does not exist in this repo; `CLAUDE.md` is the equivalent and its
guardrails (TS strict, no `any`, server-side-only Claude calls, Cyrillic-first, visible
errors) are honoured. `npm run lint` is still not implemented — see §"Working rules" gap.
*(Corrected in §11: lint was implemented before merge and now passes.)*

---

## 1. Where field definitions and scoped values live today

**There is no definition/value split.** Nominal Data is one flat row type
(`src/workspace/schema.ts`):

```ts
NominalDataField = { id, projectId, key, value: string, namespace?, order, ruleIds }
```

- Stored normalized as `WorkspaceState.nominalData: Record<id, NominalDataField>`.
- Persisted whole-workspace to `localStorage['fluxdoc-workspace']`, Zod-validated on load,
  debounced writes (`useWorkspaceStore.ts`).
- **Values are always `string`.** There is no `valueType`, so no typing to hang `image` or
  `link` off.
- **Scope is project-only.** `projectId` is the only scope discriminator. There is no
  `ScopeType`, no organization tier, no phase/document scoping, and no inheritance or
  override chain for data values.

## 2. How origin/provenance is represented today

**On Nominal Data values: not at all.** None of the three axes (`status`, `approval`,
`source`) exists. No history of any kind.

The only thing named "provenance" is `ResolveResult.provenance` in
`src/engine/template.ts` — a `Record<ref, sourceLabel>` recording *which merge source won a
placeholder at render time*. That is a rendering concern, not value origin. It cannot be
extended into §2; the two must coexist.

## 3. File upload and asset storage

**Nothing in the live application.** The only upload code is
`src/nodes/ImageLibraryNode/ImageLibraryNode.tsx`, part of the React Flow canvas retired in
Task A — not rendered since, retained only at baseline `0b0b6c8`.

Its model is also the wrong shape to extend:

```ts
ImageAsset = { src: string /* base64 data URL */, w, h }
```

Base64 held **inline in application state**, with no `assetId`, `fileName`, `mimeType`,
thumbnail, or size limit. §4.1 needs the opposite of this.

## 4. Migration system

- `WORKSPACE_SCHEMA_VERSION = 1`, written into every persisted blob.
- `migrateFromPhase1()` converts the retired canvas graph; `parseWorkspace()` Zod-validates
  and recovers corrupt state rather than throwing.
- **There is no version-to-version migration runner.** Nothing dispatches on
  `schemaVersion` to upgrade v1 → v2. That has to be built before §5 can land.
- Helpful: entity schemas use `z.looseObject`, so *additive* fields do not fail validation
  on older blobs.

## 5. Field-type registry and value renderers

**Neither exists for Nominal Data.** The nearest analogue is `ValueType`
(`string|number|table|image|html|context`) in `src/engine/types.ts` — the *canvas dataflow*
type union used by the retired node graph and the resolver. It is not a registry of field
types with editors and renderers, and reusing it would conflate two unrelated concepts.

## 6. Pack system

`FunctionPack = { id, name, description, functions }` — formula functions only. No labels,
no sections, no field definitions, no label files. §1 ("section labels come from the pack,
never core code") and AC 9 ("changing the pack's label file changes the UI with no code
change") therefore require a **new pack capability**, not an extension of this one.

---

## 7. What requires migration

All of §1, §2 and §4:

| Change | Migration |
| --- | --- |
| `sectionKey` + `order` on definitions | yes — plus the definition/value split itself |
| `status`, `approval`, `sourceHistory` on values | yes — backfill every existing row |
| `individuals`, `plans`, assets collections | yes — new collections |
| `image` / `link` field types | yes — `valueType` did not previously exist |

## 8. Extend vs replace

**Extend** — workspace store and Zod patterns; persistence + corrupt-state recovery;
`newId`; Editorial Utility badge/token CSS; **`NominalDataToken`** (the §4 "typed seam"
already exists and already binds by stable `fieldId`, so renaming a key cannot orphan a
token).

**Replace** — `NominalDataField` flat row → `FieldDefinition` + `ScopedFieldValue`; canvas
`ImageAsset` → real asset store; `FunctionPack` → pack carrying sections, labels and field
definitions.

**Build new** — scope model (organization tier), version migration runner, field-type
registry, asset storage + thumbnails, Data Overview dashboard, deadlines.

---

## 9. Four decisions needed before implementation

These are not implementation details; each changes the shape of the work.

1. **Organization scope does not exist.** §1.1/§1.2 put individuals and plans at
   *organization* scope, shared across projects. Today `Project` is the root. Adding an
   Organization tier above it touches the schema, persistence, migration, and every scope
   lookup. It is the single largest structural change in this task.

2. **"Database" and "tables" are assumed; we have localStorage.** §5 says "creates the
   `individuals`, `plans`, and asset tables" and AC 1 says "every scoped value in the
   database". There is no DB. More pressing: localStorage is ~5 MB, so storing image
   originals there will fail quickly. Recommend **IndexedDB for binary assets** (keeping
   metadata in the workspace blob); the alternative is accepting only small inline images.

3. **There is no user identity.** `approvedByUserId` and `enteredByUserId` assume users;
   this is a single-user local app with no auth. Recommend a **local stub user** recorded
   honestly as such, so the audit trail is not silently fabricated.

4. **Reversibility (§5).** A v1→v2 migration that splits rows into definitions + values is
   mechanically reversible only while no v2-only data (sections, sources, assets) has been
   added. Recommend shipping it **forward-only with the old blob archived verbatim**, which
   matches the existing `legacyArchive` precedent, and documenting that rather than claiming
   reversibility we cannot honour.

---

## 10. Proposed commit sequence

Per the brief's §8 ordering, unchanged:

1. **this impact report**
2. schema + migration (incl. version runner, organization tier, pack sections)
3. source/status/approval model + resolver integration
4. DATA-mode source popover and badges
5. `image` and `link` field types (+ asset storage)
6. Data Overview dashboard
7. deadlines

Est. scope: item 2 is the riskiest — it rewrites the data model every later item depends on.

---

## 11. Status as of merge (`main` @ `3485e3b`, PR #1)

This report was written before implementation started and was never updated as the work
landed. Recording the actual outcome here rather than leaving §§1–10 read as still-open:

- **§9's four decisions were all resolved exactly as recommended.** Organization scope was
  built (`SCOPE_TYPES` includes `'organization'`; `organizationSchema` in `data/types.ts`).
  Binary assets went to IndexedDB (`data/assetStore.ts`), metadata only in the workspace
  blob. A local stub user was recorded honestly (`localUserSchema`, `DEFAULT_LOCAL_USER`,
  `LOCAL_USER_ID`) rather than fabricating auth. The v1→v2 migration shipped forward-only
  with the old blob archived verbatim in `legacyArchive`, matching the existing precedent.
- **The commit sequence in §10 stopped one item short.** An 8th item — **Rule Chat + safe
  rule persistence** — was built later, as an addendum after commit 7, once it turned up
  missing during a later acceptance audit. It isn't in this document's own scope because
  `claude-code-nominal-data-task.md` (the brief this report was written against) never
  listed it — that brief's Task C and `PHASE_2A_PAGE_EDITOR_REDESIGN.md`'s Task C diverged,
  and neither architecture document cross-referenced the other's item list. That's the
  actual reason the gap wasn't caught until the final Task F pass, not an oversight during
  implementation itself.
- **Line 8's lint note is now wrong.** `npm run lint` is implemented (`eslint.config.js`,
  added in Task F) and passes with 0 errors. See `ARCHITECTURE_PHASE_2A.md` §7 for the
  corresponding correction to its §6.3.
