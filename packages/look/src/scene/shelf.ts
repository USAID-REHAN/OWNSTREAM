import * as T from 'three';
import { addMesh, roundedBox } from './parts';

export interface ShelfGame {
  id: string;
  /** The finished front of the case, 2 wide to 3 high. */
  cover: HTMLCanvasElement;
}

const SHOWN_EACH_SIDE = 6;

/** The games as cases that stand next to each other. The chosen one turns to the front. */
export class Shelf {
  readonly group = new T.Group();
  private cases: T.Group[] = [];
  private chosen = 0;
  private readonly shell = roundedBox(1.42, 2.06, 0.17, 0.035);
  private readonly face = new T.PlaneGeometry(1.32, 1.98);
  private readonly plastic = new T.MeshPhysicalMaterial({ color: '#11141a', roughness: 0.28, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 });

  setGames(games: ShelfGame[]): void {
    const old = new Map(this.cases.map((one) => [one.userData.id as string, one]));
    this.cases = games.map(({ id, cover }, i) => {
      const known = old.get(id);
      if (known?.userData.cover === cover) {
        old.delete(id);
        return known!;
      }
      const one = this.makeCase(id, cover);
      // A new case comes down from above; a case that only got its picture stays where it is.
      if (known) {
        one.position.copy(known.position);
        one.rotation.copy(known.rotation);
      } else {
        one.position.set((i - this.chosen) * 1.6, 4.5, 0);
      }
      this.group.add(one);
      return one;
    });
    for (const gone of old.values()) this.remove(gone);
  }

  choose(index: number): void {
    this.chosen = index;
  }

  /** ease goes from 0 (stay) to 1 (be there now). */
  update(time: number, ease: number, pointer: { x: number; y: number }, narrow: boolean): void {
    const step = narrow ? 0.8 : 1;
    this.cases.forEach((one, i) => {
      const distance = i - this.chosen;
      const side = Math.sign(distance);
      const far = Math.abs(distance);
      const move = (value: number, to: number) => value + (to - value) * ease;
      one.position.x = move(one.position.x, far ? side * (0.95 + far * 0.98) * step : 0);
      one.position.y = move(one.position.y, far ? 1.08 : 1.16);
      one.position.z = move(one.position.z, far ? -0.5 - far * 0.42 : 0.55);
      one.rotation.y = move(one.rotation.y, far ? -side * 0.72 : pointer.x * 0.32 + Math.sin(time * 0.7) * 0.04);
      one.rotation.x = move(one.rotation.x, far ? 0 : pointer.y * 0.14);
      one.visible = far <= SHOWN_EACH_SIDE;
    });
  }

  /** The number of the case under the pointer, or -1. */
  hit(ray: T.Raycaster): number {
    const first = ray.intersectObjects(this.cases.filter((one) => one.visible))[0];
    return first ? this.cases.indexOf(first.object.parent as T.Group) : -1;
  }

  private makeCase(id: string, cover: HTMLCanvasElement): T.Group {
    const one = new T.Group();
    one.userData = { id, cover };
    addMesh(one, this.shell, this.plastic);
    const map = new T.CanvasTexture(cover);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 8;
    const print = new T.MeshPhysicalMaterial({
      map,
      emissiveMap: map,
      emissive: '#fff',
      emissiveIntensity: 0.26,
      roughness: 0.4,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.8,
    });
    addMesh(one, this.face, print, [0, 0, 0.087], false);
    return one;
  }

  private remove(one: T.Group): void {
    this.group.remove(one);
    const print = (one.children[1] as T.Mesh).material as T.MeshPhysicalMaterial;
    print.map?.dispose();
    print.dispose();
  }
}
