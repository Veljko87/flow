import type { Edge } from '@xyflow/react';
import type { DataRow, FluxNode } from '../../nodes/types';

/**
 * Serbian AEC full-project preset: shared META + per-phase Data nodes
 * (ИДР → ПГД → ПЗИ cascade) feeding six Document nodes (each phase + its
 * Главна Свеска), with an Image Library and a Date node. Later sources
 * override earlier ones, so each phase inherits everything and overrides
 * only what its own Data node declares.
 */

let rowSeq = 0;
const row = (key: string, value: string): DataRow => ({ id: `aec-r${rowSeq++}`, key, value });

const MAIN_TEMPLATE = `{{image:120:лого}}

{{Назив фазе}} ({{Фаза}})

ПРОЈЕКАТ: {{Намена}} — {{МЕТА:Адреса}}, {{МЕТА:Град}}
ИНВЕСТИТОР: {{МЕТА:Инвеститор}}
КАТАСТАРСКА ПАРЦЕЛА: {{МЕТА:Катастарска парцела}}, {{МЕТА:Катастарска општина}}

Спратност објекта: {{Спратност}}
Бруто површина: {{Бруто површина}} m²
Нето површина: {{Нето површина}} m²

Преглед података о локацији:
{{Табела:МЕТА:key=Податак,value=Вредност}}

Одговорни пројектант: {{Одговорни пројектант}}
Број лиценце: {{Број лиценце}}
Датум: {{Датум}}`;

const SVESKA_TEMPLATE = `{{image:80:лого}}

{{Фаза}} — ГЛАВНА СВЕСКА

0.1 НАСЛОВНА СТРАНА ГЛАВНЕ СВЕСКЕ

Назив објекта: {{Намена}}, {{МЕТА:Адреса}}
Инвеститор: {{МЕТА:Инвеститор}}
Фаза пројекта: {{Назив фазе}}
Спратност: {{Спратност}}
Бруто површина: {{Бруто површина}} m²

Одговорни пројектант: {{Одговорни пројектант}} (лиц. бр. {{Број лиценце}})
Датум: {{Датум}}`;

export function serbianAecPreset(): { nodes: FluxNode[]; edges: Edge[] } {
  rowSeq = 0;
  const nodes: FluxNode[] = [
    {
      id: 'aec-meta',
      type: 'data',
      position: { x: 40, y: 60 },
      data: {
        namespace: 'МЕТА / META',
        rows: [
          row('Инвеститор', '„Градитељ инжењеринг“ д.о.о., Београд'),
          row('Име улице', 'Козарачка'),
          row('Број улице', '15'),
          row('Град', 'Београд'),
          row('Општина', 'Звездара'),
          row('Катастарска парцела', '2478/3'),
          row('Катастарска општина', 'КО Звездара'),
          row('Спратност', 'По+П+4'),
          row('Бруто површина', '1250.40'),
          row('Нето површина', '1024.75'),
          row('Намена', 'стамбени објекат'),
          row('Адреса', '{{МЕТА:Име улице}} {{МЕТА:Број улице}}'),
        ],
      },
    },
    {
      id: 'aec-idr',
      type: 'data',
      position: { x: 40, y: 700 },
      data: {
        namespace: 'ИДР / IDR',
        rows: [
          row('Фаза', 'ИДР'),
          row('Назив фазе', 'Идејно решење'),
          row('Одговорни пројектант', 'Петар Петровић, дипл.инж.арх.'),
          row('Број лиценце', '300 А123 20'),
        ],
      },
    },
    {
      id: 'aec-pgd',
      type: 'data',
      position: { x: 40, y: 980 },
      data: {
        namespace: 'ПГД / PGD',
        rows: [row('Фаза', 'ПГД'), row('Назив фазе', 'Пројекат за грађевинску дозволу')],
      },
    },
    {
      id: 'aec-pzi',
      type: 'data',
      position: { x: 40, y: 1200 },
      data: {
        namespace: 'ПЗИ / PZI',
        rows: [row('Фаза', 'ПЗИ'), row('Назив фазе', 'Пројекат за извођење')],
      },
    },
    {
      id: 'aec-img',
      type: 'imageLibrary',
      position: { x: 40, y: 1420 },
      data: { images: [], mode: 'multi' },
    },
    {
      id: 'aec-date',
      type: 'date',
      position: { x: 40, y: 1600 },
      data: { varName: 'Датум', offset: 0, unit: 'days', format: 'DD.MM.YYYY.' },
    },
  ];

  const edges: Edge[] = [];
  const docs: { id: string; x: number; phases: string[]; sveska: boolean; prefix: string }[] = [
    { id: 'aec-doc-idr', x: 520, phases: ['aec-idr'], sveska: false, prefix: 'ИДР' },
    { id: 'aec-doc-idr-gs', x: 520, phases: ['aec-idr'], sveska: true, prefix: 'ИДР Главна Свеска' },
    { id: 'aec-doc-pgd', x: 1000, phases: ['aec-idr', 'aec-pgd'], sveska: false, prefix: 'ПГД' },
    { id: 'aec-doc-pgd-gs', x: 1000, phases: ['aec-idr', 'aec-pgd'], sveska: true, prefix: 'ПГД Главна Свеска' },
    { id: 'aec-doc-pzi', x: 1480, phases: ['aec-idr', 'aec-pgd', 'aec-pzi'], sveska: false, prefix: 'ПЗИ' },
    { id: 'aec-doc-pzi-gs', x: 1480, phases: ['aec-idr', 'aec-pgd', 'aec-pzi'], sveska: true, prefix: 'ПЗИ Главна Свеска' },
  ];

  for (const doc of docs) {
    const y = doc.sveska ? 900 : 60;
    // Cascade priority (later overrides earlier): META → ИДР → ПГД → ПЗИ.
    const sourceIds = ['aec-meta', ...doc.phases, 'aec-img', 'aec-date'];
    const order: string[] = [];
    for (const src of sourceIds) {
      const edgeId = `e-${doc.id}-${src}`;
      order.push(edgeId);
      edges.push({
        id: edgeId,
        source: src,
        sourceHandle: src === 'aec-img' || src === 'aec-date' ? 'out' : 'src',
        target: doc.id,
        targetHandle: 'in',
      });
    }
    nodes.push({
      id: doc.id,
      type: 'document',
      position: { x: doc.x, y },
      data: {
        name: doc.prefix,
        template: doc.sveska ? SVESKA_TEMPLATE : MAIN_TEMPLATE,
        order,
        ports: [],
        filename: `${doc.prefix} - {{Име улице}} {{Број улице}}`,
        orientation: 'portrait',
        margins: { top: 20, right: 20, bottom: 20, left: 20 },
        fontFamily: 'Inter',
        fontSize: 11,
        pageNumbering: false,
      },
    });
  }

  return { nodes, edges };
}
