import type { Room } from '../rooms';
import type { ModeInstance } from '../modeTypes';
import { snowbrawlFactory } from './snowbrawl';
import { knockbackFactory } from './knockback';
import { tagFactory } from './tag';
import { ctfFactory } from './ctf';
import { royaleFactory } from './royale';
import { lavaFactory } from './lava';
import { heistFactory } from './heist';
import { fuseFactory } from './fuse';
import { overdriveFactory } from './overdrive';
import { crownFactory } from './crown';
import { skyballFactory } from './skyball';
import { sprintFactory } from './sprint';

const FACTORIES: Record<string, (room: Room) => ModeInstance> = {
  snowbrawl: snowbrawlFactory,
  knockback: knockbackFactory,
  tag: tagFactory,
  ctf: ctfFactory,
  royale: royaleFactory,
  lava: lavaFactory,
  heist: heistFactory,
  fuse: fuseFactory,
  overdrive: overdriveFactory,
  crown: crownFactory,
  skyball: skyballFactory,
  sprint: sprintFactory,
};

export function createMode(gameId: string, room: Room): ModeInstance {
  const f = FACTORIES[gameId];
  if (!f) throw new Error(`Unknown game mode: ${gameId}`);
  return f(room);
}
