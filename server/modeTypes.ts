import type { Room } from './rooms';
import type { ServerPlayer } from './state';

/** Runtime implementation of a game mode (native or custom). */
export interface ModeInstance {
  /** Called once when the mode instance is created (map is ready). */
  init(): void;
  /** Called when a round starts (after players have been reset and placed). */
  onStart(): void;
  /** Called when a player is added; duringGame is true once the round is running. */
  onPlayerAdded(p: ServerPlayer, duringGame: boolean): void;
  onPlayerRemoved(p: ServerPlayer): void;
  /** Simulation step at 30 Hz while playing. */
  tick(dt: number): void;
  onQuestion(p: ServerPlayer, correct: boolean): void;
  /** Mode specific payload included in every snapshot. */
  snapshot(): Record<string, any>;
  onKilled?(victim: ServerPlayer, killer?: ServerPlayer): void;
  onEnd?(): void;
}

export type ModeFactory = (room: Room) => ModeInstance;
