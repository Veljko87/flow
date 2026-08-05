import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, FolderInput, GripVertical, Plus, Search, Trash2, X } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { FALLBACK_SECTION_KEY, fieldLabel, getSections, sectionLabel } from '../data/sections';
import { NOMINAL_DATA_DRAG_MIME, serializeNominalDataDragPayload } from '../data/nominalDataDrag';
import { indexValuesByField, resolveField, scopeIdFor } from '../data/resolve';
import type { ScopeChain } from '../data/resolve';
import { matchesDataViewFilter } from '../data/dashboard';
import type { DataViewFilter } from '../data/dashboard';
import { FIELD_VALUE_TYPES } from '../data/types';
import type { FieldDefinition, FieldValue, FieldValueType } from '../data/types';
import { ImageFieldCell, LinkFieldCell } from './FieldValueCell';
import { RuleButton } from './RuleChat';
import { SourceButton, StatusBadge } from './SourcePopover';

/**
 * The real Nominal Data sheet (Nominal Data brief §1/§2), replacing the
 * read-only preview from commit 2. Fields group by pack-supplied section;
 * each row carries a status badge and a source popover with confirm/correct/
 * approve/revoke actions per §2.1.
 *
 * `image` and `link` fields (brief §4) get their own cells — upload/drag-drop
 * with a thumbnail, and a clickable link with an explicit title fetch —
 * defined in `FieldValueCell.tsx`. Dedicated Individual/Plan entity rosters
 * (brief §1.1/§1.2) are still out of scope: those are structured entities,
 * not key/value fields, and building their roster UI is separate work.
 */
export function NominalDataSheet({
  filter = null,
  onClearFilter,
}: {
  /** Set when arriving from a Data Overview count/row (AC 5). */
  filter?: DataViewFilter | null;
  onClearFilter?: () => void;
} = {}) {
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);
  const definitionsMap = useWorkspaceStore((s) => s.fieldDefinitions);
  const fieldValues = useWorkspaceStore((s) => s.fieldValues);
  const [query, setQuery] = useState('');

  const definitions = useMemo(
    () =>
      Object.values(definitionsMap).sort((a, b) =>
        a.sectionKey === b.sectionKey ? a.order - b.order : a.sectionKey.localeCompare(b.sectionKey),
      ),
    [definitionsMap],
  );
  const byField = useMemo(() => indexValuesByField(fieldValues), [fieldValues]);

  if (!project) return null;

  const chain: ScopeChain = {
    organizationId: project.organizationId,
    projectId: project.id,
    phaseId: project.activePhaseId,
    documentId: project.activeDocumentId,
  };

  const sections = getSections();
  const knownSectionKeys = new Set(sections.map((s) => s.key));
  // A field whose section no longer resolves (removed pack) still needs a
  // home rather than vanishing — sections.ts calls this out explicitly.
  const sectionKeys = knownSectionKeys.has(FALLBACK_SECTION_KEY)
    ? sections.map((s) => s.key)
    : [...sections.map((s) => s.key), FALLBACK_SECTION_KEY];

  const q = query.trim().toLowerCase();
  const matches = (d: FieldDefinition) => {
    if (q !== '' && !(d.key.toLowerCase().includes(q) || fieldLabel(d).toLowerCase().includes(q))) return false;
    if (filter !== null) {
      const effective = resolveField(d, byField.get(d.id) ?? [], chain);
      if (!matchesDataViewFilter(filter, d, effective)) return false;
    }
    return true;
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-(--border-subtle) px-2.5 py-2">
        <span className="text-[12px] font-medium text-ink">Nominal Data</span>
        <span className="font-mono text-[9px] text-ink-3">{definitions.length}</span>
        <div className="relative ml-auto w-28">
          <Search size={10} className="pointer-events-none absolute top-1/2 left-1.5 -translate-y-1/2 text-ink-4" />
          <input
            className="field !py-1 !pl-5 !text-[10px]"
            placeholder="Search…"
            aria-label="Search nominal data"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {filter !== null && (
        <div className="flex shrink-0 items-center gap-1.5 bg-(--accent-soft) px-2.5 py-1 text-[10px] text-ink-2">
          <span className="min-w-0 flex-1 truncate">Filtered: {filter.label}</span>
          <button className="icon-btn !p-0.5 shrink-0" title="Clear filter" onClick={onClearFilter}>
            <X size={10} />
          </button>
        </div>
      )}

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-1.5">
        {sectionKeys.map((sectionKey) => {
          const rows = definitions.filter(
            (d) =>
              (d.sectionKey === sectionKey ||
                (sectionKey === FALLBACK_SECTION_KEY && !knownSectionKeys.has(d.sectionKey))) &&
              matches(d),
          );
          // A section with no matches during search (or under an active
          // dashboard filter) collapses out of the way rather than showing an
          // empty group for every unrelated section.
          if (rows.length === 0 && (q !== '' || filter !== null)) return null;
          return <SectionGroup key={sectionKey} sectionKey={sectionKey} definitions={rows} chain={chain} />;
        })}
      </div>
    </div>
  );
}

function SectionGroup({
  sectionKey,
  definitions,
  chain,
}: {
  sectionKey: string;
  definitions: FieldDefinition[];
  chain: ScopeChain;
}) {
  const addFieldDefinition = useWorkspaceStore((s) => s.addFieldDefinition);

  return (
    <div className="mb-2">
      <div className="flex items-center justify-between px-1 py-1">
        <span className="label">{sectionLabel(sectionKey)}</span>
        <button
          className="icon-btn !p-0.5"
          title="Add field"
          onClick={() => {
            const key = window.prompt('New field key:');
            if (key === null || key.trim() === '') return;
            const typeRaw = window.prompt(
              `Value type — one of ${FIELD_VALUE_TYPES.join(', ')}:`,
              'text',
            );
            if (typeRaw === null) return;
            const valueType = FIELD_VALUE_TYPES.find((t) => t === typeRaw.trim());
            if (valueType === undefined) {
              window.alert(`"${typeRaw}" isn't a value type. Use one of: ${FIELD_VALUE_TYPES.join(', ')}.`);
              return;
            }
            // Deadlines (§3.3) only make sense on a date field — asking for a
            // kind at all is the opt-in; leaving it blank means "not a deadline".
            let deadlineKind: string | undefined;
            if (valueType === 'date') {
              const kindRaw = window.prompt(
                'Deadline kind (e.g. permit, licence) — leave blank if this date isn\'t a deadline:',
              );
              if (kindRaw !== null && kindRaw.trim() !== '') deadlineKind = kindRaw.trim();
            }
            const id = addFieldDefinition({
              key,
              sectionKey,
              valueType,
              isDeadline: deadlineKind !== undefined,
              deadlineKind,
            });
            if (id === '') window.alert(`A field named "${key.trim()}" already exists at this scope.`);
          }}
        >
          <Plus size={11} />
        </button>
      </div>
      {definitions.length === 0 ? (
        <p className="px-1 py-1 text-[10px] text-ink-4">No fields yet.</p>
      ) : (
        <div className="flex flex-col gap-0.5">
          {definitions.map((definition, index) => (
            <FieldRow
              key={definition.id}
              definition={definition}
              chain={chain}
              index={index}
              count={definitions.length}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Prompt-based value entry, type-aware. Returns null on cancel or an invalid number. */
function promptForValue(valueType: FieldValueType, currentText: string): FieldValue | null {
  if (valueType === 'number') {
    const raw = window.prompt('Value:', currentText);
    if (raw === null) return null;
    const n = Number(raw);
    if (Number.isNaN(n)) {
      window.alert('Not a number.');
      return null;
    }
    return { type: 'number', number: n };
  }
  if (valueType === 'date') {
    const raw = window.prompt('Value (YYYY-MM-DD):', currentText);
    return raw === null ? null : { type: 'date', date: raw.trim() };
  }
  // `reference` (points at an Individual/Plan) has no roster UI to pick from
  // yet — the roster itself is future work, not this commit's field types —
  // so it falls through to a plain text prompt rather than being dead.
  // `image`/`link` never reach this function; FieldRow renders their own cells.
  const raw = window.prompt('Value:', currentText);
  return raw === null ? null : { type: 'text', text: raw };
}

function FieldRow({
  definition,
  chain,
  index,
  count,
}: {
  definition: FieldDefinition;
  chain: ScopeChain;
  index: number;
  count: number;
}) {
  const fieldValues = useWorkspaceStore((s) => s.fieldValues);
  const setFieldValue = useWorkspaceStore((s) => s.setFieldValue);
  const setImageFieldValue = useWorkspaceStore((s) => s.setImageFieldValue);
  const renameFieldDefinitionKey = useWorkspaceStore((s) => s.renameFieldDefinitionKey);
  const deleteFieldDefinition = useWorkspaceStore((s) => s.deleteFieldDefinition);
  const reorderFieldDefinition = useWorkspaceStore((s) => s.reorderFieldDefinition);
  const moveFieldDefinitionToSection = useWorkspaceStore((s) => s.moveFieldDefinitionToSection);

  const candidates = useMemo(
    () => Object.values(fieldValues).filter((v) => v.fieldId === definition.id),
    [fieldValues, definition.id],
  );
  const effective = resolveField(definition, candidates, chain);
  const scopeId = scopeIdFor(chain, definition.scopeType);

  const commit = (next: FieldValue) => {
    // A field authored at a scope this project's chain doesn't reach (e.g. an
    // organization-scoped field with no active organization) has nowhere to
    // write the edit; leave it as a read-only inheritance/status display.
    if (scopeId === undefined) return;
    setFieldValue(definition.id, { scopeType: definition.scopeType, scopeId }, next);
  };

  const editable = scopeId !== undefined;

  const dragHandleTitle = `Drag to insert a live reference (hold Alt to insert "${effective.text || '—'}" as text instead)`;

  return (
    <div className="row group !cursor-default">
      <div
        className="row-action flex shrink-0 cursor-grab items-center"
        title={dragHandleTitle}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData(
            NOMINAL_DATA_DRAG_MIME,
            serializeNominalDataDragPayload({
              fieldId: definition.id,
              namespace: definition.namespace ?? '',
              key: definition.key,
              currentValueText: effective.text,
            }),
          );
        }}
      >
        <GripVertical size={10} />
      </div>

      <div className="row-action flex shrink-0 flex-col">
        <button
          className="icon-btn !p-0"
          title="Move up"
          disabled={index === 0}
          onClick={() => reorderFieldDefinition(definition.id, index - 1)}
        >
          <ChevronUp size={9} />
        </button>
        <button
          className="icon-btn !p-0"
          title="Move down"
          disabled={index === count - 1}
          onClick={() => reorderFieldDefinition(definition.id, index + 1)}
        >
          <ChevronDown size={9} />
        </button>
      </div>

      <button
        className="min-w-0 shrink-0 truncate text-left"
        style={{ flexBasis: '34%' }}
        title={`${definition.namespace ? `${definition.namespace}:` : ''}${definition.key} — click to rename`}
        onClick={() => {
          const key = window.prompt('Rename field key:', definition.key);
          if (key !== null) renameFieldDefinitionKey(definition.id, key);
        }}
      >
        {fieldLabel(definition)}
        {definition.required && <span className="ml-0.5 text-(--danger)">*</span>}
      </button>

      {definition.valueType === 'image' ? (
        <ImageFieldCell
          effective={effective}
          editable={editable}
          onUpload={(result) => {
            if (scopeId === undefined) return;
            setImageFieldValue(definition.id, { scopeType: definition.scopeType, scopeId }, result);
          }}
        />
      ) : definition.valueType === 'link' ? (
        <LinkFieldCell effective={effective} editable={editable} onChange={(link) => commit({ type: 'link', link })} />
      ) : (
        <button
          className="field !min-w-0 flex-1 truncate !py-1 text-left disabled:cursor-default disabled:opacity-70"
          title={editable ? effective.text || '—' : 'Read-only here — the owning scope is not active'}
          disabled={!editable}
          onClick={() => {
            const next = promptForValue(definition.valueType, effective.text);
            if (next !== null) commit(next);
          }}
        >
          {effective.text === '' ? <span className="text-ink-4">—</span> : effective.text}
        </button>
      )}

      <StatusBadge status={effective.status} />

      <SourceButton
        definition={definition}
        value={effective.value}
        effective={effective}
        candidates={candidates}
        chain={chain}
        onCorrect={commit}
      />

      <RuleButton fieldId={definition.id} fieldKey={fieldLabel(definition)} currentValueText={effective.text} />

      <button
        className="row-action icon-btn !p-0.5"
        title="Move to a different section"
        onClick={() => {
          const sections = getSections();
          const knownKeys = new Set(sections.map((s) => s.key));
          const options = sections.map((s) => `${s.key} = ${sectionLabel(s.key)}`).join('\n');
          const choice = window.prompt(
            `Move "${fieldLabel(definition)}" to which section? Type the section key.\n\n${options}`,
            definition.sectionKey,
          );
          if (choice === null) return;
          const target = choice.trim();
          if (target === '' || target === definition.sectionKey) return;
          if (!knownKeys.has(target) && target !== FALLBACK_SECTION_KEY) {
            window.alert(`"${target}" isn't a known section key.`);
            return;
          }
          moveFieldDefinitionToSection(definition.id, target);
        }}
      >
        <FolderInput size={10} />
      </button>

      <button
        className="row-action icon-btn !p-0.5 hover:!text-(--danger)"
        title="Delete field"
        onClick={() => {
          if (window.confirm(`Delete field "${fieldLabel(definition)}"?`)) deleteFieldDefinition(definition.id);
        }}
      >
        <Trash2 size={10} />
      </button>
    </div>
  );
}
