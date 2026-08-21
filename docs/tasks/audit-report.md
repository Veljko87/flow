# Stage 0 — Interactive element audit (full re-run)

Per `flowdocs-audit-and-fix.md` + `flowdocs-addendum.md`. Scope: `src/workspace/**`
(the Phase 2A Workspace UI) — excludes `src/nodes/`, `src/components/`, and
other Phase 1 canvas UI, which is unreached from the live app (confirmed via
import-graph check in an earlier pass: nothing in `src/workspace/` or
`src/main.tsx` imports them).

**Method:** every interactive element found via a full `<button|<input|<select|
<textarea|onClick|onChange|onDoubleClick|onContextMenu|onDragStart|onDrop|
draggable` sweep of `src/workspace/**/*.tsx`, then each one read in its
component file to classify the handler and trace the mutation to a store
action and, from there, to whether that slice of state is covered by the
single debounced persistence subscription (`startWorkspacePersistence` in
`useWorkspaceStore.ts`). No live browser verification was performed for this
pass — Stage 0 is a code-reading audit per the task brief; see the note on
the addendum's contradicted claims below for why that distinction matters.

**Persistence, as a rule, not per-item:** every store action that calls `set()`
on `WorkspaceState` slices persists — the debounced subscription serializes
the whole store on every change. The only state *not* covered is explicitly
ephemeral UI state kept outside `WorkspaceState` on purpose (`chatStreamState`,
`activeEditor` in `useWorkspaceStore.ts`; `TopicsExpanded`'s `expandedOverrides`
in `RightPanel.tsx`) — none of that is a persistence bug, it's load-bearing
design (a stream status or a live editor handle has no business surviving
reload). I did not find a case of "real mutation, silently excluded from
persistence" anywhere in this sweep — see the Not-persisted section for the
one item worth a closer look regardless.

---

## Important correction to the addendum before the item list

Several `flowdocs-addendum.md` items assert things that the current code
contradicts. Reporting this plainly, since the point of an audit is ground
truth, not agreement with the brief that requested it:

- **B12** ("Topics currently have no naming affordance at any point in their
  lifecycle") — **false.** `RightPanel.tsx:174` prompts for a name on
  creation (`window.prompt('New topic name:', 'New Topic')`); `RightPanel.tsx:145`
  is a dedicated Rename button (`window.prompt('Rename topic:', topic.name)`).
  Both call real store actions (`addTopic`, `renameTopic`) that persist.
- **B14.1** ("new documents are created as `project`, `project 2`, `project 3`
  with no naming step") — **the "no naming step" half is false.**
  `ProjectNav.tsx:280` prompts for a name on creation
  (`window.prompt('New document name:', 'New Document')`); a document only
  gets created if that prompt returns a non-empty, non-null string
  (`ProjectNav.tsx:281`). The literal names `project`/`project 2`/`project 3`
  can only exist if someone typed them into that prompt — the mechanism
  the addendum says doesn't exist is exactly what would have had to run to
  produce that observation.
- **B14.2** ("Rename a document… No path currently exists" is implied by
  "everything around identity… is missing") — **false.** Both phase and
  document rename exist: `ProjectNav.tsx:226-229` (phase, double-click) and
  `ProjectNav.tsx:253-256` (document, double-click), both prompt-based, both
  call real, persisting store actions.
- **B14.4** ("Phase creation does not work at all") — **false.**
  `ProjectNav.tsx:201-204`, prompts for a name, calls `addPhase`, persists.

**Likely explanation, not certain fact:** every one of these affordances is
built on `window.prompt`/`window.confirm`. A native prompt dialog is invisible
to (and auto-resolves to `null`/cancelled in) many automated browser-testing
setups unless a dialog handler is explicitly registered — Playwright requires
`page.on('dialog', …)`, for instance. If the addendum was written from
automated-tool observations without that handler wired up, every one of
these flows would appear to silently do nothing, which matches the exact
shape of what's reported. This does not mean the addendum's *underlying
product concern* is wrong — `window.prompt` is genuinely poor UX (blocks the
page, unstyled, no inline validation, and yes, hard to automate against) —
only that "no handler exists" is the wrong diagnosis for why. I'm flagging
this rather than quietly fixing the classification, since Stage 1 planning
should treat these as a UX/testability upgrade (replace prompt with inline
editing, per B12/B14's own `Required` sections), not as building a mutation
that already exists.

What the addendum gets right and this sweep confirms independently: **B14.3
(move a document to another phase)** and **phase reordering** are genuinely
missing — no UI trigger anywhere calls `reorderPhase` (the store action
exists, `useWorkspaceStore.ts:113`/`1211`, with zero callers), and there is
no "move to phase" action of any kind.

---

## No-handler (confirmed missing, no code path exists at all)

| Element | Location | Handler | Mutation | Persists | Verdict |
|---|---|---|---|---|---|
| Move a document to another phase | *(nowhere)* — no button, no context-menu entry, no store action | none | — | — | `no-handler` (addendum B14.3, confirmed) |
| Reorder phases | *(nowhere)* — `reorderPhase` store action exists (`useWorkspaceStore.ts:1211`) but is called from **zero** UI locations | store action exists, unreachable | n/a | n/a | `no-handler` (addendum B14.4's "phase order is explicit and editable" half, confirmed) |
| Attach a file/document to a chat message (Topic Chat `+`) | `TopicChatView.tsx:130-137` | `disabled` attribute, no `onClick` | none | — | `no-handler`, but **honestly disabled** — not a silent dead button; `title` explains it's a follow-up (see comment `TopicChatView.tsx:16-18`) |
| Attach a file/document (Nominal Data Chat, Rule Chat, Agent) | *(nowhere)* — no `+`/attach affordance exists in any of these three composers at all | none | — | — | `no-handler` (addendum B11, confirmed — and worse than Topic Chat's honest-disabled version, since there isn't even a visible disabled placeholder) |
| Resolve `{{key}}` placeholders in a chat prompt at send time | `usePromptDropTarget.ts` inserts the placeholder; `resolvePromptPlaceholders` exists in `data/nominalDataDrag.ts` but is **not called from any send action** in `useWorkspaceStore.ts` (`sendTopicMessage`, `sendNominalDataChatMessage`, `sendRuleChatMessage`, `startAgentRun`) | partial — insertion has a handler, resolution does not | n/a | n/a | `no-handler` for the resolution half (live-verified in a prior session pass: the literal string `{{Спратност}}` was sent to `/api/claude`, not the resolved value) |
| Nominal Data drag-insert into the Nominal Data Chat / Rule Chat / Agent composers | *(nowhere)* — `usePromptDropTarget` is wired into `TopicChatView.tsx` only (`:122`); `NominalDataChatView.tsx`, `RuleChat.tsx`, `AgentView.tsx` have no `onDrop`/`onDragOver` on their textareas | none | — | — | `no-handler` |
| Print/export resolves a live Nominal Data token to its value | `printDocument.ts` calls `editor.getHTML()`, which serializes `extensions.ts`'s static `renderHTML` (the raw `ns:key` label) — no resolution pass exists for the print/export path | none for this specific path | — | — | `no-handler` (disclosed previously; the on-screen editor resolves live via a NodeView, print does not) |

---

## Stub (a handler exists and runs, but falls well short of what's asked)

| Element | Location | Handler | Mutation | Persists | Verdict |
|---|---|---|---|---|---|
| Insert image (editor toolbar, both the toolbar button and the Insert menu item) | `EditorToolbar.tsx:234`, `:121`, impl at `:603-606` | real (`insertImage(editor)`) | `window.prompt` for a URL/`data:` URI → `editor.chain().setImage()` | yes (URL/data-URI persists in the document JSON) | `stub` — no file picker, no upload, no size limit; a real file (not URL/paste) cannot be inserted at all |
| Insert/edit link (editor toolbar button, Insert menu item, and `Ctrl+K`) | `EditorToolbar.tsx:231`, `:122`, `:159` shortcut wiring, impl at `:592-600` | real (`insertLink(editor)`) | `window.prompt` → `setLink()`/`unsetLink()` | yes | `stub` — **zero URL scheme validation**: any string, including `javascript:`, becomes the href verbatim |
| Typing inside link text | *(ProseMirror/TipTap default mark behavior — no custom override in `extensions.ts`)* | n/a (default StarterKit `Link` mark, unconfigured) | n/a | n/a | `stub`-equivalent defect (addendum B9) — not verified live in this pass (no browser session run for Stage 0), but the code shows no `inclusive`/exit-boundary configuration was ever added for the Link mark, which is consistent with the reported symptom; needs live confirmation before Stage 1 treats it as fixed-or-not |
| "Insert as live reference" vs. "insert current value as text" choice on document drag-drop | `DocumentEditor.tsx` `onPageDrop`, ~line 176-198 | real | Default = live token; **Alt-key held during drop** = text instead | yes | `stub` relative to spec §13's ask ("the user may choose") — functional, but the choice mechanism is an undiscoverable keyboard modifier with only a tooltip (`NominalDataSheet.tsx`'s drag-handle `title`) as its only affordance, no visible UI alternative |
| Global Knowledge "File" and "Web search" source types | `GlobalKnowledgeDialog.tsx:22-23`, `:87-89` | none (`disabled`) | — | — | `stub`, but **honestly disabled** with a real reason shown in the tooltip — same "not silently omitted" pattern as the Topic Chat attach button |

---

## Not-persisted

None found as a genuine bug in this pass. The one item worth flagging as a
**judgment call, not a defect**: `TopicsExpanded`'s per-document expand/collapse
state (`RightPanel.tsx:199-201`) is deliberately kept in local component state
and does not survive reload — this is documented in the code as an intentional
view-only preference (`RightPanel.tsx:193-198`'s comment), consistent with
spec §17's default-expand-active-document behavior recomputing correctly on
every load regardless. Flagging it here only so Stage 1 doesn't "fix" it
without checking this reasoning first.

---

## Working (handler exists, real mutation, persists) — grouped by file

Given the volume (150+ elements), this section is organized by file rather
than one row per element; almost everything not listed above falls in this
category. Spot-checked handlers, not exhaustively re-verified line by line —
flag anything here that looks wrong and I'll trace it specifically.

**`WorkspaceShell.tsx`** — right-panel collapse toggle (`:179`), Data Overview
open (`:216`), left/right panel collapse buttons (`:242`, `:271`), legacy
notice dismiss (`:347`). All real, all persist except the collapse
override state itself (deliberately ephemeral, resets on reload to the
breakpoint-derived default — same category as the Topics-expand state above).

**`ProjectNav.tsx`** — project menu open/rename/AI-instructions/Global
Knowledge/save-load-workflow (`:73-146`), search toggle (`:179-197`), new
phase (`:201`), phase activate/rename/delete (`:225-235`), document
activate/rename/duplicate-or-delete (`:252-267`), new document (`:279`).
All real store actions, all persist (except `menuOpen`/`searchOpen`, correctly
ephemeral UI state).

**`NominalDataSheet.tsx`** — search filter (`:84-89`), clear-filter (`:97`),
add-field (`:140`), drag handle → live token or (Alt) text insert (`:261-262`,
handled in `DocumentEditor.tsx`), reorder up/down (`:283`, `:291`), move to
section (`:301`, added this session for audit B3b), rename key (click on
label), delete field (`:375`), image/link cell editing (delegated to
`FieldValueCell.tsx`). All real, all persist.

**`RightPanel.tsx`** — Topic reorder/rename/duplicate/delete (`:129-166`),
add topic (`:173`), TOPICS-expanded doc toggle/switch/topic-open
(`:241-271`), instructions collapse toggle + textarea (`:318-328`, real,
persists to `Topic.instructions`), Chat/Agent mode switch (`:352`). All real.

**`TopicChatView.tsx`** — prompt textarea incl. drag-drop (`:114-122`), table
mode toggle (`:142`), GK checkbox (`:154-158`), model select (`:162-166`),
send (`:178`), response drag-out (`:234-235`), cancel/insert/insert-linked/
regenerate/copy (`:260-287`), table cell edit (`:319-324`). All real, all
persist — **except** the placeholder-resolution gap already listed under
No-handler.

**`NominalDataChatView.tsx`** — prompt textarea (`:104-108`), propose-mode
toggle (`:121`), GK checkbox (`:133-137`), model select (`:141-145`), send
(`:157`), cancel/regenerate (`:221-225`), proposal value edit (`:274-278`),
apply/reject (`:299-302`). All real, all persist. No drag-drop target
(see No-handler).

**`RuleChat.tsx`** — popover open/close (`:54`, `:139`), prompt textarea
(`:181-185`), GK checkbox (`:198-202`), model select (`:206`), send (`:217`),
test/apply/edit-expression/enable-disable/delete per rule (`:260-284`),
cancel/regenerate (`:327-331`), confirm rule (`:358`). All real, all persist.
No drag-drop target (see No-handler).

**`AgentView.tsx`** — new-run composer open (`:60`), scope select (`:144`),
document/topic checkboxes (`:158-181`), GK checkbox (`:196-200`), instruction
textarea (`:205-209`), model select (`:213`), cancel/submit (`:220-226`), and
per-run cancel/regenerate-plan/discard/approve/apply/regenerate-ops/undo
(`:270-373`). All real, all persist.

**`SourcePopover.tsx`** — popover toggle (`:84`), correct-value / confirm
(`:190-195`, delegated), approve/revoke (`:228`, `:232`). All real, all
persist.

**`GlobalKnowledgeDialog.tsx`** — add-source per type (`:90`, real ones only —
file/web-search are the disabled stubs above), enable toggle (`:105-108`),
refetch (`:120`), remove (`:128`). All real, all persist.

**`ProjectAiInstructionsDialog.tsx`** — enabled toggle (`:52-55`), draft
textarea (`:60-68`), restore-previous (`:80`), close/save (`:94`, `:101`).
All real, all persist.

**`DataOverview.tsx`** — every count/badge is a navigation link back into a
filtered DATA view (`:160`, `:193`, `:201`, `:238`, `:248-253`, `:320`), close
(`:75`). All real; this view is deliberately read-only (no mutation to
verify beyond navigation state, which is correctly ephemeral per its own
doc comment).

**`FieldValueCell.tsx`** — image drop/click-to-upload (`:78-110`, real,
IndexedDB-backed via `assetStore.ts`/`imageUpload.ts` — this is the *field
value* image path, distinct from and better-built than the editor toolbar's
`insertImage` stub above), link edit/fetch-title (`:154-188`). All real,
all persist.

**`EditorToolbar.tsx`** — this file is almost entirely thin wrappers over
real TipTap editor commands (`editor.chain().focus()....run()`), each of
which mutates the editor's ProseMirror state, which flows to
`updateDocumentContent` on the existing debounce (`DocumentEditor.tsx`'s
`onUpdate`) and persists from there: undo/redo/select-all/print-preview
(`:82-88`, `:159-165`), page numbering (`:105`), horizontal rule/table/page
break (`:112-118`, `:284`, `:303`), bold/italic/underline (`:128-130`,
`:208-214`), zoom/paragraph-style/font/size (`:174-201`), color/highlight
(`:222-228`), align (`:240-249`), line height/checklist/lists/indent
(`:256-275`), clear formatting (`:131`, `:281`), table picker + row/column/
merge/split/delete-table (`:289-372`, `:361-372`), non-printing toggle
(`:310`), horizontal-rule attribute panel (`:335-349`). All real. Three
menu items are honestly disabled with a task label rather than silently
inert: `:137` "Word count — Task F", `:141` "Topic Chat — Task D", `:142`
"Agent — Task E" — worth noting these labels are now stale (Task D/E/F are
done), not that the items are broken.

---

## Summary

| Verdict | Count (approx.) |
|---|---|
| `no-handler` | 7 (2 confirmed missing UI mechanisms — move-doc-to-phase, reorder-phase; 2 honestly-disabled attach affordances counted separately from silent gaps; the prompt-resolution gap; 2 missing drag-drop wiring points) |
| `stub` | 5 (image insert, link insert + validation, link-typing mark behavior, drag-drop choice discoverability, GK file/web-search — 2 of these 5 are honest, not silent) |
| `not-persisted` | 0 confirmed; 1 flagged as intentional, not a bug |
| `working` | remainder — the large majority of the ~150+ elements swept |

## Root cause

Two causes account for nearly everything in `no-handler`/`stub`, consistent
with the previous audit pass:

1. **The chat-composer "insertion API" is half-built.** Dragging a field
   into a document works end-to-end (insert + live-resolve). Dragging into
   a *prompt* only does the insertion half — nothing resolves the
   placeholder before send, and only one of four composers accepts the
   drop at all. Same root cause as before, now more precisely located:
   `resolvePromptPlaceholders` exists and is tested in isolation but has
   zero callers in the store's send actions.
2. **Toolbar-triggered insertion (image, link) still shortcuts through
   `window.prompt`** instead of a real picker/validated input — flagged
   before, unchanged.

Two new, independent causes from this pass:

3. **No document/phase *placement* mutation exists** — creation, rename,
   duplicate, and delete all exist per-item, but nothing moves a document
   across phases or reorders phases. This is a real, narrow gap, not
   related to the two causes above.
4. **The addendum's naming/rename findings are a *testing-methodology* gap,
   not a code gap** — see the correction section above. Worth fixing the
   UX anyway (inline edit is genuinely better than `window.prompt`), but
   Stage 1 should not re-implement mutations that already work.

---

Stopping here per Stage 0's scope. No other file was edited.
