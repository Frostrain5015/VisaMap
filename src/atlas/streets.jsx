import { within, reduce } from './shared.jsx';
import { RES } from './resources.jsx';
import { wrap } from './geometry.jsx';
function tilePaths(tile) {
  if (tile.paths) return tile.paths;
  tile.paths = tile[0].map((code) => {
    let path = new Path2D(),
      bytes = atob(code),
      j = 0,
      x = 0,
      y = 0;
    function take() {
      let n = 0,
        s = 0,
        a;
      do {
        a = bytes.charCodeAt(j++);
        n |= (a & 127) << s;
        s += 7;
      } while (a & 128);
      return (n >>> 1) ^ -(n & 1);
    }
    while (j < bytes.length) {
      const v = take();
      x += v >> 1;
      y += take();
      if (v & 1) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    return path;
  });
  return tile.paths;
}
const soften = (a, b, s) => {
  const t = within((s - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const sheetKey = (z, i, j) => z + ',' + i + ',' + j;
const atlasPaintCache = new Map(),
  maskCache = new Map();
const gaps = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];
function maskAt(mask, u, v) {
  let d = 1;
  for (let i = 0; i < 8; i++) {
    if (!(mask & (1 << i))) continue;
    const [a, b] = gaps[i],
      x = a < 0 ? u : a > 0 ? 1 - u : 0,
      y = b < 0 ? v : b > 0 ? 1 - v : 0;
    d = Math.min(d, Math.sqrt(x * x + y * y));
  }
  return soften(0.012, 0.43, d);
}
function edgeMask(mask, soft = false) {
  const key = mask + (soft ? 256 : 0);
  if (maskCache.has(key)) return maskCache.get(key);
  const el = document.createElement('canvas'),
    n = 96;
  el.width = el.height = n;
  const g = el.getContext('2d'),
    data = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const alpha = maskAt(mask, ((i % n) + 0.5) / n, (Math.floor(i / n) + 0.5) / n);
    data.data[i * 4 + 3] = Math.round(255 * (soft ? 1 - soften(0.2, 1, alpha) : alpha));
  }
  g.putImageData(data, 0, 0);
  maskCache.set(key, el);
  return el;
}
// Cache the blend in the tile itself. No filtering or pixel readback during pan.
const blurSheet = document.createElement('canvas'),
  blurInput = document.createElement('canvas');
function softenBorder(g, mask, n) {
  const size = 288;
  const layer = blurSheet.getContext('2d'),
    hasFilter = 'filter' in layer;
  const scale = hasFilter ? size : 64;
  if (blurSheet.width !== size) blurSheet.width = blurSheet.height = size;
  if (blurInput.width !== scale) blurInput.width = blurInput.height = scale;
  const temp = blurInput.getContext('2d');
  temp.drawImage(g.canvas, 0, 0, scale, scale);
  layer.clearRect(0, 0, size, size);
  layer.save();
  if (hasFilter) layer.filter = 'blur(2.7px)';
  layer.drawImage(blurInput, 0, 0, size, size);
  layer.filter = 'none';
  layer.globalCompositeOperation = 'destination-in';
  layer.drawImage(edgeMask(mask, true), 0, 0, size, size);
  layer.restore();
  g.resetTransform();
  g.drawImage(blurSheet, 0, 0, n, n);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(edgeMask(mask), 0, 0, n, n);
}
function stamp(data, z, i, j) {
  if (atlasPaintCache.has(data)) {
    const v = atlasPaintCache.get(data);
    atlasPaintCache.delete(data);
    atlasPaintCache.set(data, v);
    return v;
  }
  let mask = 0;
  gaps.forEach(([x, y], n) => {
    if (!RES.vectors.has(sheetKey(z, (i + x + 2 ** z) % 2 ** z, j + y))) mask |= 1 << n;
  });
  const factor = devicePixelRatio > 1.25 ? 1.5 : 1.125,
    n = (z >= 11 ? 864 : 640) * factor,
    el = document.createElement('canvas');
  el.width = el.height = n;
  const g = el.getContext('2d'),
    s = n / 4096;
  g.fillStyle = z === 7 ? '#e2ecdc' : '#f6f1e5';
  g.fillRect(0, 0, n, n);
  const paths = tilePaths(data);
  g.scale(s, s);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const fill = (index, h) => {
      g.fillStyle = h;
      g.fill(paths[index], 'evenodd');
    },
    stroke = (index, h, size) => {
      g.strokeStyle = h;
      g.lineWidth = (size * factor) / s;
      g.stroke(paths[index]);
    };
  fill(0, '#ebe4d5');
  fill(1, z === 7 ? '#c4ddc5' : '#c5dac1');
  fill(2, z === 7 ? '#add6e1' : '#a3d2dc');
  stroke(3, '#99cdd8', z < 10 ? 1.4 : 2.2);
  if (z >= 11) {
    stroke(4, '#e2daca', 1.9);
    stroke(4, '#fffefb', 1.2);
    stroke(5, '#acb9b1', 1.45);
    g.setLineDash([(4 * factor) / s, (5 * factor) / s]);
    stroke(5, '#fff', 0.82);
    g.setLineDash([]);
  }
  if (z === 7) {
    stroke(6, '#fcfbeb', 1);
    stroke(7, '#fffdf5', 1.6);
  } else if (z === 9) {
    stroke(6, '#fff', 1.4);
    stroke(7, '#dabc8d', 2.2);
    stroke(7, '#ffebc1', 1.55);
  } else {
    stroke(6, '#d9cfbf', 3.2);
    stroke(6, '#fffdf7', 2.15);
    stroke(7, '#dfbd8c', 4);
    stroke(7, '#ffe5ac', 3);
  }
  if (mask) softenBorder(g, mask, n);
  const entry = { el, mask };
  atlasPaintCache.set(data, entry);
  if (atlasPaintCache.size > (devicePixelRatio > 1.25 ? 22 : 30)) {
    const first = atlasPaintCache.keys().next().value;
    atlasPaintCache.delete(first);
    delete first.paths;
  }
  return entry;
}
function detailLimit(lng, lat) {
  const x = wrap(lng, 0) + 180,
    y = 180 - lat;
  for (const [z, limit] of [
    [12, 36000],
    [11, 36000],
    [9, 3650],
    [7, 1200],
  ]) {
    const k = 2 ** z / 360;
    if (RES.vectors.has(sheetKey(z, Math.floor(x * k), Math.floor(y * k)))) return limit;
  }
  return 640;
}
function paintStreets(m, g, c, w, h, r) {
  m.tiles.begin();
  if (c.s < 112) {
    m.tiles.end();
    return;
  }
  const now = performance.now();
  const cx = wrap(c.lng, 0),
    labels = [];
  const levels = [
    [7, 112, 314],
    [9, 405, 1060],
    [11, 1300, 2970],
    [12, 1690, 3440],
  ];
  const batches = [];
  // Determine the finest complete backing layer. Never paint separate islands over the world.
  for (let e = levels.length - 1; e >= 0; e--) {
    const [z, lo, hi] = levels[e],
      opacity = soften(lo, hi, c.s);
    if (!opacity) continue;
    const unit = 360 / 2 ** z,
      k = unit * c.s,
      x0 = (cx + 180) / unit,
      y0 = (180 - c.lat) / unit;
    const tiles = [];
    let complete = opacity === 1;
    for (let i = Math.floor(x0 - w / 2 / k); i <= Math.floor(x0 + w / 2 / k); i++)
      for (let j = Math.floor(y0 - h / 2 / k); j <= Math.floor(y0 + h / 2 / k); j++) {
        const key = sheetKey(z, (i + 2 ** z) % 2 ** z, j);
        const layer = RES.vectors.has(key) && m.tiles.read(key);
        if (!layer) {
          complete = false;
          continue;
        }
        const { data, ready } = layer,
          fade = reduce() ? 1 : soften(0, 260, now - ready);
        if (fade < 1) {
          complete = false;
          m.repaint();
        }
        const left = w / 2 + (i - x0) * k,
          top = h / 2 + (j - y0) * k;
        const { el, mask } = stamp(data, z, i, j);
        if (mask && complete) {
          const a = within(-left / k, 0, 1),
            b = within(-top / k, 0, 1),
            d = within((w - left) / k, 0, 1),
            f = within((h - top) / k, 0, 1);
          complete = [
            maskAt(mask, a, b),
            maskAt(mask, a, f),
            maskAt(mask, d, b),
            maskAt(mask, d, f),
          ].every((x) => x === 1);
        }
        tiles.push({ data, left, top, el, mask, fade });
      }
    if (tiles.length) batches.push({ z, tiles, k, opacity, hi, lo });
    if (complete) break;
  }
  m.tiles.end();
  if (!batches.length) return;
  g.save();
  g.resetTransform();
  for (const { tiles, k, opacity } of batches.slice().reverse()) {
    g.globalAlpha = opacity;
    for (const { el, left, top, fade } of tiles) {
      g.globalAlpha = opacity * fade;
      const x = Math.round(left * r),
        y = Math.round(top * r);
      g.drawImage(el, x, y, Math.round((left + k) * r) - x, Math.round((top + k) * r) - y);
    }
  }
  g.restore();
  for (const { tiles, k, opacity, z, lo, hi } of batches) {
    let alpha = soften(lo + (hi - lo) * 0.32, hi, c.s);
    if (z === 7) alpha *= 1 - soften(490, 970, c.s);
    if (z === 9) alpha *= 1 - soften(1575, 2960, c.s);
    if (alpha < 0.04) continue;
    for (const { data, left, top, mask, fade } of tiles)
      for (const [u, v, name] of data[1]) {
        if (!name || name.length > 12 || u < 0 || v < 0 || u >= 4096 || v >= 4096) continue;
        const x = left + (k * u) / 4096,
          y = top + (k * v) / 4096;
        let strength =
          alpha * fade * (mask ? soften(0.35, 1, maskAt(mask, u / 4096, v / 4096)) : 1);
        if (strength > 0.07 && x > 0 && y > 0 && x < w && y < h)
          labels.push([name.split(' / ')[0], x, y, strength]);
      }
  }
  return labels;
}

export { atlasPaintCache, detailLimit, paintStreets, soften };
