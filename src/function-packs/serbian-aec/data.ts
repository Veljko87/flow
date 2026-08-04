import type { PackDataContribution } from '../../workspace/data/sections';

/**
 * Serbian AEC — data-layer contribution: the three Nominal Data sections from
 * the task brief §1, plus their labels.
 *
 * This file is the pack's label file. AC 9 says editing it must change the UI
 * with no code change: core code only ever asks the registry for a label, so
 * changing `Лица` here changes the section heading and the dashboard alike.
 */
const serbianAecData: PackDataContribution = {
  packId: 'serbian-aec',
  packVersion: '1.0.0',
  defaultLocale: 'sr',

  sections: [
    { key: 'individuals', labelKey: 'section.individuals', order: 0 },
    { key: 'plans', labelKey: 'section.plans', order: 1 },
    { key: 'project', labelKey: 'section.project', order: 2 },
  ],

  labels: {
    sr: {
      'section.individuals': 'Лица',
      'section.plans': 'Планови',
      'section.project': 'Пројекат',
      'action.dataOverview': 'Преглед података',
    },
    en: {
      'section.individuals': 'Individuals',
      'section.plans': 'Plans',
      'section.project': 'Project',
      'action.dataOverview': 'Data Overview',
    },
  },
};

export default serbianAecData;
