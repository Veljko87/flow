import { useMemo, useState } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { Loader2, MessageCircleQuestion, Sigma, Sparkles } from 'lucide-react';
import { copilotPost } from '../../engine/copilotClient';
import { toast } from '../../store/useToastStore';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { MultiPortHandles, PortList } from '../shared/MultiPortHandles';
import { useDocumentInputs, useFlowStore, useNodeError, useNodeOutput } from '../../store/useFlowStore';
import { buildPortRows, MULTI_PORT_ACCEPTS } from '../../engine/ports';
import { displayValue } from '../../engine/types';
import { sanitizeVarName } from '../../engine/formula';
import { getFunctionScope } from '../../function-packs';

const PACK_FUNCTIONS = Object.keys(getFunctionScope());
import type { FormulaNodeData } from '../types';

export function FormulaNode({ id, data, selected }: NodeProps<Node<FormulaNodeData, 'formula'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const output = useNodeOutput(id);
  const error = useNodeError(id);
  const inputs = useDocumentInputs(id);
  const portRows = useMemo(() => buildPortRows(data.ports, inputs), [data.ports, inputs]);
  const [nlPrompt, setNlPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const callFormulaAi = async (mode: 'generate' | 'explain') => {
    if (aiBusy) return;
    setAiBusy(true);
    try {
      const result = await copilotPost<{ expression: string; explanation: string }>(
        '/api/formula',
        {
          mode,
          description: nlPrompt,
          expression: data.expression,
          variables: inputs.map((i) => sanitizeVarName(i.name)),
          functions: PACK_FUNCTIONS,
        },
      );
      if (mode === 'generate' && result.expression.trim() !== '') {
        updateNodeData(id, { expression: result.expression });
      }
      toast.info(result.explanation);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Formula AI failed.');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <NodeShell
      id={id}
      title="Formula"
      icon={Sigma}
      selected={selected}
      error={error}
      minWidth={220}
      minHeight={200}
      handles={
        <>
          <MultiPortHandles nodeId={id} rows={portRows} accepts={MULTI_PORT_ACCEPTS.formula} />
          <TypedHandle kind="source" id="out" types={[output?.type ?? 'number']} />
        </>
      }
    >
      <input
        className="field field-mono nodrag"
        value={data.varName}
        placeholder="variable_name"
        spellCheck={false}
        onChange={(e) => updateNodeData(id, { varName: e.target.value })}
      />
      <textarea
        className="field field-mono nodrag resize-none"
        rows={2}
        value={data.expression}
        placeholder="price * quantity"
        spellCheck={false}
        onChange={(e) => updateNodeData(id, { expression: e.target.value })}
      />
      {(inputs.length > 0 || PACK_FUNCTIONS.length > 0) && (
        <div className="flex flex-wrap gap-1">
          {inputs.map((input) => (
            <span key={input.edgeId} className="var-chip" title={displayValue(input.value)}>
              {sanitizeVarName(input.name)}
            </span>
          ))}
          {PACK_FUNCTIONS.map((fn) => (
            <button
              key={fn}
              className="var-chip nodrag opacity-75"
              title={`function pack — insert ${fn}(…)`}
              onClick={() => updateNodeData(id, { expression: `${data.expression}${fn}()` })}
            >
              {fn}()
            </button>
          ))}
        </div>
      )}
      <PortList nodeId={id} rows={portRows} />
      {!error && (
        <div className="truncate font-mono text-[11px] text-ok">
          = {displayValue(output)}
        </div>
      )}
      <div className="flex items-center gap-1">
        <input
          className="field nodrag flex-1 min-w-0 !text-[10px]"
          value={nlPrompt}
          placeholder="describe a formula in plain language…"
          spellCheck={false}
          onChange={(e) => setNlPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void callFormulaAi('generate');
          }}
        />
        <button
          className="nodrag text-ink-3 transition-colors hover:text-accent disabled:opacity-40"
          title="Generate expression from description"
          disabled={aiBusy || nlPrompt.trim() === ''}
          onClick={() => void callFormulaAi('generate')}
        >
          {aiBusy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
        </button>
        <button
          className="nodrag text-ink-3 transition-colors hover:text-accent disabled:opacity-40"
          title="Explain the current expression in plain language"
          disabled={aiBusy || data.expression.trim() === ''}
          onClick={() => void callFormulaAi('explain')}
        >
          <MessageCircleQuestion size={12} />
        </button>
      </div>
    </NodeShell>
  );
}
