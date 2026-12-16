import * as T from 'three';
import { addMesh, box, curveThrough, Materials, roundedBox } from './parts';

const WIDTH = 1.2;
const HEIGHT = 2.34;
const DEPTH = 2.2;
const LEFT = -WIDTH / 2;
const WHITE = new T.Color('#fff');

/** Points on the PC that the page can draw a line to: graphics card, processor and memory. */
export const PC_POINTS = [new T.Vector3(0.38, 1.05, -0.5), new T.Vector3(-0.25, 1.62, -0.36), new T.Vector3(-0.18, 1.9, 0.1)];

/** The gaming PC with its glass sides, built from simple shapes. */
export class Pc {
  readonly group = new T.Group();
  private readonly wheels: { wheel: T.Object3D; speed: number }[] = [];
  private readonly lights: { light: T.PointLight; power: number }[] = [];
  private readonly screen = document.createElement('canvas');
  private readonly screenMap: T.CanvasTexture;
  private readonly bladeShape = makeBlade();
  private screenText = '';

  constructor(private readonly materials: Materials) {
    this.screen.width = this.screen.height = 256;
    this.screenMap = new T.CanvasTexture(this.screen);
    this.screenMap.colorSpace = T.SRGBColorSpace;
    this.buildCase();
    this.buildFans();
    this.buildBoard();
    this.buildPump();
    this.buildGraphicsCard();
    this.buildLights();
    this.showProcessor(null);
  }

  /** Turns the fans and colours the light inside. play goes from 0 (AI) to 1 (playing). */
  update(seconds: number, accent: T.Color, play: number): void {
    for (const { wheel, speed } of this.wheels) wheel.rotation.z -= seconds * speed * (1.8 + play * 7);
    for (const { light, power } of this.lights) {
      light.color.copy(accent).lerp(WHITE, 0.25);
      light.intensity = power;
    }
  }

  /** The small round screen on the pump shows the load of the processor. */
  showProcessor(percent: number | null): void {
    const text = percent === null ? '–' : String(Math.round(percent));
    if (text === this.screenText) return;
    this.screenText = text;
    const pen = this.screen.getContext('2d');
    if (!pen) return;
    pen.fillStyle = '#05070b';
    pen.fillRect(0, 0, 256, 256);
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillStyle = '#eef2fb';
    pen.font = '600 86px "Mona Sans Variable",sans-serif';
    pen.fillText(text, 128, 122);
    pen.fillStyle = '#8e98ab';
    pen.font = '500 28px "Mona Sans Variable",sans-serif';
    pen.fillText('CPU', 128, 184);
    this.screenMap.needsUpdate = true;
  }

  private buildCase(): void {
    const { metal, graphite, black, glow, glass } = this.materials;
    const { group } = this;
    addMesh(group, roundedBox(WIDTH, 0.13, DEPTH, 0.045), metal, [0, 0.16, 0]);
    addMesh(group, roundedBox(WIDTH, 0.11, DEPTH, 0.045), metal, [0, HEIGHT, 0]);
    addMesh(group, roundedBox(0.07, HEIGHT - 0.2, DEPTH - 0.06, 0.02), graphite, [LEFT + 0.04, HEIGHT / 2 + 0.08, 0]);
    addMesh(group, roundedBox(WIDTH - 0.06, HEIGHT - 0.2, 0.07, 0.02), graphite, [0, HEIGHT / 2 + 0.08, -DEPTH / 2 + 0.05]);
    for (const x of [-0.42, 0.42]) {
      for (const z of [-0.85, 0.85]) addMesh(group, new T.CylinderGeometry(0.075, 0.09, 0.1, 24), black, [x, 0.05, z]);
    }
    addMesh(group, box(WIDTH - 0.12, 0.012, 0.012), glow, [0, 0.232, DEPTH / 2 - 0.03], false);
    addMesh(group, box(0.012, 0.012, DEPTH - 0.12), glow, [WIDTH / 2 - 0.03, 0.232, 0], false);
    for (let i = 0; i < 26; i++) addMesh(group, box(0.7, 0.012, 0.022), black, [0, HEIGHT + 0.058, -0.75 + i * 0.06], false);

    addMesh(group, box(0.014, HEIGHT - 0.22, DEPTH - 0.05), glass, [WIDTH / 2 - 0.01, HEIGHT / 2 + 0.08, 0], false);
    addMesh(group, box(WIDTH - 0.05, HEIGHT - 0.22, 0.014), glass, [0, HEIGHT / 2 + 0.08, DEPTH / 2 - 0.012], false);
  }

  /** Three fans in the side, three on the floor and one at the back. */
  private buildFans(): void {
    for (let i = 0; i < 3; i++) {
      const side = this.makeFan(0.285);
      side.position.set(LEFT + 0.2, 0.62 + i * 0.64, 0.74);
      side.rotation.y = Math.PI / 2;
      const floor = this.makeFan(0.285);
      floor.position.set(0.06, 0.33, -0.68 + i * 0.66);
      floor.rotation.x = -Math.PI / 2;
      this.group.add(side, floor);
    }
    const back = this.makeFan(0.26);
    back.position.set(0.1, 1.86, -DEPTH / 2 + 0.2);
    this.group.add(back);
  }

  /** A ring of light, curved blades, and for a case fan a square frame with a round hole. */
  private makeFan(radius: number, framed = true, speed = 1): T.Group {
    const { graphite, glow, softGlow, blade, black } = this.materials;
    const fan = new T.Group();
    if (framed) addMesh(fan, makeFrame(radius), graphite, [0, 0, -0.09]);
    addMesh(fan, new T.TorusGeometry(radius * 0.97, radius * 0.032, 10, 72), glow, [0, 0, 0.012], false);

    const wheel = new T.Group();
    for (let i = 0; i < 9; i++) {
      const one = addMesh(wheel, this.bladeShape, blade, [0, 0, -0.03], false);
      one.scale.setScalar(radius);
      one.rotation.z = (i * Math.PI * 2) / 9;
    }
    addMesh(wheel, new T.CylinderGeometry(radius * 0.3, radius * 0.3, 0.06, 36).rotateX(Math.PI / 2), black, [0, 0, -0.01]);
    this.wheels.push({ wheel, speed });
    fan.add(wheel);
    addMesh(fan, new T.TorusGeometry(radius * 0.23, radius * 0.012, 8, 40), softGlow, [0, 0, 0.024], false);
    return fan;
  }

  private buildBoard(): void {
    const { metal, graphite, glow } = this.materials;
    const { group } = this;
    const board = new T.MeshStandardMaterial({ color: '#fff', metalness: 0.5, roughness: 0.5, map: drawTraces() });
    addMesh(group, roundedBox(0.05, 1.42, 1.22, 0.01), board, [LEFT + 0.11, 1.5, -0.36]);
    addMesh(group, roundedBox(0.16, 0.9, 0.17), metal, [LEFT + 0.2, 1.66, -0.85]);
    addMesh(group, roundedBox(0.14, 0.16, 0.62), metal, [LEFT + 0.2, 2.1, -0.42]);
    addMesh(group, roundedBox(0.1, 0.2, 0.7, 0.02), graphite, [LEFT + 0.17, 1.06, -0.4]);
    // Four sticks of memory with a light strip on top.
    for (let i = 0; i < 4; i++) {
      const z = -0.02 + i * 0.062;
      addMesh(group, roundedBox(0.26, 0.62, 0.036, 0.008), graphite, [LEFT + 0.26, 1.62, z]);
      addMesh(group, roundedBox(0.03, 0.62, 0.034, 0.008), glow, [LEFT + 0.4, 1.62, z], false);
    }
  }

  /** Water cooling: the pump on the processor, two tubes and the radiator under the top. */
  private buildPump(): void {
    const { steel, glow, rubber, black, softGlow } = this.materials;
    const pump = new T.Group();
    pump.position.set(LEFT + 0.25, 1.62, -0.36);
    pump.rotation.y = Math.PI / 2;
    addMesh(pump, new T.CylinderGeometry(0.2, 0.21, 0.2, 56).rotateX(Math.PI / 2), steel);
    addMesh(pump, new T.TorusGeometry(0.185, 0.012, 10, 64), glow, [0, 0, 0.102], false);
    addMesh(pump, new T.CircleGeometry(0.172, 56), new T.MeshBasicMaterial({ map: this.screenMap }), [0, 0, 0.104], false);
    this.group.add(pump);

    for (const s of [0, 0.13]) {
      const path = curveThrough([
        [-0.3, 1.5 - s, -0.2 + s],
        [0.02, 1.38 - s * 0.6, 0.12 + s],
        [0.06, 1.8, 0.42 + s],
        [-0.12, 2.24, 0.3 + s],
      ]);
      addMesh(this.group, new T.TubeGeometry(path, 50, 0.038, 12), rubber);
    }
    addMesh(this.group, roundedBox(0.66, 0.13, 1.86, 0.02), black, [0, 2.2, 0.02]);
    for (const x of [-0.33, 0.33]) addMesh(this.group, box(0.01, 0.01, 1.8), softGlow, [x, 2.132, 0.02], false);
  }

  /** The graphics card stands upright behind the glass. It does the work, so it has the most detail. */
  private buildGraphicsCard(): void {
    const { metal, graphite, steel, glow, black } = this.materials;
    const card = new T.Group();
    card.position.set(0.2, 0.95, -0.12);
    card.rotation.y = Math.PI / 2;
    addMesh(card, roundedBox(1.78, 0.68, 0.2, 0.05), metal);
    addMesh(card, roundedBox(1.7, 0.6, 0.04, 0.015), graphite, [0, 0, 0.1]);
    for (let i = 0; i < 64; i++) addMesh(card, box(0.008, 0.05, 0.15), steel, [-0.82 + i * 0.026, 0.355, -0.01], false);
    for (const x of [-0.56, 0, 0.56]) {
      const fan = this.makeFan(0.25, false, 1.5);
      fan.position.set(x, 0, 0.135);
      card.add(fan);
      addMesh(card, new T.TorusGeometry(0.268, 0.018, 10, 72), steel, [x, 0, 0.122]);
    }
    for (const side of [1, -1]) addMesh(card, roundedBox(1.5, 0.014, 0.02, 0.006), glow, [0, side * 0.318, 0.116], false);
    this.group.add(card);
    for (const z of [-0.5, 0.3]) addMesh(this.group, roundedBox(0.1, 0.34, 0.12, 0.02), black, [0.2, 0.5, z]);
  }

  private buildLights(): void {
    const places: [x: number, y: number, z: number, power: number][] = [
      [0.35, 2, 0.5, 3.2],
      [0.45, 0.5, 0.3, 2.6],
      [-0.1, 1.25, -0.75, 2],
    ];
    for (const [x, y, z, power] of places) {
      const light = new T.PointLight('#fff', power, 4, 1.7);
      light.position.set(x, y, z);
      this.lights.push({ light, power });
      this.group.add(light);
    }
  }
}

function makeBlade(): T.BufferGeometry {
  const shape = new T.Shape();
  shape.moveTo(0.26, -0.1);
  shape.quadraticCurveTo(0.62, -0.3, 0.93, -0.12);
  shape.quadraticCurveTo(0.98, 0.1, 0.9, 0.26);
  shape.quadraticCurveTo(0.55, 0.02, 0.26, 0.12);
  shape.closePath();
  return new T.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false, curveSegments: 8 }).rotateX(0.42);
}

function makeFrame(radius: number): T.BufferGeometry {
  const half = radius * 1.1;
  const corner = radius * 0.16;
  const shape = new T.Shape();
  shape.moveTo(-half + corner, -half);
  shape.lineTo(half - corner, -half);
  shape.quadraticCurveTo(half, -half, half, -half + corner);
  shape.lineTo(half, half - corner);
  shape.quadraticCurveTo(half, half, half - corner, half);
  shape.lineTo(-half + corner, half);
  shape.quadraticCurveTo(-half, half, -half, half - corner);
  shape.lineTo(-half, -half + corner);
  shape.quadraticCurveTo(-half, -half, -half + corner, -half);
  const hole = new T.Path();
  hole.absarc(0, 0, radius, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  return new T.ExtrudeGeometry(shape, { depth: 0.09, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 40 });
}

/** The motherboard: a picture of copper traces. */
function drawTraces(): T.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const pen = canvas.getContext('2d');
  if (pen) {
    pen.fillStyle = '#14171d';
    pen.fillRect(0, 0, 512, 512);
    pen.lineWidth = 2;
    for (let i = 0; i < 110; i++) {
      let x = (i * 67) % 512;
      let y = (i * 131) % 512;
      pen.strokeStyle = i % 5 ? '#232831' : '#3a424f';
      pen.beginPath();
      pen.moveTo(x, y);
      for (let j = 0; j < 4; j++) {
        const length = 16 + ((i * 17 + j * 29) % 60);
        if (j % 2 || i % 2) x += length;
        if (j % 2 || !(i % 2)) y += length;
        pen.lineTo(x, y);
      }
      pen.stroke();
      pen.fillStyle = '#515b69';
      pen.fillRect(x - 2, y - 2, 5, 5);
    }
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
