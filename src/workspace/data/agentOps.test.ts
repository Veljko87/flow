import { describe, expect, it } from 'vitest';
import {
  applyOperationToDocumentContent,
  describeDocumentBlocks,
  describeOperation,
  parseAgentOperations,
} from './agentOps';
import type { AgentOperation } from './agentOps';

describe('parseAgentOperations', () => {
  it('parses a fenced json array of valid operations', () => {
    const text = '```json\n[{"op":"insertBlock","documentId":"doc-1","afterBlockIndex":-1,"text":"Hello"}]\n```';
    const result = parseAgentOperations(text, ['doc-1']);
    expect(result?.valid).toEqual([{ op: 'insertBlock', documentId: 'doc-1', afterBlockIndex: -1, text: 'Hello' }]);
    expect(result?.rejected).toEqual([]);
  });

  it('accepts raw JSON with no fence', () => {
    const result = parseAgentOperations('[{"op":"deleteBlock","documentId":"doc-1","blockIndex":0}]', ['doc-1']);
    expect(result?.valid).toHaveLength(1);
  });

  it('returns null when nothing resembling an array parses', () => {
    expect(parseAgentOperations('I made no changes.', ['doc-1'])).toBeNull();
    expect(parseAgentOperations('```json\n{not valid\n```', ['doc-1'])).toBeNull();
    expect(parseAgentOperations('[]', ['doc-1'])).toBeNull();
  });

  it('rejects a malformed entry with a reason but keeps the valid ones', () => {
    const text = JSON.stringify([
      { op: 'insertBlock', documentId: 'doc-1', afterBlockIndex: -1, text: 'ok' },
      { op: 'insertBlock', documentId: 'doc-1' }, // missing afterBlockIndex/text
      { op: 'notARealOp' },
    ]);
    const result = parseAgentOperations(text, ['doc-1']);
    expect(result?.valid).toHaveLength(1);
    expect(result?.rejected).toHaveLength(2);
    expect(result?.rejected[0].reason).toBeTruthy();
  });

  it('rejects an otherwise-valid operation targeting a document outside the approved scope', () => {
    const text = JSON.stringify([{ op: 'deleteBlock', documentId: 'doc-outside', blockIndex: 0 }]);
    const result = parseAgentOperations(text, ['doc-1']);
    expect(result?.valid).toHaveLength(0);
    expect(result?.rejected[0].reason).toContain('outside this run\'s approved scope');
  });

  it('does not scope-check proposeDataUpdate/createTopic, which are project-level', () => {
    const text = JSON.stringify([{ op: 'proposeDataUpdate', key: 'Град', proposedValue: 'Београд' }]);
    const result = parseAgentOperations(text, ['doc-1']);
    expect(result?.valid).toHaveLength(1);
  });
});

describe('describeOperation', () => {
  it('describes each operation type in plain language', () => {
    const cases: AgentOperation[] = [
      { op: 'insertBlock', documentId: 'd', afterBlockIndex: 2, text: 'New text' },
      { op: 'replaceBlock', documentId: 'd', blockIndex: 1, text: 'Replacement' },
      { op: 'deleteBlock', documentId: 'd', blockIndex: 0 },
      { op: 'insertTable', documentId: 'd', afterBlockIndex: -1, rows: [['A', 'B'], ['1', '2']] },
      { op: 'updateToken', documentId: 'd', blockIndex: 0, fieldKey: 'Град', namespace: 'META' },
      { op: 'addSection', documentId: 'd', afterBlockIndex: -1, title: 'Overview' },
      { op: 'addPageBreak', documentId: 'd', afterBlockIndex: 0 },
      { op: 'proposeDataUpdate', key: 'Спратност', proposedValue: 'П+2' },
      { op: 'createTopic', documentId: 'd', name: 'Consistency check' },
    ];
    for (const op of cases) {
      expect(describeOperation(op)).toEqual(expect.any(String));
      expect(describeOperation(op).length).toBeGreaterThan(0);
    }
    expect(describeOperation(cases[0])).toContain('after block 3');
    expect(describeOperation(cases[4])).toContain('META:Град');
  });
});

describe('applyOperationToDocumentContent', () => {
  const emptyDoc = { type: 'doc', content: [] };
  const oneParagraphDoc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First.' }] }],
  };

  it('insertBlock at the beginning (-1) and after an index', () => {
    const atStart = applyOperationToDocumentContent(oneParagraphDoc, {
      op: 'insertBlock',
      documentId: 'd',
      afterBlockIndex: -1,
      text: 'New first',
    });
    expect(atStart.content).toHaveLength(2);
    expect(atStart.content[0]).toMatchObject({ content: [{ type: 'text', text: 'New first' }] });

    const afterFirst = applyOperationToDocumentContent(oneParagraphDoc, {
      op: 'insertBlock',
      documentId: 'd',
      afterBlockIndex: 0,
      text: 'New second',
    });
    expect(afterFirst.content).toHaveLength(2);
    expect(afterFirst.content[1]).toMatchObject({ content: [{ type: 'text', text: 'New second' }] });
  });

  it('replaceBlock swaps a block in place, no-op when the index is out of range', () => {
    const replaced = applyOperationToDocumentContent(oneParagraphDoc, {
      op: 'replaceBlock',
      documentId: 'd',
      blockIndex: 0,
      text: 'Replaced.',
    });
    expect(replaced.content).toHaveLength(1);
    expect(replaced.content[0]).toMatchObject({ content: [{ type: 'text', text: 'Replaced.' }] });

    const noop = applyOperationToDocumentContent(oneParagraphDoc, {
      op: 'replaceBlock',
      documentId: 'd',
      blockIndex: 5,
      text: 'Nope',
    });
    expect(noop).toEqual(oneParagraphDoc);
  });

  it('deleteBlock removes exactly one block', () => {
    const deleted = applyOperationToDocumentContent(oneParagraphDoc, { op: 'deleteBlock', documentId: 'd', blockIndex: 0 });
    expect(deleted.content).toHaveLength(0);
  });

  it('insertTable inserts a real table node', () => {
    const withTable = applyOperationToDocumentContent(emptyDoc, {
      op: 'insertTable',
      documentId: 'd',
      afterBlockIndex: -1,
      rows: [['H1', 'H2'], ['a', 'b']],
    });
    expect(withTable.content[0].type).toBe('table');
    expect(withTable.content[0].content).toHaveLength(2);
    expect(withTable.content[0].content?.[0].content?.[0].type).toBe('tableHeader');
    expect(withTable.content[0].content?.[1].content?.[0].type).toBe('tableCell');
  });

  it('addSection inserts a heading and an empty paragraph', () => {
    const withSection = applyOperationToDocumentContent(emptyDoc, {
      op: 'addSection',
      documentId: 'd',
      afterBlockIndex: -1,
      title: 'Overview',
    });
    expect(withSection.content[0]).toMatchObject({ type: 'heading', attrs: { level: 2 } });
    expect(withSection.content[1]).toMatchObject({ type: 'paragraph' });
  });

  it('addPageBreak inserts a pageBreak node', () => {
    const withBreak = applyOperationToDocumentContent(emptyDoc, { op: 'addPageBreak', documentId: 'd', afterBlockIndex: -1 });
    expect(withBreak.content[0]).toEqual({ type: 'pageBreak' });
  });

  it('updateToken appends a live-reference token to the target block, no-op out of range', () => {
    const withToken = applyOperationToDocumentContent(oneParagraphDoc, {
      op: 'updateToken',
      documentId: 'd',
      blockIndex: 0,
      fieldKey: 'Град',
      namespace: 'META',
    });
    const content = withToken.content[0].content ?? [];
    expect(content[content.length - 1]).toMatchObject({
      type: 'nominalDataToken',
      attrs: { key: 'Град', namespace: 'META' },
    });

    const noop = applyOperationToDocumentContent(oneParagraphDoc, {
      op: 'updateToken',
      documentId: 'd',
      blockIndex: 9,
      fieldKey: 'x',
    });
    expect(noop).toEqual(oneParagraphDoc);
  });

  it('never mutates the input document', () => {
    const before = JSON.stringify(oneParagraphDoc);
    applyOperationToDocumentContent(oneParagraphDoc, { op: 'deleteBlock', documentId: 'd', blockIndex: 0 });
    expect(JSON.stringify(oneParagraphDoc)).toBe(before);
  });
});

describe('describeDocumentBlocks', () => {
  it('numbers blocks matching applyOperationToDocumentContent indices', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Body text.' }] },
      ],
    };
    expect(describeDocumentBlocks(doc)).toBe('[0] Heading: Title\n[1] Paragraph: Body text.');
  });

  it('reports an empty document rather than an empty string', () => {
    expect(describeDocumentBlocks(null)).toBe('(empty document)');
    expect(describeDocumentBlocks({ type: 'doc', content: [] })).toBe('(empty document)');
  });
});
