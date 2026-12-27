// Real character models (glTF/GLB with a humanoid skeleton, e.g. Mixamo auto-rig) driven by the
// game's existing pose system. Every pose is first applied to an invisible procedural reference
// rig; each mapped bone then copies the reference joint's rotation *change* from rest
// (world-space delta), after aligning the model's rest pose (T/A-pose) to the reference rest pose
// (arms down). So all move clips, cinematics, intros and wins work unchanged on imported models.
import * as THREE from 'three';
import { NATIVE_REST, nativeClip } from './anims/native';
import { NativeDriver, newPose, sampleNative } from './native';
import { NativeAnimator, type NativeFrame } from './nativeAnimator';
import { isPhone, limitTextures, texLimit } from './textureBudget';
import { detectQuality } from './post';
import { addOutline, INK, lookFor, pbrFrom, rimUniforms, toonFrom, type RimUniforms } from './cel';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { JOINTS, JOINT_INDEX, type JointName, LIMB_STRETCH, POSE_LEN, type Rig, S_SQ, squashScale } from './rig';

/** Structural rig interface used by the view, cinematics and specials. */
export interface CharacterRig {
  readonly root: THREE.Group;
  readonly body: THREE.Object3D;
  readonly joints: Record<JointName, THREE.Object3D>;
  readonly props: Record<string, THREE.Object3D>;
  apply(p: Float32Array, facing: number): void;
  setFlash(intensity: number, color?: THREE.ColorRepresentation): void;
}

/** Fraction of the full fist curl applied to finger bones (models from tools/meshy/skin.py). The two-bone finger
 *  rig closes the modelle-3 hands cleanly at 0.75 (D43; the older sculpts crumpled above 0.4). */
const FIST_CURL = 0.75;
/** Extra curl when the arm is extended (punch contact): a straight arm closes the hand into a tight fist. */
const FIST_STRIKE = 0.45;
/** Arm length relative to the sculpt (PO: arms looked oversized next to the body; the hands read better smaller too).
 *  Applied as upper-arm bone scale, so the whole arm chain shrinks toward the shoulder. */
const ARM_SCALE: Record<string, number> = {};
/** Test hook: ?blink=0..1 holds the eyelids at that closure. */
const BLINK_HOLD: number | null = (() => {
  if (typeof location === 'undefined') return null;
  const v = new URLSearchParams(location.search).get('blink');
  return v === null ? null : Number(v);
})();
/** Thumb fold across the fingers at a full fist (deg, per model: the sculpted thumbs point different ways). */
const THUMB_FOLD: Record<string, number> = {};

/** Humanoid bone names (Mixamo convention; prefixes like "mixamorig:" are ignored). */
const BONE_FOR: Partial<Record<JointName, string>> = {
  hips: 'Hips',
  spine: 'Spine',
  chest: 'Spine2',
  neck: 'Neck',
  head: 'Head',
  shL: 'LeftArm',
  elL: 'LeftForeArm',
  haL: 'LeftHand',
  shR: 'RightArm',
  elR: 'RightForeArm',
  haR: 'RightHand',
  thL: 'LeftUpLeg',
  knL: 'LeftLeg',
  ftL: 'LeftFoot',
  thR: 'RightUpLeg',
  knR: 'RightLeg',
  ftR: 'RightFoot',
};
/** Child used to measure each joint's rest direction (reference joint, model bone). */
const DIR_CHILD: Partial<Record<JointName, [JointName | null, string]>> = {
  shL: ['elL', 'LeftForeArm'],
  elL: ['haL', 'LeftHand'],
  haL: ['haL', 'LeftHand'], // same as forearm (hand continues the forearm)
  shR: ['elR', 'RightForeArm'],
  elR: ['haR', 'RightHand'],
  haR: ['haR', 'RightHand'],
  thL: ['knL', 'LeftLeg'],
  knL: ['ftL', 'LeftFoot'],
  thR: ['knR', 'RightLeg'],
  knR: ['ftR', 'RightFoot'],
  spine: ['chest', 'Spine2'],
  chest: ['neck', 'Neck'],
  neck: ['head', 'Head'],
};

const canon = (name: string) => name.replace(/^.*?(mixamorig\d*[:_]?)/i, '').replace(/^.*[:|]/, '');

export function findBones(scene: THREE.Object3D): Map<string, THREE.Bone> {
  const out = new Map<string, THREE.Bone>();
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) {
      const c = canon(o.name);
      if (!out.has(c)) out.set(c, o as THREE.Bone);
    }
  });
  return out;
}

export function isHumanoid(scene: THREE.Object3D): boolean {
  const b = findBones(scene);
  return ['Hips', 'Spine', 'Head', 'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg'].every((n) => b.has(n));
}

// ------------------------------------------------------------------ loading

const loaded = new Map<string, THREE.Object3D>();

/**
 * A self-contained `.gltf.json` (buffer as base64 data URI, scripts/glb-to-json.mjs) rebuilt as GLB bytes in memory.
 * Hosts with a strict CSP (the claude.ai Artifact: connect-src without data:) refuse GLTFLoader's fetch() of the
 * data URI, which silently dropped the models to the procedural fallback.
 */
function gltfJsonToGlb(text: string): ArrayBuffer | null {
  const json = JSON.parse(text) as { buffers?: { uri?: string; byteLength: number }[] };
  const uri = json.buffers?.[0]?.uri;
  if (!uri?.startsWith('data:')) return null;
  const raw = atob(uri.slice(uri.indexOf(',') + 1));
  const bin = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
  delete json.buffers![0].uri;
  json.buffers![0].byteLength = bin.length;
  const js = new TextEncoder().encode(JSON.stringify(json));
  const jpad = (4 - (js.length % 4)) % 4;
  const bpad = (4 - (bin.length % 4)) % 4;
  const total = 12 + 8 + js.length + jpad + 8 + bin.length + bpad;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, js.length + jpad, true);
  dv.setUint32(16, 0x4e4f534a, true); // JSON
  u8.set(js, 20);
  u8.fill(0x20, 20 + js.length, 20 + js.length + jpad);
  const o = 20 + js.length + jpad;
  dv.setUint32(o, bin.length + bpad, true);
  dv.setUint32(o + 4, 0x004e4942, true); // BIN
  u8.set(bin, o + 8);
  return out;
}

/**
 * GLTFLoader decodes embedded textures with ImageBitmapLoader, i.e. fetch(blob:), whenever createImageBitmap exists;
 * strict CSPs block that while <img> with blob: URLs is allowed. The loader picks its texture loader synchronously
 * inside parse(), so createImageBitmap is hidden only for that call.
 */
function parseWithImageElements(loader: GLTFLoader, buf: ArrayBuffer | string, path: string) {
  const g = globalThis as { createImageBitmap?: unknown };
  const saved = g.createImageBitmap;
  g.createImageBitmap = undefined;
  try {
    return loader.parseAsync(buf, path);
  } finally {
    g.createImageBitmap = saved;
  }
}

/**
 * Fetch and parse a glTF: `<base>.glb`, or a self-contained `<base>.gltf.json` for hosts that do not serve .glb
 * (scripts/glb-to-json.mjs). Safe under the Artifact CSP (see gltfJsonToGlb / parseWithImageElements).
 * Resolves null when neither file exists.
 */
export async function fetchGltf(base: string, exact?: string, mobile: boolean | 'high' = false): Promise<GLTF | null> {
  let url = '';
  let res: Response | null = null;
  const full = [`${base}.glb`, `${base}.gltf.json`];
  const m = [`${base}.m.glb`, `${base}.m.gltf.json`, ...full];
  // 'high': phones on HOCH - the full mesh with the textures already capped at 2K (<id>.h.glb, tools/meshy/texcap.py)
  for (const u of exact ? [exact] : mobile === 'high' ? [`${base}.h.glb`, `${base}.h.gltf.json`, ...m] : mobile ? m : full) {
    const r = await fetch(u).catch(() => null);
    const type = r?.headers.get('content-type') ?? '';
    if (r && r.ok && !type.includes('text/html')) {
      url = u;
      res = r;
      break;
    }
  }
  if (!res) return null;
  let buf: ArrayBuffer | string;
  if (url.endsWith('.json')) {
    const text = await res.text();
    buf = gltfJsonToGlb(text) ?? text;
  } else buf = await res.arrayBuffer();
  return parseWithImageElements(new GLTFLoader(), buf, url.replace(/[^/]*$/, ''));
}

/** Try to load `<base>/<id>.glb` for each fighter (missing files are fine: procedural fallback). */
export async function loadCharacterModels(
  ids: string[],
  base = 'assets/characters',
  overrides: Record<string, string> = {},
  onProgress?: (done: number) => void,
): Promise<string[]> {
  const ok: string[] = [];
  let done = 0;
  await Promise.all(
    ids.map(async (id) => {
      try {
        // phones / below 'high': the fighter's mobile copy (<id>.m.glb: 40k triangles, 2K colour, 1K normal map, S12) -
        // the 4K originals cost ~80 MB of decoding each before they were shrunk, and that spike starved the iPhone
        // (S17: phones on HOCH take <id>.h.glb where a fighter has one: full geometry, textures pre-shrunk to 2K)
        const small = texLimit('character') < 4096;
        const hd = small && isPhone() && detectQuality() === 'high';
        const gltf = await fetchGltf(`${base}/${id}`, overrides[id], hd ? 'high' : small);
        if (!gltf) return;
        if (!isHumanoid(gltf.scene)) {
          console.warn(`[models] ${id}: no humanoid skeleton (Mixamo bone names expected) — using placeholder`);
          return;
        }
        limitTextures(gltf.scene, texLimit('character'), hd); // phones: 4K -> 2K (D41)
        loaded.set(id, gltf.scene);
        ok.push(id);
      } catch (e) {
        console.warn(`[models] ${id}: failed to load — using placeholder`, e);
      } finally {
        onProgress?.(++done);
      }
    }),
  );
  return ok;
}

export function hasModel(id: string): boolean {
  return loaded.has(id);
}

// ------------------------------------------------------------------ retargeting rig

interface MapEntry {
  joint: JointName;
  bone: THREE.Bone;
  srcRestInv: THREE.Quaternion;
  alignedRest: THREE.Quaternion;
}

/** Frames since the last draw, set by the view (captures step the clock by hand); undefined = wall clock. */
export const FADE_CLOCK: { frames?: number } = {};
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _X = new THREE.Vector3(1, 0, 0);
const _Z = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _pa = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _pk = new THREE.Vector3();
const _ph = new THREE.Vector3();
const _tg = new THREE.Vector3();
const _u = new THREE.Vector3();
const _w = new THREE.Vector3();
const _n = new THREE.Vector3();
const _qf = new THREE.Quaternion();
const _qk = new THREE.Quaternion();
const _qd = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _qc = new THREE.Quaternion();
const _qe = new THREE.Quaternion();
const _Y = new THREE.Vector3(0, 1, 0);
const _ds = new THREE.Vector3();
const _de = new THREE.Vector3();
const smooth01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/** A mirrored rig (facing left: root scale.x < 0) decomposes into world quaternions conjugated by the mirror; a local
 *  rotation computed from them must be conjugated back: (x, y, z, w) -> (x, -y, -z, w). */
function unmirror(b: THREE.Object3D, q: THREE.Quaternion): THREE.Quaternion {
  if (b.parent!.matrixWorld.determinant() < 0) q.set(q.x, -q.y, -q.z, q.w);
  return q;
}
/** Rotate a bone by a world-space delta (true world axes, from world positions). */
function rotateWorld(b: THREE.Object3D, delta: THREE.Quaternion): void {
  b.parent!.getWorldQuaternion(_qp);
  b.getWorldQuaternion(_qk);
  b.quaternion.copy(unmirror(b, _qp.invert().multiply(_qk.premultiply(delta))));
}

export class GlbRig implements CharacterRig {
  readonly root = new THREE.Group();
  readonly body: THREE.Object3D;
  readonly joints = {} as Record<JointName, THREE.Object3D>;
  readonly props: Record<string, THREE.Object3D> = {};
  private model: THREE.Object3D;
  private fit = new THREE.Group();
  private order: THREE.Bone[] = [];
  private restLocal = new Map<THREE.Bone, THREE.Quaternion>();
  private byBone = new Map<THREE.Bone, MapEntry>();
  private hips: THREE.Bone;
  private hipsParentWorldInv = new THREE.Matrix4();
  private hipsParentQuat = new THREE.Quaternion();
  private hipsRestPos = new THREE.Vector3();
  private refHipsRest = new THREE.Vector3();
  private hipScale = 1;
  private materials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
  /** Rim light of this character (pbr look; the P2 blue in a mirror match). */
  readonly rim: RimUniforms = rimUniforms();
  private flashColor = new THREE.Color(1, 1, 1);
  private zero = new Float32Array(POSE_LEN);
  private world = new Map<THREE.Object3D, THREE.Quaternion>();
  private headPitch = new THREE.Quaternion();
  /** Finger/thumb bones curled into a fist (models rigged by tools/meshy/skin.py keep their sculpted open hands):
   *  rest rotation, curl angle (rad at full fist) and side (0 = left/far arm, 1 = right/near arm). */
  private fistBones = new Map<THREE.Object3D, { rest: THREE.Quaternion; ang: number; side: 0 | 1; fold?: number }>();
  private curlBase = FIST_CURL;
  /** Ground clamp: sole joints (ankles + toes) and their lowest root-space height in the rest pose. */
  private soles: THREE.Object3D[] = [];
  private soleRest = 0;
  /** Foot planting (S12, PO: "die Spieler schweben leicht"): the legs and their rest heights (root space). */
  private legs: { up: THREE.Bone; low: THREE.Bone; foot: THREE.Bone; toe: THREE.Bone | null; ankleRest: number; toeRest: number }[] = [];
  /** Set per frame by the view: the fighter stands (idle, walk, guard, crouch, blockstun) - hovering feet go down. */
  plant = false;
  /** S13 human shoulders: the clavicle bones (unmapped by the pose system) follow the upper arm like a real shoulder
   *  girdle - they lift when the arm rises past the horizontal (scapulohumeral rhythm) and slide forward on a reach. */
  private clav = new Map<THREE.Bone, 'L' | 'R'>();
  /** D56: library clip for this frame (set by the view before apply); null = the pose pipeline drives the model. */
  native: NativeFrame | null = null;
  /** Extra turn of the whole body for native clips (rad, committed attack direction). */
  nativeYaw = 0;
  private driver: NativeDriver | null = null;
  private fists: { bone: THREE.Object3D; q: THREE.Quaternion }[] = [];
  private shown = { key: '', t: 1, len: 1, last: 0, from: new Map<THREE.Object3D, THREE.Quaternion>(), hip: new THREE.Vector3() };
  private reachOf = new Map<unknown, number>();
  /** Set per frame by the view: hold planted feet where they touched down (standing still: idle, guard, crouch). */
  lock = false;
  private locks: { on: boolean; pos: THREE.Vector3; from: THREE.Vector3; t: number }[] = [];
  /** S17: meshes with a 'blink' morph target (tools/meshy/blink.py) - the eyes blink every few seconds. */
  private blinkMeshes: { mesh: THREE.Mesh; i: number }[] = [];
  private nextBlink = 0;
  private blinkAt = -10;
  /** Set by the view: 0..1 eyelid closure on top of the blinks (hit flinch, KO). */
  eyesClosed = 0;
  /** Toe length per leg (m, model space) for the toe roll. */
  private toeLen: number[] = [];

  constructor(
    id: string,
    private ref: Rig,
    heightM: number,
    /** Second fighter of a mirror match: the P2 blue ink outline instead of black (the models have one texture). */
    alt = false,
  ) {
    const src = loaded.get(id);
    if (!src) throw new Error(`no model for ${id}`);
    this.model = SkeletonUtils.clone(src);
    // glTF characters face +Z; the game's rigs face +X.
    this.fit.rotation.y = Math.PI / 2;
    this.fit.add(this.model);
    this.root.add(this.fit);
    const inked: THREE.Mesh[] = [];
    const TOON_ON = lookFor(id) === 'toon';
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.frustumCulled = false;
        const bi = mesh.morphTargetDictionary?.blink;
        if (bi !== undefined) this.blinkMeshes.push({ mesh, i: bi });
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
          // D43: cartoon / cel shading — no gloss at all, quantised light, black ink outline (S17: the Jazeek pair is PBR)
          if (TOON_ON && !(m as THREE.Material).name.startsWith('cut_')) {
            const t = toonFrom(m as THREE.Material);
            this.materials.push(t);
            return t;
          }
          if (!(m as THREE.Material).name.startsWith('cut_')) {
            // S17: the models' own PBR maps, arena light + reflections (cel.ts LOOK)
            const p = pbrFrom(m as THREE.Material, this.rim);
            this.materials.push(p);
            return p;
          }
          const c = (m as THREE.Material).clone() as THREE.MeshStandardMaterial;
          if ('roughness' in c) {
            c.roughness = 1;
            c.metalness = 0;
            c.roughnessMap = null;
            c.metalnessMap = null;
          }
          if (c.name.startsWith('cut_')) {
            // hair cards, brows, lashes: alpha-tested (no sorting artefacts), soft edges via MSAA coverage
            c.transparent = false;
            c.depthWrite = true;
            c.alphaTest = 0.45;
            c.alphaToCoverage = true;
            c.side = THREE.DoubleSide;
          }
          if (c.emissive) this.materials.push(c);
          return c;
        });
        mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
        if (TOON_ON) inked.push(mesh);
      }
      const pn = o.name.toLowerCase();
      if (pn.includes('prop_teeth') || pn.includes('goldteeth')) {
        this.props.teeth = o;
        o.visible = false;
      }
      if (pn.includes('prop_mic')) this.props.mic = o;
    });
    for (const m of inked) addOutline(m, alt ? INK.p2 : INK.black);
    if (alt && !TOON_ON) this.rim.uRim.value.setHex(0x2f7bff).multiplyScalar(0.9); // PBR mirror match P2: a blue rim instead of the blue ink
    const bones = findBones(this.model);
    this.hips = bones.get('Hips')!;
    this.body = this.hips;

    // ---- scale: hip height matches the reference rig (keeps arm/leg reach on the sim's hitboxes even for
    // big-headed cartoon models); bounding-box height as fallback
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.model);
    const h = Math.max(0.01, box.max.y - box.min.y);
    this.ref.apply(this.zero, 1);
    this.ref.root.updateMatrixWorld(true);
    const refHips = this.ref.joints.hips.getWorldPosition(new THREE.Vector3()).y;
    const modelHips = this.hips.getWorldPosition(new THREE.Vector3()).y - box.min.y;
    // realistic models (tools/meshy) ask to be fitted to the fighter's gameplay height instead (glTF extras rb_fit)
    let fitHeight = false;
    let fist = false;
    this.model.traverse((o) => {
      if (o.userData?.rb_fit === 'height') fitHeight = true;
      // realistic heads read the cartoon chin-up attitude as "looking at the sky": per-model pitch offset (deg)
      if (typeof o.userData?.rb_head_pitch === 'number') this.headPitch.setFromAxisAngle(new THREE.Vector3(0, 0, 1), (o.userData.rb_head_pitch * Math.PI) / 180);
      if (o.userData?.rb_fist) fist = true;
    });
    // debug: ?fist=0 shows the sculpted open hands
    // ?fist=0..1 scales the curl (debug)
    const fistQ = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('fist') : null;
    const curlScale = fistQ === null ? FIST_CURL : Number(fistQ);
    if (curlScale <= 0) fist = false;
    this.curlBase = curlScale;
    const s = !fitHeight && refHips > 0.2 && modelHips > 0.05 ? refHips / modelHips : heightM / h;
    this.fit.scale.setScalar(s);
    this.root.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(this.model);
    this.fit.position.y = -box2.min.y;
    this.root.updateMatrixWorld(true);

    if (NativeAnimator.supports(id)) {
      this.driver = new NativeDriver(this.fit, NATIVE_REST);
      this.fists = this.driver.hands(sampleNative(nativeClip('fighting-idle'), 0, true, true, newPose()));
    }

    // ---- rest data (root has identity transform here)
    this.ref.apply(this.zero, 1);
    this.ref.root.updateMatrixWorld(true);
    const refQ = (j: JointName) => this.ref.joints[j].getWorldQuaternion(new THREE.Quaternion());
    const refP = (j: JointName) => this.ref.joints[j].getWorldPosition(new THREE.Vector3());
    const tgtP = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3());
    for (const j of JOINTS) {
      const bn = BONE_FOR[j];
      const bone = bn ? bones.get(bn) : undefined;
      if (!bone) continue;
      this.joints[j] = bone;
      const srcRest = refQ(j);
      const tgtRest = bone.getWorldQuaternion(new THREE.Quaternion());
      // align the model's rest bone direction to the reference rest direction
      let align = new THREE.Quaternion();
      const dc = DIR_CHILD[j];
      if (dc) {
        const [rj, tb] = dc;
        const useParent = j === 'haL' || j === 'haR';
        const srcFrom = useParent ? refP(j === 'haL' ? 'elL' : 'elR') : refP(j);
        const srcTo = useParent ? refP(j) : refP(rj!);
        const tgtBone = bones.get(tb);
        const tgtFrom = useParent ? tgtP(bones.get(j === 'haL' ? 'LeftForeArm' : 'RightForeArm')!) : tgtP(bone);
        const tgtTo = tgtBone ? tgtP(tgtBone) : null;
        if (tgtTo) {
          const ds = srcTo.sub(srcFrom).normalize();
          const dt = tgtTo.sub(tgtFrom).normalize();
          if (ds.lengthSq() > 0 && dt.lengthSq() > 0) align = new THREE.Quaternion().setFromUnitVectors(dt, ds);
        }
      } else if (j === 'ftL' || j === 'ftR') {
        const toe = bones.get(j === 'ftL' ? 'LeftToeBase' : 'RightToeBase');
        if (toe) {
          const dt = tgtP(toe).sub(tgtP(bone));
          dt.y = 0;
          dt.normalize();
          const ds = new THREE.Vector3(1, 0, 0).applyQuaternion(srcRest);
          ds.y = 0;
          ds.normalize();
          if (dt.lengthSq() > 0 && ds.lengthSq() > 0) align = new THREE.Quaternion().setFromUnitVectors(dt, ds);
        }
      }
      const entry: MapEntry = { joint: j, bone, srcRestInv: srcRest.clone().invert(), alignedRest: align.multiply(tgtRest) };
      this.byBone.set(bone, entry);
    }
    // traversal order (parents first) + rest local rotations
    const CURL: [RegExp, number][] = [
      [/HandFingers1$/, 80],
      [/HandFingers2$/, 95],
      [/HandThumb$/, 0],
    ];
    this.hips.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        this.order.push(o as THREE.Bone);
        this.restLocal.set(o as THREE.Bone, o.quaternion.clone());
        const cn = canon(o.name);
        const c = fist ? CURL.find(([re]) => re.test(cn)) : undefined;
        // the bone's local X is the knuckle axis; +rotation curls toward the palm
        if (c) this.fistBones.set(o, { rest: o.quaternion.clone(), ang: (c[1] * Math.PI) / 180, side: cn.startsWith('Left') ? 0 : 1 });
      }
    });
    // thumbs also fold across the front of the curled fingers (around the palm normal, toward the fingertips)
    const dbg = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
    const thumbFold = Number(dbg?.get('thz') ?? THUMB_FOLD[id] ?? 0);
    for (const [b, fb] of this.fistBones) {
      if (!/HandThumb$/.test(canon(b.name))) continue;
      if (dbg?.get('thx')) fb.ang = (Number(dbg.get('thx')) * Math.PI) / 180;
      const f1 = [...this.fistBones].find(([o]) => o.parent === b.parent && /HandFingers1$/.test(canon(o.name)));
      if (!f1) continue;
      const d = new THREE.Vector3(0, 1, 0).applyQuaternion(f1[1].rest);
      const tx = new THREE.Vector3(1, 0, 0).applyQuaternion(fb.rest);
      const ts = tx.dot(d) < 0 ? 1 : -1;
      fb.fold = (ts * thumbFold * Math.PI) / 180;
    }
    const hp = this.hips.parent!;
    hp.updateMatrixWorld(true);
    this.hipsParentWorldInv.copy(hp.matrixWorld).invert();
    hp.getWorldQuaternion(this.hipsParentQuat);
    this.hipsRestPos.copy(tgtP(this.hips));
    this.refHipsRest.copy(refP('hips'));
    this.hipScale = this.hipsRestPos.y / Math.max(0.01, this.refHipsRest.y);
    for (const n of ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase']) {
      const b = bones.get(n);
      if (b) this.soles.push(b);
    }
    this.root.updateMatrixWorld(true);
    this.soleRest = this.soleHeight();
    const rootY = (o: THREE.Object3D) => this.root.worldToLocal(o.getWorldPosition(new THREE.Vector3())).y;
    for (const side of ['Left', 'Right']) {
      const up = bones.get(`${side}UpLeg`);
      const low = bones.get(`${side}Leg`);
      const foot = bones.get(`${side}Foot`);
      const toe = bones.get(`${side}ToeBase`) ?? null;
      if (up && low && foot) this.legs.push({ up, low, foot, toe, ankleRest: rootY(foot), toeRest: toe ? rootY(toe) : rootY(foot) });
    }
    for (const side of ['Left', 'Right'] as const) {
      const c = bones.get(`${side}Shoulder`);
      if (c && !this.byBone.has(c)) this.clav.set(c, side === 'Left' ? 'L' : 'R');
    }
    for (const L of this.legs) {
      const a = L.foot.getWorldPosition(new THREE.Vector3());
      const t = L.toe?.getWorldPosition(new THREE.Vector3());
      this.toeLen.push(t ? a.distanceTo(t) * 0.42 : 0);
    }
    const arm = ARM_SCALE[id] ?? 1;
    if (arm !== 1)
      for (const n of ['LeftArm', 'RightArm']) {
        const b = bones.get(n);
        if (b) b.scale.multiplyScalar(arm);
      }
  }

  private restPos = new Map<THREE.Object3D, THREE.Vector3>();

  /** Lowest sole joint in root space (root's own scale undone: same units as the hips offset). */
  private soleHeight(): number {
    let low = Infinity;
    for (const b of this.soles) {
      b.getWorldPosition(_v2);
      this.root.worldToLocal(_v2);
      low = Math.min(low, _v2.y);
    }
    return low === Infinity ? 0 : low;
  }

  apply(p: Float32Array, facing: number): void {
    const N = this.driver ? this.native : null;
    if (N) this.applyNative(N, facing);
    else {
      this.fit.rotation.y = Math.PI / 2;
      this.applyPose(p, facing);
      // closed hands: the pose pipeline knows no fingers, the library's fighting fist does
      for (const f of this.fists) f.bone.quaternion.copy(f.q);
    }
    if (this.driver) this.crossFade(N ? N.key : 'pose', N ? N.fade : 6);
  }

  /** A library clip straight onto the bones (render/native.ts): no reference pose, no spring, no foot IK. */
  private applyNative(N: NativeFrame, facing: number): void {
    const drv = this.driver!;
    this.fit.rotation.y = Math.PI / 2 + this.nativeYaw;
    this.root.scale.set(facing, 1, 1);
    let shift = 0;
    if (N.strike) {
      let r = this.reachOf.get(N.strike);
      if (r === undefined) {
        // how far the striking fist/foot of this clip gets on this model
        drv.apply(sampleNative(nativeClip(N.strike.clip), N.strike.hit, false, N.strike.mirror, newPose()));
        r = drv.reach();
        this.reachOf.set(N.strike, r);
      }
      shift = Math.max(-0.4, Math.min(0.45, N.want - r)) * N.weight;
    }
    drv.apply(N.pose, shift);
    if (this.soles.length) {
      this.root.updateMatrixWorld(true);
      const sink = this.soleRest - this.soleHeight();
      if (sink > 0.002) drv.lift(sink);
    }
    if (this.blinkMeshes.length) this.blink();
  }

  /** Every change of clip (native or not) fades on the bones from what was on screen; within a clip nothing is filtered. */
  private crossFade(key: string, len: number): void {
    const S = this.shown;
    const now = performance.now();
    const frames = FADE_CLOCK.frames ?? ((now - S.last) * 60) / 1000;
    S.last = now;
    if (key !== S.key) {
      const cut = S.key === '';
      S.key = key;
      S.len = len;
      S.t = cut ? len : 0;
      for (const b of this.order) {
        const q = S.from.get(b);
        if (q) q.copy(this.onScreen.get(b) ?? b.quaternion);
        else S.from.set(b, (this.onScreen.get(b) ?? b.quaternion).clone());
      }
      S.hip.copy(this.onScreenHip);
    }
    S.t += Math.min(4, frames);
    if (S.t < S.len) {
      const k = smooth01(S.t / S.len);
      for (const b of this.order) b.quaternion.copy(_q.copy(S.from.get(b)!).slerp(b.quaternion, k));
      this.hips.position.lerpVectors(S.hip, this.hips.position, k);
    }
    for (const b of this.order) {
      const q = this.onScreen.get(b);
      if (q) q.copy(b.quaternion);
      else this.onScreen.set(b, b.quaternion.clone());
    }
    this.onScreenHip.copy(this.hips.position);
  }
  private onScreen = new Map<THREE.Object3D, THREE.Quaternion>();
  private onScreenHip = new THREE.Vector3();

  private applyPose(p: Float32Array, facing: number): void {
    const ref = this.ref;
    ref.apply(p, 1, false);
    // fist tightness per hand: relaxed curl in guard, a closed fist when the arm extends (strike contact)
    const ext = (el: number) => Math.max(0, Math.min(1, 1 - Math.abs(p[JOINT_INDEX[el === 0 ? 'elL' : 'elR'] * 3 + 2]) / 70));
    const curlL = this.curlBase > 0 ? Math.min(1, this.curlBase + FIST_STRIKE * ext(0)) : 0;
    const curlR = this.curlBase > 0 ? Math.min(1, this.curlBase + FIST_STRIKE * ext(1)) : 0;
    ref.root.updateMatrixWorld(true);
    const world = this.world;
    for (const bone of this.order) {
      const parentQ = bone === this.hips ? this.hipsParentQuat : (world.get(bone.parent!) ?? this.hipsParentQuat);
      let wq = world.get(bone);
      if (!wq) {
        wq = new THREE.Quaternion();
        world.set(bone, wq);
      }
      const e = this.byBone.get(bone);
      if (e) {
        // delta of the reference joint from its rest, applied to the aligned model rest
        ref.joints[e.joint].getWorldQuaternion(_q);
        _q.multiply(e.srcRestInv);
        if (e.joint === 'head') _q.premultiply(this.headPitch);
        wq.copy(_q).multiply(e.alignedRest);
        bone.quaternion.copy(_q2.copy(parentQ).invert().multiply(wq));
      } else {
        const fb = this.fistBones.get(bone);
        if (fb) {
          const c = fb.side ? curlR : curlL;
          bone.quaternion.copy(fb.rest);
          if (fb.fold) bone.quaternion.multiply(_q.setFromAxisAngle(_Z, fb.fold * c));
          bone.quaternion.multiply(_q.setFromAxisAngle(_X, fb.ang * c));
        } else bone.quaternion.copy(this.restLocal.get(bone)!);
        const side = this.clav.get(bone);
        if (side) this.driveClavicle(bone, side, parentQ);
        wq.copy(parentQ).multiply(bone.quaternion);
      }
    }
    // hips translation: reference offset from rest, scaled to the model's leg length
    ref.joints.hips.getWorldPosition(_v);
    _v.sub(this.refHipsRest).multiplyScalar(this.hipScale).add(this.hipsRestPos);
    _v3.copy(_v);
    this.hips.position.copy(_v.applyMatrix4(_m.copy(this.hipsParentWorldInv)));
    // ground clamp: a crouched or bobbing pose must never push the shoes into the floor (PO: "Schuhe tauchen ein")
    if (this.soles.length) {
      this.root.updateMatrixWorld(true);
      const sink = this.soleRest - this.soleHeight();
      if (sink > 0.002) {
        _v3.y += sink;
        this.hips.position.copy(_v3.applyMatrix4(_m));
      }
    }
    if (this.plant) this.plantFeet();
    this.lockFeet();
    this.rollToes();
    // cartoon stretch: elbow/wrist (knee/ankle) move away from their parent along the bone, the skin follows
    for (const [jn, ch] of LIMB_STRETCH) {
      const b = this.joints[jn];
      if (!b) continue;
      let rest = this.restPos.get(b);
      if (!rest) this.restPos.set(b, (rest = b.position.clone()));
      b.position.copy(rest).multiplyScalar(1 + p[ch]);
    }
    const [w, h] = squashScale(p[S_SQ]);
    this.root.scale.set(facing * w, h, w);
    if (this.blinkMeshes.length) this.blink();
  }

  /** Blinks (presentation only): closing in 60 ms, opening in 120 ms, every 2-6 s; ?blink=0..1 holds the lids. */
  private blink(): void {
    const now = performance.now() / 1000;
    if (now > this.nextBlink) {
      this.blinkAt = now;
      this.nextBlink = now + 2.2 + Math.random() * 3.8;
    }
    const d = now - this.blinkAt;
    const b = d < 0.06 ? d / 0.06 : d < 0.18 ? 1 - (d - 0.06) / 0.12 : 0;
    const w = BLINK_HOLD ?? Math.max(b, this.eyesClosed);
    for (const m of this.blinkMeshes) m.mesh.morphTargetInfluences![m.i] = w;
  }

  /** Shoulder girdle (S13): lift and forward slide of the clavicle from the reference arm direction in chest space.
   *  The upper arm keeps its world orientation (it is retargeted in world space), so only the shoulder joint moves:
   *  raised arms pull the shoulders up, a reach brings the shoulder forward (a few cm more reach on punches). */
  private driveClavicle(bone: THREE.Bone, side: 'L' | 'R', parentQ: THREE.Quaternion): void {
    const ref = this.ref;
    const sh = ref.joints[side === 'L' ? 'shL' : 'shR'];
    const el = ref.joints[side === 'L' ? 'elL' : 'elR'];
    sh.getWorldPosition(_ds);
    el.getWorldPosition(_de);
    _de.sub(_ds).normalize();
    ref.joints.chest.getWorldQuaternion(_qc);
    _de.applyQuaternion(_qe.copy(_qc).invert()); // arm direction in chest space (x forward, y up)
    const fromDown = Math.acos(Math.max(-1, Math.min(1, -_de.y))); // 0 hanging, pi straight up
    const lift = smooth01((fromDown - 1.05) / 2.0) * 0.5; // up to ~29 deg overhead, nothing below ~60 deg
    const reach = Math.max(-0.5, Math.min(1, _de.x * 1.2)) * 0.26 * (1 - 0.6 * smooth01((fromDown - 1.6) / 1.2)); // ~15 deg fwd
    const s = side === 'L' ? 1 : -1; // L tip at -z: +x rotation lifts it, -y rotation brings it forward
    _qe.setFromAxisAngle(_X, s * lift).premultiply(_q.setFromAxisAngle(_Y, -s * reach));
    // chest-space delta -> root space, applied on the clavicle's world rotation
    _qe.premultiply(_qc).multiply(_q.copy(_qc).invert());
    _q2.copy(parentQ).multiply(bone.quaternion);
    _q2.premultiply(_qe);
    bone.quaternion.copy(_q.copy(parentQ).invert().multiply(_q2));
  }

  /** Toe roll (S13): with the heel up, the toes bend at the ball of the foot and stay on the floor instead of pushing
   *  into it (the foot is a rigid plank otherwise). */
  private rollToes(): void {
    if (!this.legs.length) return;
    this.root.updateMatrixWorld(true);
    const floor = this.root.getWorldPosition(_v2).y;
    const sy = Math.abs(this.root.matrixWorld.elements[5]) || 1;
    this.legs.forEach((L, i) => {
      if (!L.toe || !this.toeLen[i]) return;
      L.toe.getWorldPosition(_pa);
      if (_pa.y - floor > 0.07 * sy) return; // ball of the foot off the floor (kicks, jumps): as authored
      const len = this.toeLen[i] * sy;
      // the toe points along the foot: ankle -> ball direction continued
      L.foot.getWorldPosition(_pk);
      _u.subVectors(_pa, _pk).normalize();
      _tg.copy(_pa).addScaledVector(_u, len);
      const below = floor + 0.004 - _tg.y;
      if (below <= 0) return;
      // bend up just enough to put the tip on the floor (at most ~60 deg)
      _w.copy(_tg);
      _w.y = floor + 0.004;
      _n.subVectors(_w, _pa);
      const h = Math.sqrt(Math.max(0, len * len - (_n.y * _n.y)));
      const flat = Math.hypot(_n.x, _n.z) || 1;
      _w.set(_pa.x + (_n.x / flat) * h, floor + 0.004, _pa.z + (_n.z / flat) * h);
      _w.sub(_pa).normalize();
      const ang = _u.angleTo(_w);
      if (ang < 0.01) return;
      _qd.setFromUnitVectors(_u, _w);
      if (ang > 1.05) _qd.slerp(_qp.identity(), 1 - 1.05 / ang);
      rotateWorld(L.toe, _qd);
      L.toe.updateMatrixWorld(true);
    });
  }

  /** Two-bone leg IK: a foot whose lowest point (ankle or toe) floats above its rest height is lowered onto the
   *  floor by bending the knee; the foot keeps its world orientation (a raised heel stays raised, the toes touch).
   *  Feet higher than ~30 cm (knees, kicks, steps) are left alone. */
  private plantFeet(): void {
    this.root.updateMatrixWorld(true);
    const sy = Math.abs(this.root.matrixWorld.elements[5]) || 1;
    for (const L of this.legs) {
      L.foot.getWorldPosition(_pa);
      const toeY = L.toe ? this.root.worldToLocal(L.toe.getWorldPosition(_pt)).y - L.toeRest : Infinity;
      const ankY = this.root.worldToLocal(_pk.copy(_pa)).y - L.ankleRest;
      const lift = Math.min(ankY, toeY);
      if (!(lift > 0.008) || lift > 0.34) continue;
      const k = lift < 0.24 ? 1 : 1 - (lift - 0.24) / 0.1; // fade out toward real steps
      _tg.copy(_pa).y -= lift * k * sy;
      this.legIK(L, _tg);
    }
  }

  /** Foot locking (S13, probe: feet slid while standing - the body settling after a move dragged them along): a
   *  planted foot stays where it touched down and the leg reaches for it; when the animation puts the foot more than
   *  ~11 cm away, it takes a quick step there (6 frames, small lift). Off the floor, the animation rules. */
  private lockFeet(): void {
    if (!this.lock) {
      for (const K of this.locks) if (K) K.on = false;
      return;
    }
    this.root.updateMatrixWorld(true);
    const sy = Math.abs(this.root.matrixWorld.elements[5]) || 1;
    this.legs.forEach((L, i) => {
      const K = (this.locks[i] ??= { on: false, pos: new THREE.Vector3(), from: new THREE.Vector3(), t: 1 });
      L.foot.getWorldPosition(_pa);
      const lift = this.root.worldToLocal(_pk.copy(_pa)).y - L.ankleRest;
      if (lift > 0.06) {
        K.on = false;
        return;
      }
      if (!K.on) {
        K.on = true;
        K.pos.copy(_pa);
        K.t = 1;
        return;
      }
      const err = Math.hypot(_pa.x - K.pos.x, _pa.z - K.pos.z);
      // more than half a metre: the fighter was put somewhere else (new round, throw, warp) - no step, re-anchor
      // (S13 probe: the feet stretched back toward the KO spot for 6 frames after the round cut)
      if (err > 0.5 * sy) {
        K.pos.copy(_pa);
        K.t = 1;
        return;
      }
      if (K.t >= 1 && err > 0.11 * sy) {
        K.from.copy(K.pos);
        K.t = 0;
      }
      let ty = _pa.y;
      if (K.t < 1) {
        K.t = Math.min(1, K.t + 1 / 6);
        const e = smooth01(K.t);
        K.pos.set(K.from.x + (_pa.x - K.from.x) * e, _pa.y, K.from.z + (_pa.z - K.from.z) * e);
        ty += 0.06 * sy * Math.sin(Math.PI * K.t);
      }
      _tg.set(K.pos.x, ty, K.pos.z);
      if (_tg.distanceToSquared(_pa) < 4e-6) return;
      this.legIK(L, _tg);
    });
  }

  /** Two-bone leg IK: knee bend + thigh swing put the ankle on `target` (world); the foot keeps its world
   *  orientation (a raised heel stays raised). */
  private legIK(L: (typeof this.legs)[number], target: THREE.Vector3): void {
    L.foot.getWorldPosition(_pa);
    L.up.getWorldPosition(_ph);
    L.low.getWorldPosition(_pk);
    const footWorld = L.foot.getWorldQuaternion(_qf);
    const l1 = _ph.distanceTo(_pk);
    const l2 = _pk.distanceTo(_pa);
    const d = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, _ph.distanceTo(target)));
    // knee: change the interior angle to the one that reaches the target distance
    _u.subVectors(_ph, _pk);
    _w.subVectors(_pa, _pk);
    const cur = _u.angleTo(_w);
    const want = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
    _n.crossVectors(_u, _w);
    if (_n.lengthSq() < 1e-10) _n.set(1, 0, 0).applyQuaternion(L.low.getWorldQuaternion(_qk));
    _n.normalize();
    rotateWorld(L.low, _qd.setFromAxisAngle(_n, want - cur));
    // thigh: swing the chain so the ankle lands on the target
    L.low.updateMatrixWorld(true);
    L.foot.getWorldPosition(_pa);
    _u.subVectors(_pa, _ph).normalize();
    _w.subVectors(target, _ph).normalize();
    rotateWorld(L.up, _qd.setFromUnitVectors(_u, _w));
    L.up.updateMatrixWorld(true);
    // the foot keeps its orientation in the world
    L.foot.parent!.getWorldQuaternion(_qk);
    L.foot.quaternion.copy(unmirror(L.foot, _qk.invert().multiply(footWorld)));
    L.foot.updateMatrixWorld(true);
  }

  setFlash(intensity: number, color?: THREE.ColorRepresentation): void {
    if (color !== undefined) this.flashColor.set(color);
    for (const m of this.materials) {
      m.emissive.copy(this.flashColor);
      m.emissiveIntensity = intensity;
    }
  }
}
