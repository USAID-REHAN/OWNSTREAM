import * as T from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Effects, PcMode, ThemeName, THEMES } from '../themes';
import { Answers } from './answers';
import { disposeTree, makeMaterials, Place } from './parts';
import { Pc, PC_POINTS } from './pc';
import { Shelf, ShelfGame } from './shelf';
import { makeFloor, makeWall, StudioUniforms, studioLight } from './studio';

export type { ShelfGame } from './shelf';
export type ViewName = 'signin' | 'home' | 'chat' | 'games' | 'page' | 'desktop';
export type StageEffects = Exclude<Effects, 'off'>;

/** The shelf stands far to the left of the PC in the same room, so the camera can walk over. */
const SHELF_X = -16;
const NARROW = 760;
const MAX_PIXEL_RATIO = 1.5;
/** How long a still scene keeps drawing after a change: textures and colours need a few frames. */
const SETTLE_MS = 600;
/** How long the camera needs to walk to a view that rests. */
const WALK_MS = 2600;
const SLOW_FRAME_MS = 45;
const JUDGED_FRAMES = 40;
/** A very slow card is judged after this long, because 40 of its frames would take a minute. */
const JUDGED_MS = 2_000;
/** Drawing on the processor. Chrome on Linux does not call that a "major performance caveat". */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;
const WHITE = new T.Color('#fff');
const CALM = matchMedia('(prefers-reduced-motion: reduce)');

interface View {
  from: Place;
  at: Place;
  /** How far the picture moves to the right, as a part of its width, to make room for text. */
  shift: number;
  light: number;
  /** Behind text: the scene moves to its place and then rests, also when the pointer moves. */
  rests?: true;
}

const VIEWS: Record<ViewName, View> = {
  signin: { from: [3.5, 0.95, 6.4], at: [0, 1.22, 0], shift: 0.2, light: 1.15 },
  home: { from: [4.5, 1.95, 5.2], at: [0, 1.18, 0], shift: 0.19, light: 1 },
  chat: { from: [3.5, 1.5, 2.3], at: [0.1, 1.1, 0.1], shift: 0.31, light: 0.8, rests: true },
  games: { from: [SHELF_X, 1.4, 7.4], at: [SHELF_X, 0.74, 0], shift: 0, light: 0.9 },
  page: { from: [5.2, 2.3, 4.4], at: [0, 1.3, 0], shift: 0.36, light: 0.7, rests: true },
  desktop: { from: [5.4, 2.1, 6.7], at: [0, 1.2, 0], shift: 0, light: 1 },
};

export interface StageOptions {
  canvas: HTMLCanvasElement;
  theme: ThemeName;
  mode: PcMode;
  view: ViewName;
  effects: StageEffects;
  framesPerSecond?: number;
  /** Stops moving when nobody touched the page for this long. */
  restAfterMs?: number;
  /** Where the graphics card, the processor and the memory are on the canvas, after every frame. */
  onPoints?: (points: [x: number, y: number][]) => void;
  onPick?: (index: number) => void;
}

/**
 * The 3D room: a gaming PC and a shelf of game cases, with one camera that walks between them. It draws
 * only when it is visible and something moves, because it can run next to a game or a language model.
 * The constructor throws when the browser has no usable graphics.
 */
export class Stage {
  private readonly renderer: T.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly scene = new T.Scene();
  private readonly camera = new T.PerspectiveCamera(30, 1, 0.1, 80);
  private readonly materials = makeMaterials();
  private readonly pc = new Pc(this.materials);
  private readonly answers = new Answers();
  private readonly shelf = new Shelf();
  private readonly wall: T.Mesh;
  private readonly rim = new T.SpotLight('#fff', 120, 16, 0.5, 1, 1.5);
  private readonly accent = new T.Color();
  private readonly accentTo = new T.Color();
  private readonly uniforms: StudioUniforms;
  private readonly position: T.Vector3;
  private readonly look: T.Vector3;
  private readonly cleanUp = new AbortController();
  private readonly resize: ResizeObserver;

  private view: View;
  private shift: number;
  private theme: ThemeName;
  private mode: PcMode;
  private effects: StageEffects;
  /** 0 in AI mode, 1 while playing, and between them during the change. */
  private play: number;
  private pointer = { x: 0, y: 0 };
  private readonly eased = { x: 0, y: 0 };
  private width = 2;
  private height = 2;
  private time = 0;
  private jump = true;
  private awakeUntil = 0;
  private lastFrame = 0;
  private request = 0;
  private slowness: number[] = [];
  private pixelRatio = MAX_PIXEL_RATIO;

  constructor(private readonly options: StageOptions) {
    const { canvas, theme, mode, view, effects } = options;
    const context = canvas.getContext('webgl2', { antialias: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
    const info = context?.getExtension('WEBGL_debug_renderer_info');
    if (!context || SOFTWARE.test(String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER)))) {
      throw new Error('No graphics for the 3D scene');
    }
    this.renderer = new T.WebGLRenderer({ canvas, context });
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;

    this.theme = theme;
    this.mode = mode;
    this.effects = effects;
    this.view = VIEWS[view];
    this.shift = this.view.shift;
    this.play = mode === 'streaming' ? 1 : 0;
    this.position = new T.Vector3(...this.view.from);
    this.look = new T.Vector3(...this.view.at);
    this.uniforms = {
      uAcc: { value: this.accent },
      uBase: { value: new T.Color(THEMES[theme].base) },
      uPow: { value: this.view.light },
      uAim: { value: new T.Vector3(0, 0, -1) },
    };
    this.accent.set(this.modeColour());
    this.accentTo.copy(this.accent);

    this.wall = makeWall(this.uniforms);
    this.shelf.group.position.x = SHELF_X;
    this.pc.group.add(this.answers.mesh);
    this.scene.environment = studioLight(this.renderer);
    this.scene.environmentIntensity = 0.55;
    this.scene.add(this.pc.group, this.shelf.group, makeFloor(this.uniforms, SHELF_X), this.wall);
    this.addLights();

    this.composer = new EffectComposer(this.renderer, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(new T.Vector2(4, 4), 0.32, 0.55, 1);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.listen();
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(canvas);
    this.fit();
    this.wake();
  }

  // ---- What the page can change ------------------------------------------------------------------------

  setView(name: ViewName): void {
    this.view = VIEWS[name];
    this.awakeUntil = 0;
    this.wake();
  }

  setMode(mode: PcMode): void {
    this.mode = mode;
    this.recolour();
  }

  setTheme(theme: ThemeName): void {
    this.theme = theme;
    this.uniforms.uBase.value.set(THEMES[theme].base);
    this.recolour();
  }

  setEffects(effects: StageEffects): void {
    this.effects = effects;
    this.awakeUntil = 0;
    this.wake();
  }

  setGames(games: ShelfGame[]): void {
    this.shelf.setGames(games);
    this.wake();
  }

  choose(index: number): void {
    this.shelf.choose(index);
    this.wake();
  }

  setProcessorLoad(percent: number | null): void {
    this.pc.showProcessor(percent);
    this.wake(SETTLE_MS);
  }

  /** Draws again for a while. */
  wake(ms = !this.moves ? SETTLE_MS : this.view.rests ? WALK_MS : (this.options.restAfterMs ?? Infinity)): void {
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + ms);
    if (!this.request && !document.hidden) {
      this.lastFrame = performance.now();
      this.request = requestAnimationFrame(this.tick);
    }
  }

  dispose(): void {
    this.cleanUp.abort();
    this.resize.disconnect();
    cancelAnimationFrame(this.request);
    this.request = -1;
    disposeTree(this.scene);
    Object.values(this.materials).forEach((material: T.Material) => material.dispose());
    this.scene.environment?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }

  // ---- Drawing -------------------------------------------------------------------------------------------

  private get moves(): boolean {
    return this.effects === 'full' && !CALM.matches;
  }

  private modeColour(): string {
    return THEMES[this.theme][this.mode === 'ai' ? 'ai' : 'play'];
  }

  private recolour(): void {
    this.accentTo.set(this.modeColour());
    this.wake();
  }

  private readonly tick = (now: number): void => {
    this.request = 0;
    if (document.hidden) return;
    if (now < this.awakeUntil) this.request = requestAnimationFrame(this.tick);
    const passed = now - this.lastFrame;
    // A little less than one frame, or a 60 Hz screen would skip every second one.
    if (passed < 1000 / (this.options.framesPerSecond ?? 60) - 4) return;
    this.lastFrame = now;
    this.judgeSpeed(passed);
    this.draw(Math.min(passed / 1000, 0.05));
  };

  private draw(seconds: number): void {
    const instant = this.jump || !this.moves;
    const ease = (rate: number) => (instant ? 1 : 1 - Math.exp(-seconds * rate));
    const { accent, uniforms, camera, position, look } = this;
    if (this.moves) this.time += seconds;
    this.play += ((this.mode === 'streaming' ? 1 : 0) - this.play) * ease(3);
    accent.lerp(this.accentTo, ease(3.2));
    this.eased.x += (this.pointer.x - this.eased.x) * ease(3);
    this.eased.y += (this.pointer.y - this.eased.y) * ease(3);
    this.moveCamera(ease(2.4));
    uniforms.uPow.value += (this.view.light - uniforms.uPow.value) * ease(2);
    uniforms.uAim.value.subVectors(look, camera.position);
    this.wall.position.copy(camera.position);

    this.materials.glow.color.copy(accent).multiplyScalar(1.9 + Math.sin(this.time * 1.6) * 0.12 * (1 - this.play));
    this.materials.softGlow.color.copy(accent).multiplyScalar(1.1);
    this.materials.blade.emissive.copy(accent).multiplyScalar(0.1);
    this.rim.color.copy(accent).lerp(WHITE, 0.35);
    this.pc.group.visible = position.x > -11;
    this.shelf.group.visible = position.x < -3;
    if (this.pc.group.visible) {
      this.pc.update(this.moves ? seconds : 0, accent, this.play);
      this.answers.update(this.time, accent, 1 - this.play);
    }
    this.shelf.update(this.time, ease(5), this.eased, this.width < NARROW);

    this.jump = false;
    this.composer.render(seconds);
    this.options.onPoints?.(PC_POINTS.map((point) => this.onCanvas(point)));
  }

  private moveCamera(ease: number): void {
    const { camera, position, look, view, width, height } = this;
    const narrow = width < NARROW;
    const desktop = view === VIEWS.desktop;
    const games = view === VIEWS.games;
    // A tall screen needs more distance to show the same width.
    const back = narrow && !desktop ? (games ? 1.4 : 2) : width / height < 1 ? 1.18 : 1;
    const at = new T.Vector3(...view.at);
    const from = new T.Vector3(...view.from).sub(at).multiplyScalar(back).add(at);
    position.lerp(from, ease);
    look.lerp(at, ease);
    this.shift += ((narrow ? 0 : view.shift) - this.shift) * ease;
    camera.position.set(position.x + this.eased.x * 0.28, position.y - this.eased.y * 0.14, position.z);
    camera.lookAt(look);
    const lift = desktop ? 0.17 : !narrow ? 0 : games ? 0.1 : view === VIEWS.signin ? 0.25 : 0.205;
    camera.setViewOffset(width, height, -this.shift * width, lift * height, width, height);
  }

  /** On a slow graphics card the picture gets coarser first, then it stops moving. */
  private judgeSpeed(passed: number): void {
    if (!this.moves || (this.options.framesPerSecond ?? 60) < 60) return;
    this.slowness.push(passed);
    const count = this.slowness.length;
    if (count < JUDGED_FRAMES && (count < 5 || this.slowness.reduce((sum, ms) => sum + ms, 0) < JUDGED_MS)) return;
    const middle = this.slowness.sort((a, b) => a - b)[Math.floor(count / 2)];
    this.slowness = [];
    if (middle < SLOW_FRAME_MS) return;
    if (this.pixelRatio > 1) {
      this.pixelRatio = 1;
      this.bloom.enabled = false;
      this.fit();
    } else {
      this.setEffects('still');
    }
  }

  private fit(): void {
    const box = this.options.canvas.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return;
    this.width = box.width;
    this.height = box.height;
    const ratio = Math.min(devicePixelRatio, this.pixelRatio);
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.renderer.setSize(box.width, box.height, false);
    this.composer.setSize(box.width, box.height);
    this.camera.aspect = box.width / box.height;
    this.camera.updateProjectionMatrix();
    this.wake(SETTLE_MS);
  }

  private onCanvas(point: T.Vector3): [number, number] {
    const { x, y } = point.clone().project(this.camera);
    return [((x + 1) / 2) * this.width, ((1 - y) / 2) * this.height];
  }

  private addLights(): void {
    const key = new T.SpotLight('#fff', 60, 14, 0.42, 0.9, 1.6);
    key.position.set(2.6, 5.6, 3.6);
    key.target.position.set(0, 0.9, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0006;
    key.shadow.radius = 6;
    this.rim.position.set(-4, 3.6, -4.6);
    this.rim.target.position.set(0, 1, 0);
    const shelfKey = new T.SpotLight('#fff', 52, 16, 0.6, 1, 1.5);
    shelfKey.position.set(SHELF_X + 1.5, 5.5, 5.5);
    shelfKey.target.position.set(SHELF_X, 1, 0);
    for (const light of [key, this.rim, shelfKey]) this.scene.add(light, light.target);
  }

  private listen(): void {
    const { canvas, onPick } = this.options;
    const { signal } = this.cleanUp;
    const nudge = () => {
      if (this.moves && !this.view.rests) this.wake();
    };
    const follow = ({ clientX, clientY, pointerType }: PointerEvent) => {
      if (!this.moves || this.view.rests || pointerType === 'touch') return;
      this.pointer = { x: (clientX / innerWidth) * 2 - 1, y: (clientY / innerHeight) * 2 - 1 };
      this.wake();
    };
    addEventListener('pointermove', follow, { signal, passive: true });
    for (const name of ['keydown', 'scroll', 'pointerdown'] as const) addEventListener(name, nudge, { signal, passive: true, capture: true });
    document.addEventListener('visibilitychange', () => document.hidden || this.wake(), { signal });
    CALM.addEventListener('change', () => this.setEffects(this.effects), { signal });
    if (!onPick) return;
    const pick = ({ clientX, clientY }: MouseEvent) => {
      const index = this.caseAt(clientX, clientY);
      if (index >= 0) onPick(index);
    };
    const point = ({ clientX, clientY }: MouseEvent) => {
      canvas.style.cursor = this.caseAt(clientX, clientY) >= 0 ? 'pointer' : '';
    };
    canvas.addEventListener('click', pick, { signal });
    canvas.addEventListener('pointermove', point, { signal });
  }

  private caseAt(clientX: number, clientY: number): number {
    if (!this.shelf.group.visible) return -1;
    const box = this.options.canvas.getBoundingClientRect();
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), this.camera);
    return this.shelf.hit(ray);
  }
}
