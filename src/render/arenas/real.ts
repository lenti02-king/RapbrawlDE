// All-round arenas (D54, PO: "änder komplett die Maps", free assets): a photographed 360-degree place (Poly Haven, CC0)
// projected onto its real floor and surroundings, real 3D props and a crowd in front of it. Everything - lights
// included - hangs in `group`, so the view can turn and move the place under the fight axis (free roam).
import * as THREE from 'three';
import { fetchGltf } from '../glbRig';
import type { ArenaLike } from './hinterhof';
import { cullShader, type CullUniforms, type Spot, Spectators } from './spectators';

const BASE = 'assets/arena/real/';

interface LampDef {
  /** position in the arena (meters), colour, intensity */
  p: [number, number, number];
  c: number;
  i: number;
  shadow?: boolean;
}
export interface RealArenaDef {
  id: string;
  /** Eye height of the photo above its floor (meters; a little more than real = a slightly bigger place). */
  eye: number;
  /** Where the fighting area lies in the place (meters from the photographer). */
  mid: [number, number];
  /** Wall feet around the place, clockwise: [azimuth in the photo, angle below the horizon]. */
  walls: [number, number][];
  /** Photo grading: brightness, tint, and how strongly the edge of the fighting area falls into the dark. */
  gain: number;
  tint: number;
  sat: number;
  falloff: number;
  glow: number;
  sky: [number, number, number];
  lamps: LampDef[];
  /** Props around the fighting area: [id, x, z, yaw degrees, scale?, height off the floor?] (arena meters). */
  props: [string, number, number, number, number?, number?][];
  /** Share of the places around the area where somebody stands. */
  crowd: number;
  shadow: number;
  look: { toneMapping: THREE.ToneMapping; bloomThreshold: number; bloomStrength: number; bloomRadius: number; exposure: number; saturation: number; contrast: number };
}

const LOOK = { toneMapping: THREE.ACESFilmicToneMapping as THREE.ToneMapping, bloomThreshold: 1.5, bloomStrength: 0.22, bloomRadius: 0.35, exposure: 1.0, saturation: 1.08, contrast: 1.12 };

export const REAL_ARENAS: Record<string, RealArenaDef> = {
  halle: {
    id: 'halle', eye: 2.0, mid: [0, 0], gain: 0.8, tint: 0xf2f6ff, sat: 0.95, falloff: 0.6, glow: 1.6, shadow: 0.6,
    walls: [[0, 6.5], [17, 9], [23, 10.6], [66, 13.5], [96, 11], [97, 11.5], [128, 16.5], [137, 11], [137.1, 9.5], [149.8, 9.5], [149.9, 14], [160, 12.5], [183, 10], [183.1, 6.2], [207, 5], [217, 5.8], [262, 4.7], [287.5, 3.6], [287.6, 11], [292.6, 11], [292.7, 2.6], [317, 2.6], [318, 3.3], [332.6, 3.3], [332.7, 14.8], [345.6, 14.8], [345.7, 3.4], [349, 3.8]],
    sky: [0xc8d6ea, 0x4a4238, 0.55],
    lamps: [{ p: [2, 7, 3], c: 0xfff0d8, i: 2.6, shadow: true }, { p: [-7, 4, -6], c: 0x9fc4ff, i: 1.7 }, { p: [7, 4, -6], c: 0xffb46a, i: 1.3 }],
    crowd: 0.8,
    props: [
      ['concrete_road_barrier_02', -2.4, -4.7, 4], ['concrete_road_barrier_02', -0.7, -4.75, -3], ['concrete_road_barrier_02', 2.6, -4.7, 2],
      ['concrete_road_barrier_02', -4.75, 1.6, 88], ['concrete_road_barrier_02', -4.7, -0.2, 93], ['concrete_road_barrier_02', 4.75, -1.5, 91], ['concrete_road_barrier_02', 4.7, 2.2, 86],
      ['concrete_road_barrier_02', 1.0, 4.75, 1], ['concrete_road_barrier_02', -2.2, 4.7, -4],
      ['Barrel_01', 4.6, -4.5, 20], ['barrel_03', 5.2, -4.2, 0], ['barrel_stove', -4.7, -4.4, 40], ['Barrel_01', -4.6, 4.5, 0], ['old_tyre', 4.4, 4.5, 30, 1, 0.3], ['wooden_crate_02', 5.0, 4.0, 15],
      ['cardboard_box_01', -5.1, 3.7, 40], ['portable_generator', 0.95, -4.8, 170], ['trashbag', -5.0, -3.7, 10],
    ],
    look: LOOK,
  },
  parkhaus: {
    id: 'parkhaus', eye: 2.0, mid: [0, 0], gain: 0.8, tint: 0xf0f6ec, sat: 1.0, falloff: 0.58, glow: 1.2, shadow: 0.6,
    walls: [[0, 4], [14, 2.6], [26, 2.6], [45, 3.8], [53.8, 4.5], [53.9, 11.8], [62.3, 11.6], [62.4, 6], [65.8, 6.2], [65.9, 10.8], [83.5, 13], [92.4, 8.5], [92.5, 6.8], [120.4, 7], [120.5, 17.3], [133.7, 16.8], [133.8, 11.6], [150.4, 10], [150.5, 5.5], [166, 4.5], [166.1, 8.3], [172.8, 8.3], [172.9, 3.5], [195, 2.6], [205, 2.6], [222, 3.4], [229.6, 4], [229.7, 7.7], [235.8, 7.7], [235.9, 4.5], [255.2, 5.3], [255.3, 9], [267.9, 9], [268, 13.7], [278.2, 13.7], [278.3, 6], [297, 6.2], [317, 5.9], [317.1, 6.6], [326.8, 8], [326.9, 10.2], [333.7, 10.2], [333.8, 7.9], [338.5, 7.4], [338.6, 4.6], [344, 4]],
    sky: [0xc8dcc4, 0x3c4030, 0.55],
    lamps: [{ p: [-2, 7, 3], c: 0xf4ffe6, i: 2.5, shadow: true }, { p: [-7, 3, -6], c: 0xffd23c, i: 1.5 }, { p: [7, 4, -5], c: 0x8fd0ff, i: 1.5 }],
    crowd: 0.62,
    props: [
      ['concrete_road_barrier_02', -1.6, -4.75, 2], ['concrete_road_barrier_02', 1.9, -4.7, -4], ['concrete_road_barrier_02', 4.75, 0.4, 90], ['concrete_road_barrier_02', -4.75, -1.0, 92], ['concrete_road_barrier_02', -4.7, 2.4, 87], ['concrete_road_barrier_02', 0.4, 4.75, 3],
      ['boombox', 1.9, -4.7, 176, 1, 1.1], ['old_tyre', -4.4, -4.5, 10, 1, 0.3], ['old_tyre', 4.5, 4.3, 70, 1, 0.3], ['metal_tool_chest', 4.7, -4.3, -45], ['trashbag', -4.6, 4.5, 0], ['trashbag', -5.1, 4.1, 80], ['plastic_crate_02', 4.7, 2.6, 20],
    ],
    look: LOOK,
  },
  altstadt: {
    id: 'altstadt', eye: 2.2, mid: [0.2, 0.6], gain: 0.72, tint: 0xfff0e4, sat: 0.85, falloff: 0.55, glow: 1.8, shadow: 0.55,
    walls: [[0, 15.8], [12, 16.5], [22, 11], [30, 7.5], [36, 4], [43, 2.6], [46, 3], [55, 7], [68, 12.5], [97, 20.5], [135, 11.5], [146, 8.5], [155, 4.5], [164, 2.8], [169, 3], [173.4, 8], [173.5, 15.3], [185, 15], [197, 13.5], [214, 11], [214.5, 17], [218, 18.6], [234, 19.2], [241, 10.5], [250, 4.5], [256, 4], [262, 7], [280, 10.5], [294.5, 12.3], [294.6, 20], [303, 28], [312, 27.3], [348, 23.4], [352.5, 19.5], [352.6, 13], [356, 15]],
    sky: [0x7a88c8, 0x5a3c18, 0.5],
    lamps: [{ p: [3, 7, 4], c: 0xffc27a, i: 2.5, shadow: true }, { p: [-7, 5, -5], c: 0x6f9cff, i: 2.0 }, { p: [7, 4, -6], c: 0xff9a40, i: 1.6 }],
    crowd: 0.6,
    props: [
      ['barrel_stove', -4.5, -4.3, 0], ['trashbag', 4.6, 2.6, 0], ['trashbag', 4.9, 2.1, 100], ['cardboard_box_01', 4.5, 3.2, 30], ['plastic_crate_02', -4.6, 1.2, 15], ['plastic_monobloc_chair_01', -4.7, 0.3, 80], ['boombox', -4.6, 1.2, 80, 1, 0.33], ['utility_box_02', 4.7, -2.0, -90],
    ],
    look: LOOK,
  },
  deck: {
    id: 'deck', eye: 2.0, mid: [0.6, 1.0], gain: 0.85, tint: 0xffffff, sat: 1.15, falloff: 0.45, glow: 1.6, shadow: 0.55,
    walls: [[0, 3], [15, 2.6], [38, 2.6], [50, 7.4], [123.4, 20.6], [123.5, 2.6], [150, 2.6], [170, 2.8], [180, 3.6], [200, 4.3], [215, 4.4], [238.4, 4], [238.5, 5], [254, 5.6], [261.8, 5], [290, 5], [320, 4.6], [340, 3.8]],
    sky: [0x9c86d8, 0x4a4636, 0.6],
    lamps: [{ p: [-3, 7, 4], c: 0xf2ffd8, i: 2.3, shadow: true }, { p: [-7, 4, -6], c: 0xff7ab0, i: 1.8 }, { p: [7, 4, -5], c: 0x8f9cff, i: 1.7 }],
    crowd: 0.7,
    props: [
      ['concrete_road_barrier_02', -2.5, -4.75, 3], ['concrete_road_barrier_02', 2.8, -4.7, -2], ['concrete_road_barrier_02', -4.75, 0.8, 90], ['concrete_road_barrier_02', 4.75, 1.4, 88], ['concrete_road_barrier_02', -0.6, 4.75, 0],
      ['exterior_aircon_unit', 4.8, -4.4, -40], ['barrel_03', -4.6, -4.5, 0], ['plastic_monobloc_chair_01', 4.7, -0.6, -80], ['plastic_monobloc_chair_01', 4.8, -1.5, -100], ['boombox', -4.75, 0.8, 90, 1, 1.1], ['portable_generator', -4.7, 4.4, 45], ['old_tyre', 4.5, 4.4, 0, 1, 0.3],
    ],
    look: LOOK,
  },
};

const SURROUND_VERT = /* glsl */ `
  varying vec3 vP;
  attribute vec4 aSrc;
  varying vec4 vS;
  void main() { vP = position; vS = aSrc; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// The photo is projected from the photographer's eye onto a floor and upright walls that stand where the real ones
// stood (def.walls), so floor and walls keep their shape when the camera walks around.
const SURROUND_FRAG = /* glsl */ `
  uniform sampler2D map;
  uniform float uEye, uGain, uSat, uFall, uDim, uGlow;
  uniform vec3 uTint;
  uniform vec2 uMid;
  varying vec3 vP;
  varying vec4 vS;
  void main() {
    vec3 q = normalize(vS.xyz - vec3(0.0, uEye, 0.0));
    vec2 uv = vec2(atan(q.z, q.x) * 0.15915494 + 0.5, asin(clamp(q.y, -1.0, 1.0)) * 0.31830989 + 0.5);
    vec3 col = texture2D(map, uv).rgb;
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l), col, uSat) * uTint * uGain;
    // deeper blacks, and the place falls off into the dark away from the fight; only lamps stay bright
    col *= mix(0.55, 1.0, smoothstep(0.0, 0.35, l));
    float lamp = smoothstep(0.7, 1.0, l);
    float away = smoothstep(3.0, 13.0, length(vP.xz - uMid) + max(0.0, vP.y - 1.0) * 1.2);
    col *= mix(1.0 - uFall * away, 1.0, lamp) * (1.0 + uGlow * lamp);
    col *= vS.w;
    gl_FragColor = vec4(col * (1.0 - 0.72 * uDim), 1.0);
  }
`;

/** Wall feet as [azimuth in the photo (degrees), angle below the horizon] -> floor plan points (meters). */
function plan(def: RealArenaDef): THREE.Vector2[] {
  return def.walls.map(([az, dep]) => {
    const r = def.eye / Math.tan((Math.max(2.6, dep) * Math.PI) / 180);
    const t = ((az - 180) * Math.PI) / 180;
    return new THREE.Vector2(Math.cos(t) * r, Math.sin(t) * r);
  });
}

function surround(def: RealArenaDef): THREE.BufferGeometry {
  const P = plan(def);
  const pos: number[] = [];
  /** Where each point's photo pixels come from (xyz) and its brightness (w). */
  const src: number[] = [];
  const idx: number[] = [];
  const F = 60;
  pos.push(-F, 0, -F, F, 0, -F, F, 0, F, -F, 0, F);
  src.push(-F, 0, -F, 1, F, 0, -F, 1, F, 0, F, 1, -F, 0, F, 1);
  idx.push(0, 2, 1, 0, 3, 2);
  const wall = (p: THREE.Vector2, q: THREE.Vector2, sp: THREE.Vector2, sq: THREE.Vector2, w: number) => {
    const k = pos.length / 3;
    pos.push(p.x, 0, p.y, q.x, 0, q.y, q.x, 40, q.y, p.x, 40, p.y);
    src.push(sp.x, 0, sp.y, w, sq.x, 0, sq.y, w, sq.x, 40, sq.y, w, sp.x, 40, sp.y, w);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3); // seen from inside; from outside the wall is not drawn
  };
  const n = P.length;
  P.forEach((p, i) => {
    const q = P[(i + 1) % n];
    const len = p.distanceTo(q);
    // distance of the eye from the wall's line: small = the photographer looked along it
    const facing = Math.abs(p.x * q.y - p.y * q.x) / len / Math.min(p.length(), q.length());
    if (facing > 0.12) return wall(p, q, p, q, 1);
    // sides of pillars and corners were seen only edge-on: they mirror the neighbouring front, a little darker
    const near = p.length() < q.length();
    const c = near ? p : q;
    const far = near ? q : p;
    const other = near ? P[(i - 1 + n) % n] : P[(i + 2) % n];
    const step = c.distanceTo(other);
    for (let d = 0, k = 0; d < len - 0.01 && k < 40; d += step, k++) {
      const e = Math.min(len, d + step);
      const a = c.clone().lerp(far, d / len);
      const b = c.clone().lerp(far, e / len);
      const sa = k % 2 ? other : c;
      const sb = (k % 2 ? other : c).clone().lerp(k % 2 ? c : other, (e - d) / step);
      if (near) wall(a, b, sa, sb, 0.6);
      else wall(b, a, sb, sa, 0.6);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSrc', new THREE.Float32BufferAttribute(src, 4));
  g.setIndex(idx);
  return g;
}

export class RealArena implements ArenaLike {
  readonly group = new THREE.Group();
  readonly roam = true;
  readonly ready: Promise<void>;
  readonly look: RealArenaDef['look'];
  private lights: THREE.Light[] = [];
  /** The photographed place, shifted so the fighting area lies around the group's origin. */
  private place = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private cullU: CullUniforms = { uCullDir: { value: new THREE.Vector2(0, 1) }, uCullMid: { value: new THREE.Vector2() } };
  private people = new Spectators();
  private flash = 0;
  private dim = 0;
  private hype = 0;

  constructor(scene: THREE.Scene, id: string, private quality: 'low' | 'medium' | 'high') {
    const def = REAL_ARENAS[id];
    this.look = def.look;
    scene.background = new THREE.Color(0x050507);
    scene.fog = null;
    scene.add(this.group);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: null },
        uEye: { value: def.eye }, uMid: { value: new THREE.Vector2(...def.mid) }, uGlow: { value: def.glow },
        uGain: { value: def.gain }, uSat: { value: def.sat }, uFall: { value: def.falloff }, uDim: { value: 0 },
        uTint: { value: new THREE.Color(def.tint) },
      },
      vertexShader: SURROUND_VERT,
      fragmentShader: SURROUND_FRAG,
    });
    const dome = new THREE.Mesh(surround(def), this.mat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.place.position.set(-def.mid[0], 0, -def.mid[1]);
    this.place.add(dome);
    this.group.add(this.place);
    this.buildLights(def);
    this.ready = this.load(def).catch((e) => console.warn(`[arena] ${id} failed to load`, e));
  }

  private buildLights(def: RealArenaDef): void {
    const low = this.quality === 'low';
    const add = (l: THREE.Light) => {
      l.userData.base = l.intensity;
      this.lights.push(l);
      this.group.add(l);
    };
    add(new THREE.HemisphereLight(def.sky[0], def.sky[1], def.sky[2] * (low ? 1.8 : 1)));
    for (const L of def.lamps) {
      const d = new THREE.DirectionalLight(L.c, L.i);
      d.position.set(...L.p);
      this.group.add(d.target);
      if (L.shadow && !low) {
        d.castShadow = true;
        d.shadow.mapSize.setScalar(this.quality === 'high' ? 2048 : 1024);
        const c = d.shadow.camera;
        c.left = c.bottom = -7.5;
        c.right = c.top = 7.5;
        c.near = 0.5;
        c.far = 24;
        d.shadow.bias = -0.0004;
        d.shadow.normalBias = 0.03;
      }
      add(d);
    }
    const catcher = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.ShadowMaterial({ opacity: def.shadow, depthWrite: false }));
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = 0.004;
    catcher.receiveShadow = true;
    catcher.renderOrder = -5;
    this.group.add(catcher);
  }

  private async load(def: RealArenaDef): Promise<void> {
    const tl = new THREE.TextureLoader();
    const photo = tl.loadAsync(`${BASE}${def.id}${this.quality === 'high' ? '' : '.m'}.jpg`).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      this.mat.uniforms.map.value = t;
    });
    const spots = this.places(def);
    this.group.add(this.people.group);
    const tint = new THREE.Color(1, 1, 1).lerp(new THREE.Color(def.lamps[0].c), 0.4);
    await Promise.all([photo, this.loadProps(def), this.people.load(BASE, spots, this.cullU, tint)]);
  }

  /** Two loose rows of people around the square, inside the walls and not inside a prop. */
  private places(def: RealArenaDef): Spot[] {
    const poly = plan(def).map((p) => new THREE.Vector2(p.x - def.mid[0], p.y - def.mid[1]));
    const free = (x: number, z: number) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i];
        const b = poly[j];
        if (a.y > z !== b.y > z && x < ((b.x - a.x) * (z - a.y)) / (b.y - a.y) + a.x) inside = !inside;
        const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.y) * (b.y - a.y)) / Math.max(1e-6, a.distanceToSquared(b))));
        if (Math.hypot(a.x + (b.x - a.x) * t - x, a.y + (b.y - a.y) * t - z) < 0.4) return false;
      }
      return inside && !def.props.some((p) => Math.hypot(p[1] - x, p[2] - z) < 0.55);
    };
    let seed = def.id.length * 7919 + def.id.charCodeAt(0);
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0), seed / 4294967296);
    const out: Spot[] = [];
    const rows = this.quality === 'low' ? [5.45] : [5.4, 6.15];
    rows.forEach((d, row) => {
      for (let side = 0; side < 4; side++)
        for (let u = -d + 0.2; u < d - 0.2; u += 0.72) {
          const along = u + (rnd() - 0.5) * 0.3 + row * 0.35;
          const off = d + (rnd() - 0.5) * 0.35;
          const [x, z] = side === 0 ? [along, -off] : side === 1 ? [off, along] : side === 2 ? [-along, off] : [-off, -along];
          if (rnd() < def.crowd * (row ? 0.75 : 1) && free(x, z)) out.push({ x, z, yaw: Math.atan2(-x, -z) });
        }
    });
    // shuffled: neighbours are different people
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  private async loadProps(def: RealArenaDef): Promise<void> {
    const ids = [...new Set(def.props.map((p) => p[0]))];
    const models = new Map(await Promise.all(ids.map(async (id) => [id, await fetchGltf(`${BASE}props/${id}`)] as const)));
    for (const [id, x, z, yaw, scale = 1, y = 0] of def.props) {
      const src = models.get(id);
      if (!src) continue;
      const o = src.scene.clone(true);
      o.position.set(x, y, z);
      o.rotation.y = (yaw * Math.PI) / 180;
      o.scale.multiplyScalar(scale);
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = m.receiveShadow = this.quality !== 'low';
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        const at = new THREE.Vector2(x, z);
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uAt = { value: at };
          cullShader(sh, this.cullU, 'uAt');
          sh.vertexShader = `uniform vec2 uAt;\n${sh.vertexShader}`;
        };
        m.material = mat;
      });
      this.group.add(o);
    }
  }

  cull(cam: THREE.Vector3, mid: THREE.Vector3): void {
    this.cullU.uCullDir.value.set(cam.x - mid.x, cam.z - mid.z).normalize();
    this.cullU.uCullMid.value.set(mid.x, mid.z);
  }

  update(time: number, beat: number): void {
    this.flash = Math.max(0, this.flash - 0.04);
    const pulse = Math.pow(1 - (beat % 1), 3);
    for (const l of this.lights) l.intensity = (l.userData.base as number) * (1 - this.dim * 0.55) * (1 + 0.04 * pulse + 0.25 * this.flash + 0.06 * this.hype);
    this.mat.uniforms.uDim.value = this.dim;
    this.people.update(time, beat, 0.15 + this.hype * 0.45 + this.flash, this.dim);
  }
  setDim(d: number): void {
    this.dim = d;
  }
  pulse(amount = 1): void {
    this.flash = Math.min(1, this.flash + amount);
  }
  setHype(h: number): void {
    this.hype = h;
  }
}
