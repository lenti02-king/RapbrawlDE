// Spectators of the all-round arenas (D54): MakeHuman people (CC0, tools/arena/crowd.py) frozen in two key poses each;
// the vertex shader swings between the poses on the beat. One instanced draw call per person model. Whoever stands
// between the camera and the fight dissolves (cull uniforms, shared with the props).
import * as THREE from 'three';

interface PersonData { act: string; n: number; a: string; b: string; na: string; nb: string; uv: string; i: string }
export interface Spot { x: number; z: number; yaw: number }

export interface CullUniforms {
  uCullDir: { value: THREE.Vector2 };
  uCullMid: { value: THREE.Vector2 };
}

const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

/** Dissolve for everything between the camera and the fight: `origin` = GLSL expression of the object's place (arena xz). */
export function cullShader(shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> }, u: CullUniforms, origin: string): void {
  Object.assign(shader.uniforms, u);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform vec2 uCullDir, uCullMid;\nvarying float vCull;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n vCull = 1.0 - smoothstep(0.9, 1.7, dot((${origin}) - uCullMid, uCullDir));`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vCull;')
    // the fighters' coloured rim lights would dye the people and props behind them: here they count mostly as brightness
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      vec3 irr = reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(0.01));
      reflectedLight.directDiffuse = mix(vec3(dot(irr, vec3(0.2126, 0.7152, 0.0722))), irr, 0.3) * 0.75 * diffuseColor.rgb;`)
    .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vCull < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= vCull) discard;');
}

export class Spectators {
  readonly group = new THREE.Group();
  private u = { uBeat: { value: 0 }, uTime: { value: 0 }, uWild: { value: 0 } };
  readonly mats: THREE.MeshLambertMaterial[] = [];
  private wild = 0;

  async load(base: string, spots: Spot[], cull: CullUniforms, tint: THREE.Color): Promise<void> {
    const [data, tex] = await Promise.all([
      fetch(`${base}crowd.json`).then((r) => r.json() as Promise<{ range: number; people: PersonData[] }>),
      new THREE.TextureLoader().loadAsync(`${base}crowd.webp`),
    ]);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshLambertMaterial({ map: tex, color: tint, alphaTest: 0.45, side: THREE.DoubleSide });
    mat.userData.base = tint.clone();
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 posB; attribute vec3 norB; attribute vec2 aWho;\nuniform float uBeat, uTime, uWild; float swing;')
        .replace(
          '#include <beginnormal_vertex>',
          `// everyone moves on the beat, some on every second one, none exactly together; hits and hype make it wilder
           float ph = uBeat * (aWho.y > 0.5 ? 6.2831853 : 3.1415927) + aWho.x * 2.2;
           float lazy = 0.5 + 0.5 * sin(uTime * 1.3 + aWho.x * 40.0);
           swing = clamp((0.5 + 0.5 * cos(ph)) * mix(0.45 + 0.4 * lazy, 1.0, uWild), 0.0, 1.0);
           vec3 objectNormal = normalize(mix(norB, normal, swing));`,
        );
      cullShader(sh, cull, '(instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz');
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = mix(posB, position, swing);\n transformed.y += 0.05 * uWild * swing;\n transformed.xz += 0.012 * vec2(sin(uTime * 0.9 + aWho.x * 30.0), cos(uTime * 0.7 + aWho.x * 20.0));`);
    };
    this.mats.push(mat);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    data.people.forEach((p, k) => {
      const mine = spots.filter((_, i) => i % data.people.length === k);
      if (!mine.length) return;
      const g = new THREE.InstancedBufferGeometry();
      const pos = (s: string) => new THREE.BufferAttribute(Float32Array.from(new Int16Array(bytes(s)), (v) => (v / 32767) * data.range), 3);
      g.setAttribute('position', pos(p.a));
      g.setAttribute('posB', pos(p.b));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bytes(p.na)), 3, true));
      g.setAttribute('norB', new THREE.BufferAttribute(new Int8Array(bytes(p.nb)), 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bytes(p.uv)), 2, true));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(p.i)), 1));
      const who = new Float32Array(mine.length * 2);
      const mesh = new THREE.InstancedMesh(g, mat, mine.length);
      mine.forEach((s, i) => {
        const r = Math.abs(Math.sin(s.x * 12.9898 + s.z * 78.233) * 43758.5453) % 1;
        const sc = 0.96 + 0.08 * r;
        m4.compose(new THREE.Vector3(s.x, 0, s.z), q.setFromAxisAngle(up, s.yaw + (r - 0.5) * 0.5), new THREE.Vector3(sc, sc, sc));
        mesh.setMatrixAt(i, m4);
        // clothes and skin in slightly different light: repeats of one model do not read as twins
        mesh.setColorAt(i, new THREE.Color().setHSL(r, 0.25, 0.62 + 0.3 * ((r * 7) % 1)));
        who.set([r, (r * 13) % 1], i * 2);
      });
      g.setAttribute('aWho', new THREE.InstancedBufferAttribute(who, 2));
      mesh.frustumCulled = false;
      this.group.add(mesh);
    });
  }

  update(time: number, beat: number, excitement: number, dim: number): void {
    this.wild += (Math.min(1, excitement) - this.wild) * 0.08;
    this.u.uTime.value = time;
    this.u.uBeat.value = beat % 2;
    this.u.uWild.value = this.wild;
    for (const m of this.mats) m.color.copy(m.userData.base as THREE.Color).multiplyScalar(1 - dim * 0.6);
  }
}
