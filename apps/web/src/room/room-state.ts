import type { PcMode } from '@ownstream/look';
import type { ShelfGame, ViewName } from '@ownstream/look/stage';
import { useEffect, useLayoutEffect } from 'react';
import { Store, useStore } from '@/lib/store';

/** What the 3D room behind the pages shows. The pages write it, and only <Room /> draws it. */
export interface RoomView {
  view: ViewName;
  mode: PcMode;
  /** Stands still, because a game is shown on top of it. */
  quiet: boolean;
  processorLoad: number | null;
  games: ShelfGame[];
  chosen: number;
}

export const room = new Store<RoomView>({ view: 'page', mode: 'ai', quiet: false, processorLoad: null, games: [], chosen: 0 });

/** True while the scene is drawn. It is not when 3D is turned off or the browser has no usable graphics. */
export const roomReady = new Store(false);
export const useRoomReady = (): boolean => useStore(roomReady);

/** A click on a case of the shelf. */
export const picked = new Set<(index: number) => void>();

/** Where the graphics card, the processor and the memory are on the screen, after every drawn picture. */
export const points = new Set<(points: [x: number, y: number][]) => void>();

export const changeRoom = (change: Partial<RoomView>): void => room.set((current) => ({ ...current, ...change }));

/** Walks to the place in the room that belongs to this page. */
export function useRoomView(view: ViewName, quiet = false): void {
  useLayoutEffect(() => changeRoom({ view, quiet }), [view, quiet]);
}

/** Puts the games on the shelf and says which one stands in front. */
export function useShelf(games: ShelfGame[], chosen: number, onPick: (index: number) => void): void {
  useEffect(() => changeRoom({ games, chosen }), [games, chosen]);
  useEffect(() => {
    picked.add(onPick);
    return () => void picked.delete(onPick);
  }, [onPick]);
}
