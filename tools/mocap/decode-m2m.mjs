import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions'; import { MeshoptDecoder } from 'meshoptimizer'; import fs from 'node:fs';
await MeshoptDecoder.ready; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [,, a, b] = process.argv; fs.mkdirSync(b, { recursive: true }); let n = 0;
for (const f of fs.readdirSync(a)) { if (!f.endsWith('.glb')) continue; try { const d = await io.read(`${a}/${f}`); for (const e of d.getRoot().listExtensionsUsed()) if (/meshopt/i.test(e.extensionName)) e.dispose(); await io.write(`${b}/${f}`, d); n++; } catch (e) { console.log(f, String(e).slice(0, 100)); } }
console.log('decoded', n);
