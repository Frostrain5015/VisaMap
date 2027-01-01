import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { Label, TileRequest, StreetImage } from './tiles';

const source = import.meta.env.VITE_VECTOR_TILEJSON || 'https://tiles.openfreemap.org/planet';
let template: Promise<string> | undefined;

async function resolveTemplate(): Promise<string> {
  const response = await fetch(source, {
    signal: AbortSignal.timeout(10000),
    referrerPolicy: 'strict-origin-when-cross-origin',
    credentials: 'omit',
  });
  if (!response.ok) throw Error('TileJSON');
  const meta: unknown = await response.json();
  if (!meta || typeof meta !== 'object' || !('tiles' in meta) || !Array.isArray(meta.tiles))
    throw Error('TileJSON');
  const url: unknown = meta.tiles[0];
  if (typeof url !== 'string' || !url.startsWith('https://') || !url.includes('{z}/{x}/{y}'))
    throw Error('Tile URL');
  return url;
}

const green = new Set([
  'wood',
  'grass',
  'farmland',
  'park',
  'forest',
  'cemetery',
  'recreation_ground',
]);
const highlights = [
  'attraction',
  'museum',
  'monument',
  'railway',
  'aquarium',
  'zoo',
  'viewpoint',
  'castle',
];
function render(buffer: ArrayBuffer, z: number): StreetImage {
  const layers = new VectorTile(new PbfReader(buffer)).layers;
  const n = z === 14 ? 1024 : 640;
  const canvas = new OffscreenCanvas(n, n);
  const g = canvas.getContext('2d')!;
  g.fillStyle = z < 9 ? '#e2ecdc' : '#f6f1e5';
  g.fillRect(0, 0, n, n);
  const paths = Array.from({ length: 8 }, () => new Path2D());
  const labels: Label[] = [];
  for (const name of [
    'landuse',
    'landcover',
    'water',
    'waterway',
    'transportation',
    'place',
    'poi',
    'aerodrome_label',
  ]) {
    const layer = layers[name];
    if (!layer || (z < 12 && name === 'poi')) continue;
    const k = n / layer.extent;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i),
        p = feature.properties,
        kind = String(p.class);
      if (name === 'place' || name === 'poi' || name === 'aerodrome_label') {
        const town = name === 'place',
          airport = name === 'aerodrome_label';
        if (town && !['city', 'town', 'suburb', 'quarter', 'village'].includes(kind)) continue;
        if (
          !town &&
          !airport &&
          (!highlights.includes(kind) || (kind === 'railway' && p.subclass !== 'station'))
        )
          continue;
        // Use translated names as a tie-breaker for widely recognised landmarks.
        if (
          name === 'poi' &&
          ['attraction', 'monument', 'viewpoint'].includes(kind) &&
          !p['name:zh'] &&
          !p['name:en'] &&
          !p['name:ja'] &&
          !p['name:fr'] &&
          !p['name:de']
        )
          continue;
        const text = String(p['name:zh'] || p.name_zh || p.name || '').trim();
        if (!text || text.length > 36 || feature.type !== 1) continue;
        const pt = feature.loadGeometry()[0]?.[0];
        if (!pt || pt.x < 0 || pt.y < 0 || pt.x >= layer.extent || pt.y >= layer.extent) continue;
        const rank =
          Number(p.rank || 1) +
          (town ? (kind === 'city' ? 0 : 5) : airport ? 0 : highlights.indexOf(kind)) -
          (p['name:zh'] ? 3 : 0);
        labels.push({ text, x: pt.x / layer.extent, y: pt.y / layer.extent, rank, town });
        continue;
      }
      let idx = -1;
      if (name === 'landuse' || name === 'landcover') {
        if (green.has(kind)) idx = 1;
        else if (['residential', 'industrial', 'commercial', 'retail', 'school'].includes(kind))
          idx = 0;
      } else if (name === 'water') idx = 2;
      else if (name === 'waterway' && (kind === 'river' || kind === 'canal')) idx = 3;
      else if (name === 'transportation' && feature.type === 2) {
        if (['motorway', 'trunk', 'primary'].includes(kind)) idx = 7;
        else if (['secondary', 'tertiary'].includes(kind)) idx = 6;
        else if (z >= 11 && kind === 'rail' && !p.service) idx = 5;
        else if (z >= 12 && (kind === 'minor' || (z === 14 && kind === 'service'))) idx = 4;
      }
      if (idx < 0) continue;
      const path = paths[idx];
      for (const line of feature.loadGeometry()) {
        path.moveTo(line[0].x * k, line[0].y * k);
        for (let j = 1; j < line.length; j++) path.lineTo(line[j].x * k, line[j].y * k);
        if (idx < 3) path.closePath();
      }
    }
  }
  ['#ebe4d5', '#c5dac1', '#a3d2dc'].forEach((color, i) => {
    g.fillStyle = color;
    g.fill(paths[i]);
  });
  g.lineJoin = g.lineCap = 'round';
  const stroke = (i: number, color: string, width: number) => {
    g.strokeStyle = color;
    g.lineWidth = (width * n) / 610;
    g.stroke(paths[i]);
  };
  stroke(3, '#99cdd8', 2);
  stroke(4, '#e2daca', 2);
  stroke(4, '#fffefb', 1.3);
  stroke(5, '#acb9b1', 1.45);
  g.setLineDash([5, 5]);
  stroke(5, '#fff', 0.82);
  g.setLineDash([]);
  stroke(6, '#d9cfbf', 3.2);
  stroke(6, '#fffdf7', 2.15);
  stroke(7, '#dfbd8c', 4);
  stroke(7, '#ffe5ac', 3);
  return {
    data: canvas.transferToImageBitmap(),
    labels: labels.sort((a, b) => a.rank - b.rank).slice(0, 64),
  };
}

const running = new Map<string, AbortController>();
self.onmessage = async ({ data: { key, cancel, id } }: MessageEvent<TileRequest>) => {
  if (cancel) {
    running.get(key)?.abort();
    return;
  }
  const controller = new AbortController();
  running.set(key, controller);
  try {
    template ??= resolveTemplate().catch((err: unknown) => {
      template = undefined;
      throw err;
    });
    const url = (await template).replace('{z}/{x}/{y}', key);
    const response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'strict-origin-when-cross-origin',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(14000)]),
    });
    if (!response.ok) {
      if (response.status === 404) template = undefined;
      throw Error('Vector tile');
    }
    const bytes = await response.arrayBuffer();
    if (controller.signal.aborted) return;
    const image = render(bytes, Number(key.split('/')[0]));
    self.postMessage({ key, image, id }, { transfer: [image.data] });
  } catch {
    if (!controller.signal.aborted) self.postMessage({ key, id });
  } finally {
    if (running.get(key) === controller) running.delete(key);
  }
};
