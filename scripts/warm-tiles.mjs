// Pre-warm the persistent street vector tile cache for featured Atlas cities.
import { readFileSync } from 'node:fs';

const base = (process.env.TROPIC_COLLECTOR_URL || 'http://127.0.0.1:8791').replace(/\/$/, '');
const secret = process.env.TROPIC_COLLECTOR_SECRET || process.env.VM_COLLECTOR_SECRET || '';
if (!secret) throw new Error('TROPIC_COLLECTOR_SECRET is required');

const dir = JSON.parse(readFileSync('data/atlas/directory.json', 'utf8'));
const zooms = (process.env.TROPIC_WARM_ZOOMS || '12,13')
  .split(',')
  .map((z) => Number(z.trim()))
  .filter((z) => z >= 7 && z <= 14);
const auth = 'Basic ' + Buffer.from('gateway:' + secret).toString('base64');

const coordsById = new Map();
for (const rows of Object.values(dir.gaz || {})) {
  for (const row of rows) coordsById.set(row[0], [row[3], row[4]]);
}

function lngLatToTile(lng, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return [((x % n) + n) % n, Math.max(0, Math.min(n - 1, y))];
}

const keys = new Set();
for (const point of dir.points || []) {
  const coord = coordsById.get(point.id);
  if (!coord) continue;
  const [lng, lat] = coord;
  for (const z of zooms) {
    const [cx, cy] = lngLatToTile(lng, lat, z);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const n = 2 ** z;
        const x = (((cx + dx) % n) + n) % n;
        const y = cy + dy;
        if (y >= 0 && y < n) keys.add(`${z}/${x}/${y}`);
      }
    }
  }
}

const queue = [...keys];
let ok = 0;
let fail = 0;
const concurrency = Number(process.env.TROPIC_WARM_CONCURRENCY || 6);

async function worker() {
  while (queue.length) {
    const key = queue.shift();
    try {
      const res = await fetch(`${base}/internal/v1/tiles/${key}`, {
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok || res.status === 204) ok++;
      else fail++;
    } catch {
      fail++;
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, worker));
console.log(`Tile cache warm finished: ok=${ok}, fail=${fail}, total=${keys.size}`);
if (ok === 0) process.exit(1);
