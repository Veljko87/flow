

# Flow_Docs_Codex_Task_B.txt

FLOW DOCS — CODEX TASK B — DOCUMENT EDITOR

Read `AGENTS.md` and `PHASE_2A_PAGE_EDITOR_REDESIGN.md` completely before changing code.

Continue on the existing branch:

`feature/page-editor-redesign`

Do not create another branch.
Do not merge the branch.
Do not modify or discard the completed Phase 1 branch.
Inspect the current repository state and the completion report from the previous task before implementation.
Preserve all completed work from earlier tasks unless a verified defect requires correction.
Do not replace working implementations with static mockups.

Before editing:
1. Confirm the current branch.
2. Check `git status`.
3. Review the architecture note and current state schema.
4. Run the existing tests once to establish a baseline.
5. Provide a concise implementation plan for this task only.


Implement Task B only: the central paginated document editor and document-authoring controls.

# Scope

## 1. Rich-text editor integration

Use TipTap unless the repository already contains a demonstrably better-supported editor.

Do not build raw `contentEditable` logic from scratch.

Implement structured editor JSON with extensions for:

- paragraphs;
- headings;
- bold;
- italic;
- underline;
- text color;
- highlight;
- links;
- images;
- alignment;
- bullet lists;
- numbered lists;
- checklists;
- indentation;
- history;
- drop cursor;
- gap cursor;
- page breaks;
- placeholders;
- custom Flow Docs inline-token extension points;
- horizontal rules;
- tables.

The editor must load and persist content per active document.

Switching documents must save the current document and restore the selected document’s content.

## 2. Paginated page view

Build a real page-aware editing surface:

- A4 portrait default;
- white pages;
- realistic print margins;
- visible page boundaries;
- 20–28 px page gaps;
- zoom control;
- page background independent from application theme;
- page break command;
- multi-page scrolling.

Do not leave the center as one endless dashboard card.

Persist document settings:

- page size;
- orientation;
- margins;
- zoom;
- view preferences.

Perfect automatic paragraph splitting may remain limited, but page breaks, page boundaries, persistence, printing, and structured content must work.

## 3. Two-row toolbar

Implement the exact two-row toolbar defined in the Phase 2A specification.

Row 1:

- File
- Edit
- View
- Insert
- Format
- Tools
- AI
- Help

Row 2:

- Undo
- Redo
- Print preview
- Zoom
- Paragraph style
- Font family
- Font size
- Bold
- Italic
- Underline
- Text color
- Highlight
- Link
- Image
- Alignment
- Line spacing
- Checklist
- Bulleted list
- Numbered list
- Decrease indent
- Increase indent
- Clear formatting
- Horizontal rule
- Insert table
- Toggle non-printing characters

Only expose controls that are functional.

Use keyboard shortcuts and accessible tooltips.

## 4. Horizontal rules

Implement:

- toolbar insertion;
- Insert-menu insertion;
- selection;
- deletion;
- width;
- thickness;
- alignment;
- spacing;
- compact contextual settings;
- correct print behavior.

## 5. Document tables

Implement real editable tables:

- initial dimension picker from 2×2 through at least 10×10;
- add/remove row;
- add/remove column;
- header row toggle;
- merge/split if supported by the selected editor extensions;
- cell alignment;
- column resizing;
- keyboard navigation;
- delete table;
- structured persistence.

Do not represent tables as images.

## 6. Non-printing characters

Implement an editor decoration/plugin for:

- spaces;
- paragraph marks;
- tabs;
- line breaks;
- page breaks.

Requirements:

- toggle from toolbar and View menu;
- do not modify stored document text;
- never print;
- persist as a document-view preference;
- work across document switching.

## 7. Print behavior

Implement print CSS and print preview.

Print only:

- document pages;
- actual document content.

Hide:

- left panel;
- right panel;
- top navigation;
- toolbar;
- drag controls;
- selection outlines;
- non-printing characters;
- development/debug UI.

## 8. Tests

Add tests for:

- editor content persistence per document;
- switching documents;
- toolbar formatting command;
- horizontal-rule insertion;
- table insertion;
- row/column editing;
- non-printing-character toggle;
- page-break insertion;
- print mode hiding application UI;
- reload persistence.

# Acceptance criteria

Task B is complete only when:

1. The center is a real rich-text document editor.
2. Content is stored as structured JSON.
3. Multiple documents retain separate content.
4. A4 page boundaries are visible.
5. The toolbar has two functional rows.
6. Horizontal rules work.
7. Tables work and remain editable.
8. Non-printing characters toggle without changing content.
9. Non-printing characters do not print.
10. Print preview shows only document pages.
11. Existing Phase 1 and Task A tests still pass.
12. `npm run test` passes.
13. `npm run typecheck` passes.
14. `npm run lint` passes.
15. `npm run build` passes.

Do not implement Nominal Data drag-and-drop, Topic Chat, Rule Chat, or Agent execution in this task except for typed extension points required by the editor architecture.

At completion, report:

- branch and commit;
- editor library and extensions;
- state changes;
- files changed;
- tests added;
- verification results;
- completed and incomplete criteria;
- exact local URL;
- known pagination limitations;
- screenshots at 1440×900 and 1280×800.

Stop after Task B.


====================================================================================================

# Flow_Docs_Codex_Task_C.txt

FLOW DOCS — CODEX TASK C — NOMINAL DATA, LIVE TOKENS, AND RULES

Read `AGENTS.md` and `PHASE_2A_PAGE_EDITOR_REDESIGN.md` completely before changing code.

Continue on the existing branch:

`feature/page-editor-redesign`

Do not create another branch.
Do not merge the branch.
Do not modify or discard the completed Phase 1 branch.
Inspect the current repository state and the completion report from the previous task before implementation.
Preserve all completed work from earlier tasks unless a verified defect requires correction.
Do not replace working implementations with static mockups.

Before editing:
1. Confirm the current branch.
2. Check `git status`.
3. Review the architecture note and current state schema.
4. Run the existing tests once to establish a baseline.
5. Provide a concise implementation plan for this task only.


Implement Task C only: the left Nominal Data sheet, live references, drag-and-drop, prompt references, and Rule Chat.

# Scope

## 1. Nominal Data sheet

Complete the left-side project-data sheet.

Each row must have:

- stable ID;
- key;
- value;
- order;
- hover/focus drag handle;
- Add Rule / rule-status action;
- row action menu.

Implement:

- add row;
- edit key;
- edit value;
- delete row;
- reorder rows;
- search/filter;
- duplicate-key validation;
- Latin and Cyrillic keys;
- persistence;
- keyboard-accessible actions;
- no layout shift when hover controls appear.

Use compact spreadsheet-like styling.

## 2. Live document tokens

Implement the custom editor token extension prepared in Task B.

A user can insert:

- a live reference;
- the current value as detached editable text.

Live token behavior:

- store field ID, namespace, and key metadata;
- render a restrained token in edit mode;
- resolve to the current value;
- update reactively when source data changes;
- survive document switching and reload;
- render only the resolved value in print;
- show a visible unresolved state if the source field is missing;
- allow converting a linked token to plain text;
- allow inspecting its source.

Use stable field IDs. Do not depend only on mutable keys.

## 3. Drag-and-drop

Allow dragging from the left sheet:

- whole row;
- key;
- value;
- live reference token.

Valid drop targets:

- document editor;
- Topic prompt shell;
- Nominal Data Chat prompt shell;
- Rule Chat prompt;
- Agent instruction shell;
- Project AI Instructions editor where appropriate.

For destinations not yet fully implemented, create typed, tested drop-target interfaces without fake AI behavior.

Document drops must support:

- exact insertion position;
- inline token insertion;
- detached-value insertion;
- visible valid/invalid target state.

Prompt drops must insert a reference token at the cursor position.

Do not always append to the end.

## 4. Rule Chat

Clicking Add Rule opens a compact contextual panel associated with one Nominal Data field.

Implement the full UI and deterministic save flow:

- selected field;
- current value;
- prompt input;
- source options;
- Global Knowledge toggle shell;
- model selector shell;
- proposed human-readable rule;
- validated executable definition;
- test result;
- Apply / Edit / Reject;
- enable/disable;
- re-test;
- delete;
- error state.

Use the safe formula/reactive engine from Phase 1.

Do not execute unrestricted arbitrary JavaScript.

Do not overwrite source values without explicit approval.

If the real AI provider is not yet implemented, support manual deterministic rule entry and a clearly labeled development provider. Never pretend mock output is real model output.

## 5. Rule proposals

Represent proposals structurally:

- field ID;
- source instruction;
- executable definition;
- affected dependencies;
- current result;
- proposed result;
- validation status;
- error.

Require explicit confirmation before persistence.

## 6. Tests

Add tests for:

- adding/editing/deleting rows;
- row reordering;
- duplicate-key warning;
- Cyrillic keys;
- inserting a live token;
- updating source value updates document token;
- unresolved token state;
- converting token to plain text;
- dragging a token into a prompt at cursor position;
- Rule Chat opening for correct field;
- valid rule confirmation;
- invalid rule rejection;
- rule enable/disable;
- persistence and reload;
- print rendering resolved value only.

# Acceptance criteria

Task C is complete only when:

1. Nominal Data is fully editable and persistent.
2. Rows reorder correctly.
3. Hover/focus controls do not move layout.
4. Live references insert into documents.
5. Live references update reactively.
6. Live references survive reload.
7. Print shows resolved values, not token chrome.
8. Tokens insert into prompt shells at the cursor.
9. Add Rule opens the correct contextual panel.
10. Rules require confirmation.
11. Unsafe rules are rejected.
12. Existing tests continue to pass.
13. `npm run test` passes.
14. `npm run typecheck` passes.
15. `npm run lint` passes.
16. `npm run build` passes.

Do not implement full Topic Chat or Agent execution in this task.

At completion, report:

- branch and commit;
- token data model;
- drag-and-drop architecture;
- rule execution model;
- files changed;
- tests added;
- verification results;
- incomplete items;
- exact local URL;
- screenshots showing:
  - populated Nominal Data;
  - row hover controls;
  - token drag state;
  - linked token in document;
  - Rule Chat.

Stop after Task C.


====================================================================================================

# Flow_Docs_Codex_Task_D.txt

FLOW DOCS — CODEX TASK D — TOPIC, TOPICS, AND STRUCTURED CONTENT

Read `AGENTS.md` and `PHASE_2A_PAGE_EDITOR_REDESIGN.md` completely before changing code.

Continue on the existing branch:

`feature/page-editor-redesign`

Do not create another branch.
Do not merge the branch.
Do not modify or discard the completed Phase 1 branch.
Inspect the current repository state and the completion report from the previous task before implementation.
Preserve all completed work from earlier tasks unless a verified defect requires correction.
Do not replace working implementations with static mockups.

Before editing:
1. Confirm the current branch.
2. Check `git status`.
3. Review the architecture note and current state schema.
4. Run the existing tests once to establish a baseline.
5. Provide a concise implementation plan for this task only.


Implement Task D only: the right-side TOPIC and TOPICS views, Topic data model, Topic Chat, generated text/table responses, insertion, linking, and provenance.

The visible right tabs remain exactly:

- TOPIC
- TOPICS
- NOMINAL DATA

Do not add Subjects.
Do not add a generic Chat tab.

# Scope

## 1. Topic model

Complete the Topic state and persistence model:

- ID;
- project ID;
- assigned document IDs;
- name;
- instructions;
- local knowledge-source IDs;
- message IDs;
- order;
- shared state;
- response status.

Topics are document-specific by default.

A Topic may be explicitly shared with multiple documents.

## 2. TOPICS compact view

For the active document, implement:

- Topic list;
- create;
- rename;
- duplicate;
- delete;
- reorder;
- open;
- response count;
- source count;
- generation status;
- Add New Topic.

Selecting a Topic switches to TOPIC.

The TOPICS view has no permanent chat composer.

## 3. TOPICS expanded view

Implement horizontally expandable right panel.

Expanded view shows:

- phases;
- documents;
- Topics nested beneath documents;
- active phase;
- active document;
- active Topic;
- collapsed/expanded state.

Topic drag between documents must offer:

- Move;
- Copy;
- Link.

Switching documents must require a clear explicit action.

Do not accidentally change document order when reordering Topics.

## 4. TOPIC view

Implement the selected Topic workspace:

- Topic name;
- instructions;
- local sources;
- chat history;
- generated text responses;
- generated tables;
- prompt composer;
- Global Knowledge toggle;
- file/webpage/text/web-search/Nominal Data controls;
- model selector;
- send/run;
- cancel.

Use real server-side model calls if the provider route is ready.

Otherwise use a typed provider interface and an explicitly labeled development fallback. Do not present static mock output as real AI output.

## 5. Topic responses

Text responses must support:

- edit before insertion;
- regenerate;
- copy;
- delete;
- provenance inspection;
- drag into active document;
- insert as linked content;
- insert as editable copy.

Linked response metadata:

- Topic ID;
- response ID;
- prompt reference;
- created timestamp;
- model;
- source IDs;
- linked/detached state.

Linked content must update only through an explicit refresh or re-link action. Do not silently replace edited document text.

## 6. Structured tables

Topic Chat can return structured table responses.

Represent tables using typed row/column data.

Requirements:

- compact preview in TOPIC;
- edit before insertion;
- drag into document;
- insert as a real TipTap table;
- preserve cell content;
- preserve header designation;
- preserve provenance;
- no image flattening.

## 7. Global Knowledge integration

Implement per-Topic behavior:

- local Topic sources;
- project Global Knowledge on/off;
- active source summary;
- disabled sources excluded;
- source errors visible.

## 8. Tests

Add tests for:

- creating a Topic;
- assigning Topic to active document;
- renaming;
- reordering;
- deleting;
- compact view;
- expanded phase/document hierarchy;
- move/copy/link behavior;
- selecting Topic opens TOPIC;
- TOPICS has no chat composer;
- Topic prompt token insertion;
- text response insertion as linked;
- text response insertion as detached copy;
- table response insertion;
- provenance persistence;
- Global Knowledge source inclusion/exclusion;
- reload persistence.

# Acceptance criteria

Task D is complete only when:

1. Right tabs remain exactly TOPIC, TOPICS, NOMINAL DATA.
2. TOPICS compact view works.
3. Expanded hierarchy works.
4. Topics are assigned to documents.
5. Move, Copy, and Link are distinct.
6. TOPICS does not show a permanent composer.
7. TOPIC contains selected Topic Chat.
8. Topic text responses insert into documents.
9. Linked and detached insertion differ.
10. Structured table responses insert as real tables.
11. Provenance persists.
12. Global Knowledge toggles correctly.
13. Existing tests continue to pass.
14. `npm run test` passes.
15. `npm run typecheck` passes.
16. `npm run lint` passes.
17. `npm run build` passes.

Do not implement Nominal Data Agent execution in this task.

At completion, report:

- branch and commit;
- Topic model;
- AI provider behavior;
- linked-content behavior;
- structured-table schema;
- files changed;
- tests added;
- verification results;
- exact local URL;
- screenshots showing:
  - TOPICS compact;
  - TOPICS expanded;
  - TOPIC with text responses;
  - TOPIC with table;
  - drag/insert state.

Stop after Task D.


====================================================================================================

# Flow_Docs_Codex_Task_E.txt

FLOW DOCS — CODEX TASK E — GLOBAL KNOWLEDGE, NOMINAL DATA CHAT, AND AGENT

Read `AGENTS.md` and `PHASE_2A_PAGE_EDITOR_REDESIGN.md` completely before changing code.

Continue on the existing branch:

`feature/page-editor-redesign`

Do not create another branch.
Do not merge the branch.
Do not modify or discard the completed Phase 1 branch.
Inspect the current repository state and the completion report from the previous task before implementation.
Preserve all completed work from earlier tasks unless a verified defect requires correction.
Do not replace working implementations with static mockups.

Before editing:
1. Confirm the current branch.
2. Check `git status`.
3. Review the architecture note and current state schema.
4. Run the existing tests once to establish a baseline.
5. Provide a concise implementation plan for this task only.


Implement Task E only: project AI instructions, Global Knowledge, Nominal Data Chat, Agent planning, validated operations, diff, approval, transactional apply, provenance, and undo.

# Scope

## 1. Project AI Instructions

Complete the Project Name menu action:

`Project AI Instructions`

Implement:

- editor;
- enable/disable;
- save;
- last-updated timestamp;
- simple previous-version recovery;
- active indicator;
- injection into Topic Chat, Nominal Data Chat, Rule Chat, and Agent calls;
- exclusion from document content and print/export.

## 2. Global Knowledge

Implement project-level knowledge management for:

- Nominal Data;
- files;
- webpages;
- manual text;
- web-search results;
- future connector references.

Requirements:

- source IDs;
- type;
- name;
- scope;
- loading/ready/error state;
- per-chat inclusion checkbox;
- exact active-source list before execution;
- disabled sources excluded;
- no API keys in persisted data;
- Topic-local sources remain local unless promoted.

## 3. NOMINAL DATA right-side view

Complete the AI-assisted view:

- searchable data list;
- missing-value warnings;
- validation status;
- rule status;
- contradiction indicators;
- Chat | Agent switch;
- fixed contextual composer.

The left panel remains the primary spreadsheet editor.

## 4. Nominal Data Chat

Support:

- questions about project data;
- extracting proposed values from sources;
- correcting values;
- creating formulas;
- creating rules;
- contradiction detection;
- phase comparisons;
- missing-field analysis;
- dragging answers into documents.

All data changes are proposals.

Represent each proposal with:

- field ID;
- current value;
- proposed value;
- source;
- reason;
- confidence;
- Apply / Edit / Reject.

No automatic overwrite.

Batch changes require individual review or explicit approve-all.

## 5. Agent configuration

Agent mode must allow:

- active document;
- selected documents;
- entire phase;
- Topic selection;
- source selection;
- Global Knowledge on/off;
- project instructions on/off;
- user instruction;
- dry run.

## 6. Agent process

Mandatory sequence:

1. Configure scope.
2. Generate structured plan.
3. Show plan.
4. Require approval.
5. Generate Zod-validated operations.
6. Show document/data diff.
7. Require approval.
8. Apply transactionally.
9. Store provenance.
10. Support undo.
11. Show errors and rollback failures.

The Agent must not edit during planning.

## 7. Structured operations

Support typed operations such as:

- insertBlock;
- replaceBlock;
- deleteBlock;
- insertTable;
- updateToken;
- proposeDataUpdate;
- addSection;
- addPageBreak;
- createTopic.

Each operation includes:

- operation ID;
- target document/field;
- expected prior state;
- payload;
- provenance;
- validation result.

Reject:

- unknown operation types;
- invalid targets;
- operations outside approved scope;
- stale expected state;
- unvalidated table structures;
- multi-document changes not explicitly approved.

## 8. Diff and approval

Show:

- additions;
- modifications;
- deletions;
- table insertions;
- data proposals;
- affected documents;
- source provenance.

Use restrained colors:

- green for add;
- amber for modify;
- red for delete.

The user can:

- approve all;
- approve selected;
- edit an operation;
- reject;
- return to plan.

## 9. Transaction and undo

Apply approved operations in one transaction per document/data batch.

Requirements:

- snapshot before apply;
- rollback on failure;
- undo;
- operation log;
- provenance;
- clear completion state.

## 10. Tests

Add tests for:

- saving Project AI Instructions;
- enable/disable injection;
- Global Knowledge include/exclude;
- source error handling;
- Nominal Data proposal approval;
- proposal rejection;
- Agent scope selection;
- plan approval required;
- invalid operation rejection;
- out-of-scope operation rejection;
- stale-state rejection;
- diff generation;
- partial approval;
- transaction rollback;
- undo;
- provenance;
- reload persistence.

# Acceptance criteria

Task E is complete only when:

1. Project AI Instructions work.
2. Global Knowledge is source-aware.
3. Per-chat inclusion works.
4. Nominal Data Chat produces proposals, not silent edits.
5. Agent scope is explicit.
6. Agent plan appears before operations.
7. Plan requires approval.
8. Operations are Zod validated.
9. Diff appears before apply.
10. Apply requires approval.
11. Out-of-scope edits are rejected.
12. Transaction rollback works.
13. Undo works.
14. Provenance persists.
15. Existing tests continue to pass.
16. `npm run test` passes.
17. `npm run typecheck` passes.
18. `npm run lint` passes.
19. `npm run build` passes.

At completion, report:

- branch and commit;
- knowledge-source model;
- provider behavior;
- Agent operation schema;
- transaction model;
- files changed;
- tests added;
- verification results;
- exact local URL;
- screenshots showing:
  - Project AI Instructions;
  - source manager;
  - Nominal Data Chat proposal;
  - Agent scope;
  - Agent plan;
  - Agent diff;
  - applied result;
  - undo state.

Stop after Task E.


====================================================================================================

# Flow_Docs_Codex_Task_F.txt

FLOW DOCS — CODEX TASK F — INTEGRATION, POLISH, HARDENING, AND FINAL VERIFICATION

Read `AGENTS.md` and `PHASE_2A_PAGE_EDITOR_REDESIGN.md` completely before changing code.

Continue on the existing branch:

`feature/page-editor-redesign`

Do not create another branch.
Do not merge the branch.
Do not modify or discard the completed Phase 1 branch.
Inspect the current repository state and the completion report from the previous task before implementation.
Preserve all completed work from earlier tasks unless a verified defect requires correction.
Do not replace working implementations with static mockups.

Before editing:
1. Confirm the current branch.
2. Check `git status`.
3. Review the architecture note and current state schema.
4. Run the existing tests once to establish a baseline.
5. Provide a concise implementation plan for this task only.


Implement Task F only: integrate and harden Tasks A–E, complete missing acceptance criteria, improve accessibility/responsiveness/persistence, remove temporary scaffolding, and produce the final verification report.

Do not introduce major new product features.

# Scope

## 1. Full integration review

Inspect all completed systems:

- project/phase/document navigation;
- horizontal navigation;
- editor;
- pagination;
- toolbar;
- tables;
- horizontal rules;
- non-printing characters;
- print preview;
- Nominal Data;
- live tokens;
- Rule Chat;
- TOPIC;
- TOPICS compact;
- TOPICS expanded;
- structured responses;
- Project AI Instructions;
- Global Knowledge;
- Nominal Data Chat;
- Agent plan/diff/apply/undo;
- persistence;
- migration.

Fix broken cross-feature interactions.

## 2. Remove temporary scaffolding

Remove or clearly isolate:

- debug panels;
- placeholder lorem ipsum;
- fake AI responses;
- test-only controls;
- dead React Flow routes;
- unused canvas imports;
- accidental Figma-style selection frames;
- overlapping labels;
- inaccessible hover-only actions;
- console errors;
- duplicate state paths.

Do not remove reusable Phase 1 engine code.

## 3. Visual refinement

Apply the authoritative Editorial Utility Workspace style.

Verify:

- document visually dominant;
- compact rows;
- exact right tabs;
- no Subjects tab;
- no generic Chat tab;
- no glassmorphism;
- no decorative gradients;
- restrained radii;
- consistent spacing;
- readable 1280 px layout;
- 1440 and 1920 layouts;
- right panel expandable;
- no accidental global horizontal overflow.

## 4. Accessibility

Audit and fix:

- keyboard tab order;
- menus;
- dialogs;
- tabs;
- drag alternatives;
- focus;
- ARIA labels;
- tooltips;
- Escape behavior;
- Enter/Space activation;
- contrast;
- reduced motion;
- screen-reader names;
- error announcements.

## 5. Persistence and migration hardening

Verify:

- schema version;
- Zod validation;
- Phase 1 migration;
- legacy archive preservation;
- corrupted-state recovery;
- active document persistence;
- document scroll-position persistence where practical;
- Topic state;
- rule state;
- source references;
- Agent history;
- no API keys or secrets.

## 6. Performance

Profile and fix obvious issues:

- unnecessary full-store rerenders;
- editor rerenders;
- large Topic-response lists;
- token updates;
- panel resizing;
- document switching;
- localStorage write frequency.

Use selectors and debounced persistence where appropriate.

Do not prematurely build enterprise-scale infrastructure.

## 7. Error handling

Ensure visible, local errors for:

- failed AI call;
- invalid rule;
- invalid token;
- missing source;
- failed file parse;
- failed webpage fetch;
- invalid Agent operation;
- transaction rollback;
- migration failure;
- corrupted saved data.

No silent failure.

## 8. Final tests

Review and expand tests to cover every Phase 2A acceptance criterion.

Add integration tests for the core journey:

1. Create project structure.
2. Add Nominal Data.
3. Insert live token.
4. Create Topic.
5. Generate or use a deterministic provider response.
6. Insert linked text.
7. Insert structured table.
8. Open Nominal Data Chat.
9. Run Agent plan.
10. Approve selected operations.
11. Undo.
12. Reload.
13. Print preview.

## 9. Verification commands

Run and pass:

- npm run test
- npm run typecheck
- npm run lint
- npm run build

Also run:

- dependency audit;
- production-bundle secret scan;
- console-error check during the primary flow.

Fix failures before stopping.

## 10. Screenshots

Capture:

- 1920×1080;
- 1440×900;
- 1280×800.

Required views:

1. empty workspace;
2. populated Nominal Data;
3. multiple phases/documents;
4. editor with formatting;
5. table;
6. non-printing characters;
7. Rule Chat;
8. TOPIC text responses;
9. TOPIC table response;
10. TOPICS compact;
11. TOPICS expanded;
12. Nominal Data Chat;
13. Agent scope;
14. Agent plan;
15. Agent diff;
16. applied document;
17. print preview.

## 11. Final acceptance audit

Create a table containing every criterion from `PHASE_2A_PAGE_EDITOR_REDESIGN.md`.

For each criterion report:

- Passed;
- Failed;
- Partial;
- Evidence;
- Test name or manual reproduction steps.

Do not mark static shells as passed.

# Final acceptance criteria

Task F is complete only when:

1. All Phase 2A functionality is integrated.
2. No critical mock functionality is presented as real.
3. No visible React Flow canvas remains.
4. The exact right-panel model is preserved.
5. The core user journey works without developer intervention.
6. State survives reload.
7. Print output is clean.
8. Accessibility issues are addressed.
9. 1280, 1440, and 1920 layouts work.
10. No known critical data-loss issue remains.
11. No API secrets are exposed.
12. Tests pass.
13. Typecheck passes.
14. Lint passes.
15. Build passes.
16. Final screenshots and acceptance table are produced.

At completion, report:

- branch;
- final commit;
- architecture summary;
- remaining technical debt;
- all known limitations;
- verification commands and output;
- dependency audit;
- secret scan;
- exact local URL;
- screenshot paths;
- complete acceptance table;
- recommendation on whether the branch is ready for:
  - internal demo;
  - external pitch;
  - controlled pilot;
  - production use.

Do not merge the branch.

Stop after Task F.
