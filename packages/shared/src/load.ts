import type { AppMode } from './enums';

/** One heartbeat of the PC, in percent. Null: no reading. */
export interface LoadReading {
  cpu: number | null;
  gpu: number | null;
  ram: number | null;
  mode: AppMode;
}

export type LoadPart = 'cpu' | 'gpu' | 'ram';

/** From this many percent a part of the PC has no room left. */
export const HEAVY_LOAD: Record<LoadPart, number> = { cpu: 90, gpu: 95, ram: 90 };
/** So many heartbeats in a row, 10 seconds apart. A short peak, such as a program that starts, is normal. */
export const HEAVY_LOAD_BEATS = 3;

const PARTS: readonly LoadPart[] = ['cpu', 'gpu', 'ram'];
const NAMES: Record<LoadPart, string> = { cpu: 'processor', gpu: 'graphics card', ram: 'memory' };

/** Finds out from the heartbeats whether the PC stays under heavy load. One watch for one PC. */
export class LoadWatch {
  private readonly beats: Record<LoadPart, number> = { cpu: 0, gpu: 0, ram: 0 };

  /** Takes the next heartbeat and gives the parts that are full. */
  next(reading: LoadReading): LoadPart[] {
    for (const part of PARTS) {
      const value = reading[part];
      // A game is meant to use the whole graphics card.
      const counts = part !== 'gpu' || reading.mode === 'ai';
      this.beats[part] = counts && value !== null && value >= HEAVY_LOAD[part] ? this.beats[part] + 1 : 0;
    }
    return PARTS.filter((part) => this.beats[part] >= HEAVY_LOAD_BEATS);
  }
}

/** The sentence for the website and for the window on the PC. */
export function heavyLoadText(parts: readonly LoadPart[]): string {
  const names = parts.map((part) => NAMES[part]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `The PC is under heavy load: its ${list} ${names.length > 1 ? 'are' : 'is'} almost full. Close programs you do not need on it, or games and answers will be slow.`;
}
