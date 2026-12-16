import * as T from 'three';
import { curveThrough } from './parts';

const COUNT = 90;
const FORWARD = new T.Vector3(1, 0, 0);

/** Small streaks of light that leave the graphics card while the PC is in AI mode. */
export class Answers {
  readonly mesh: T.InstancedMesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private readonly path = curveThrough([
    [0.34, 0.95, 0.1],
    [0.4, 1, 0.9],
    [0.1, 0.86, 1.6],
    [-0.7, 0.72, 2],
    [-1.9, 0.62, 2.2],
  ]);
  private readonly seeds = Array.from({ length: COUNT }, (_, i) => ({
    start: i / COUNT,
    up: Math.sin(i * 12.9) * 0.5,
    out: Math.cos(i * 7.7) * 0.5,
    size: 0.6 + ((i * 37) % 10) / 12,
  }));
  private readonly one = new T.Object3D();

  constructor() {
    const material = new T.MeshBasicMaterial({ transparent: true, blending: T.AdditiveBlending, depthWrite: false });
    this.mesh = new T.InstancedMesh(new T.CapsuleGeometry(0.0045, 0.05, 3, 6).rotateZ(Math.PI / 2), material, COUNT);
    this.mesh.frustumCulled = false;
  }

  update(time: number, accent: T.Color, strength: number): void {
    this.mesh.visible = strength > 0.03;
    if (!this.mesh.visible) return;
    this.mesh.material.color.copy(accent).multiplyScalar(1.7);
    this.mesh.material.opacity = strength * 0.85;
    const { one } = this;
    this.seeds.forEach(({ start, up, out, size }, i) => {
      const t = (start + time * 0.045 * size) % 1;
      const { x, y, z } = this.path.getPointAt(t);
      const wide = 0.12 + t * t * 0.62;
      one.position.set(x, y + up * wide * 0.6, z + out * wide);
      one.quaternion.setFromUnitVectors(FORWARD, this.path.getTangentAt(t));
      one.scale.setScalar(Math.sin(Math.PI * t) * 1.1 * size + 0.001);
      one.updateMatrix();
      this.mesh.setMatrixAt(i, one.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
