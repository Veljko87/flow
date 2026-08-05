# Phase 2A — Architecture & Migration Note

> Required by `PHASE_2A_PAGE_EDITOR_REDESIGN.md` §1.9.
> Branch: `feature/page-editor-redesign`
> Baseline (recovery point): commit `0b0b6c8` on `main`

---

## 1. What this branch changes

FluxDoc was a **reactive node-canvas** document processor: the user wired typed nodes
(Data → Formula → Document) on a React Flow canvas, and documents were an output of the
graph.

Phase 2A inverts that. The product becomes a **document-first authoring workspace**: the
user edits paginated pages directly, and project data, rules, Topics, AI responses, and
agents operate *around* the document.

This is a product-direction change, not a reskin. The visible canvas goes away. The engine
underneath it does not.

---

## 2. Retained Phase 1 systems

All of the following are kept, and are being **decoupled from React Flow** rather than
rewritten. This is the majority of the tested value in the repo.

### Core engine (`src/engine/`)

| Module | Retained capability | Phase 2A role |
| --- | --- | --- |
| `template.ts` | `{{key}}`, `{{NAMESPACE:key}}`, 3-pass nested resolution, merge priority, `[NOT FOUND]` chips, `{{image:…}}` / `{{table:…}}` blocks, alias splitting, Cyrillic-first | Resolver behind **live Nominal Data tokens** in documents and prompts |
| `formula.ts` | Sandboxed `new Function` with allowlisted scope (never raw `eval`), var-name sanitizing | Safe executor for **Rules** — satisfies "never execute unrestricted arbitrary JavaScript" |
| `graph.ts` | `topoSort`, `affectedSubgraph`, `wouldCreateCycle` | Dependency ordering + cycle rejection for **rules and derived values** |
| `evaluate.ts` | `inferScalar`, `buildDocumentSources`, `buildResolveOptions`, `computeDocumentRender` | Source-priority assembly for document rendering and export |
| `types.ts` | `ComputedValue` / `ValueType` / `TableValue` / `ImageAsset` typed-value union | Typed values for Nominal Data, rule results, structured AI tables |
| `context.ts` | Labeled corpus assembly + token budget | Knowledge-source packing for Topic / Nominal Data / Rule / Agent calls |
| `extractFile.ts`, `importTable.ts` | PDF/TXT/MD/CSV/XLSX extraction, grid parsing | Global Knowledge file sources; table import |
| `jsonPath.ts`, `dateUtils.ts`, `debounce.ts`, `filename.ts` | Dot-path selection, date offsets/formatting, debouncing, filename building | Utility layer, unchanged |
| `llm.ts` | Model ids, input hashing for skip-if-cached | Provider layer for all four chat surfaces |

### Function packs (`src/function-packs/`)

Registry + Serbian AEC pack (`PARSE_SPRATNOST`, `SERBIAN_PLURAL`, `CALCULATE_PM`) with unit
tests. Rules and formulas continue to call into the same registry; adding an industry pack
stays a single-folder drop-in.

### Export (`src/export/`)

`docx.ts` (rich HTML → styled DOCX: bold/italic/underline, alignment, lists, tables,
images, per-side A4 margins, font mapping) and `pdf.ts` (print CSS with `@page`,
synchronous `window.print()` so the dialog isn't popup-blocked). Both already consume
*resolved* template segments, which is exactly what the new editor will hand them.

### Document editor groundwork (Batch D)

`src/nodes/DocumentNode/richEditor.ts` and `PagedPreview.tsx` contain page-splitting and
sanitization logic that informs Task B. The Batch D editor was hand-rolled
`contentEditable`; Phase 2A §8 mandates a proven framework (TipTap), so Task B **replaces**
the editing surface while reusing the pagination maths and export bridge.

### Server (`server/`)

Express Claude proxy: streaming NDJSON `/api/claude`, copilot routes, readability
`/api/fetch-url`, keyless mock mode via `FLUXDOC_MOCK_CLAUDE=1`. API key stays server-side;
`server/.env` is gitignored. Unchanged by this branch.

### Persistence patterns

`workflowSchema.ts` demonstrates the schema-versioned, Zod-validated, secret-free
serialization approach that the new workspace store adopts (§24).

---

## 3. Canvas systems removed from the rendered application

These remain on disk and in `main` at `0b0b6c8`; they are simply **no longer rendered**.

- `ReactFlow` element, `nodeTypes` map, `Background`/`MiniMap`/`Controls` in `App.tsx`
- All 18 node components in `src/nodes/*/` (Data, Input, Formula, Date, Combiner, Document,
  Template, ImageLibrary, Table, Chart, Api, File, Weblink, ContextCombiner, Instruction,
  Translator, Group, Note) as *rendered UI*
- `src/engine/ports.ts` — multi-port connection model (Batch A)
- `src/engine/batch.ts` — group geometry/membership (`nodesInGroup`, `refitGroupBounds`, Batch E)
- Canvas-only components: `ToolDock`, `Palette`, `SelectionMenu`, `ContextMenu`
- `useFlowStore` graph state: `nodes`, `edges`, `outputs`, `pulsingEdges`, drag/undo over
  canvas topology
- Node-graph seed/preset data: `initialGraph.ts`, `presets/serbianAec.ts`

**React Flow stays in `package.json` deliberately.** Its `Node`/`Edge` types are still
referenced by retained engine modules, the surviving engine test suites, and the legacy
archive reader. Uninstalling it would be a large unrelated refactor; §30.2 requires only
that the canvas is *not visible*.

Batch A–E canvas UX work (ports, tool dock, group rework, node collapse/resize) is
superseded as product surface. Batch D's document/editor/export work carries forward.

---

## 4. How the reactive engine now serves the new model

The graph does not disappear — it stops being a *user-authored visual artifact* and becomes
an *internal dependency graph*.

```
Nominal Data fields (stable IDs)
   │
   ├─ rules ──────────► formula.ts sandbox, ordered by graph.ts topoSort
   │                     cycles rejected before evaluation
   │
   ├─ live tokens ────► template.ts resolver → document editor nodes
   │                     source change ⇒ recompute ⇒ token re-render
   │
   ├─ prompt refs ────► resolved at execution time, not at drop time
   │
   └─ export ─────────► computeDocumentRender → docx.ts / pdf.ts
```

- **Live tokens.** A document token stores `{ fieldId, namespace, key }`. Rendering resolves
  through `template.ts` against current field values. Because the token holds a *stable
  field ID*, renaming a key does not orphan it (§13, §29.11).
- **Rules.** A rule is `{ sourceInstruction, executableDefinition }`. The executable half runs
  in the `formula.ts` sandbox against an allowlisted scope; `graph.ts` orders dependent
  fields and rejects cycles. Proposed value changes are never auto-applied (§14).
- **Phase inheritance.** The resolver's existing merge-priority chain (META → phase → document)
  expresses phase inheritance without a visual cascade.
- **AI actions.** Agent operations are Zod-validated structured ops (§20) reusing the
  validation discipline already proven in `workflowSchema.ts`; the sandbox and cycle checks
  keep generated rules safe.

---

## 5. Migration strategy (Phase 1 → Phase 2A state)

Old key: `fluxdoc-canvas` (`{ nodes, edges }`). New key: versioned workspace state.

| Phase 1 artifact | Phase 2A destination |
| --- | --- |
| `data` node rows (`key`/`value`, namespace) | `NominalDataField[]` — namespace preserved, stable ids minted |
| `document` node (`template`, margins, font, orientation, filename) | `FlowDocument` + `DocumentSettings` |
| `table` node grids | Document tables / knowledge sources |
| `imageLibrary` images | Knowledge sources / document images |
| `instruction` / `translator` prompts | Topic instructions (best-effort) |
| `group` labels | Phase names (best-effort) |
| edges, ports, positions, `formula`/`chart`/`api`/`file`/`weblink` nodes | **Legacy archive**, retained verbatim |

Rules:

1. **Never silently discard saved work** (§24). Anything not convertible is kept in a
   `legacyArchive` blob with a visible one-time message.
2. Zod-validate on rehydrate; on failure, preserve the raw string and start a clean
   workspace rather than throwing at boot.
3. If no Phase 1 state exists, seed a minimal project (one phase, one document) so the app
   opens into a usable workspace.

This continues the lesson already learned twice in Batches A/C/D — localStorage rehydration
is *not* Zod-validated the way `.fluxdoc` import is, so a newly-required field crashes the
first render unless backfilled. `withNodeDefaults` (Batch D) was the general fix; the new
store validates and backfills at the same boundary.

---

## 6. Deviations from the task text

Recorded because the spec assumes an environment this repo does not have.

1. **`AGENTS.md` does not exist.** This project's equivalent is `CLAUDE.md`. Phase 2A
   overrides its canvas, node-ecosystem, and "Glassmorphic Slate" visual sections; its
   engineering guardrails (TS strict, no `any` in engine/resolver/store, server-side-only
   Claude calls, Cyrillic-first, errors always visible, unit tests for engine/resolver/
   function-packs) remain in force and are honoured here.
2. **No git repository existed at task start.** Initialized on request; the pre-existing
   working tree (Phase 1–6 + Batches A–E, 182 passing tests) is committed as `0b0b6c8` on
   `main` and is the "completed Phase 1 branch" this branch must not modify.
3. **`npm run lint` is not implemented.** The project has never had ESLint — no config, no
   dependency. Adding it would surface a large volume of pre-existing violations unrelated
   to this redesign, so it is deferred by explicit decision. `npm run typecheck` was added
   in this task (`tsc --noEmit`) and passes. Task completion reports will continue to list
   `lint` as unmet rather than claim it. *(Resolved before merge — see §7.)*
4. **Reference-image defects excluded.** The wireframes contain a `Subjects` tab, `SUBJECT
   NAME` lists, cropped `SUB`/`DOC` tabs, Figma selection frames, a `89 × 15 Hug` measurement
   label, and lorem ipsum. §15 forbids `SUBJECTS`; §17 removes the Subject concept; §26
   forbids reproducing wireframe defects. Right tabs are exactly `TOPIC | TOPICS | NOMINAL
   DATA`. The toolbar reference image is a literal Google Docs screenshot — §7 says match
   its *density and clarity*, not copy it, and Row 1 follows the spec's `File Edit View
   Insert Format Tools AI Help` (spec) rather than the image's `Extensions` (Google's).

---

## 7. Status as of merge (`main` @ `3485e3b`, PR #1)

This note was written before Task A started and, like `ARCHITECTURE_IMPACT_NOMINAL_DATA.md`,
was never updated as the branch progressed. Recording what actually landed:

- **§6.3's lint deviation is resolved.** ESLint was added in Task F (`eslint.config.js`,
  `eslint` + `typescript-eslint` + `eslint-plugin-react-hooks` + `eslint-plugin-react-refresh`,
  pinned to stable majors rather than latest — the newest `react-hooks` bundles
  React-Compiler-oriented "purity" rules that would have forced rewriting large amounts of
  working Phase 1 code for no correctness gain). `npm run lint` now passes with 0 errors
  (1 pre-existing warning, in untouched Phase 1 legacy code).
- **Rule Chat, absent from §2's retained-systems table and §5's migration table, was built
  as a late addendum.** It reuses exactly the `formula.ts` sandbox and function-pack
  registry §2 already promised for "Rules" — no new execution path, per the task's own
  safety requirement. It's undocumented here for the same reason it's undocumented in the
  Nominal Data impact report: it was scoped in this document's own Task C breakdown (§ of
  `PHASE_2A_PAGE_EDITOR_REDESIGN.md`) but the *executed* plan followed a narrower, separate
  brief that didn't carry it over. Found and closed during the Task F acceptance pass
  against this document's own §30 criteria.
- **Agent mode shipped as §4's diagram described, concretely:** a plan stage and an
  operations stage as two separate Claude calls (never editing while reasoning), nine
  Zod-validated structured operation types (`agentOps.ts`) — `insertBlock`, `replaceBlock`,
  `deleteBlock`, `insertTable`, `updateToken`, `addSection`, `addPageBreak`,
  `proposeDataUpdate`, `createTopic` — a diff view before apply, transactional apply, and
  undo via a snapshot of `documents`/`fieldValues` taken immediately before mutation.
- **Final state:** PR #1 merged into `main` at `3485e3b`. All 48 acceptance criteria in §30
  pass; 502 tests; typecheck, lint, and build all clean.
