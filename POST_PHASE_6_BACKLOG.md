# FluxDoc — Post-Phase-6 Adaptation Backlog

> Usage: save as `POST_PHASE_6_BACKLOG.md` in the project root, next to CLAUDE.md.
> These changes were validated by hands-on testing of a parallel build and must be
> ported to THIS codebase. Work batch by batch: "Read POST_PHASE_6_BACKLOG.md and
> build Batch A." Do not start a later batch until the previous one passes acceptance.
> All CLAUDE.md conventions and guardrails still apply. After each batch: run the full
> test suite + typecheck + lint + build, then update CLAUDE.md if architecture changed.

**Provider note:** the reference build used the OpenAI Responses API for multimodal
input. THIS build uses Anthropic Claude (server-side proxy) per CLAUDE.md. Wherever
this backlog mentions sending images/tables to the model, implement via the Anthropic
Messages API (base64 image content blocks with `media_type`, streamed) — never OpenAI.

---

## Batch A — Shared node infrastructure (foundational; everything later depends on it)

- Simple/collapsed and expanded/detail view modes across node types.
- Node resize support where more working space is needed; node content stays responsive to resizing.
- Rework ports: nodes expose multiple distinct, typed input/output connection points instead of one shared point. Unused/empty connection dots hidden by default.
- Explicit **Add input** control pattern for nodes with variable input counts.
- **Undo/Redo** at engine level (canvas actions: node add/move/delete, edge connect/disconnect, group ops) with keyboard shortcuts — but keystrokes inside active text fields/editors must never trigger canvas undo.
- Selection visuals: blue border + soft ring on every selected node and group; obvious for single and multi-selection.
- Data Node: **Add row** control for appending key/value pairs in the same two-column layout.

✅ *Accept:* a node can be collapsed, expanded, and resized with content reflowing; a node with 3 typed inputs shows 3 distinct ports and no phantom dots; Ctrl+Z undoes a node deletion but not text typed in a Data cell; all existing engine/resolver tests still pass.

## Batch B — Canvas navigation, tool dock, menus, theme cleanup

- Centered floating canvas tool dock: pointer/select tool (arrow cursor, not finger), hand/pan tool, sticky-note shortcut, Undo/Redo buttons, zoom percentage selector.
- Temporary panning with middle-mouse/scroll-wheel-click hold.
- Multi-select by pointer drag retained; multi-select actions (duplicate, delete, group, align left/center/right/top/middle/bottom) presented together.
- Node launcher rework: expandable single-column list, one distinct icon per node type, no fixed-height scroll window or white panel — full list shown directly, anchored left.
- Upper workspace menu consolidating: themes, connection preferences, AI Copilot, execution, presets, exports, persistence, canvas actions.
- Connection-style preference: Bezier / straight / smooth-step edges.
- Theme cleanup: dark mode shifted from blue-tinted to neutral black/gray; remove persistent purple outline from ordinary nodes; remove unnecessary corner resize dots; document paper/previews stay white and theme-independent.

✅ *Accept:* middle-mouse pan works; zoom selector jumps to exact percentages; launcher shows all node types with distinct icons; edge style preference persists; dark mode has no blue tint or purple outlines.

## Batch C — Notes, Image Library, Table node improvements

- **Notes node** (first-class): editable title + content, participates in the graph as a string output, drags normally, auto-grows height to fit text, neutral styling (no red accents).
- **Image Library node:** edge-to-edge image display at original aspect ratio; node resizes around content; metadata visible without shrinking image to a thumbnail; choosing another image replaces the current one in single-image mode; multi-image collection mode kept; image insertion into connected documents fixed.
- **Table node:** freely placeable; receives data live from a connected Data node; namespace preserved for document references; viewport resizes with the node; final row fills correctly (no broken blank strip); table→chart and table→document reactivity preserved.

✅ *Accept:* a Notes node's text is usable as a string input downstream; an image renders edge-to-edge and re-renders correctly inside a connected document; Data→Table→Document updates live end to end.

## Batch D — Document node, source pills, full-page editor, export parity (largest batch — split into D1/D2 if needed)

**D1 — Canvas Document node & pills:**
- Simplify canvas Document node around its rendered paper preview; remove always-visible HTML editor from the node; add **Open full page** action; document name editable in the node.
- **Add input** beside document actions; scalable input ports (dozens of sources); input order controls merge order.
- Preview: responsive to node resize; **100% width** and **Full document** modes; complete page-by-page paper rendering with visible page separation; white paper, margins, tables, images, resolved content preserved.
- **Connected-source pills:** one pill per connected node showing its name; gray = connected but not yet referenced in the document, blue = already inserted; drag-and-drop a pill into the editor to insert its reference; typed namespaced references (variables, tables, images) still recognized.

**D2 — Full-page editor & exports:**
- Full-page editor: side-by-side editable pages (left) and rendered preview pages (right); page size + orientation controls; visible A4 dimensions; editable top/right/bottom/left margins; font family + font size; paragraph styles; bold/italic/underline; left/center/right alignment; bulleted + numbered lists; page creation; optional page numbering; Undo/Redo inside the editor.
- Fix the caret/selection bug class where typing jumps to the top after spaces or commands.
- In-editor image controls: selection, width resizing, left/center/right alignment.
- Preview stays synchronized with edits, page-by-page with configured size and margins.
- Exports: DOCX export and PDF/Print from both the node UI and the full-page editor; Print opens the browser dialog synchronously (not popup-blocked); DOCX block order follows document order (text/tables/images); DOCX uses the selected document font; correct A4 dimensions and margins in DOCX; editor ↔ preview ↔ print ↔ DOCX parity; batch DOCX export for workflow documents kept working.

✅ *Accept:* build a document from 5+ sources via pills and typed refs, reorder inputs and see merge order change; edit in the full-page editor with styled text, lists, and a resized centered image; exported DOCX matches the preview in order, font, A4 size, and margins.

## Batch E — Grouping rework & workflow management

- Groups become visual containers, not content nodes: right-click grouping of a multi-selection with a name dialog; dragging a group moves all members; drag a node into a group to add it; bounds auto-refit when members are added or move; right-click member → **Remove from group** (node stays at its position); single outer stroke visual; batch **Run** control and member count preserved.
- Workflow naming: save prompts for a name (blank rejected); **Rename** beside every saved workflow + a primary Rename action in the workspace menu with a workflow selector; rename updates in place (no duplicate) and bumps the timestamp; loading restores complete node configuration including LLM settings.

✅ *Accept:* group 4 nodes via right-click, drag the group, add a 5th node by dropping it in, remove one via context menu; rename a saved workflow and reload it intact.

## Batch F — Prompt + LLM node split, dynamic ports, multimodal (Claude)

- New **Prompt node**: editable name + prompt body; editor grows in both dimensions with node resize; body follows full node height.
- New **LLM node**: shared model / max tokens / temperature / run-mode / streaming / cancellation / cache controls (per CLAUDE.md, Claude models only); permanent resize-aware generated-response panel at the top.
- Permanent labeled inputs: **Prompt** and **System prompt** only (system instructions come from the System prompt input — no fallback editor). Labels rendered outside the node boundary.
- **Dynamic generic ports:** "Add other input" creates one generic port at a time; each port adopts the connected source's type, label, and type color automatically (Chart, Weblink, Formula, File, Image, Table, Data, Document); unconnected ports stay generic.
- Prompt/System prompt kept separate from grounding context in the request; Table/Data/Document/extra inputs serialized into labeled grounding sections (tables as structured Markdown).
- Image Library input sent as **Anthropic Messages API image content blocks** (base64 + media_type, validated server-side) — NOT OpenAI.
- Chaining supported: previous LLM output + original Table into a downstream LLM node.
- Retire the **Instruction node**: remove from launcher and command palette; legacy saved workflows containing it must still load. New workflows use Prompt + LLM. (Translator node unaffected.)
- Register Prompt and LLM in: launcher, command palette, `.fluxdoc` portable format, persistence normalization, reactive engine, group execution, global Run all.
- Tests: LLM ports, request routing, server image validation, multimodal input mapping.

✅ *Accept:* Prompt → LLM with a Table and an Image as dynamic inputs streams a grounded Claude response; ports show correct adopted labels/colors; old workflow with an Instruction node still loads; group Run executes chained LLM nodes in dependency order.

## Batch G — Typography polish (last; trivial but wide)

- Increase every pixel-based UI font size by exactly 1px (nodes, labels, dropdowns, tables, menus, launchers, dialogs, toolbars, status text).
- Do NOT touch point-based print/document-editor typography — DOCX/PDF pagination must not reflow.

✅ *Accept:* UI text is uniformly 1px larger; a previously exported DOCX re-exports byte-comparable in layout (same pagination).

---

## Standing rules for every batch

- Full regression bar after each batch: all tests pass, `tsc --noEmit` clean, ESLint clean, production build clean. Add tests for each batch's features (the reference build ended at 32 test files / 85 tests — treat that as the coverage bar, not a ceiling).
- Git commit at every passing batch boundary.
- Anything ambiguous: CLAUDE.md semantics win (templating, cascade, `.fluxdoc`, Claude-only LLM, Cyrillic-first).
- After Batch F, update CLAUDE.md's node ecosystem section (Instruction → Prompt + LLM, dynamic ports).
