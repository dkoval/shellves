import { ExtrudeGeometry, Shape, Vector2 } from 'three';
import { build } from 'esbuild';
import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const directory = new URL('.', import.meta.url);
const chevron = [
  [-0.63, 0.88],
  [-0.1, 0.88],
  [0.55, 0],
  [-0.1, -0.88],
  [-0.63, -0.88],
  [0.01, 0],
];
const arrow = [
  [-0.91, 0.27],
  [-0.47, 0.735],
  [-0.03, 0.27],
  [-0.29, 0.27],
  [-0.29, -0.49],
  [-0.65, -0.135],
  [-0.65, 0.27],
];
function mesh(points) {
  const shape = new Shape(points.map(([x, y]) => new Vector2(x, y)));
  // A machined chassis, an inset light band, a dark bevel, then luminous enamel.
  const parts = [
    [-0.35, 0.185, 0.041, 0.045, 0, 0],
    [-0.154, 0.093, 0.027, 0.014, 0.002, 1],
    [-0.058, 0.093, 0.03, 0.028, 0, 0],
    [0.031, 0.045, 0.009, 0.009, -0.024, 2],
    [0.08, 0.043, 0.02, 0.019, -0.059, 3],
  ];
  const entries = [],
    indices = [],
    seen = new Map();
  for (const [z, depth, bevelSize, bevelThickness, bevelOffset, material] of parts) {
    const geometry = new ExtrudeGeometry(shape, {
      depth,
      bevelSize,
      bevelThickness,
      bevelOffset,
      bevelSegments: 2,
    });
    const p = geometry.getAttribute('position'),
      n = geometry.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      const vertex = [
        p.getX(i),
        p.getY(i),
        p.getZ(i) + z,
        n.getX(i),
        n.getY(i),
        n.getZ(i),
        material,
      ];
      const row = vertex.map((v) => Math.round(v * 8192));
      const key = row.join(':');
      if (!seen.has(key)) {
        seen.set(key, entries.length / 7);
        entries.push(...row);
      }
      indices.push(seen.get(key));
    }
    geometry.dispose();
  }
  const bytes = (arr) => Buffer.from(arr.buffer).toString('base64');
  return [bytes(new Int16Array(entries)), bytes(new Uint16Array(indices))];
}
const models = [mesh(chevron), mesh(arrow)];
const license = await readFile(new URL('node_modules/three/LICENSE', directory), 'utf8');
const result = await build({
  absWorkingDir: fileURLToPath(directory),
  entryPoints: ['renderer.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  target: ['safari16', 'chrome110'],
  define: { MODELS: JSON.stringify(models) },
  banner: { js: '/*! ' + license + '*/' },
});
const js = result.outputFiles[0].contents;
await writeFile(new URL('../../web/launchers.js', directory), js);
console.log('Three.js runtime, shaders and meshes', js.byteLength, 'bytes');
