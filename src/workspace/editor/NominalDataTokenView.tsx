import { NodeViewWrapper } from '@tiptap/react';
import type { NodeViewProps } from '@tiptap/react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { resolveField } from '../data/resolve';
import type { NominalDataTokenNodeAttrs } from './extensions';

/**
 * On-screen live resolution for a `nominalDataToken` node (audit B4, spec
 * §13: "renders the effective value… updates when that value changes").
 * A React NodeView subscribes directly to the workspace store, so it
 * re-renders on its own whenever the field it's bound to (by stable
 * `fieldId`, never by key) changes — no separate decoration/sync plugin
 * needed, unlike `nonPrintingChars.ts`'s approach, because this node's
 * content genuinely depends on live application state rather than a
 * document-wide view preference.
 *
 * `renderHTML` in extensions.ts still renders the static `ns:key` label —
 * that's what editor.getHTML() serializes for print/export, which is a
 * disclosed, separate gap (this component only fixes on-screen editing).
 */
export function NominalDataTokenView({ node }: NodeViewProps) {
  const { fieldId, namespace, key, mode } = node.attrs as NominalDataTokenNodeAttrs;
  const definition = useWorkspaceStore((s) => s.fieldDefinitions[fieldId]);
  const fieldValues = useWorkspaceStore((s) => s.fieldValues);
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);

  const label = namespace ? `${namespace}:${key}` : key;

  if (mode === 'detached') {
    return (
      <NodeViewWrapper as="span" className="flow-token" data-nominal-token>
        {label}
      </NodeViewWrapper>
    );
  }

  if (!definition || !project) {
    return (
      <NodeViewWrapper as="span" className="flow-token flow-token-unresolved" data-nominal-token title="Field not found">
        [NOT FOUND: {label}]
      </NodeViewWrapper>
    );
  }

  const chain = {
    organizationId: project.organizationId,
    projectId: project.id,
    phaseId: project.activePhaseId,
    documentId: project.activeDocumentId,
  };
  const candidates = Object.values(fieldValues).filter((v) => v.fieldId === fieldId);
  const effective = resolveField(definition, candidates, chain);

  if (effective.text.trim() === '') {
    return (
      <NodeViewWrapper as="span" className="flow-token flow-token-unresolved" data-nominal-token title={label}>
        [NOT FOUND: {label}]
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper as="span" className="flow-token" data-nominal-token title={label}>
      {effective.text}
    </NodeViewWrapper>
  );
}
