import * as T from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

/** Soft boxes around the scene that only show as reflections on metal and glass. */
export function studioLight(renderer: T.WebGLRenderer): T.Texture {
  const studio = new T.Scene();
  studio.add(new T.Mesh(new T.BoxGeometry(30, 30, 30), new T.MeshBasicMaterial({ color: '#05060a', side: T.BackSide })));
  const boxes: [width: number, height: number, x: number, y: number, z: number, power: number, tint: string][] = [
    [9, 3, 0, 9, 1, 9, '#ffffff'],
    [1.1, 11, 9, 2, 5, 11, '#dfe9ff'],
    [0.7, 10, -8, 2, 7, 7, '#e8eeff'],
    [5, 1, 6, 5, -8, 8, '#ffffff'],
    [12, 0.5, 0, -1, 10, 1.4, '#ffffff'],
  ];
  for (const [width, height, x, y, z, power, tint] of boxes) {
    const color = new T.Color(tint).multiplyScalar(power);
    const light = new T.Mesh(new T.PlaneGeometry(width, height), new T.MeshBasicMaterial({ color, side: T.DoubleSide }));
    light.position.set(x, y, z);
    light.lookAt(0, 0, 0);
    studio.add(light);
  }
  const generator = new T.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(studio, 0.02);
  generator.dispose();
  return texture;
}

/** Values that the floor and the wall share. */
export interface StudioUniforms {
  [name: string]: T.IUniform;
  uAcc: { value: T.Color };
  uBase: { value: T.Color };
  uPow: { value: number };
  uAim: { value: T.Vector3 };
}

/** A soft glow low on the wall behind whatever the camera looks at. */
const WALL = `vec3 wall(vec3 dir){
  vec2 f=normalize(uAim.xz);vec2 q=normalize(dir.xz+1e-5);
  float az=acos(clamp(dot(f,q),-1.,1.));float el=max(dir.y,0.);
  float shine=exp(-pow(az/.62,2.))*exp(-pow((el-.06)/.2,2.));
  float line=exp(-pow(az/.8,2.))*exp(-pow(el/.045,2.));
  return uBase+uAcc*(shine*.052+line*.05)*uPow;}`;
const NOISE = 'float noise(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}';

/** The wall is a big sphere around the camera. A little noise hides the steps in the dark gradient. */
export function makeWall(uniforms: StudioUniforms): T.Mesh {
  const material = new T.ShaderMaterial({
    uniforms,
    depthWrite: false,
    side: T.BackSide,
    vertexShader: 'varying vec3 vW;void main(){vW=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}',
    fragmentShader: `uniform vec3 uAcc,uBase,uAim;uniform float uPow;varying vec3 vW;${NOISE}${WALL}
      void main(){gl_FragColor=vec4(max(wall(normalize(vW-cameraPosition))+(noise(gl_FragCoord.xy)-.5)*.004,0.),1.);}`,
  });
  const wall = new T.Mesh(new T.SphereGeometry(45, 48, 32), material);
  wall.renderOrder = -1;
  return wall;
}

/** A dark floor with a blurred reflection, sharper close to the things that stand on it. */
export function makeFloor(uniforms: StudioUniforms, shelfX: number): Reflector {
  const floor = new Reflector(new T.PlaneGeometry(110, 70), {
    textureWidth: 1024,
    textureHeight: 640,
    clipBias: 0.001,
    shader: {
      name: 'SoftFloor',
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        uAcc: { value: null },
        uBase: { value: null },
        uPow: { value: 1 },
        uAim: { value: null },
      },
      vertexShader: `uniform mat4 textureMatrix;varying vec4 vUv;varying vec3 vW;
        void main(){vUv=textureMatrix*vec4(position,1.);vW=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D tDiffuse;uniform vec3 uAcc,uBase,uAim;uniform float uPow;varying vec4 vUv;varying vec3 vW;${WALL}${NOISE}
        void main(){
          vec2 uv=vUv.xy/vUv.w;
          float d=min(length(vW.xz),length(vW.xz-vec2(${shelfX.toFixed(1)},0.)));
          vec3 c=vec3(0.);float w=0.;float spread=.0035+.0045*smoothstep(.8,4.,vW.z);float turn=noise(gl_FragCoord.xy)*6.283;
          for(int i=0;i<14;i++){float f=float(i);float a=f*2.4+turn;float r=sqrt((f+.5)/14.);
            vec2 o=vec2(cos(a)*.7,sin(a)*1.7)*r*spread;float k=1.-r*.5;
            c+=min(texture2D(tDiffuse,uv+o).rgb,vec3(3.))*k;w+=k;}
          c/=w;
          vec3 pool=uAcc*(.07*exp(-d*d*.16)+.012*exp(-d*.28))*uPow;
          vec3 dir=normalize(vW-cameraPosition);
          vec3 near=uBase*.55+c*.38*exp(-d*.13)+pool;
          gl_FragColor=vec4(mix(near,wall(vec3(dir.x,0.,dir.z)),smoothstep(2.5,11.,d)),1.);}`,
    },
  });
  Object.assign((floor.material as T.ShaderMaterial).uniforms, uniforms);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(-8, 0, 3);
  return floor;
}
