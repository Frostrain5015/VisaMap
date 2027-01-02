// Extract a sparse-zoom (z=8,10,12,14) PMTiles v3 archive from a remote Protomaps daily build
// using HTTP Range Requests + byte-range coalescing. Zero external binaries required.
import { createWriteStream, readFileSync } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

const BUILD_URL =
  process.env.TROPIC_PMTILES_SOURCE || 'https://build.protomaps.com/20261231.pmtiles';
const OUT_FILE = process.env.TROPIC_PMTILES_OUT || '/var/cache/tropic/pmtiles/01-tropic.pmtiles';
const CONCURRENCY = Number(process.env.TROPIC_EXTRACT_CONCURRENCY || 12);
const MAX_GAP_BYTES = 16 * 1024;
const MAX_CHUNK_BYTES = 4 * 1024 * 1024;

// Bounding boxes: [minLon, minLat, maxLon, maxLat]
const Z8_REGIONS = [
  [-180, -60, 180, 75], // Global z=8 overview
];
const Z10_REGIONS = [
  [73, 18, 136, 54], // China
  [122, 24, 146, 46], // Japan & Korea & Taiwan
  [95, -11, 127, 23], // Southeast Asia (TH, VN, MY, SG, ID, PH, KH, LA)
  [-10, 35, 32, 61], // Europe
  [112, -47, 179, -10], // Australia & New Zealand
  [-126, 24, -66, 50], // USA & Southern Canada
  [26, 22, 60, 43], // Middle East & Turkey & Egypt
];
const Z12_REGIONS = [
  [128, 30, 146, 46], // Japan full + Korea
  [113.5, 21.8, 114.6, 22.7], // HK & Macao
  [119.5, 21.8, 122.2, 25.4], // Taiwan
  [103.5, 1.1, 104.2, 1.6], // Singapore & Johor
  [98.0, 7.6, 101.5, 19.5], // Thailand (Bangkok, Chiang Mai, Phuket)
  [114.8, -8.9, 115.8, -8.0], // Bali
  [101.2, 2.7, 102.0, 3.5], // Kuala Lumpur
  [115.8, 39.5, 117.1, 40.4], // Beijing
  [120.8, 30.7, 122.0, 31.6], // Shanghai & Suzhou
  [119.9, 29.9, 120.6, 30.5], // Hangzhou
  [113.0, 22.4, 114.5, 23.5], // Guangzhou & Shenzhen
  [103.7, 30.3, 104.4, 31.0], // Chengdu
  [-0.6, 51.2, 0.4, 51.8], // London
  [1.9, 48.6, 2.7, 49.1], // Paris
  [12.2, 41.7, 12.8, 42.1], // Rome
  [150.7, -34.1, 151.4, -33.6], // Sydney
  [144.6, -38.1, 145.3, -37.6], // Melbourne
];

function zxyToTileId(z, x, y) {
  if (z === 0) return 0n;
  const base = ((1n << BigInt(2 * z)) - 1n) / 3n;
  const n = 1n << BigInt(z);
  let tx = BigInt(x),
    ty = BigInt(y),
    d = 0n;
  for (let s = n >> 1n; s > 0n; s >>= 1n) {
    const rx = (tx & s) > 0n ? 1n : 0n;
    const ry = (ty & s) > 0n ? 1n : 0n;
    d += s * s * ((3n * rx) ^ ry);
    if (ry === 0n) {
      if (rx === 1n) {
        tx = n - 1n - tx;
        ty = n - 1n - ty;
      }
      [tx, ty] = [ty, tx];
    }
  }
  return base + d;
}

function lngLatToTile(lng, lat, z) {
  const n = 2 ** z;
  const x = Math.max(0, Math.min(n - 1, Math.floor(((lng + 180) / 360) * n)));
  const rad = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
  const y = Math.max(
    0,
    Math.min(
      n - 1,
      Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n),
    ),
  );
  return [x, y];
}

function collectTileIds() {
  const ids = new Set();
  const mode = process.env.TROPIC_PMTILES_MODE || 'full';
  const addBboxes = (z, boxes) => {
    for (const [minLon, minLat, maxLon, maxLat] of boxes) {
      const [x1, y2] = lngLatToTile(minLon, minLat, z);
      const [x2, y1] = lngLatToTile(maxLon, maxLat, z);
      for (let x = x1; x <= x2; x++) {
        for (let y = y1; y <= y2; y++) {
          ids.add(zxyToTileId(z, x, y));
        }
      }
    }
  };
  if (mode !== 'cn-extra') {
    addBboxes(8, Z8_REGIONS);
    addBboxes(10, Z10_REGIONS);
    addBboxes(12, Z12_REGIONS);
  }

  // Add z=12 (3x3) and z=14 (5x5) around featured Atlas cities (or CN-only when mode === 'cn-extra')
  const dir = JSON.parse(readFileSync('data/atlas/directory.json', 'utf8'));
  const coords = new Map();
  const cnIds = new Set();
  for (const [code, rows] of Object.entries(dir.gaz || {})) {
    for (const row of rows) {
      coords.set(row[0], [row[3], row[4]]);
      if (code === 'CN') cnIds.add(row[0]);
    }
  }
  for (const pt of dir.points || []) {
    if (mode === 'cn-extra' && !cnIds.has(pt.id)) continue;
    const coord = coords.get(pt.id);
    if (!coord) continue;
    const [lng, lat] = coord;
    for (const [z, rad] of [
      [12, 1],
      [14, 2],
    ]) {
      const [cx, cy] = lngLatToTile(lng, lat, z);
      const n = 2 ** z;
      for (let dx = -rad; dx <= rad; dx++) {
        for (let dy = -rad; dy <= rad; dy++) {
          const x = (((cx + dx) % n) + n) % n;
          const y = cy + dy;
          if (y >= 0 && y < n) ids.add(zxyToTileId(z, x, y));
        }
      }
    }
  }
  return [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function parseDir(buf) {
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
  let p = 0;
  const v = () => {
    let r = 0n,
      s = 0n;
    while (true) {
      const b = buf[p++];
      r |= BigInt(b & 127) << s;
      if (!(b & 128)) return r;
      s += 7n;
    }
  };
  const n = Number(v()),
    ids = [],
    runs = [],
    lens = [],
    offs = [];
  let last = 0n;
  for (let i = 0; i < n; i++) {
    last += v();
    ids.push(last);
  }
  for (let i = 0; i < n; i++) runs.push(Number(v()));
  for (let i = 0; i < n; i++) lens.push(Number(v()));
  for (let i = 0; i < n; i++) {
    const x = v();
    offs.push(x === 0n && i > 0 ? offs[i - 1] + BigInt(lens[i - 1]) : x - 1n);
  }
  return ids.map((id, i) => ({ id, run: runs[i], len: lens[i], off: offs[i] }));
}

function encodeVarint(value, out) {
  let v = BigInt(value);
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
}

function serializeDir(entries) {
  const out = [];
  encodeVarint(entries.length, out);
  let lastId = 0n;
  for (const e of entries) {
    encodeVarint(e.id - lastId, out);
    lastId = e.id;
  }
  for (const e of entries) encodeVarint(e.run, out);
  for (const e of entries) encodeVarint(e.len, out);
  for (let i = 0; i < entries.length; i++) {
    if (i > 0 && entries[i].off === entries[i - 1].off + BigInt(entries[i - 1].len)) {
      encodeVarint(0, out);
    } else {
      encodeVarint(entries[i].off + 1n, out);
    }
  }
  return gzipSync(Buffer.from(out));
}

async function fetchRange(off, len, retries = 4) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const r = await fetch(BUILD_URL, {
        headers: { Range: `bytes=${off}-${off + BigInt(len) - 1n}` },
        signal: AbortSignal.timeout(45000),
      });
      if (r.status !== 206 && r.status !== 200) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((res) => setTimeout(res, attempt * 1500));
    }
  }
}

function findEntry(dir, tileId) {
  let lo = 0,
    hi = dir.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (dir[mid].id < tileId) lo = mid + 1;
    else if (dir[mid].id > tileId) hi = mid - 1;
    else return dir[mid];
  }
  if (hi >= 0) {
    const e = dir[hi];
    if (e.run === 0 || tileId - e.id < BigInt(e.run)) return e;
  }
  return null;
}

async function runPool(items, fn) {
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

const wantedIds = collectTileIds();
console.log(`Target sparse tile count: ${wantedIds.length} (z=8,10,12,14)`);

const hdr = await fetchRange(0n, 16384);
const rootOff = hdr.readBigUInt64LE(8);
const rootLen = Number(hdr.readBigUInt64LE(16));
const metaOff = hdr.readBigUInt64LE(24);
const metaLen = Number(hdr.readBigUInt64LE(32));
const leafOff = hdr.readBigUInt64LE(40);
const tileOff = hdr.readBigUInt64LE(56);
const metaBytes =
  Number(metaOff) + metaLen <= hdr.length
    ? hdr.subarray(Number(metaOff), Number(metaOff) + metaLen)
    : await fetchRange(metaOff, metaLen);
const rootDir = parseDir(hdr.subarray(Number(rootOff), Number(rootOff) + rootLen));

// Resolve which leaf directories cover our wanted tile IDs
const neededLeaves = new Map();
const directMatches = [];
for (const tid of wantedIds) {
  const e = findEntry(rootDir, tid);
  if (!e) continue;
  if (e.run > 0) {
    directMatches.push({ id: tid, srcOff: e.off, len: e.len });
  } else {
    const key = `${e.off}:${e.len}`;
    let bucket = neededLeaves.get(key);
    if (!bucket) {
      bucket = { off: e.off, len: e.len, tids: [] };
      neededLeaves.set(key, bucket);
    }
    bucket.tids.push(tid);
  }
}

console.log(`Fetching ${neededLeaves.size} leaf directories...`);
const leafList = [...neededLeaves.values()];
const matched = [...directMatches];
await runPool(leafList, async (leaf) => {
  const dir = parseDir(await fetchRange(leafOff + leaf.off, leaf.len));
  for (const tid of leaf.tids) {
    const e = findEntry(dir, tid);
    if (e && e.run > 0 && e.len > 0) {
      matched.push({ id: tid, srcOff: e.off, len: e.len });
    }
  }
});

// Deduplicate identical tile payloads by source offset (ocean/empty tiles share one offset!)
const bySrcOff = new Map();
for (const m of matched) {
  const key = `${m.srcOff}:${m.len}`;
  if (!bySrcOff.has(key)) bySrcOff.set(key, { srcOff: m.srcOff, len: m.len, ids: [] });
  bySrcOff.get(key).ids.push(m.id);
}
const uniqueBlobs = [...bySrcOff.values()].sort((a, b) =>
  a.srcOff < b.srcOff ? -1 : a.srcOff > b.srcOff ? 1 : 0,
);
const totalBytes = uniqueBlobs.reduce((s, b) => s + b.len, 0);
console.log(
  `Resolved ${matched.length} tiles (${uniqueBlobs.length} unique blobs, ${(totalBytes / 1048576).toFixed(1)} MB)`,
);

// Coalesce nearby source ranges into batches to minimize HTTP roundtrips
const batches = [];
for (const blob of uniqueBlobs) {
  const prev = batches.at(-1);
  const blobEnd = blob.srcOff + BigInt(blob.len);
  if (
    prev &&
    blob.srcOff - prev.end <= BigInt(MAX_GAP_BYTES) &&
    Number(blobEnd - prev.start) <= MAX_CHUNK_BYTES
  ) {
    prev.end = blobEnd;
    prev.blobs.push(blob);
  } else {
    batches.push({ start: blob.srcOff, end: blobEnd, blobs: [blob] });
  }
}
console.log(`Downloading ${batches.length} coalesced HTTP Range batches...`);

// Build destination layout offsets up front
let dstCursor = 0n;
const dstOffsetByBlob = new Map();
for (const blob of uniqueBlobs) {
  dstOffsetByBlob.set(blob, dstCursor);
  dstCursor += BigInt(blob.len);
}

// Build sorted PMTiles v3 directory entries (merging runs of identical payload)
const rawEntries = matched
  .map((m) => {
    const blob = bySrcOff.get(`${m.srcOff}:${m.len}`);
    return { id: m.id, off: dstOffsetByBlob.get(blob), len: m.len, run: 1 };
  })
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

const compactEntries = [];
for (const e of rawEntries) {
  const prev = compactEntries.at(-1);
  if (prev && prev.off === e.off && prev.len === e.len && prev.id + BigInt(prev.run) === e.id) {
    prev.run++;
  } else {
    compactEntries.push(e);
  }
}

// Split into root + leaf directories if root exceeds 16KB
let finalRootBuf = serializeDir(compactEntries);
let leafBufs = [];
if (finalRootBuf.length > 16000) {
  const leafSize = 4096;
  const rootEntries = [];
  let leafCursor = 0n;
  for (let i = 0; i < compactEntries.length; i += leafSize) {
    const slice = compactEntries.slice(i, i + leafSize);
    const gz = serializeDir(slice);
    rootEntries.push({ id: slice[0].id, off: leafCursor, len: gz.length, run: 0 });
    leafBufs.push(gz);
    leafCursor += BigInt(gz.length);
  }
  finalRootBuf = serializeDir(rootEntries);
}
const allLeavesBuf = Buffer.concat(leafBufs);

// Write PMTiles v3 header + rootDir + metadata + leafDirs + tileData
await mkdir(path.dirname(OUT_FILE), { recursive: true });
const tmpFile = OUT_FILE + '.tmp';
const out = createWriteStream(tmpFile);

const outRootOff = 127n;
const outMetaOff = outRootOff + BigInt(finalRootBuf.length);
const outLeafOff = outMetaOff + BigInt(metaBytes.length);
const outTileOff = outLeafOff + BigInt(allLeavesBuf.length);

const outHdr = Buffer.alloc(127);
outHdr.write('PMTiles', 0, 'ascii');
outHdr[7] = 3;
outHdr.writeBigUInt64LE(outRootOff, 8);
outHdr.writeBigUInt64LE(BigInt(finalRootBuf.length), 16);
outHdr.writeBigUInt64LE(outMetaOff, 24);
outHdr.writeBigUInt64LE(BigInt(metaBytes.length), 32);
outHdr.writeBigUInt64LE(outLeafOff, 40);
outHdr.writeBigUInt64LE(BigInt(allLeavesBuf.length), 48);
outHdr.writeBigUInt64LE(outTileOff, 56);
outHdr.writeBigUInt64LE(dstCursor, 64);
outHdr.writeBigUInt64LE(BigInt(matched.length), 72);
outHdr.writeBigUInt64LE(BigInt(compactEntries.length), 80);
outHdr.writeBigUInt64LE(BigInt(uniqueBlobs.length), 88);
outHdr[96] = 1; // clustered
outHdr[97] = 2; // internal gzip
outHdr[98] = hdr[98]; // preserve tile compression (gzip)
outHdr[99] = hdr[99]; // MVT
outHdr[100] = 8; // minZoom
outHdr[101] = 14; // maxZoom
outHdr.writeInt32LE(Math.round(-180 * 1e7), 102);
outHdr.writeInt32LE(Math.round(-60 * 1e7), 106);
outHdr.writeInt32LE(Math.round(180 * 1e7), 110);
outHdr.writeInt32LE(Math.round(75 * 1e7), 114);
outHdr[118] = 8; // center zoom
outHdr.writeInt32LE(Math.round(115 * 1e7), 119);
outHdr.writeInt32LE(Math.round(30 * 1e7), 123);

out.write(outHdr);
out.write(finalRootBuf);
out.write(metaBytes);
if (allLeavesBuf.length) out.write(allLeavesBuf);

// Download batches with bounded lookahead concurrency and stream sequentially into the file
let downloadedBytes = 0;
let nextBatch = 0;
let writeBatch = 0;
const ready = new Map();
const MAX_INFLIGHT = CONCURRENCY;

async function pump() {
  const inflight = new Set();
  const startNext = () => {
    while (inflight.size < MAX_INFLIGHT && nextBatch < batches.length) {
      const idx = nextBatch++;
      const batch = batches[idx];
      const p = fetchRange(tileOff + batch.start, Number(batch.end - batch.start)).then((buf) => {
        ready.set(idx, buf);
      });
      inflight.add(p);
      p.finally(() => inflight.delete(p));
    }
  };
  startNext();
  while (writeBatch < batches.length) {
    while (!ready.has(writeBatch)) {
      await Promise.race(inflight);
    }
    const buf = ready.get(writeBatch);
    ready.delete(writeBatch);
    const batch = batches[writeBatch++];
    for (const blob of batch.blobs) {
      const rel = Number(blob.srcOff - batch.start);
      const slice = buf.subarray(rel, rel + blob.len);
      if (!out.write(slice)) await new Promise((res) => out.once('drain', res));
      downloadedBytes += blob.len;
    }
    if (writeBatch % 25 === 0 || writeBatch === batches.length) {
      console.log(
        `Progress: ${writeBatch}/${batches.length} batches (${(downloadedBytes / 1048576).toFixed(1)} MB)`,
      );
    }
    startNext();
  }
}

await pump();
await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
await rename(tmpFile, OUT_FILE);
console.log(
  `PMTiles v3 archive ready: ${OUT_FILE} (${(Number(outTileOff + dstCursor) / 1048576).toFixed(1)} MB)`,
);
