# TASK — Nominal Data: sections, source tracking, status/approval, data dashboard, image & link fields

## Context

Flow Docs Workspace. This task covers the DATA layer only. Do not touch the
document editor, Topics, or Agent execution beyond the read-only surfaces
listed below.

## Read before writing any code

- `AGENTS.md`
- current Nominal Data model, resolver, and persistence schema
- current migration system
- current field-type registry and any existing value renderers
- current phase / document / scope model
- existing upload or asset handling, if any

Then produce a short **architecture-impact report** (max ~1 page) covering:

- where field definitions and scoped values are currently stored
- how origin/provenance is represented today, if at all
- what already exists for file upload and asset storage
- which of the changes below require a migration
- what can be extended vs what must be replaced

Wait for approval of the report before implementing. Do not implement the
whole task in one commit.

---

## 1. Nominal Data sections

Introduce a **section** grouping for Nominal Data. Sections are pack-defined,
not hard-coded — the platform ships a section registry, the Serbian AEC pack
supplies these three:

| section key   | pack label (sr-AEC) | contains |
|---------------|---------------------|----------|
| `individuals` | Лица                | people involved in the documentation |
| `plans`       | Планови             | spatial/urbanistic plans and their parameters |
| `project`     | Пројекат            | project, site, object and phase data |

Requirements:

- `FieldDefinition` gains `sectionKey: string` and `order: number`
- section labels come from the workflow pack, never from core code
- a field belongs to exactly one section
- sections are the primary grouping in the DATA view and in the dashboard

### 1.1 `individuals`

Entity-shaped, not free text. Each individual is a referenceable record:

```ts
type Individual = {
  id: string;
  fullName: string;
  professionalTitle: string;        // e.g. дипл.инж.арх.
  licenceNumber: string;
  licenceType: string;
  licenceValidUntil?: ISODate;      // surfaces as a deadline (§3)
  organizationId?: string;
  stampImageAssetId?: string;       // image field type, §4
  signatureImageAssetId?: string;   // image field type, §4
  contact?: { email?: string; phone?: string };
};
```

- individuals live at **organization scope**, not project scope
- a project references individuals by role (`chiefDesigner`,
  `responsibleDesigner:<partCode>`, `authorizedPerson:<elaborateKind>`,
  `investorRepresentative`)
- a role assignment is itself a scoped Nominal Data value and carries the
  same status/approval/source as any other value

### 1.2 `plans`

```ts
type Plan = {
  id: string;
  name: string;
  officialGazetteCitation: string;
  sourceLink?: LinkValue;           // link field type, §4
  documentAssetId?: string;
  parameters: Record<string, ParameterValue>;  // pack-defined keys
};
```

- `parameters` are pack-defined (e.g. max coverage index, max FAR, min green
  ratio, max cornice height, max ridge height) — do not hard-code the keys
- plans live at organization scope and are referenced by projects, because
  multiple projects share one plan
- every parameter carries its own source, since parameters are typically
  AI-extracted from the plan document

### 1.3 `project`

Project, site, object, and phase-level values. Existing fields move into this
section. No behavioural change beyond gaining `sectionKey`.

---

## 2. Status, approval, and source on every value

Replace or extend the current provenance representation. These are **three
independent axes** — do not collapse them into one enum.

```ts
type ValueStatus =
  | "empty"          // required by the pack, no value present
  | "draft"          // value present, not yet reviewed
  | "needs_review"   // AI-extracted, or an upstream dependency changed
  | "verified"       // checked against a source by a human
  | "conflicted"     // fails a validation or contradicts another value
  | "stale";         // its source document changed after capture

type Approval = {
  state: "unapproved" | "approved";
  approvedByUserId?: string;
  approvedAt?: ISODateTime;
  note?: string;
};

type ValueSource =
  | { kind: "manual";
      enteredByUserId: string;
      enteredAt: ISODateTime }
  | { kind: "ai_extraction";
      documentAssetId: string;
      documentName: string;
      pageNumber?: number;
      locator?: string;             // anchor/bbox/selector if available
      rawSnippet: string;           // verbatim text the value came from
      model: string;
      confidence?: number;
      extractedAt: ISODateTime }
  | { kind: "inherited";
      fromScopeType: ScopeType;
      fromScopeId: string }
  | { kind: "computed";
      ruleId: string;
      formula: string;
      inputFieldIds: string[] }
  | { kind: "imported";
      packId: string;
      packVersion: string }
  | { kind: "dynamic";
      expression: string;
      resolvedAt?: ISODateTime };
```

Rules:

- **every** `ScopedFieldValue` carries `status`, `approval`, and `source` —
  no value may exist without a source
- source is **append-only history**: keep `sourceHistory: ValueSource[]` so a
  value that was AI-extracted and then manually corrected shows both
- `ai_extraction` values start at `status: "needs_review"` and
  `approval: "unapproved"`; they can never be auto-promoted
- `manual` values start at `status: "draft"`
- changing an input to a `computed` value sets the computed value's status
  back to `needs_review`
- if a source document asset is re-uploaded or replaced, every value sourced
  from it flips to `stale`

### 2.1 UI in DATA mode

Each row shows: label, effective value, section, scope badge (existing),
status badge, and a **source affordance**.

Clicking the source affordance opens a popover:

- `manual` → "Entered by {name}, {date}" + full edit history
- `ai_extraction` → document name, page, the verbatim snippet, a
  **View in document** action that opens the source at the locator, and
  **Confirm value** / **Correct value** actions
- `computed` → the formula, the resolved inputs and their current values
- `inherited` → inheritance path (already specified in the product doc)

Confirming an AI-extracted value sets `status: "verified"` and appends a
`manual` verification entry to `sourceHistory` — it does not erase the
extraction record.

Keep badges restrained per the Editorial Utility Workspace direction: small,
monochrome, uppercase, no colour except for `conflicted` and `stale`.

---

## 3. Data dashboard

Add a button in the Workspace top bar labelled **Data Overview** (pack label
for sr-AEC: `Преглед података`). It opens a full-width view, not a modal.

The dashboard is **read-only and navigational** — every number is a link to
the underlying rows. It must not become a place to edit values.

### 3.1 Completeness

Per section (`individuals`, `plans`, `project`) and per phase:

- required fields total / filled / missing
- unapproved count
- AI-extracted and unverified count
- conflicted count
- stale count

Render as a compact matrix (sections × phases), each cell linking to a
filtered DATA view. Include an overall completeness figure per phase.

### 3.2 Missing data

A grouped list of required-but-empty fields, ordered by phase then section.
Each row: field label, section, phase, which documents depend on it, and a
**Go to field** action.

### 3.3 Deadlines

Introduce a `deadline` concept. A deadline is either:

- a Nominal Data field whose `valueType` is `date` and whose definition sets
  `isDeadline: true` with a `deadlineKind` (pack-defined), or
- a derived expiry on an entity (e.g. `Individual.licenceValidUntil`,
  locational-conditions validity)

Dashboard shows: overdue, due within 30 days, upcoming — each with the entity
or field it belongs to, the date, and days remaining. Overdue and due-soon
are the only red elements on the page.

### 3.4 Source breakdown

Counts by source kind (manual / AI extraction / computed / inherited /
imported / dynamic), with the AI-extracted-and-unverified figure called out
separately. This is the number a firm cares about before signing anything.

### 3.5 Export readiness

A single summary line: what currently blocks export, linking into REVIEW.
Do not duplicate REVIEW's issue list here — link to it.

---

## 4. New field types: `image` and `link`

Register both in the field-type registry. Both must work as scoped values
with full status/approval/source, and both must be insertable into documents
as live references (§22 of the product doc) — but **do not** implement the
document-side insertion in this task if the live-token system isn't ready;
implement the field type, storage, and DATA rendering, and leave a typed
seam.

### 4.1 `image`

```ts
type ImageValue = {
  assetId: string;
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  altText?: string;
  caption?: string;
};
```

- upload via drag-and-drop and file picker
- accept `png`, `jpeg`, `webp`, `svg`
- store originals; generate a thumbnail for DATA rendering
- enforce a configurable max file size; surface a clear error, never a silent
  failure
- primary near-term uses: стамп and signature images on `Individual`, site
  photos, and diagram inserts

### 4.2 `link`

```ts
type LinkValue = {
  url: string;
  label?: string;
  fetchedTitle?: string;
  lastCheckedAt?: ISODateTime;
  status?: "ok" | "unreachable" | "unchecked";
};
```

- validate the URL on entry; reject non-`http(s)` schemes
- optional title fetch — must be explicitly triggered, never automatic on
  paste, and must degrade silently on failure
- render as the label (falling back to `fetchedTitle`, then the hostname),
  opening in a new tab
- primary near-term uses: official gazette citations on `Plan`, ROP
  references, вендор documentation

---

## 5. Migration

Write a forward migration that:

- adds `sectionKey` and `order` to field definitions, defaulting existing
  fields to the `project` section
- adds `status`, `approval`, `sourceHistory` to scoped values
- backfills existing values with `source: { kind: "manual", enteredAt: <row
  createdAt>, enteredByUserId: <owner or system> }` and `status: "draft"`
- creates the `individuals`, `plans`, and asset tables
- is reversible, or documents explicitly why it is not

Do not silently mark backfilled values as approved or verified.

---

## 6. Out of scope

- Studio authoring UI for sections and field definitions
- Agent-driven extraction runs (this task consumes extraction results; it does
  not build the extractor)
- REVIEW mode's full issue aggregation
- marketplace and pack distribution
- document-side live token rendering, beyond leaving the seam

---

## 7. Acceptance criteria

1. Every scoped value in the database has a non-null source after migration.
2. An AI-extracted value renders its source document, page, and verbatim
   snippet, and cannot reach `approved` without an explicit human action.
3. Correcting an AI-extracted value preserves the extraction record in
   `sourceHistory`.
4. Replacing a source document flips every value sourced from it to `stale`,
   and the dashboard count reflects it.
5. The Data Overview button opens a view whose every count links to a
   correctly filtered DATA view.
6. An expired `licenceValidUntil` appears under overdue deadlines.
7. Image upload round-trips: upload, reload the project, thumbnail and full
   asset both resolve.
8. An invalid URL is rejected at entry with a visible message.
9. Section labels come from the pack — changing the pack's label file changes
   the UI with no code change.

## 8. Working rules

- run tests, typecheck, lint, and build after every sub-task
- do not mark static UI as complete functionality
- no `any` in the new types
- commit per sub-task, in this order:
  1. impact report
  2. schema + migration
  3. source/status/approval model and resolver integration
  4. DATA-mode source popover and badges
  5. `image` and `link` field types
  6. Data Overview dashboard
  7. deadlines
