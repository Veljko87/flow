/**
 * Pack registration — one line per installed pack per capability. Import this
 * module once (from the engine, or from the workspace store) to make all pack
 * functions and all pack data contributions available.
 *
 * A pack has two independent capabilities and may supply either:
 *   `registerPack`      formula functions   (src/function-packs/registry.ts)
 *   `registerPackData`  sections + labels   (src/workspace/data/sections.ts)
 */
import { registerPackData } from '../workspace/data/sections';
import { registerPack } from './registry';
import serbianAecPack from './serbian-aec';
import serbianAecData from './serbian-aec/data';

registerPack(serbianAecPack);
registerPackData(serbianAecData);

export * from './registry';
