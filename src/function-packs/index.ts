/**
 * Pack registration — one line per installed pack. Import this module once
 * (from the engine) to make all pack functions available in Formula nodes.
 */
import { registerPack } from './registry';
import serbianAecPack from './serbian-aec';

registerPack(serbianAecPack);

export * from './registry';
