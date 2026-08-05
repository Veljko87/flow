# TASK — Flow Docs Workspace: audit dead UI, then make it work

## Context

The Workspace shell renders. Nominal Data sections (`ЛИЦА` / `ПЛАНОВИ` /
`ПРОЈЕКАТ`), the phase → document tree, the right panel (TOPIC / TOPICS /
NOMINAL DATA), the Chat/Agent toggle, and the Преглед података entry point are
all visible.

Some buttons work. Many do nothing. Build, routing, and API wiring are fine —
the dead controls have no handler behind them, or a handler that never reaches
a mutation.

This is the failure mode `AGENTS.md` warns about: **static UI treated as
complete functionality.**

Work in two stages. Do not skip to stage 2.

---

# STAGE 0 — Interactive element audit (do this first, fix nothing)

Enumerate **every** interactive element in the Workspace UI: buttons, icon
buttons, drag handles, toolbar items, menu entries, context actions, tabs,
checkboxes, inputs that trigger side effects.

For each, report:

| column | meaning |
|---|---|
| Element | visible label or icon description |
| Location | file path + line |
| Handler | none / empty / stub (logs or TODO) / real |
| Mutation | does the handler call a real state or API mutation? |
| Persists | does the result survive a reload? |
| Verdict | `working` / `stub` / `no-handler` / `not-persisted` |

Output grouped by verdict, `working` last.

Useful starting sweep — do not rely on it alone, read the components:

```bash
rg "onClick=\{\(\) => \{\}\}|onClick=\{\(\)=>\{\}\}|TODO|not implemented|noop" src/ -n
rg "<button" src/ -n | wc -l
```

Then add a short **root-cause section**: which dead elements share one missing
piece. Expect a small number of causes, not one per button — likely candidates
are a missing project-tree mutation layer, a missing editor insertion API, and
missing field CRUD.

**Stop here and wait for approval before implementing anything.**

---

# STAGE 1 — Fix list

Implement only after the audit is approved. The audit may add items to this
list; it may not remove them without explaining why.

## A. MISSING — never built

### A1. Save workflow
No way to persist the project's workflow configuration as a reusable artifact.
Add a `Save workflow` action producing a versioned definition (phases,
document set, sections, field definitions) that round-trips into a new
project. This is the seed of the pack format — do not build the marketplace.

### A2. Add new Nominal Data field
No affordance to create a field. The `+` on each section header opens a create
flow: label, key, value type, section, required flag. Scope defaults from
context (project view → project scope, phase → phase scope, document →
document scope). New field appears immediately in the correct section.

### A3. Page structure in the editor
The editor is one continuous surface. Needs: discrete pages, page format (A4
default, portrait/landscape), margins, page numbering with position and start
number, manual page breaks, automatic overflow. On-screen pages must
correspond to exported pages.

If full pagination fidelity is out of reach here, implement fixed A4 page
containers with overflow and numbering, and record known divergences from
export. **Do not ship a page-shaped border around a continuous scroll.**

### A4. Add to Global Knowledge
No path to add a source. Needs: add file / URL / pasted text, a visible list of
sources, and the GK checkbox in Chat and Agent actually including or excluding
them. Assert on the assembled request in a test — not by eyeballing answers.

*Report in the audit:* does Global Knowledge storage exist at all, or only the
checkbox? Currently the Nominal Data chat appears to be the only way to get
context in.

## B. NOT WORKING — UI present, no behaviour

### B1. Add new document
`+` beside the document list does nothing. Must create a document in the active
phase from a pack-defined type, and select it.

### B2. Add new phase
Must create a phase in pack-defined order (IDR → PGD → PZI) and register it
with the inheritance resolver so values flow forward on creation.

### B3. Drag Nominal Data — reorder
Two behaviours, both required, in all three sections:
- within a section → reorder, persisting `order`
- between sections → move, updating `sectionKey`

### B4. Drag Nominal Data — insert into document
Dropping a field onto the page inserts a **live reference token** at the drop
position, not static text. Offer `Insert as live reference` / `Insert current
value as editable text`, defaulting to live reference.

### B5. Insert image button
Inert. Must open a picker, upload, place at cursor. Image resolves after
reload.

### B6. Insert link button
Inert. Must apply a link to selection or insert one, validate the URL, reject
non-`http(s)` schemes, render clickable, survive reload and export.

### B7. Add new Topic
Non-functional in both TOPIC and TOPICS panels. Must create a Topic scoped to
the active document, appear in the TOPICS hierarchy, be selectable in TOPIC.

### B8. Approve / revoke Nominal Data
All values show `DRAFT` with no way to change state.
- `Approve` → `approval: "approved"`, records approver + timestamp
- `Revoke` → back to `unapproved`, records who and when, **appends** to
  history rather than deleting the prior approval
- badge correct immediately and after reload
- approving does not touch `status` — independent axes

## C. VERIFY — report, fix only if trivial

- **Преглед података** — does the dashboard open, and do its counts link to
  filtered Nominal Data views?
- **Truncated values** — fields render as `Кн…`, `Гр…`, `2…`. Widen the
  column or reveal on hover/focus. A panel where no value is legible is not
  usable.
- **Info icon** beside each value — opens the source popover, or decorative?
- **Search** in the Nominal Data panel — filters or inert?
- **Agent tab** — distinct from Chat, or the same component?

---

# Order of work

Grouped by likely shared cause, not by visible surface:

1. Stage 0 audit
2. **Project-tree mutation layer** → B1, B2, probably A1
3. **Field CRUD + approval transitions** → A2, B3, B8
4. **Editor insertion API** → B4, B5, B6 through one seam
5. **Topics CRUD** → B7
6. **Global Knowledge storage + request assembly** → A4
7. **Pagination and page settings** → A3, isolate it
8. Stage C verification items

Items 2–5 are probably a week combined. Item 7 alone may exceed all of them —
do not let it block the rest.

---

# Acceptance criteria

Every item must survive **create → reload → still there**. In-memory success
is not success.

1. A new phase and document can be created and reopened after reload.
2. A field can be created in each of the three sections.
3. A field can be reordered within a section and moved between sections;
   order persists.
4. Dropping a field on the page inserts a live token that renders the
   effective value and updates when that value changes.
5. An inserted image resolves after reload.
6. An invalid URL is rejected with a visible message; a valid link is
   clickable after reload.
7. A Topic can be created and appears in both panels.
8. A value can be approved and revoked; both events appear in history; the
   badge is correct after reload.
9. Documents show discrete numbered pages; overflow continues on the next
   page.
10. A Global Knowledge source is present in the assembled request when GK is
    checked and absent when unchecked — asserted in a test.
11. Saving a workflow and loading it into a new project reproduces the same
    phases, documents, sections, and field definitions.

---

# Working rules

- run tests, typecheck, lint, and build after every sub-task
- one commit per numbered item in the order above
- **no item is complete without a test that fails if the handler is removed**
  — this is the exact regression that produced this task
- no new visual design, no new panels, no new field types
- if an item needs a schema change, stop and report before migrating
- do not deploy anything as a diagnostic step; every item here reproduces
  locally
