import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** Materials that several parts of the scene share, so one change of colour reaches all of them. */
export interface Materials {
  metal: T.Material;
  graphite: T.Material;
  black: T.Material;
  steel: T.Material;
  rubber: T.Material;
  blade: T.MeshStandardMaterial;
  /** Light strips in the colour of the mode. Bright enough to bloom. */
  glow: T.MeshBasicMaterial;
  softGlow: T.MeshBasicMaterial;
  glass: T.Material;
}

export function makeMaterials(): Materials {
  const standard = (color: string, metalness: number, roughness: number, more: T.MeshStandardMaterialParameters = {}) =>
    new T.MeshStandardMaterial({ color, metalness, roughness, ...more });
  return {
    metal: standard('#4a4f58', 1, 0.34),
    graphite: standard('#1b1e24', 0.85, 0.42),
    black: standard('#0a0b0e', 0.4, 0.55),
    steel: standard('#9aa2ae', 1, 0.24),
    rubber: standard('#08090b', 0, 0.6),
    blade: standard('#2b3038', 0.1, 0.3, { emissive: '#000', side: T.DoubleSide }),
    glow: new T.MeshBasicMaterial(),
    softGlow: new T.MeshBasicMaterial(),
    // Adds only its reflections to what is behind it, which looks like glass and costs very little.
    glass: new T.MeshPhysicalMaterial({
      color: '#000',
      metalness: 0,
      roughness: 0.03,
      blending: T.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      envMapIntensity: 0.75,
    }),
  };
}

export type Place = [x: number, y: number, z: number];

export function addMesh(parent: T.Object3D, geometry: T.BufferGeometry, material: T.Material, place: Place = [0, 0, 0], shadow = true): T.Mesh {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(...place);
  mesh.castShadow = shadow;
  mesh.receiveShadow = shadow;
  parent.add(mesh);
  return mesh;
}

/** A box with rounded edges, which catch the light like real sheet metal. */
export function roundedBox(width: number, height: number, depth: number, radius = 0.03): T.BufferGeometry {
  return new RoundedBoxGeometry(width, height, depth, 3, Math.min(radius, width / 2.01, height / 2.01, depth / 2.01));
}

export const box = (width: number, height: number, depth: number) => new T.BoxGeometry(width, height, depth);
export const curveThrough = (points: Place[]) => new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));

/** Frees the memory of the graphics card. three.js does not do this by itself. */
export function disposeTree(root: T.Object3D): void {
  root.traverse((object) => {
    const { geometry, material } = object as Partial<T.Mesh>;
    geometry?.dispose();
    for (const one of Array.isArray(material) ? material : material ? [material] : []) {
      (one as T.MeshStandardMaterial).map?.dispose();
      one.dispose();
    }
  });
}
