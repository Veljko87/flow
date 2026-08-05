# FluxDoc — Build Specification for Claude Code

> Usage: save this file as `CLAUDE.md` in the project root. Build phase by phase:
> "Read CLAUDE.md and build Phase N." Do not start a later phase until the previous
> phase's acceptance criteria pass. Never build everything in one shot.

---

## What FluxDoc Is

A reactive **Live Visual Document Processor**: a node-based canvas (Krea Nodes / Figma Weave paradigm, but for documents) where users wire modular blocks — data, formulas, tables, context sources, LLM transformers — into pipelines that compile live data into formatted, print-ready documents.

**Product thesis:** enter structured project data once, generate every derived document automatically. The engine is industry-agnostic; domain knowledge lives in pluggable **template packs** and **function packs**. The first vertical is Serbian architecture/construction documentation (IDR / PGD / PZI), ported from a proven Google Apps Script system whose semantics this spec inherits.

**Users build a pipeline once, then run many projects through it** by swapping the data — this is a repeatability tool, not an exploration toy. The saved pipeline + template library is the product; the canvas is the authoring layer.

## Stack (locked — do not substitute)

- **Frontend:** Vite + React 18 + TypeScript (strict mode)
- **Canvas:** React Flow (`@xyflow/react` v12)
- **State:** Zustand (single store; no Redux, no Context-API state)
- **Styling:** Tailwind CSS. Fonts: Inter (UI), JetBrains Mono (expressions, variables, system states)
- **Charts:** Recharts
- **LLM:** Anthropic Claude via `@anthropic-ai/sdk` — **server-side only**
- **Server:** Minimal Express (TypeScript) proxy in `/server`. Jobs: (1) proxy Claude API calls — key in server `.env`, never shipped to client; (2) fetch weblinks + strip to readable text (bypasses browser CORS)
- **File I/O (local-first):** import `xlsx`/`csv` via SheetJS + Papaparse; export **DOCX** via `docx` npm package; export **PDF** via print CSS (`@page` rules). PDF text extraction via `pdfjs-dist`
- **Persistence:** localStorage via Zustand persist middleware (workflow library)
- **Formula evaluation:** sandboxed — `new Function` with an allowlisted scope object containing only upstream variables + `Math` + the registered function packs. Never raw `eval`
- **i18n-ready:** all engine strings and template semantics must handle Cyrillic and Latin keys equally (placeholder keys like `{{Име улице}}` are first-class)

**Explicitly out of scope for now (roadmap, do not build):** Google Workspace integration (OAuth, Drive/Docs/Sheets APIs). The architecture must not preclude it — keep data-source access behind an adapter interface — but no Google code until a future phase.

## Design Language

Glassmorphic Slate: off-white dotted-grid canvas, frosted glass panels (`backdrop-blur`, subtle borders, soft shadows), floating control rails, hidden-until-needed UI. Micro-interactions on hover/connect/propagate (brief pulse along an edge when data flows). No visual noise.

**Theming — light & dark mode (mandatory from Phase 2):**
- All colors defined as semantic CSS variables (`--surface`, `--surface-glass`, `--border`, `--text-primary`, `--text-mono`, `--accent`, per-type handle colors, canvas grid color) consumed via Tailwind — **never hardcode a hex/slate class in a component**.
- Theme toggle: `light / dark / system` (respects `prefers-color-scheme`), persisted in localStorage, switchable from toolbar and command palette.
- Dark theme: deep slate canvas with subtle grid, glass panels stay glassy (translucent dark + blur), type-colored handles and status badges must keep AA contrast in both themes.
- **Document previews are theme-independent:** the Document Node preview and all exports (DOCX/PDF) always render on white — the document is paper, not UI.
- If any existing Phase 1 components hardcode colors, refactor them to tokens as the first task of Phase 2.

---

## Core Architecture

### Reactive Engine (the most important code in the app)

- The graph is a **DAG**. Zustand store holds `nodes`, `edges`, and derived `outputs: Record<nodeId, ComputedValue>`.
- On input change: topologically sort affected downstream subgraph → recompute in order → propagate. Synchronous nodes recompute immediately.
- **Cycle detection:** reject edge connections that would create a cycle, with a toast explaining why.
- **Type-tagged values:** every output carries a type (`string | number | table | image | html | context`). Handles color-coded by type; incompatible connections rejected at connect-time.
- **Async nodes (LLM, API, weblink) must NOT auto-fire on every upstream change:**
  - Run mode toggle **`Auto` / `Manual`** (default: Manual for LLM, Auto for API).
  - Auto mode debounced 1500ms after upstream settles; in-flight requests aborted (`AbortController`) on new input.
  - **Skip-if-cached:** if inputs are unchanged since last successful run, do not re-call the API (hash inputs → compare). Ported from the Apps Script CSV processor's skip-if-exists behavior.
  - Stale-while-revalidating: keep last output, show spinner badge, swap in new result.
  - Per-node status in JetBrains Mono: `idle | pending | streaming | done | error`.

### Templating Semantics (ported from production Apps Script — implement exactly)

1. **Simple placeholders:** `{{key}}` resolved against merged upstream data. Keys may contain spaces, Cyrillic, any non-`}` chars. Pattern: `/\{\{([^}]+)\}\}/g`.
2. **Namespaced placeholders:** `{{NAMESPACE:key}}` — resolves `key` against a specific named data source (e.g., `{{META:Град}}`, `{{ИДР:Спратност}}`). Namespaces are the labels of connected Data/Table nodes. Support Latin and Cyrillic aliases for the same namespace.
3. **Nested resolution:** values may themselves contain placeholders (`Адреса = "{{META:Име улице}} {{META:Број улице}}"`). Multi-pass resolution, max 3 passes, stop early when a pass makes no changes.
4. **Merge priority:** when multiple data sources connect to a document, later/more-specific sources override earlier/general ones (META → doc-specific → sveska-specific). Priority order is the visual order of inputs on the Combiner/Document node, user-reorderable.
5. **Unresolved placeholders:** render as visible amber `[NOT FOUND: namespace:key]` chips in preview — never silently empty. A cleanup rule can strip designated optional placeholders (e.g., anything matching a user-defined prefix like `Напомена*`) before export.
6. **Image placeholders:** `{{image:identifier}}` (original size) and `{{image:HEIGHT:identifier}}` (height in px, width auto-scaled proportionally). Identifiers map to images registered in an Image Library node (local file upload in v1).
7. **Table placeholders:** `{{Табела:identifier}}` / `{{table:identifier}}` — replaced by a formatted table from a connected Table node. Support: column subset mapping, custom header labels, footer/summary row detection by label prefix (bold + bordered formatting), numeric cells formatted to 2 decimals.
8. **Filename builder:** documents generate export filenames from a pattern of prefix + selected data fields (e.g., `ПГД - {{Име улице}} {{Број улице}}`).

---

## Node Ecosystem

### Inputs & Storage
- **Data Node** — key-value pairs (editable grid). Has a **namespace label** used by `{{NAMESPACE:key}}`. Importable from CSV/XLSX (key-value columns A/B).
- **Input Node** — live controllers: text fields, number inputs, sliders (min/max/step).
- **Date Node** — dynamic dates with offset and format string.
- **API Node** — GET a JSON endpoint (via server proxy), extract values with dot-path selectors.
- **Image Library Node** — register named images (file upload); feeds `{{image:...}}` placeholders.

### Context Sources (feed LLM nodes)
- **File Node** — drag-and-drop PDF/TXT/MD/CSV/XLSX. PDFs parsed via pdfjs-dist; spreadsheets via SheetJS. Shows filename, size, extracted-text preview. Output type: `context` (or `table` for spreadsheets — user picks interpretation).
- **Weblink Node** — URL → server proxy fetch → readability-extracted text. Title, domain, char count, refresh button. Output: `context`.
- **Context Combiner** — merges multiple `context` outputs into one labeled corpus (`--- Source: floor-schedule.csv ---`). Token-budgeted: cap ~50k chars with visible truncation warning.

### Processing & Analytics
- **Formula Node** — sandboxed JS expressions over upstream variables + registered **function packs**. Live result + inline error display.
- **Table Node** — editable spreadsheet grid; add/remove rows/columns; importable from CSV/XLSX; namespace label for table placeholders.
- **Chart Node** — Recharts (bar/line/pie/area) bound to a connected Table.

### Function Packs (domain plugins for Formula nodes)
Registered function libraries callable from formulas, each pack a self-contained module in `src/function-packs/`. Ship v1 with the **Serbian AEC pack**, ported from the Apps Script (implement with unit tests):
- `PARSE_SPRATNOST("2По+Су+П+5+Пс")` → grouped lowercase description with correct Serbian plural forms ("2 подрума, сутерен, приземље, 5 спратова и повучени спрат"). Supported tokens: По/nПо, Су, П, integers, Пс, Т, М, Пк.
- `SERBIAN_PLURAL(count, singular, paucal, plural)` — 1 / 2–4 / 5+ rule.
- `CALCULATE_PM(broj, procenat)` → `"24 × 5% = 1.20 - усвојено 2 ПМ"` (ceil adoption).
The pack registry must make adding a new industry pack a single-folder drop-in.

### AI Transformers (Claude-powered)
Shared config panel on all LLM nodes:
- Model select: `claude-sonnet-5` (default) / `claude-haiku-4-5` / `claude-opus-4-8`
- **Temperature slider 0.0–1.0**, step 0.1, default 0.3
- Max tokens (default 1024), Run mode toggle + Run button + status badge
- **Context input handle** (accepts `context`, injected as grounding)
- Skip-if-cached (see engine rules)

Node types:
- **Instruction Node** — custom prompt directive over inputs: summarize, rewrite, extract, draft technical descriptions from schedule data (the CSV→tehnički opis pattern from the Apps Script).
- **Translator Node** — target-language select + free-text field; preserves formatting.
- *(Image generation: extension point only — do not build.)*

### Presentation & Layout
- **Document Node** — rich HTML template editor + live merged preview, page margins, portrait/landscape, full templating semantics above, **export buttons: DOCX (docx npm) and PDF (print CSS)** using the filename builder.
- **Template Node** — reusable boilerplate blocks with variables; templates are saveable to the Template Library.
- **Combiner Node** — stacks strings/tables/variables into one feed, drag-to-reorder (order = merge priority).
- **Group Node** — collapsible container clustering nodes, with **batch execution**: a "Run group" button that executes all Manual-mode async nodes inside the group in topological (dependency) order — upstream LLM/API nodes complete before dependents fire. Group header shows aggregate status (`3/7 done`, spinner while running, error count) and a cancel button that aborts all in-flight requests in the group. Skip-if-cached still applies per node, so re-running a group only calls the API for nodes whose inputs changed. A global **"Run all"** action (toolbar + command palette) does the same for the entire canvas.

### Phase Cascade (waterfall between document phases)
Real projects produce documents in consecutive phases (e.g., ИДР → ПГД → ПЗИ) where each phase **inherits all data from earlier phases and overrides only what changed**. This is the merge-priority mechanism applied as a chain:
- One canvas holds the whole project: a shared **META** Data node + one Data node per phase (namespaces `ИДР`, `ПГД`, `ПЗИ`), each phase's Document nodes connected to META + all earlier phase nodes + its own phase node, in that priority order.
- Resolution: a `{{key}}` in a ПЗИ document resolves from ПЗИ data if present, else falls through ПГД → ИДР → META. Namespaced refs (`{{ИДР:key}}`) still pin an exact source.
- The Document node's input list shows the effective cascade order and where each resolved value came from (source badge per variable in the preview inspector) — so the user can see "this value is inherited from ПГД, not overridden."
- **Batch export:** "Export all documents" action (canvas-level and per Group) runs every Document node's export with its filename builder — one click produces the full document set, mirroring the Apps Script `generateAll`.

### Template Library (first-class, not an afterthought)
- Save/load named templates and **complete pipelines** (localStorage v1).
- Ship with a starter **Serbian AEC pack** as a full-project preset: **six Document nodes** — ИДР, ИДР Главна Свеска, ПГД, ПГД Главна Свеска, ПЗИ, ПЗИ Главна Свеска — wired to a shared META Data node and per-phase Data nodes with the phase cascade above, grouped per phase (Group nodes) for batch run/export. Standard META variable schema (Инвеститор, Име улице, Број улице, Катастарска парцела, Спратност, Бруто/Нето површине, ...). New-canvas flow offers "start from preset" before blank canvas.
- Serialize full graph including node configs (prompts, temperatures, namespaces). File/image blobs stored by reference — re-upload on load.
- **Portable workflow format (business-critical):** workflows export/import as a single versioned `.fluxdoc` JSON file (schema-versioned, Zod-validated on import, forward-compatible). This is the unit users will share and eventually **sell** — e.g., a "PGD Srbija" workflow by one author, an Austrian Einreichplanung workflow by another. Requirements: embed template HTML and function-pack references; declare required input schema (which META fields the buyer must fill) so an imported workflow self-documents; never embed API keys or personal data; graceful error listing missing function packs on import. A marketplace is a future phase — but the file format ships in Phase 2, because retrofitting portability is a rewrite.

## AI Copilot Features (Claude via server proxy)

- **AI Architect** — chat panel; natural-language prompt → **JSON graph spec** (nodes + positions + edges) validated with Zod, then instantiated. Structured output only; invalid spec → error, nothing partial created.
- **Semantic Document Assist** — compares active template against available upstream variables, suggests insertions and flags `[NOT FOUND]` fixes.
- **Natural Language Formulas** — NL → JS expression (aware of registered function packs) and reverse explanation.
- **Smart Table Generator** — fill/extend tables from natural language.

## Workspace Utilities

- **Command Palette (Ctrl/Cmd+K)** — searchable overlay to spawn nodes.
- **Multi-select actions** — duplicate, delete, group, align (left/right/center/top/middle/bottom).
- Canvas: smooth pan, zoom-to-scroll, multi-select, alignment guides, minimap.

---

## Build Phases (strict order — each must pass acceptance before the next)

**Phase 1 — Reactive spine.** Scaffold, canvas + theme, Zustand store, DAG engine (topo propagation, cycle detection, typed handles), full **templating semantics** (namespaces, nested multi-pass, merge priority, NOT-FOUND chips). Nodes: Data, Input, Formula, Date, Combiner, Document (preview only). Unit tests for the engine and the placeholder resolver (including Cyrillic keys and 3-pass nesting).
✅ *Accept:* slider updates formula and document preview live; `{{META:Име улице}}` resolves through a nested value; cycle rejected; unresolved key shows amber chip; resolver tests pass.

**Phase 2 — Templates & export (the value core).** First task: refactor any hardcoded colors to semantic tokens and implement the **light/dark/system theme toggle**. Then: Template Node, Template Library with save/load, Image Library node + `{{image:HEIGHT:id}}`, table placeholders with footer detection, filename builder, **DOCX + PDF export**, **phase cascade with source badges and batch export**, Serbian AEC full-project preset (META schema + all six Document nodes: ИДР/ПГД/ПЗИ + Главне Свеске).
✅ *Accept:* theme toggles instantly with no hardcoded-color leftovers and persists across reload, while document preview stays white in dark mode; load the Serbian AEC preset, fill META, override one value in ПГД data and see it change in ПГД/ПЗИ documents but not ИДР; "Export all documents" produces six correctly named DOCX files with merged placeholders, an image, and a table; export the workflow as `.fluxdoc`, clear the canvas, re-import it intact.

**Phase 3 — Data & functions.** Table Node with CSV/XLSX import, Chart Node, API Node, server proxy scaffold (`/api/fetch-url`, `/api/claude` stubbed), **function pack registry + Serbian AEC pack with unit tests**.
✅ *Accept:* import an XLSX into a Table; `PARSE_SPRATNOST("П+8+Пс")` returns "приземље, 8 спратова и повучени спрат" in a Formula node; table cell edit re-renders chart.

**Phase 4 — Context sources.** File Node (PDF/TXT/MD/CSV/XLSX), Weblink Node (server readability fetch), Context Combiner, token budget warnings.
✅ *Accept:* drop a PDF → extracted text; paste URL → clean text; combine into one labeled corpus.

**Phase 5 — Claude LLM nodes.** Streaming Claude route, Instruction + Translator nodes with full config (model, temperature, max tokens, run mode), context injection, debounce/abort, skip-if-cached, **Group Node with batch execution + global "Run all"**.
✅ *Accept:* CSV schedule as context + instruction "напиши технички опис у овом стилу: <example>" streams Serbian technical text; rapid Auto-mode edits produce exactly one API call; unchanged inputs on re-run produce zero API calls; "Run group" over 3 chained LLM nodes executes them in dependency order with live aggregate status.

**Phase 6 — Copilot & polish.** AI Architect, Semantic Document Assist, NL Formulas, Smart Table Generator, Command Palette, multi-select align, workflow persistence hardening.
✅ *Accept:* "направи процесор фактура са 10% попуста" produces a wired working graph; Ctrl+K spawns nodes; saved workflow reloads intact including LLM node configs.

**Future (do not build now):** Google Workspace adapter (OAuth, Sheets as Data Node source, Docs export), multi-user sync, template marketplace.

---

## Conventions & Guardrails

- TypeScript strict; no `any` in engine, resolver, or store.
- One directory per node type in `src/nodes/`; shared node chrome (header, status badge, handles) as a wrapper component.
- All Claude calls via `/server` — grep client bundle for `sk-ant` must return nothing.
- Errors always visible (toast or inline badge). Never fail silently; never render an unresolved placeholder as empty string.
- Cyrillic is not an edge case — test data and presets use it throughout.
- Never mock the reactive engine or the placeholder resolver "for now" — they are the product. Split a phase before stubbing them.
- Unit tests required for: propagation engine, placeholder resolver, function packs, filename builder.

## Completion rule
Never report a UI feature as complete based on code you wrote.
A feature is complete only when a test exercises the user-facing
interaction and fails if the handler is removed.
If you cannot test it, say "implemented, unverified" and state
exactly what needs manual checking.