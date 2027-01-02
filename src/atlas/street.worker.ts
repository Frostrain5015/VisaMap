/**
 * 矢量街道瓦片离线解码 Worker：
 * 在后台线程解析 Mapbox Vector Tile（PBF），按 Tropic 暖色调主题光栅化为 OffscreenCanvas ImageBitmap 并提取地名标注。
 */
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { Label, TileDecodeRequest, StreetImage } from './tiles';

const green = new Set([
  'wood',
  'grass',
  'farmland',
  'park',
  'forest',
  'cemetery',
  'recreation_ground',
  'garden',
  'meadow',
  'nature_reserve',
  'national_park',
  'golf_course',
  'pitch',
  'village_green',
  'orchard',
  'vineyard',
  'scrub',
  'wetland',
]);
const urban = new Set([
  'residential',
  'industrial',
  'commercial',
  'retail',
  'school',
  'university',
  'college',
  'hospital',
  'pedestrian',
  'aerodrome',
  'railway',
]);
const omtHighlights = [
  'attraction',
  'museum',
  'monument',
  'railway',
  'aquarium',
  'zoo',
  'viewpoint',
  'castle',
];
const pmHighlights = [
  'aerodrome',
  'station',
  'attraction',
  'museum',
  'monument',
  'castle',
  'palace',
  'temple',
  'shrine',
  'aquarium',
  'zoo',
  'viewpoint',
  'theme_park',
  'ferry_terminal',
];

function localizedName(p: Record<string, unknown>): string {
  const raw = p['name:zh-Hans'] || p['name:zh'] || p.name_zh || p['name:zh-Hant'] || p.name || '';
  return String(raw).trim();
}

function addGeometry(path: Path2D, geom: { x: number; y: number }[][], k: number, close: boolean) {
  for (const line of geom) {
    if (!line.length) continue;
    path.moveTo(line[0].x * k, line[0].y * k);
    for (let j = 1; j < line.length; j++) path.lineTo(line[j].x * k, line[j].y * k);
    if (close) path.closePath();
  }
}

function render(buffer: ArrayBuffer, z: number): StreetImage {
  const n = z >= 12 ? 1024 : 768;
  const canvas = new OffscreenCanvas(n, n);
  const g = canvas.getContext('2d')!;
  g.fillStyle = z < 9 ? '#e2ecdc' : '#f6f1e5';
  g.fillRect(0, 0, n, n);
  if (buffer.byteLength === 0) {
    return { data: canvas.transferToImageBitmap(), labels: [] };
  }
  const layers = new VectorTile(new PbfReader(buffer)).layers;
  const isProtomaps = Boolean(layers.roads || layers.places || layers.earth);
  const paths = Array.from({ length: 8 }, () => new Path2D());
  const labels: Label[] = [];

  if (isProtomaps) {
    for (const name of ['landuse', 'water', 'roads', 'places', 'pois']) {
      const layer = layers[name];
      if (!layer || (z < 12 && name === 'pois')) continue;
      const k = n / layer.extent;
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        const p = feature.properties;
        const kind = String(p.kind || '');
        const detail = String(p.kind_detail || '');

        if (name === 'places' || name === 'pois') {
          if (feature.type !== 1) continue;
          const town = name === 'places';
          if (town) {
            if (!['locality', 'macrohood', 'neighbourhood'].includes(kind)) continue;
            if (z < 12 && kind === 'neighbourhood') continue;
          } else if (!pmHighlights.includes(kind)) {
            continue;
          }
          const text = localizedName(p);
          if (!text || text.length > 36) continue;
          const pt = feature.loadGeometry()[0]?.[0];
          if (!pt || pt.x < 0 || pt.y < 0 || pt.x >= layer.extent || pt.y >= layer.extent) continue;
          const hasZh = Boolean(p['name:zh-Hans'] || p['name:zh'] || p['name:zh-Hant']);
          const rank = town
            ? (detail === 'city' ? 0 : kind === 'locality' ? 3 : 6) +
              Number(p.min_zoom || 6) -
              (hasZh ? 3 : 0)
            : pmHighlights.indexOf(kind) + Number(p.min_zoom || 10) - (hasZh ? 3 : 0);
          labels.push({ text, x: pt.x / layer.extent, y: pt.y / layer.extent, rank, town });
          continue;
        }

        let idx = -1;
        if (name === 'landuse' && feature.type === 3) {
          if (green.has(kind)) idx = 1;
          else if (urban.has(kind)) idx = 0;
        } else if (name === 'water') {
          if (feature.type === 3) idx = 2;
          else if (
            feature.type === 2 &&
            (kind === 'river' || kind === 'canal' || kind === 'waterway')
          )
            idx = 3;
        } else if (name === 'roads' && feature.type === 2) {
          if (kind === 'highway' || ['motorway', 'trunk', 'primary'].includes(detail)) idx = 7;
          else if (
            kind === 'major_road' ||
            kind === 'medium_road' ||
            ['secondary', 'tertiary'].includes(detail)
          )
            idx = 6;
          else if (z >= 10 && kind === 'rail' && detail !== 'service') idx = 5;
          else if (z >= 12 && (kind === 'minor_road' || (z >= 14 && kind === 'other'))) idx = 4;
        }
        if (idx < 0) continue;
        addGeometry(paths[idx], feature.loadGeometry(), k, idx < 3);
      }
    }
  } else {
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
            (!omtHighlights.includes(kind) || (kind === 'railway' && p.subclass !== 'station'))
          )
            continue;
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
          const text = localizedName(p);
          if (!text || text.length > 36 || feature.type !== 1) continue;
          const pt = feature.loadGeometry()[0]?.[0];
          if (!pt || pt.x < 0 || pt.y < 0 || pt.x >= layer.extent || pt.y >= layer.extent) continue;
          const rank =
            Number(p.rank || 1) +
            (town ? (kind === 'city' ? 0 : 5) : airport ? 0 : omtHighlights.indexOf(kind)) -
            (p['name:zh'] ? 3 : 0);
          labels.push({ text, x: pt.x / layer.extent, y: pt.y / layer.extent, rank, town });
          continue;
        }
        let idx = -1;
        if (name === 'landuse' || name === 'landcover') {
          if (green.has(kind)) idx = 1;
          else if (urban.has(kind)) idx = 0;
        } else if (name === 'water') idx = 2;
        else if (name === 'waterway' && (kind === 'river' || kind === 'canal')) idx = 3;
        else if (name === 'transportation' && feature.type === 2) {
          if (['motorway', 'trunk', 'primary'].includes(kind)) idx = 7;
          else if (['secondary', 'tertiary'].includes(kind)) idx = 6;
          else if (z >= 10 && kind === 'rail' && !p.service) idx = 5;
          else if (z >= 12 && (kind === 'minor' || (z === 14 && kind === 'service'))) idx = 4;
        }
        if (idx < 0) continue;
        addGeometry(paths[idx], feature.loadGeometry(), k, idx < 3);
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

self.onmessage = ({ data: { key, id, bytes } }: MessageEvent<TileDecodeRequest>) => {
  try {
    const image = render(bytes, Number(key.split('/')[0]));
    self.postMessage({ key, image, id }, { transfer: [image.data] });
  } catch {
    self.postMessage({ key, id });
  }
};
