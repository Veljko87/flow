/**
 * Copilot routes: AI Architect, NL formulas, smart tables, document assist.
 * All JSON-in/JSON-out via Claude structured outputs (output_config.format).
 * Keyless dev: FLUXDOC_MOCK_CLAUDE=1 returns deterministic, clearly-scoped
 * mock payloads so the client pipeline stays fully exercisable.
 */
import type { Express, Request, Response } from 'express';

const MODEL = 'claude-sonnet-5';

type JsonSchema = Record<string, unknown>;

const GRAPH_SPEC_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['nodes', 'edges'],
  properties: {
    title: { type: 'string' },
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'type', 'x', 'y'],
        properties: {
          id: { type: 'string' },
          type: {
            type: 'string',
            enum: [
              'data', 'input', 'formula', 'date', 'combiner', 'document',
              'template', 'table', 'chart', 'api', 'contextCombiner',
              'instruction', 'translator', 'group',
            ],
          },
          x: { type: 'number' },
          y: { type: 'number' },
          config: { type: 'object', additionalProperties: true },
        },
      },
    },
    edges: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['source', 'target'],
        properties: {
          source: { type: 'string' },
          sourceHandle: { type: 'string' },
          target: { type: 'string' },
          targetHandle: { type: 'string' },
        },
      },
    },
  },
};

const ARCHITECT_SYSTEM = `You design node graphs for FluxDoc, a reactive document processor. Reply ONLY with a graph spec matching the schema.

Node types and their config fields + handles:
- data: config {namespace: string, rows: [{id,key,value:string}]}. Source handles: one per row (handle id = row id) carrying that value, plus "src" carrying the whole node as a table/namespace bundle.
- input: config {varName, control:"slider"|"number"|"text", numberValue, textValue, min, max, step}. Source "out".
- formula: config {varName, expression: JS over upstream var names (sanitized: spaces→_)}. Target "in" accepts number/string (connect every variable the expression uses). Source "out".
- date: config {varName, offset:number, unit:"days"|"months", format e.g. "DD.MM.YYYY."}. Source "out".
- combiner: config {varName, separator}. Target "in". Source "out".
- document: config {template: text with {{var}} and {{NAMESPACE:key}} placeholders, filename: pattern, orientation, marginMm}. Target "in" accepts string/number/html/table/image. Connect data "src" for namespaced access, scalars for {{varName}}.
- table: config {namespace, table:{columns:[{name,type:"string"|"number"}], rows:[[cell,...]]}}. Source "out".
- chart: config {chartType:"bar"|"line"|"pie"|"area", xCol, yCol}. Target "in" accepts table.
- instruction: config {varName, prompt, model:"claude-sonnet-5", runMode:"manual"}. Targets "in" (text) and "ctx" (context). Source "out".
- translator: config {varName, targetLang}. Same handles as instruction.

Rules: graph must be a DAG. Use Serbian labels/keys when the user writes Serbian. Give nodes readable ids. Lay out left-to-right, x steps of ~330, y steps of ~230. Formulas reference upstream varName / data row keys (sanitized to identifiers). Every formula variable must have an incoming edge. Documents should include a filename pattern.`;

/** Deterministic mock: invoice processor with a 10% discount, fully wired. */
const MOCK_ARCHITECT_SPEC = {
  title: 'Процесор фактура са 10% попуста',
  nodes: [
    { id: 'kolicina', type: 'input', x: 0, y: 0, config: { varName: 'количина', control: 'slider', numberValue: 3, min: 1, max: 50, step: 1 } },
    { id: 'cene', type: 'data', x: 0, y: 230, config: { namespace: 'ЦЕНЕ', rows: [{ id: 'r-cena', key: 'цена', value: '120' }, { id: 'r-popust', key: 'попуст', value: '0.10' }] } },
    { id: 'datum', type: 'date', x: 0, y: 470, config: { varName: 'датум', offset: 0, unit: 'days', format: 'DD.MM.YYYY.' } },
    { id: 'osnovica', type: 'formula', x: 330, y: 60, config: { varName: 'основица', expression: 'количина * цена' } },
    { id: 'iznos-popusta', type: 'formula', x: 330, y: 260, config: { varName: 'износ_попуста', expression: 'основица * попуст' } },
    { id: 'ukupno', type: 'formula', x: 660, y: 160, config: { varName: 'укупно', expression: 'основица - износ_попуста' } },
    {
      id: 'faktura', type: 'document', x: 990, y: 40,
      config: {
        template:
          'ФАКТУРА\n\nДатум: {{датум}}\n\nКоличина: {{количина}}\nЈед. цена: €{{цена}}\nОсновица: €{{основица}}\nПопуст (10%): −€{{износ_попуста}}\n\nУКУПНО: €{{укупно}}',
        filename: 'Фактура {{датум}}',
        orientation: 'portrait',
        marginMm: 20,
      },
    },
  ],
  edges: [
    { source: 'kolicina', sourceHandle: 'out', target: 'osnovica', targetHandle: 'in' },
    { source: 'cene', sourceHandle: 'r-cena', target: 'osnovica', targetHandle: 'in' },
    { source: 'osnovica', sourceHandle: 'out', target: 'iznos-popusta', targetHandle: 'in' },
    { source: 'cene', sourceHandle: 'r-popust', target: 'iznos-popusta', targetHandle: 'in' },
    { source: 'osnovica', sourceHandle: 'out', target: 'ukupno', targetHandle: 'in' },
    { source: 'iznos-popusta', sourceHandle: 'out', target: 'ukupno', targetHandle: 'in' },
    { source: 'datum', sourceHandle: 'out', target: 'faktura', targetHandle: 'in' },
    { source: 'kolicina', sourceHandle: 'out', target: 'faktura', targetHandle: 'in' },
    { source: 'cene', sourceHandle: 'r-cena', target: 'faktura', targetHandle: 'in' },
    { source: 'osnovica', sourceHandle: 'out', target: 'faktura', targetHandle: 'in' },
    { source: 'iznos-popusta', sourceHandle: 'out', target: 'faktura', targetHandle: 'in' },
    { source: 'ukupno', sourceHandle: 'out', target: 'faktura', targetHandle: 'in' },
  ],
};

function mockEnabled(): boolean {
  return !process.env.ANTHROPIC_API_KEY && process.env.FLUXDOC_MOCK_CLAUDE?.trim() === '1';
}

/** One non-streaming structured-output call; returns the parsed JSON. */
async function claudeJson(
  system: string,
  prompt: string,
  schema: JsonSchema,
  maxTokens = 4096,
): Promise<unknown> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    output_config: { format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  });
  const text = response.content.find((b) => b.type === 'text')?.text ?? '';
  return JSON.parse(text) as unknown;
}

function fail(res: Response, err: unknown): void {
  const message =
    err instanceof Error && err.message.includes('apiKey')
      ? 'No Anthropic credentials — put ANTHROPIC_API_KEY in server/.env and restart.'
      : err instanceof Error
        ? err.message
        : 'Copilot request failed.';
  res.status(502).json({ error: message });
}

export function registerCopilotRoutes(app: Express): void {
  app.post('/api/architect', async (req: Request, res: Response) => {
    const prompt = String((req.body as { prompt?: unknown })?.prompt ?? '').trim();
    if (prompt === '') {
      res.status(400).json({ error: 'Empty prompt.' });
      return;
    }
    if (mockEnabled()) {
      res.json({ spec: MOCK_ARCHITECT_SPEC, mock: true });
      return;
    }
    try {
      const spec = await claudeJson(ARCHITECT_SYSTEM, prompt, GRAPH_SPEC_SCHEMA, 8192);
      res.json({ spec });
    } catch (err) {
      fail(res, err);
    }
  });

  app.post('/api/formula', async (req: Request, res: Response) => {
    const body = req.body as {
      mode?: unknown;
      description?: unknown;
      expression?: unknown;
      variables?: unknown;
      functions?: unknown;
    };
    const mode = body.mode === 'explain' ? 'explain' : 'generate';
    const variables = Array.isArray(body.variables) ? body.variables.map(String) : [];
    const functions = Array.isArray(body.functions) ? body.functions.map(String) : [];
    const schema: JsonSchema = {
      type: 'object',
      additionalProperties: false,
      required: ['expression', 'explanation'],
      properties: { expression: { type: 'string' }, explanation: { type: 'string' } },
    };
    if (mockEnabled()) {
      if (mode === 'explain') {
        res.json({ expression: String(body.expression ?? ''), explanation: '[MOCK] Формула множи улазне вредности.', mock: true });
      } else {
        const desc = String(body.description ?? '').toLowerCase();
        const expression =
          desc.includes('попуст') || desc.includes('discount')
            ? `${variables[0] ?? 'количина'} > 5 ? ${variables[1] ?? 'цена'} * 0.9 : ${variables[1] ?? 'цена'}`
            : `${variables[0] ?? '0'}`;
        res.json({ expression, explanation: '[MOCK] Генерисана формула.', mock: true });
      }
      return;
    }
    try {
      const system =
        'You translate between natural language and sandboxed JavaScript expressions for FluxDoc Formula nodes. ' +
        'Expressions may use ONLY: the listed variables (exact names), Math, and the listed pack functions. No statements, one expression.';
      const prompt =
        mode === 'explain'
          ? `Explain this expression in the language the variables suggest (Serbian if Cyrillic). Return the same expression unchanged.\nExpression: ${String(body.expression ?? '')}\nVariables: ${variables.join(', ')}`
          : `Write one expression.\nDescription: ${String(body.description ?? '')}\nVariables: ${variables.join(', ') || '(none)'}\nPack functions: ${functions.join(', ') || '(none)'}`;
      res.json(await claudeJson(system, prompt, schema));
    } catch (err) {
      fail(res, err);
    }
  });

  app.post('/api/table', async (req: Request, res: Response) => {
    const body = req.body as { prompt?: unknown; table?: unknown };
    const schema: JsonSchema = {
      type: 'object',
      additionalProperties: false,
      required: ['columns', 'rows'],
      properties: {
        columns: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['name', 'type'],
            properties: { name: { type: 'string' }, type: { type: 'string', enum: ['string', 'number'] } },
          },
        },
        rows: { type: 'array', items: { type: 'array', items: { type: ['string', 'number'] } } },
      },
    };
    if (mockEnabled()) {
      res.json({
        table: {
          columns: [
            { name: 'Ставка', type: 'string' },
            { name: 'Количина', type: 'number' },
            { name: 'Цена', type: 'number' },
          ],
          rows: [
            ['Бетон МБ30', 12, 850.5],
            ['Арматура Б500', 3, 1200],
            ['Укупно', 15, 2050.5],
          ],
        },
        mock: true,
      });
      return;
    }
    try {
      const system =
        'You generate or extend spreadsheet tables for FluxDoc. Respect the existing columns when a current table is given. Numeric columns get numbers, not strings.';
      const prompt = `Request: ${String(body.prompt ?? '')}\nCurrent table (JSON): ${JSON.stringify(body.table ?? null)}`;
      res.json({ table: await claudeJson(system, prompt, schema) });
    } catch (err) {
      fail(res, err);
    }
  });

  app.post('/api/assist', async (req: Request, res: Response) => {
    const body = req.body as { template?: unknown; available?: unknown; unresolved?: unknown };
    const template = String(body.template ?? '');
    const available = Array.isArray(body.available) ? body.available.map(String) : [];
    const unresolved = Array.isArray(body.unresolved) ? body.unresolved.map(String) : [];
    const schema: JsonSchema = {
      type: 'object',
      additionalProperties: false,
      required: ['suggestions'],
      properties: {
        suggestions: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['kind', 'ref', 'reason'],
            properties: {
              kind: { type: 'string', enum: ['insert', 'fix'] },
              ref: { type: 'string' },
              replaceRef: { type: 'string' },
              reason: { type: 'string' },
            },
          },
        },
      },
    };
    if (mockEnabled()) {
      // Deterministic assist: fuzzy-fix unresolved refs, suggest unused vars.
      const used = new Set([...template.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1].trim()));
      const suggestions: unknown[] = [];
      for (const ref of unresolved) {
        const key = ref.split(':').pop()?.toLowerCase() ?? '';
        const closest = available.find(
          (a) => a.toLowerCase().includes(key.slice(0, 4)) || key.includes(a.split(':').pop()?.toLowerCase().slice(0, 4) ?? '∅'),
        );
        if (closest) suggestions.push({ kind: 'fix', ref: closest, replaceRef: ref, reason: `[MOCK] "${ref}" није пронађено — најближе је "${closest}".` });
      }
      for (const ref of available.filter((a) => !used.has(a)).slice(0, 4)) {
        suggestions.push({ kind: 'insert', ref, reason: '[MOCK] Доступна променљива која није употребљена.' });
      }
      res.json({ suggestions, mock: true });
      return;
    }
    try {
      const system =
        'You review FluxDoc document templates. Suggest placeholder insertions for useful unused variables and fixes for [NOT FOUND] refs (map them to the closest available ref). Reply in the template language.';
      const prompt = `Template:\n${template}\n\nAvailable refs: ${available.join(', ')}\nUnresolved refs: ${unresolved.join(', ') || '(none)'}`;
      res.json(await claudeJson(system, prompt, schema));
    } catch (err) {
      fail(res, err);
    }
  });
}
