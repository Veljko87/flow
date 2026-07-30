import type { Edge } from '@xyflow/react';
import type { FluxNode } from '../nodes/types';

/**
 * Seed workflow: Cyrillic META data (with a nested Адреса value) + slider +
 * pricing constants → formulas → live invoice document with namespaced refs.
 */
export const initialNodes: FluxNode[] = [
  {
    id: 'input-qty',
    type: 'input',
    position: { x: 40, y: 130 },
    data: { varName: 'quantity', control: 'slider', textValue: '', numberValue: 4, min: 1, max: 20, step: 1 },
  },
  {
    id: 'data-pricing',
    type: 'data',
    position: { x: 40, y: 360 },
    data: {
      namespace: 'PRICING',
      rows: [
        { id: 'r-price', key: 'price', value: '49.5' },
        { id: 'r-tax', key: 'tax_rate', value: '0.21' },
      ],
    },
  },
  {
    id: 'data-meta',
    type: 'data',
    position: { x: 40, y: 620 },
    data: {
      namespace: 'МЕТА / META',
      rows: [
        { id: 'm-inv', key: 'Инвеститор', value: '„Градитељ“ д.о.о. Београд' },
        { id: 'm-street', key: 'Име улице', value: 'Козарачка' },
        { id: 'm-num', key: 'Број улице', value: '15' },
        { id: 'm-city', key: 'Град', value: 'Београд' },
        { id: 'm-addr', key: 'Адреса', value: '{{МЕТА:Име улице}} {{МЕТА:Број улице}}' },
      ],
    },
  },
  {
    id: 'formula-subtotal',
    type: 'formula',
    position: { x: 370, y: 120 },
    data: { varName: 'subtotal', expression: 'quantity * price', ports: [] },
  },
  {
    id: 'formula-total',
    type: 'formula',
    position: { x: 370, y: 350 },
    data: { varName: 'total', expression: 'Math.round(subtotal * (1 + tax_rate) * 100) / 100', ports: [] },
  },
  {
    id: 'date-today',
    type: 'date',
    position: { x: 370, y: 580 },
    data: { varName: 'today', offset: 0, unit: 'days', format: 'DD.MM.YYYY.' },
  },
  {
    id: 'doc-invoice',
    type: 'document',
    position: { x: 720, y: 170 },
    data: {
      name: 'Фактура',
      template:
        'ФАКТУРА / INVOICE\n\nДатум: {{today}}\nИнвеститор: {{МЕТА:Инвеститор}}\nЛокација: {{META:Адреса}}, {{МЕТА:Град}}\n\nКоличина: {{quantity}}\nЈед. цена: €{{price}}\nОсновица: €{{subtotal}}\nУкупно (са ПДВ): €{{total}}\n\nПотпис: {{customer_name}}',
      order: ['e-meta-doc', 'e-price-doc', 'e-qty-doc', 'e-sub-doc', 'e-total-doc', 'e-date-doc'],
      ports: [],
      filename: 'Фактура - {{МЕТА:Име улице}} {{МЕТА:Број улице}}',
      orientation: 'portrait',
      margins: { top: 20, right: 20, bottom: 20, left: 20 },
      fontFamily: 'Inter',
      fontSize: 11,
      pageNumbering: false,
    },
  },
];

export const initialEdges: Edge[] = [
  { id: 'e-qty-sub', source: 'input-qty', sourceHandle: 'out', target: 'formula-subtotal', targetHandle: 'in' },
  { id: 'e-price-sub', source: 'data-pricing', sourceHandle: 'r-price', target: 'formula-subtotal', targetHandle: 'in' },
  { id: 'e-sub-total', source: 'formula-subtotal', sourceHandle: 'out', target: 'formula-total', targetHandle: 'in' },
  { id: 'e-tax-total', source: 'data-pricing', sourceHandle: 'r-tax', target: 'formula-total', targetHandle: 'in' },
  { id: 'e-meta-doc', source: 'data-meta', sourceHandle: 'src', target: 'doc-invoice', targetHandle: 'in' },
  { id: 'e-date-doc', source: 'date-today', sourceHandle: 'out', target: 'doc-invoice', targetHandle: 'in' },
  { id: 'e-qty-doc', source: 'input-qty', sourceHandle: 'out', target: 'doc-invoice', targetHandle: 'in' },
  { id: 'e-price-doc', source: 'data-pricing', sourceHandle: 'r-price', target: 'doc-invoice', targetHandle: 'in' },
  { id: 'e-sub-doc', source: 'formula-subtotal', sourceHandle: 'out', target: 'doc-invoice', targetHandle: 'in' },
  { id: 'e-total-doc', source: 'formula-total', sourceHandle: 'out', target: 'doc-invoice', targetHandle: 'in' },
];
