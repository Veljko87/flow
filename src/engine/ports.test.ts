import { describe, expect, it } from 'vitest';
import { buildPortRows, isMultiPortType, MULTI_PORT_ACCEPTS, MULTI_PORT_TYPES, normalizePorts } from './ports';
import type { FluxNode } from '../nodes/types';

const pos = { x: 0, y: 0 };

function formulaNode(id: string, ports: string[] = []): FluxNode {
  return { id, type: 'formula', position: pos, data: { varName: 'x', expression: '1', ports } };
}

function docNode(id: string, ports: string[] = []): FluxNode {
  return {
    id,
    type: 'document',
    position: pos,
    data: {
      name: 'Document',
      template: '',
      order: [],
      ports,
      filename: '',
      orientation: 'portrait',
      margins: { top: 20, right: 20, bottom: 20, left: 20 },
      fontFamily: 'Inter',
      fontSize: 11,
      pageNumbering: false,
    },
  };
}

describe('isMultiPortType', () => {
  it('covers exactly the five variable-input node types', () => {
    expect([...MULTI_PORT_TYPES].sort()).toEqual(
      ['combiner', 'contextCombiner', 'document', 'formula', 'template'].sort(),
    );
    expect(isMultiPortType('formula')).toBe(true);
    expect(isMultiPortType('document')).toBe(true);
    expect(isMultiPortType('input')).toBe(false);
    expect(isMultiPortType('chart')).toBe(false);
    expect(isMultiPortType(undefined)).toBe(false);
  });

  it('declares an accepted-type set for every multi-port type', () => {
    for (const type of MULTI_PORT_TYPES) {
      expect(MULTI_PORT_ACCEPTS[type].length).toBeGreaterThan(0);
    }
  });
});

describe('normalizePorts', () => {
  it('assigns one distinct port per edge on a legacy shared "in" handle', () => {
    const nodes = [formulaNode('f')];
    const edges = [
      { id: 'e1', source: 'a', target: 'f', targetHandle: 'in' },
      { id: 'e2', source: 'b', target: 'f', targetHandle: 'in' },
      { id: 'e3', source: 'c', target: 'f', targetHandle: 'in' },
    ];
    const { nodes: n2, edges: e2 } = normalizePorts(nodes, edges);
    const formula = n2.find((n) => n.id === 'f');
    expect(formula?.type === 'formula' && formula.data.ports).toHaveLength(3);
    // every edge got a distinct, "port-" prefixed handle
    const handles = e2.map((e) => e.targetHandle);
    expect(new Set(handles).size).toBe(3);
    for (const h of handles) expect(h).toMatch(/^port-/);
    // and each is registered on the node
    for (const h of handles) {
      expect(formula?.type === 'formula' && formula.data.ports.includes(h as string)).toBe(true);
    }
  });

  it('is idempotent — re-running an already-normalized graph changes nothing', () => {
    const nodes = [formulaNode('f')];
    const edges = [{ id: 'e1', source: 'a', target: 'f', targetHandle: 'in' }];
    const first = normalizePorts(nodes, edges);
    const second = normalizePorts(first.nodes, first.edges);
    const firstFormula = first.nodes.find((n) => n.id === 'f');
    const secondFormula = second.nodes.find((n) => n.id === 'f');
    expect(secondFormula?.type === 'formula' && secondFormula.data.ports).toEqual(
      firstFormula?.type === 'formula' ? firstFormula.data.ports : [],
    );
    expect(second.edges[0].targetHandle).toBe(first.edges[0].targetHandle);
  });

  it('preserves unconnected ports the user pre-added via "Add input"', () => {
    const nodes = [formulaNode('f', ['port-empty1'])];
    const edges: { id: string; source: string; target: string; targetHandle?: string }[] = [];
    const { nodes: n2 } = normalizePorts(nodes, edges);
    const formula = n2.find((n) => n.id === 'f');
    expect(formula?.type === 'formula' && formula.data.ports).toEqual(['port-empty1']);
  });

  it('mixes a real edge with a pre-added empty port correctly', () => {
    const nodes = [docNode('d', ['port-empty1'])];
    const edges = [{ id: 'e1', source: 'a', target: 'd', targetHandle: 'in' }];
    const { nodes: n2 } = normalizePorts(nodes, edges);
    const doc = n2.find((n) => n.id === 'd');
    expect(doc?.type === 'document' && doc.data.ports).toHaveLength(2);
    expect(doc?.type === 'document' && doc.data.ports).toContain('port-empty1');
  });

  it('leaves non-multi-port node types untouched', () => {
    const input: FluxNode = {
      id: 'i',
      type: 'input',
      position: pos,
      data: { varName: 'x', control: 'text', textValue: '', numberValue: 0, min: 0, max: 1, step: 1 },
    };
    const { nodes } = normalizePorts([input], []);
    expect(nodes[0]).toEqual(input);
  });

  it('backfills a completely missing `ports` field (graph persisted before the port rework)', () => {
    // Simulates data rehydrated from localStorage before `ports` existed.
    const legacy = {
      id: 'f',
      type: 'formula',
      position: pos,
      data: { varName: 'x', expression: '1' },
    } as unknown as FluxNode;
    const edges = [{ id: 'e1', source: 'a', target: 'f', targetHandle: 'in' }];
    const { nodes: n2 } = normalizePorts([legacy], edges);
    const formula = n2.find((n) => n.id === 'f');
    expect(formula?.type === 'formula' && Array.isArray(formula.data.ports)).toBe(true);
    expect(formula?.type === 'formula' && formula.data.ports).toHaveLength(1);
  });

  it('resolves duplicate targetHandle collisions into distinct ports', () => {
    const nodes = [formulaNode('f')];
    // Two edges that (incorrectly) share the same already-"port-"-looking handle.
    const edges = [
      { id: 'e1', source: 'a', target: 'f', targetHandle: 'port-dup' },
      { id: 'e2', source: 'b', target: 'f', targetHandle: 'port-dup' },
    ];
    const { edges: e2 } = normalizePorts(nodes, edges);
    expect(e2[0].targetHandle).not.toBe(e2[1].targetHandle);
  });
});

describe('buildPortRows', () => {
  it('pairs each port with its connected input by targetHandle, in port order', () => {
    const rows = buildPortRows(['p1', 'p2', 'p3'], [
      { edgeId: 'e2', targetHandle: 'p2', name: 'B', value: { type: 'string', value: 'b' } },
    ]);
    expect(rows).toEqual([
      { portId: 'p1', connected: false },
      { portId: 'p2', connected: true, edgeId: 'e2', name: 'B', valueType: 'string' },
      { portId: 'p3', connected: false },
    ]);
  });

  it('returns an empty list for a node with no ports', () => {
    expect(buildPortRows([], [])).toEqual([]);
  });
});
