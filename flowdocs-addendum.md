# ADDENDUM — additional defects found during manual testing

Append to `flowdocs-audit-and-fix.md`. Same rules apply: audit first, no item
complete without a test that fails if the handler is removed.

---

## B9. Typing inside a link destroys it

**Repro:** insert a link (e.g. `Кнеза Милоша`), place the cursor inside the
link text, press space.

**Actual:** the link content is deleted.

**Expected:** typing inside link text edits the text and keeps the link mark
intact, including spaces. Multi-word link text must be possible.

Also specify and test the boundary behaviour, since this is where editors
usually get it wrong:

- typing at the **start** of link text → inserts inside the link
- typing at the **end** of link text → inserts *outside* the link (does not
  extend it)
- selecting the whole link text and typing → replaces the text, keeps the mark
- backspacing the last character → removes the mark cleanly, leaves no empty
  link node

**Acceptance:**
1. A link with a space in its text survives typing, reload, and export.
2. No empty link nodes remain in the document model after deleting link text.
3. Test covers all four boundary cases above.

---

## B10. Composer placeholder contains a misleading hint

**Current:** the Topic Chat composer placeholder reads
`Ask Topic Chat... (Ctrl/Cmd+Enter to send) — drag a Nominal Data field in`.

Remove the `— drag a Nominal Data field in` suffix. Placeholder becomes
`Ask Topic Chat... (Ctrl/Cmd+Enter to send)`.

Reason: drag-to-composer does not yet resolve placeholders at send time
(dropping a field currently sends `{{key}}` literally to the model), so the
hint advertises behaviour that does not work. Restore the hint only when
send-time resolution is wired and tested.

Check the other composers for the same suffix — Nominal Data Chat, Rule Chat,
and the Agent instruction field — and remove it wherever the underlying
behaviour is not verified.

---

## B11. Attach document / file in chat is not working

The `+` (attach) control in the chat composer does nothing.

**Required:**
- opens a file picker
- accepts the document types the project already supports (at minimum PDF,
  DOCX, images)
- the attached file is visible in the composer before send, with a remove
  action
- the file is actually included in the request sent to the model — assert on
  the assembled request payload in a test, not on the model's answer
- attaching does not silently drop the file when the message is sent

**Relationship to A4 (Global Knowledge):** these are different scopes and must
not be conflated. A chat attachment is *single-turn context*. Global Knowledge
is a *persistent project source*. Offer `Add to Global Knowledge` as an
explicit action on an attachment, but never promote one automatically.

**Acceptance:**
1. A file attached in chat appears in the composer and can be removed before
   sending.
2. The attachment is present in the assembled request — asserted in a test.
3. An attachment is not written to Global Knowledge unless explicitly
   promoted.

---

## B12. Topics cannot be named or renamed

Topics currently have no naming affordance at any point in their lifecycle.

**Required:**
- **Name on creation** — creating a Topic prompts for a name, or creates it
  with an inline-editable name field already focused. Do not create silent
  `Topic 1` / `Untitled` records the user then has to hunt down.
- **Rename afterwards** — double-click the name in the TOPICS panel, or a
  rename action in its context menu. Inline edit, `Enter` commits, `Esc`
  cancels.
- Name persists and is reflected everywhere the Topic appears: TOPICS
  hierarchy, TOPIC panel header, any document reference to it, Review issues
  that cite it.

**Constraints:**
- name is required and non-empty; reject blank with a visible message
- allow Cyrillic, Latin, spaces, and punctuation — do not sanitize the display
  name into a slug
- if an internal key is derived from the name, derive it **once at creation**
  and never change it on rename, so existing references do not break

**Acceptance:**
1. A Topic can be given a name at creation and reopened with that name after
   reload.
2. Renaming updates every surface that displays the Topic, without breaking
   document references to it.
3. A blank name is rejected.

---

## B13. Nominal Data fields cannot be moved between sections

A field created in the wrong section is currently stuck there. This extends
**B3** — B3 covers drag; this item requires an explicit, non-drag path as
well, because drag is not discoverable and is unusable on a trackpad in a
dense list.

**Required:**
- context menu / overflow action on each field row: `Move to section →`
  with `ЛИЦА`, `ПЛАНОВИ`, `ПРОЈЕКАТ` (pack-defined labels, not hard-coded)
- moving updates `sectionKey` and appends the field to the end of the target
  section's order
- drag between sections (B3) and this menu action must go through the **same
  mutation** — do not implement the move twice

**Must not change on move:**
- the field's `id`, `key`, or value type
- its scoped values, status, approval, or source history
- any document token referencing it

A section move is presentational grouping only. If moving a field breaks a
live token in a document, the mutation is wrong.

**Acceptance:**
1. A field can be moved between all three sections via the menu, and the
   change persists after reload.
2. A document containing a live token for that field still resolves after the
   move.
3. Status, approval, and source history are unchanged by the move.

---

## B14. Documents and phases cannot be named, renamed, or moved

Extends **B1** (add document) and **B2** (add phase). Creation partially works
— new documents appear — but everything around identity and placement is
missing.

**Observed:** new documents are created as `project`, `project 2`, `project 3`
with no naming step and no way to rename. This is the same defect class as
B12 (Topics), and should reuse the same inline-rename component.

### B14.1 Name a document on creation

Creating a document must ask for a name, or create it with an inline-editable
name already focused. No silent `project 2`.

Where the pack defines document types (e.g. `0 Главна свеска`,
`1 Пројекат архитектуре`), creation should offer the type first and default
the name from it — the user can then override. A pack-typed document keeps its
`documentTypeId` regardless of what it is renamed to.

### B14.2 Rename a document

Double-click the label in the document strip, or a rename action in its
context menu. Inline edit, `Enter` commits, `Esc` cancels. Name persists and
updates every surface: the strip, the breadcrumb (`ПГД / ГЛАВНА СВЕСКА`),
export filenames, and any Review issue that cites the document.

Renaming must not change the document's `id` or `documentTypeId`. Pack
validators key off the type, not the label — renaming `0 Главна свеска` to
`Main volume` must not disable its validators.

### B14.3 Move a document to another phase

No path currently exists. Required:

- context menu action `Move to phase →`, listing the project's phases
- drag between phases in the tree, going through the **same mutation**
- on move, the document's Nominal Data resolution re-runs against the target
  phase — a document moved from IDR to PGD must now resolve PGD overrides

**Warn before moving** if the document has document-scope overrides or live
tokens whose effective value will change, and show what will change before
confirming. Silently re-resolving a document into different values is exactly
the class of error this product exists to prevent.

### B14.4 Create and name a phase

Phase creation does not work at all. Required:

- create a phase, named at creation
- pack-defined phases (`ИДР`, `ПГД`, `ПЗИ`) offered as presets, with a custom
  option
- new phase registers with the inheritance resolver in the correct position,
  so values flow forward from earlier phases immediately
- phase order is explicit and editable — inheritance depends on it, so
  creation order must not silently determine it
- rename a phase without changing its `id` or its position in the chain

**Acceptance:**
1. A document can be named at creation and renamed afterwards; the name
   persists after reload and appears in the breadcrumb.
2. Renaming a pack-typed document does not disable its validators.
3. A document moved to another phase resolves that phase's values, and the
   user is warned first if any effective value will change.
4. A phase can be created, named, and renamed; values from earlier phases
   inherit into it immediately on creation.
5. Phase order can be changed and the resolver respects the new order.

---

## Revised order of work

Insert into the existing list:

| position | item |
|---|---|
| 2 (existing) | Project-tree mutation layer → B1, B2, A1 — **now also B14**, same layer |
| 3 (existing) | Field CRUD + approval transitions → A2, B3, B8 — **now also B13**, same mutation |
| 4 (existing) | Editor insertion API → B4, B5, B6 — **now also B9**, same schema |
| 5 (existing) | Topics CRUD → B7 — **now also B12**, same layer |
| 6 (existing) | Global Knowledge + request assembly → A4 — **now also B11**, same payload path |
| anytime | B10 — one-line change, no dependencies, do it immediately |

Nothing here adds a new work item to the plan. Each new defect lands inside a
layer that already had to be built, which is a good sign the original grouping
was right.
