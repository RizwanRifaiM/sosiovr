#!/usr/bin/env node
/**
 * Re-runnable 3D-asset optimizer for public/models/*.glb
 *
 * What it does to every .glb:
 *   - caps embedded textures at 2048px        (kills the 4000x2828 monsters)
 *   - re-encodes textures to WebP             (smaller download; VRAM unchanged)
 *   - quantizes geometry (KHR_mesh_quantization) — native three.js support, no
 *     runtime decoder needed, shrinks GPU vertex buffers ~2-3x
 *   - does NOT run lossy "simplify" so skinned/animated NPCs stay intact
 *
 * It verifies animation channel + skin counts survive and only overwrites the
 * original when they match, so a bad transform can never silently break a model.
 *
 * Usage:  node scripts/optimize-models.mjs
 *
 * NOTE: This is the SAFE, universally-compatible pass. The bigger VRAM win is
 * KTX2/Basis texture compression (~273MB -> ~40MB in the village scene), which
 * needs the Khronos `ktx` CLI installed and the A-Frame `basisTranscoderPath`
 * wired up. See docs/MAINTENANCE.md > "Memory / asset pipeline".
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, readFileSync, renameSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const modelsDir = join(root, 'public', 'models');
const tmpDir = join(root, '.model-opt-tmp');
const gltf = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'gltf-transform.cmd' : 'gltf-transform');

/** Read animation-channel + skin counts straight from the GLB JSON chunk. */
function rig(file) {
  const buf = readFileSync(file);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  const channels = (json.animations ?? []).reduce((n, a) => n + (a.channels?.length ?? 0), 0);
  return { channels, skins: (json.skins ?? []).length };
}

mkdirSync(tmpDir, { recursive: true });
let beforeTotal = 0, afterTotal = 0, kept = 0, skipped = 0;

for (const name of readdirSync(modelsDir).filter((f) => f.endsWith('.glb'))) {
  const src = join(modelsDir, name);
  const out = join(tmpDir, name);
  const before = statSync(src).size;
  const r0 = rig(src);
  try {
    execFileSync(gltf, ['optimize', src, out,
      '--compress', 'quantize',
      '--texture-compress', 'webp',
      '--texture-size', '2048',
      '--simplify', 'false'], { stdio: 'pipe' });
  } catch (e) {
    console.error(`FAILED   ${name}: ${e.message.split('\n')[0]}`);
    skipped++; beforeTotal += before; afterTotal += before; continue;
  }
  const r1 = rig(out);
  if (r1.channels !== r0.channels || r1.skins !== r0.skins) {
    console.error(`SKIPPED  ${name}: rig changed (channels ${r0.channels}->${r1.channels}, skins ${r0.skins}->${r1.skins}) — kept original`);
    skipped++; beforeTotal += before; afterTotal += before; continue;
  }
  const after = statSync(out).size;
  renameSync(out, src);
  beforeTotal += before; afterTotal += after; kept++;
  console.log(`OK       ${name.padEnd(22)} ${(before / 1048576).toFixed(2)}MB -> ${(after / 1048576).toFixed(2)}MB`);
}

rmSync(tmpDir, { recursive: true, force: true });
console.log('-'.repeat(60));
console.log(`${kept} optimized, ${skipped} skipped.  Total ${(beforeTotal / 1048576).toFixed(1)}MB -> ${(afterTotal / 1048576).toFixed(1)}MB`);
