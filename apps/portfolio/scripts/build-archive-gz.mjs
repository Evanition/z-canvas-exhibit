import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const portfolioRoot = path.resolve(__dirname, '..');
const outFile = path.join(portfolioRoot, 'public', 'archive-10k.bin.gz');

const ARCHIVE_COUNT = 10_080;
const FLOATS_PER_NODE = 10; // x, y, z, width, height, rot, r, g, b, a
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

async function main() {
  const floats = new Float32Array(ARCHIVE_COUNT * FLOATS_PER_NODE);

  for (let i = 0; i < ARCHIVE_COUNT; i++) {
    const t = i / (ARCHIVE_COUNT - 1);
    const z = -6000 - t * 1800;
    const theta = i * GOLDEN_ANGLE;
    // Wide cylindrical corridor [185..340] so the central Lorenz Attractor breathes cleanly
    const radius = 262.5 + 77.5 * Math.sin(t * Math.PI * 8 + (i % 11) * 0.27);
    const x = Math.cos(theta) * radius;
    const y = Math.sin(theta) * radius * 0.72;
    const rot = theta + Math.PI * 0.5;

    // Translucent alpha (< 0.85) routes through translucent_node_pipeline (no depth holes / Z-fighting)
    let r;
    let g;
    let b;
    let a;
    if (i % 48 === 0) {
      // International Orange #FF3B00 milestone sliver
      r = 1.0;
      g = 0.231;
      b = 0.0;
      a = 0.78;
    } else if (i % 120 === 24) {
      // Technical Cobalt #0044CC sliver
      r = 0.0;
      g = 0.267;
      b = 0.8;
      a = 0.76;
    } else {
      // Obsidian #111111 -> Graphite #464542 gradient along Z
      r = 0.067 + 0.21 * t;
      g = 0.067 + 0.205 * t;
      b = 0.067 + 0.195 * t;
      a = 0.72 + 0.05 * t;
    }

    const base = i * FLOATS_PER_NODE;
    floats[base + 0] = Number(x.toFixed(1));
    floats[base + 1] = Number(y.toFixed(1));
    floats[base + 2] = Number(z.toFixed(1));
    floats[base + 3] = 6.5;
    floats[base + 4] = 3.8;
    floats[base + 5] = Number(rot.toFixed(4));
    floats[base + 6] = r;
    floats[base + 7] = g;
    floats[base + 8] = b;
    floats[base + 9] = Number(a.toFixed(3));
  }

  const rawBytes = new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength);
  const rawBlob = new Blob([rawBytes]);
  const compressedStream = rawBlob.stream().pipeThrough(new CompressionStream('gzip'));
  const gzBuffer = new Uint8Array(await new Response(compressedStream).arrayBuffer());

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, gzBuffer);

  const ratio = ((1 - gzBuffer.byteLength / rawBytes.byteLength) * 100).toFixed(1);
  console.log(
    `[archive-gz] ${ARCHIVE_COUNT} nodes -> ${rawBytes.byteLength.toLocaleString()} B raw | ${gzBuffer.byteLength.toLocaleString()} B gzip (-${ratio}%) -> ${path.relative(portfolioRoot, outFile)}`
  );
}

main().catch((err) => {
  console.error('[archive-gz] Failed to build archive-10k.bin.gz:', err);
  process.exit(1);
});
