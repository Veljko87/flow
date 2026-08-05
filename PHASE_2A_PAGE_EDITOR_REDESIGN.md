# Flow Docs — Phase 2A: Document-First Workspace Redesign

> **Purpose:** This document is the authoritative implementation specification for the next Flow Docs branch.
>
> **Use with Codex:** Save this file in the repository root as:
>
> `PHASE_2A_PAGE_EDITOR_REDESIGN.md`
>
> Then start a new Codex task using the short launch prompt provided at the end of this document.
>
> **Authority:** In this branch, this document overrides every earlier UI, canvas, node-editor, layout, visual-design, and Phase 2 interface instruction in `AGENTS.md`.
>
> The tested Phase 1 engine remains valuable. The visible React Flow node canvas does not.

---

> **Implementation status: complete and merged.** `feature/page-editor-redesign` → `main`
> via PR #1, merge commit `3485e3b`. All 48 acceptance criteria in §30 pass; `npm run test`
> (502 tests), `typecheck`, `lint`, and `build` are all clean.
>
> One deviation worth knowing about: **Task C's §14 Rule Chat + safe rule persistence**
> (item 7–8 in §31's Task C breakdown) was *not* built as part of the main Task C pass — the
> plan actually executed for Task C followed a separate, more granular brief
> (`claude-code-nominal-data-task.md`) that never carried those two items over. The gap was
> found during the Task F acceptance audit against this document and closed as an addendum
> afterward, reusing the `engine/formula.ts` sandbox exactly as §2 of
> `ARCHITECTURE_PHASE_2A.md` already promised. Two responsive/accessibility requirements
> (§27 "Escape to close", §28's collapse-below-1100px behavior) were also found unimplemented
> at the same audit and fixed then, not during Tasks A/B where they'd have originally landed.
>
> Decision records and what changed from this spec's assumptions live in
> `ARCHITECTURE_PHASE_2A.md` and `ARCHITECTURE_IMPACT_NOMINAL_DATA.md` (both updated with a
> "Status as of merge" section). This document itself is left as written — the plan, not a
> changelog — except for this banner.

---

# 1. Branch and safety requirements

Create a new branch from the completed Phase 1 implementation:

```text
feature/page-editor-redesign
```

Before making changes:

1. Inspect the repository.
2. Confirm the current branch and working-tree status.
3. Preserve all valid Phase 1 work.
4. Commit any valid uncommitted Phase 1 changes if required.
5. Create `feature/page-editor-redesign`.
6. Do not merge the branch.
7. Do not delete or overwrite the completed Phase 1 branch.
8. Keep all existing Phase 1 tests passing.
9. Add an architecture note explaining:
   - which Phase 1 systems are retained;
   - which canvas-specific UI systems are removed or hidden;
   - how the reactive engine now supports documents, rules, tokens, and AI actions.

This is a deliberate product-direction change, not a cosmetic reskin.

---

# 2. Product direction

Flow Docs is now a **document-first professional authoring workspace**.

The user does not build documents by wiring visible nodes. The user works directly on paginated pages while project data, rules, Topics, AI responses, and agents operate around the document.

The primary product loop is:

```text
Project data
→ Topics and knowledge
→ AI-assisted content generation
→ direct page editing
→ reusable multi-document project system
→ exportable documentation
```

The interface must feel like:

- a professional technical-document editor;
- a compact desktop productivity application;
- structured project-data software;
- an AI-assisted editorial operating system.

It must not feel like:

- a generic SaaS dashboard;
- a consumer chatbot;
- a React Flow demo;
- a node canvas;
- a glassmorphic AI application.

---

# 3. Preserve the Phase 1 engine

Retain and reuse where relevant:

- placeholder resolution;
- Cyrillic and Latin key support;
- namespaced values;
- nested three-pass resolution;
- merge priority;
- unresolved-value handling;
- formula safety;
- deterministic rule evaluation;
- typed values;
- reactive propagation;
- cycle prevention where dependencies still form a graph;
- existing tests;
- Zustand state foundations.

Decouple this logic from React Flow.

The existing engine should power:

- live Nominal Data references;
- derived values;
- rules;
- linked document tokens;
- AI input references;
- document updates;
- phase inheritance;
- cached computations.

The React Flow canvas must not appear anywhere in the main UI of this branch.

Do not delete reusable engine code only because it was originally connected to nodes.

---

# 4. Authoritative workspace composition

The application opens directly into one page-editing workspace.

There are three main vertical zones:

```text
┌──────────────────────┬──────────────────────────────────┬──────────────────────────┐
│ PROJECT +            │ TWO-ROW DOCUMENT TOOLBAR         │ TOPIC | TOPICS |         │
│ PHASE/DOCUMENT NAV   │                                  │ NOMINAL DATA             │
├──────────────────────┼──────────────────────────────────┼──────────────────────────┤
│ NOMINAL DATA SHEET   │ ACTIVE PAGINATED DOCUMENT        │ ONE CONTEXTUAL VIEW      │
│                      │                                  │ AT A TIME                │
│ Key / Value rows     │ Direct page editing              │                          │
│ Rules                │ Tables                           │ TOPIC: selected chat     │
│ Drag handles         │ Horizontal rules                 │ TOPICS: structure        │
│ Search               │ Non-printing characters          │ NOMINAL DATA: chat/agent │
└──────────────────────┴──────────────────────────────────┴──────────────────────────┘
```

There is no separate generic `Utilities` area.

There is no separate `Subjects` tab.

There is no separate generic `Chat` tab.

Chat is contextual:

- the `TOPIC` view contains the selected Topic chat;
- the `NOMINAL DATA` view contains Nominal Data Chat and Agent mode;
- the `TOPICS` view is structural and does not show a permanent chat composer.

Default desktop sizing:

- left panel: 300–340 px;
- center workspace: flexible;
- right panel: 340–380 px;
- center minimum: 680 px;
- panel/document gaps: 24–40 px.

Resizable limits:

- left: 240–420 px;
- right: 280–560 px.

The document page remains the strongest visual object.

---

# 5. Project, phase, and document navigation

The upper-left area contains:

- Project name;
- project dropdown;
- current phase;
- active document;
- document icons or compact tabs;
- search;
- add control;
- project AI instructions indicator.

Hierarchy:

```text
Project
→ Phase
→ Documents
```

Requirements:

- A project contains multiple phases.
- A phase contains multiple documents.
- The active phase and document are always clear.
- Hover or keyboard focus reveals contextual actions.
- The phase `+` creates a new phase.
- The document `+` creates a new document inside the active phase.
- Documents can be renamed, duplicated, reordered, and deleted.
- Phases can be renamed, duplicated, reordered, and deleted.
- Prevent deletion of the last phase or last document without creating a replacement.
- Confirm destructive actions.
- Persist active project, phase, and document.

## Horizontal navigation

The user moves horizontally across project phases and documents.

Implement:

- a horizontally scrollable phase/document strip;
- phase grouping;
- trackpad horizontal gestures;
- `Shift + mouse wheel`;
- keyboard previous/next document commands;
- visible active state;
- preservation of document-local scroll position where practical.

Only intended navigation regions may scroll horizontally.

The entire application must not accidentally overflow horizontally.

Suggested grouping:

```text
ИДР
[Главна свеска] [Архитектура] [Конструкција]

ПГД
[Главна свеска] [Архитектура] [Конструкција]

ПЗИ
[Главна свеска] [Архитектура] [Конструкција]
```

---

# 6. Project AI Instructions

The Project Name dropdown includes:

```text
Project AI Instructions
```

This opens an editor for the underlying project-level system prompt.

The user can define:

- language;
- tone;
- jurisdiction;
- professional terminology;
- citation requirements;
- source hierarchy;
- formatting conventions;
- forbidden assumptions;
- uncertainty behavior;
- output structure;
- document standards.

Requirements:

- persist per project;
- enable/disable without deleting;
- show an indicator when active;
- inject into Topic Chat, Nominal Data Chat, Rule Chat, and Agent runs;
- show last-saved timestamp;
- preserve previous value or simple version history;
- never insert project instructions into exported document content;
- never expose them as visible document text unless explicitly requested.

---

# 7. Two-row document toolbar

The center toolbar uses two compact rows.

## Row 1 — application and document menus

Include:

```text
File
Edit
View
Insert
Format
Tools
AI
Help
```

Only expose implemented commands. Do not create fake working controls.

## Row 2 — formatting controls

Include:

- Undo;
- Redo;
- Print / print preview;
- Zoom;
- Paragraph style;
- Font family;
- Font size;
- Bold;
- Italic;
- Underline;
- Text color;
- Highlight color;
- Link;
- Image;
- Alignment;
- Line spacing;
- Checklist;
- Bulleted list;
- Numbered list;
- Decrease indent;
- Increase indent;
- Clear formatting;
- Horizontal rule;
- Insert table;
- Toggle non-printing characters.

Toolbar behavior:

- sticky while the document scrolls;
- compact 26–30 px controls;
- grouped with thin separators;
- keyboard accessible;
- icons with tooltips;
- pale blue active state;
- visible focus state.

The toolbar should reference Google Docs in density and clarity without copying it pixel-for-pixel.

---

# 8. Document editor

Use a proven rich-text framework.

Use TipTap unless the repository already contains a better-supported editor.

Do not build a raw `contentEditable` editor from scratch.

Required editor capabilities:

- paragraphs;
- headings;
- bold;
- italic;
- underline;
- text alignment;
- text color;
- highlight;
- links;
- images;
- lists;
- checklists;
- horizontal rules;
- tables;
- table rows;
- table headers;
- table cells;
- history;
- drop cursor;
- gap cursor;
- placeholders;
- custom inline Nominal Data tokens;
- AI-generated linked blocks;
- page breaks;
- non-printing character decorations.

The editor must support:

- multiple white pages;
- A4 portrait default;
- page margins;
- page gap;
- direct editing;
- drag-and-drop insertion;
- copy/paste;
- keyboard navigation;
- undo/redo;
- persistence;
- print preview;
- print CSS.

Persist editor content as structured JSON, not uncontrolled HTML.

The document page is not a dashboard card.

Default page:

- A4 portrait;
- approximately 794 px wide at 100% zoom;
- approximately 1123 px minimum height;
- white;
- 0–2 px radius;
- subtle shadow;
- 20–28 px page gap.

Suggested margins:

- top: 25 mm;
- right: 20 mm;
- bottom: 25 mm;
- left: 25 mm.

A reliable page-aware layout is required.

Perfect automatic paragraph splitting across pages may be deferred if technically necessary, but page boundaries, page breaks, printing, persistence, and editor structure must be real.

---

# 9. Horizontal rules

Add a functional horizontal-rule feature.

Requirements:

- insert from toolbar;
- insert from `Insert` menu;
- select;
- delete;
- width setting;
- thickness setting;
- alignment setting;
- spacing setting;
- contextual settings panel;
- visible in print/export;
- distinct from non-printing guides.

---

# 10. Tables in documents

Add functional document tables.

Requirements:

- insert from toolbar;
- insert from `Insert` menu;
- size selector from at least 2×2 through 10×10;
- add/remove rows;
- add/remove columns;
- header row toggle;
- merge/split where supported;
- cell alignment;
- column resizing;
- delete table;
- keyboard navigation;
- persistence as structured editor content;
- draggable insertion from Topic Chat;
- draggable insertion from Agent proposal.

An AI-generated table must remain a real editable table, not an image or flattened text.

---

# 11. Non-printing characters

Add a document-view toggle.

When enabled, show visual decorations for:

- spaces;
- paragraph marks;
- tabs;
- line breaks;
- page breaks;
- optional token boundaries.

Requirements:

- implement as editor decorations;
- do not insert literal characters into document data;
- never print;
- never appear in PDF or DOCX output;
- persist only as a view preference;
- remain independent of the underlying text.

---

# 12. Left panel — Nominal Data sheet

The left panel is the primary editable project-data sheet.

Each row contains:

- stable internal ID;
- key;
- value;
- hover/focus drag handle;
- rule indicator/action;
- row action menu.

Requirements:

- add row;
- delete row;
- rename key;
- edit value;
- reorder rows;
- search/filter;
- duplicate-key validation;
- Latin and Cyrillic keys;
- persistent order;
- project-level scope;
- compact spreadsheet-like density.

Suggested layout:

```text
[drag] [Key] [Value] [Rule]
```

Visual behavior:

- drag handle hidden at rest;
- drag handle visible on hover or keyboard focus;
- Rule action visible on hover/focus;
- no row-height movement;
- selected row receives a restrained blue outline;
- cells remain compact;
- `+ Add New Row` at the bottom.

The Global Knowledge state may be indicated in the Nominal Data header, but per-chat inclusion is controlled independently.

---

# 13. Dragging Nominal Data

Users can drag:

- the full key/value row;
- the key;
- the value;
- a live reference token.

Valid destinations:

- document page;
- Topic prompt;
- Nominal Data Chat prompt;
- Rule Chat prompt;
- Agent instruction;
- Project AI Instructions where relevant.

## Document drop

Default behavior: insert a structured live reference token.

Example:

```text
{{META:Project Name}}
```

The editor may visually render this as a restrained token:

```text
[META:Project Name]
```

The printed/exported result must show the resolved value.

Updating the source Nominal Data value must update every linked token.

The user may choose:

- insert as live reference;
- insert current value as editable text.

## Prompt drop

Insert a reference token at the exact cursor position.

The prompt must use the latest source value at execution time.

Do not append all dropped data blindly to the end.

## Drag states

- handle appears contextually;
- valid targets receive a thin blue outline;
- document inline drops show an insertion caret;
- block drops show a full-width insertion line;
- invalid targets are visibly rejected;
- dragging does not create a full-screen overlay.

---

# 14. Rules attached to Nominal Data

Each Nominal Data row may contain one or more rules.

Hover/focus reveals:

```text
Add Rule
```

Clicking opens a compact contextual Rule Chat.

Rule Chat contains:

- active field name;
- current value;
- prompt;
- project AI instructions indicator;
- Global Knowledge toggle;
- files;
- webpage;
- text context;
- web search;
- other Nominal Data tokens;
- model selector;
- proposed rule;
- test result;
- confirmation controls.

Rule workflow:

1. User describes rule in natural language.
2. AI proposes a deterministic rule or transformation.
3. Show human-readable explanation.
4. Show affected fields.
5. Validate syntax.
6. Test against current values.
7. Require explicit confirmation.
8. Save the original instruction and executable definition.
9. Allow edit, disable, test, and delete.
10. Show errors visibly.

Rules must reuse the safe formula/reactive infrastructure.

Never execute unrestricted arbitrary JavaScript.

Never silently overwrite Nominal Data.

For a proposed value change, show:

```text
Current value
Proposed value
Source
Reason
Apply / Edit / Reject
```

---

# 15. Right panel — exact tab structure

The right panel has exactly three top-level tabs:

```text
TOPIC | TOPICS | NOMINAL DATA
```

Do not add:

- `SUBJECTS`;
- a generic `CHAT`;
- a generic `UTILITIES` tab.

Only one right-side view is visible at a time.

The active tab must be clear through a thin underline, white active surface, or restrained highlight.

The tab bar stays fixed while panel content scrolls.

---

# 16. TOPIC view

`TOPIC` is the chat and generation workspace for one selected Topic.

It contains:

- Topic name;
- Topic instructions;
- Topic-specific sources;
- chat history;
- generated text responses;
- generated tables;
- prompt composer;
- Global Knowledge toggle;
- file upload;
- webpage;
- text context;
- web search;
- Nominal Data picker;
- model selector;
- send/run;
- optional Agent entry only when contextually relevant.

A Topic is associated with a document unless explicitly shared.

Topic Chat can:

- research;
- draft;
- rewrite;
- extract;
- structure;
- calculate;
- summarize;
- generate sections;
- generate tables;
- use live Nominal Data references.

Every generated response supports:

- drag into active document;
- insert as linked content;
- insert as editable copy;
- edit before insertion;
- regenerate;
- copy;
- inspect provenance.

Generated content should appear as readable editorial blocks, not heavy chat bubbles.

## Linked insertion

Store:

- Topic ID;
- response ID;
- source prompt;
- timestamp;
- model metadata;
- knowledge sources;
- linked/detached status.

The user chooses:

```text
Insert as linked content
Insert as editable copy
```

## Table generation

Topic Chat must support explicit structured table output.

The response appears as a compact editable table preview.

The table can be dragged into the document and becomes a real document table.

---

# 17. TOPICS view

`TOPICS` is the structural view.

It does not have a permanent chat composer.

## Compact view

Show all Topics assigned to the active document.

Example:

```text
TOPICS — ACTIVE DOCUMENT

General project description
Location and context
Functional organization
Construction system
Materials
Fire protection

+ Add New Topic
```

Topic actions:

- create;
- rename;
- duplicate;
- delete;
- reorder;
- drag;
- open;
- move;
- copy;
- link to another document;
- show response count;
- show source count;
- show status.

Selecting a Topic normally switches to `TOPIC`.

## Expanded view

The user can expand the right panel horizontally.

Expanded `TOPICS` displays phases, documents, and nested Topics.

Example:

```text
TOPICS BY DOCUMENT

▾ ИДР
   ▾ Главна свеска
      Project description
      Location
      Design concept

   ▸ Архитектура

▾ ПГД
   ▾ Главна свеска
      General technical description
      Project data
      Regulatory basis

   ▾ Архитектура
      Functional organization
      Materials
      Accessibility

▸ ПЗИ
```

Requirements:

- active document expanded by default;
- other documents collapsible;
- active Topic highlighted;
- explicit switching when another document is selected;
- Topics are document-specific by default;
- shared Topics may link to multiple documents;
- dragging a Topic to another document offers:
  - Move;
  - Copy;
  - Link.

The earlier `Subject` concept is removed from this branch’s visible UI.

Do not implement a separate Subject hierarchy unless later explicitly requested.

---

# 18. NOMINAL DATA right-side view

The right-side `NOMINAL DATA` view is not a duplicate spreadsheet.

It is the AI-assisted project-data workspace.

It contains:

- searchable Nominal Data list;
- missing-value warnings;
- validation status;
- rule status;
- contradictions;
- Nominal Data Chat;
- `Chat | Agent` mode switch.

The left panel remains the main editing surface.

The right panel is used for intelligence, extraction, validation, generation, and agentic actions.

---

# 19. Nominal Data Chat mode

In `Chat` mode, the user can:

- ask questions about project data;
- extract values from files;
- generate a missing value;
- correct a value;
- create formulas;
- create rules;
- detect contradictions;
- compare phase values;
- identify missing required data;
- drag Nominal Data into the prompt;
- drag generated answers into the document.

The chat cannot overwrite data automatically.

Proposed changes are structured:

```text
PROPOSED DATA CHANGE

Field: Gross Area
Current: Empty
Proposed: 4,280.50 m²
Source: Area schedule.xlsx
Confidence: High

[Reject] [Edit] [Apply]
```

Batch proposals must list each field separately.

---

# 20. Agent mode

The `NOMINAL DATA` view includes:

```text
Chat | Agent
```

The Agent can inspect, subject to enabled scope:

- all project Nominal Data;
- all phases;
- all documents;
- all Topics;
- Topic instructions;
- Topic prompts;
- Topic responses;
- Topic-generated tables;
- project AI instructions;
- Global Knowledge;
- Topic-specific knowledge;
- uploaded files;
- webpages;
- existing active-document content;
- selected additional documents;
- rules;
- missing-value warnings.

Primary Agent job:

> Review selected Topics, prompts, responses, knowledge, Nominal Data, and project instructions, then propose how to fill or update the selected document or phase.

Supported targets:

- active document;
- selected documents;
- entire phase.

The Agent may:

- fill missing Nominal Data;
- validate consistency;
- review all selected Topics;
- draft complete documents;
- populate selected sections;
- insert tables;
- resolve live references;
- detect conflicts;
- suggest missing Topics;
- update an entire phase after approval.

## Mandatory Agent process

1. User chooses scope.
2. User chooses Topics.
3. User chooses knowledge sources.
4. User writes instruction.
5. Agent generates a structured plan.
6. User reviews and approves plan.
7. Agent generates proposed operations.
8. Show a document/data diff.
9. User approves changes.
10. Apply transactionally.
11. Support undo.
12. Store provenance.

The Agent must not directly edit while reasoning.

Use Zod-validated structured operations such as:

```text
insertBlock
replaceBlock
deleteBlock
insertTable
updateToken
proposeDataUpdate
addSection
addPageBreak
createTopic
```

Invalid operations must be rejected.

The Agent must never modify multiple documents without explicit scope approval.

---

# 21. Global Knowledge

Global Knowledge is a project-level source collection.

It may contain:

- Nominal Data;
- uploaded files;
- webpages;
- manually entered text;
- web-search results;
- future connector sources.

Each chat has its own Global Knowledge checkbox.

When checked:

- include enabled project-level sources;
- show active source list before execution.

When unchecked:

- use only local Topic context and explicitly attached sources.

Rules:

- Topic-specific sources remain local unless explicitly promoted.
- Nominal Data Chat may use Global Knowledge.
- Rule Chat may use Global Knowledge.
- Agent may use Global Knowledge.
- Never include disabled sources silently.
- Persist source references, not API keys.
- Show source status and errors.

---

# 22. Consistent chat composer

Topic Chat, Nominal Data Chat, Rule Chat, and Agent instruction use a coherent composer pattern.

Include:

- prompt area;
- `+` source menu;
- Global Knowledge checkbox;
- files;
- webpage;
- text;
- web search;
- Nominal Data;
- Agent where relevant;
- model selector;
- send/run;
- cancel during generation.

The `+` menu in Nominal Data Chat must include `Agent`.

Do not create fake model responses.

All real model calls remain server-side behind a typed provider interface.

If the server is not available, clearly label a development fallback.

Never present hardcoded mock output as real AI output.

---

# 23. State model

Extend Zustand using strict TypeScript.

Suggested entities:

```ts
type Project = {
  id: string;
  name: string;
  aiInstructions: string;
  aiInstructionsEnabled: boolean;
  aiInstructionsUpdatedAt?: string;
  globalKnowledgeSourceIds: string[];
  phaseIds: string[];
  activePhaseId: string;
  activeDocumentId: string;
};

type Phase = {
  id: string;
  projectId: string;
  name: string;
  documentIds: string[];
  order: number;
};

type FlowDocument = {
  id: string;
  phaseId: string;
  name: string;
  editorContent: unknown;
  topicIds: string[];
  settings: DocumentSettings;
  createdAt: string;
  updatedAt: string;
};

type NominalDataField = {
  id: string;
  projectId: string;
  key: string;
  value: string;
  order: number;
  ruleIds: string[];
};

type Rule = {
  id: string;
  fieldId: string;
  sourceInstruction: string;
  executableDefinition: unknown;
  enabled: boolean;
  status: "idle" | "valid" | "error";
  lastResult?: unknown;
  error?: string;
};

type Topic = {
  id: string;
  projectId: string;
  documentIds: string[];
  name: string;
  instructions: string;
  localKnowledgeSourceIds: string[];
  messageIds: string[];
  order: number;
  shared: boolean;
};

type ChatMessage = {
  id: string;
  scopeType: "topic" | "nominal-data" | "rule" | "agent";
  scopeId: string;
  role: "user" | "assistant" | "system";
  contentType: "text" | "table" | "proposal" | "error";
  content: unknown;
  provenance?: unknown;
  createdAt: string;
};

type KnowledgeSource = {
  id: string;
  projectId: string;
  type: "nominal-data" | "file" | "webpage" | "text" | "web-search";
  name: string;
  reference: string;
  scope: "global" | "topic";
  status: "idle" | "loading" | "ready" | "error";
};

type AgentRun = {
  id: string;
  projectId: string;
  instruction: string;
  targetScope: unknown;
  sourceIds: string[];
  topicIds: string[];
  plan: unknown;
  proposedOperations: unknown[];
  status: "draft" | "planning" | "awaiting-approval" | "generating" | "ready" | "applied" | "error";
  createdAt: string;
};
```

Do not use `any` in:

- store;
- editor schema;
- rules;
- token extension;
- AI operations;
- persistence;
- migration;
- provider boundaries.

---

# 24. Persistence and migration

Persist the new workspace to localStorage.

Requirements:

- schema version;
- Zod validation;
- migration from Phase 1 local state;
- preserve archived legacy node data if it cannot be converted;
- show a clear legacy-data message;
- never silently discard existing saved work;
- preserve future `.flowdocs` portability;
- no API keys;
- no private environment values.

Update the portable workflow schema direction so future workflows may contain:

- project structure;
- phases;
- documents;
- editor JSON;
- Nominal Data schema;
- rules;
- Topics;
- prompts;
- project AI instructions;
- knowledge-source references;
- agent configuration;
- function-pack references.

---

# 25. Printing

Print output contains only document page content.

Never print:

- workspace background;
- toolbar;
- left panel;
- right panel;
- drag handles;
- selection outlines;
- AI controls;
- provenance controls;
- non-printing characters;
- hover actions;
- panel resizers.

Implement:

- print CSS;
- print preview;
- A4 sizing;
- page margins;
- page breaks.

DOCX/PDF export may remain a later implementation if necessary, but editor content and schema must support both.

---

# 26. Visual design — authoritative

Use the supplied wireframe images as the primary visual reference for:

- composition;
- density;
- panel proportions;
- interaction hierarchy;
- placement;
- document dominance.

Do not reproduce accidental wireframe defects:

- overlapping labels;
- cropped tabs;
- Figma selection boxes;
- inconsistent widths;
- placeholder lorem ipsum;
- temporary blue frames;
- misaligned controls.

Translate the references into a coherent production interface.

## Style name

```text
EDITORIAL UTILITY WORKSPACE
```

## Core visual principles

1. Document-first.
2. Monochrome by default.
3. Compact and information-dense.
4. Minimal decoration.
5. Structure through spacing, alignment, borders, and contrast.
6. Progressive disclosure.
7. Desktop productivity behavior.
8. Persistent spatial model:
   - left = project data;
   - center = document;
   - right = Topic/Topics/Nominal Data intelligence.

## Remove completely

- Glassmorphism;
- translucent frosted cards;
- dotted canvas;
- node cards;
- gradients;
- glowing UI;
- oversized rounded cards;
- decorative shadows;
- visual connection lines;
- animated propagation pulses.

## Semantic colors

Use CSS variables.

```css
:root {
  --app-background: #e7e7e7;
  --workspace-background: #e3e3e3;
  --panel-background: #ededed;
  --panel-raised: #f4f4f4;
  --page-background: #ffffff;
  --input-background: #ffffff;

  --text-primary: #111111;
  --text-secondary: #4f4f4f;
  --text-muted: #8a8a8a;
  --text-disabled: #b5b5b5;

  --border-subtle: #d8d8d8;
  --border-default: #c8c8c8;
  --border-strong: #999999;

  --accent: #2f7df6;
  --accent-hover: #1d6fe8;
  --accent-soft: #eaf2ff;
  --accent-border: #67a0ff;

  --danger: #c83b3b;
  --warning: #a66b00;
  --success: #28794d;

  --selection-background: #dceaff;
  --hover-background: #f7f7f7;
  --active-background: #ffffff;

  --shadow-page: 0 1px 3px rgb(0 0 0 / 0.12);
  --shadow-overlay: 0 8px 24px rgb(0 0 0 / 0.14);
}
```

Blue is reserved for:

- selection;
- focus;
- active editing;
- drag targets;
- insertion points;
- active document emphasis.

Do not use blue decoratively everywhere.

## Typography

- UI: Inter;
- document default: Arial;
- technical tokens/formulas: JetBrains Mono.

Suggested sizes:

- project name: 13–14 px;
- phase/document: 10–11 px;
- panel title: 12–13 px;
- tabs: 11–12 px;
- rows: 11–12 px;
- metadata: 10–11 px;
- document body: 11 pt.

Use uppercase sparingly for structural labels.

## Geometry

Suggested radii:

- page: 0–2 px;
- controls: 3–5 px;
- data cells: 3–5 px;
- panels: 8–10 px;
- composer: 8–10 px;
- popovers: 8–10 px;
- dialogs: 10–12 px.

Use mostly 1 px borders.

Panels usually have no shadow.

Document page has a very subtle shadow.

## Spacing

Use a 4 px base system:

- 2 px row gaps;
- 4 px icon gaps;
- 8 px compact padding;
- 12 px panel padding;
- 16 px section spacing;
- 24 px major spacing;
- 32–40 px around page.

## Nominal Data visual style

- compact sheet;
- light-gray panel;
- white cells;
- 26–30 px rows;
- key column around 38%;
- value column around 62%;
- 2–3 px vertical row gap;
- no large cards;
- hover handle/action without layout shift.

## Right panel visual style

Tabs:

```text
TOPIC    TOPICS    NOMINAL DATA
```

- text only;
- compact;
- fixed;
- readable;
- no overlapping;
- no large pills.

Topic responses:

- direct editorial blocks;
- 14–20 px response spacing;
- minimal borders;
- actions on hover;
- compact drag/insert control;
- no oversized chat bubbles.

Composer:

- white;
- 8–10 px radius;
- 110–150 px minimum;
- textarea dominant;
- compact bottom row;
- no gradient.

## Motion

Allowed:

- 120–180 ms hover transitions;
- smooth panel resizing;
- subtle popover transition;
- drag preview;
- status transition.

Do not use decorative animation.

Respect `prefers-reduced-motion`.

## Iconography

Prefer Lucide React.

- monochrome;
- 14–18 px normal;
- 12–14 px dense actions;
- consistent stroke.

---

# 27. Accessibility

Implement:

- keyboard-accessible tabs;
- keyboard-accessible menus;
- visible focus;
- ARIA labels;
- tooltips;
- Escape to close;
- Enter/Space activation;
- non-drag alternatives;
- readable contrast;
- empty states;
- loading states;
- success states;
- error states.

Do not rely only on hover.

---

# 28. Responsive behavior

Desktop-first.

Targets:

- 1920×1080;
- 1440×900;
- 1280×800.

Below approximately 1100 px:

- collapse right panel first;
- then left panel;
- preserve document;
- allow toolbar horizontal scroll;
- do not shrink the page into unusability.

Mobile editing is not required.

Light mode is authoritative.

Dark mode must not delay this phase.

If retained:

- page remains white;
- no glassmorphism;
- use flat dark neutrals.

---

# 29. Testing

Preserve every Phase 1 test.

Add automated tests for:

1. Branch-independent Phase 1 engine behavior.
2. Creating a phase.
3. Creating a document.
4. Switching documents.
5. Horizontal document navigation.
6. Project persistence.
7. Nominal Data creation/editing.
8. Nominal Data reordering.
9. Duplicate-key validation.
10. Dragging a live token into the document.
11. Live token update after source value changes.
12. Dragging a token into a Topic prompt.
13. Creating a Topic.
14. Assigning a Topic to a document.
15. Opening a Topic from Topics view.
16. Expanded Topics document hierarchy.
17. Inserting Topic text into document.
18. Inserting Topic table into document.
19. Inserting a horizontal rule.
20. Inserting/editing a document table.
21. Toggling non-printing characters.
22. Print mode hiding non-printing characters.
23. Opening Rule Chat.
24. Confirming a rule.
25. Rejecting an unsafe rule.
26. Global Knowledge on/off behavior.
27. Saving Project AI Instructions.
28. Nominal Data Chat proposal requiring approval.
29. Agent plan validation.
30. Invalid Agent operation rejection.
31. Agent diff approval.
32. Undoing applied Agent changes.
33. Reload persistence.
34. Print mode hiding application UI.

---

# 30. Acceptance criteria

This branch is accepted only when:

1. The app opens into the document-first workspace.
2. React Flow is not visible.
3. Existing Phase 1 tests pass.
4. The reactive engine remains functional.
5. The placeholder resolver remains functional.
6. A user can create phases.
7. A user can create documents in phases.
8. A user can horizontally navigate documents and phases.
9. The center contains a paginated rich-text editor.
10. The toolbar has two rows.
11. Horizontal rules work.
12. Document tables work.
13. Topic Chat can generate and insert structured tables.
14. Non-printing characters toggle correctly.
15. Non-printing characters never print.
16. The left Nominal Data sheet is editable.
17. Row drag handles appear on hover/focus.
18. A live Nominal Data token can be dropped into the document.
19. Updating source data updates linked tokens.
20. A Nominal Data token can be inserted into prompts.
21. Add Rule opens contextual Rule Chat.
22. Rule save requires confirmation.
23. Right tabs are exactly `TOPIC`, `TOPICS`, `NOMINAL DATA`.
24. `TOPIC` contains selected Topic Chat.
25. `TOPICS` contains active-document Topics.
26. Expanded `TOPICS` shows phases/documents with nested Topics.
27. `TOPICS` has no permanent chat composer.
28. `NOMINAL DATA` contains Chat and Agent modes.
29. Project AI Instructions are editable.
30. Global Knowledge is individually enabled per chat.
31. Topic responses are draggable.
32. Topic tables remain structured.
33. Agent reviews selected Topics/prompts/data.
34. Agent creates a plan before changes.
35. Agent shows a diff.
36. Agent applies changes only after approval.
37. Agent operations are Zod validated.
38. Agent changes support undo.
39. State survives reload.
40. Print mode contains only page content.
41. No glassmorphism remains.
42. No decorative gradients remain.
43. The document is visually dominant.
44. The interface is usable at 1280 px.
45. `npm run test` passes.
46. `npm run typecheck` passes.
47. `npm run lint` passes.
48. `npm run build` passes.

A static UI does not count as implementation.

Do not mark a criterion complete if the interaction is mocked or hardcoded.

---

# 31. Recommended implementation order

This scope is large. Do not attempt to hide incomplete functionality behind static UI.

Work in this order:

## Task A — branch, migration, shell

1. inspect repository;
2. secure branch;
3. architecture note;
4. new state schema;
5. migration;
6. three-column shell;
7. project/phase/document navigation;
8. horizontal navigation.

## Task B — editor

1. TipTap integration;
2. paginated page layout;
3. two-row toolbar;
4. tables;
5. horizontal rules;
6. non-printing characters;
7. print CSS.

## Task C — Nominal Data

1. compact sheet;
2. editing;
3. reorder;
4. drag tokens;
5. live references;
6. prompt references;
7. Rule Chat;
8. safe rule persistence.

## Task D — Topics

1. Topic entity;
2. compact Topics view;
3. expanded document/topic hierarchy;
4. Topic Chat;
5. text responses;
6. structured table responses;
7. drag/insert/provenance.

## Task E — knowledge and Agent

1. Global Knowledge;
2. Project AI Instructions;
3. Nominal Data Chat;
4. Agent scope;
5. Agent plan;
6. structured operations;
7. diff;
8. approval;
9. transactional apply;
10. undo.

## Task F — verification and polish

1. accessibility;
2. responsive behavior;
3. persistence;
4. tests;
5. typecheck;
6. lint;
7. build;
8. screenshots;
9. final acceptance report.

Codex may execute these as separate tasks on the same branch.

Do not merge between tasks.

---

# 32. Required completion report

At the end of every Codex task, report:

- branch name;
- current commit;
- files created;
- files changed;
- dependencies added;
- architecture decisions;
- retained Phase 1 systems;
- removed/hidden canvas systems;
- migrations;
- tests added;
- commands run;
- test result;
- typecheck result;
- lint result;
- build result;
- acceptance criteria status;
- limitations;
- exact local URL;
- screenshots produced.

Do not claim the whole Phase 2A is complete after finishing only one task group.

---

# 33. Visual-review screenshots

Capture at:

- 1920×1080;
- 1440×900;
- 1280×800.

Required screens:

1. empty document workspace;
2. populated Nominal Data;
3. multiple phases and documents;
4. Topic Chat with multiple responses;
5. Topics compact view;
6. Topics expanded document hierarchy;
7. Nominal Data Chat;
8. Agent plan;
9. Agent diff;
10. Rule Chat;
11. token drag/drop state;
12. document table;
13. non-printing characters enabled;
14. print preview.

---

# 34. Short Codex launch prompt

Paste this into Codex after adding this file and the reference images to the project:

```text
Read AGENTS.md and PHASE_2A_PAGE_EDITOR_REDESIGN.md completely.

Create and switch to the branch feature/page-editor-redesign. Do not modify or merge the completed Phase 1 branch.

The new Phase 2A document overrides the previous node-canvas UI and old Phase 2 interface directions. Preserve the tested Phase 1 engine, resolver, formula safety, and reusable state logic, but remove React Flow from the rendered product.

First inspect the repository and provide a concise architecture and migration plan.

Implement Task A only:
- branch safety;
- architecture note;
- typed state schema;
- Phase 1 state migration;
- three-column document-first workspace shell;
- project/phase/document navigation;
- horizontal phase/document navigation;
- exact right tabs: TOPIC, TOPICS, NOMINAL DATA;
- no visible React Flow canvas.

Use the supplied UI reference images as authoritative for layout, density, proportions, and visual hierarchy. Do not reproduce wireframe defects.

Run tests, typecheck, lint, and build. Fix failures caused by the changes. Stop after Task A and report every completed and incomplete item. Do not begin Task B.
```
