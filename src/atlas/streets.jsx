import { regionLabel } from '../regionNames.ts';
import { within, reduce } from './shared.jsx';

export function soften(a, b, s) {
  const t = within((s - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// The atlas stores both axes in Mercator degrees. Round shared edges in device pixels.
function viewport({ lng, lat, s }, w, h, r, z) {
  const n = 2 ** z,
    size = (360 * s) / n;
  const left = (180 + lng) * s - w / 2,
    top = (180 - lat) * s - h / 2;
  const edge = (i, start) => Math.round((i * size - start) * r) / r;
  const cells = [];
  for (let j = Math.max(0, Math.floor(top / size)); j < Math.min(n, (top + h) / size); j++)
    for (let i = Math.floor(left / size); i < (left + w) / size; i++) {
      const x = edge(i, left),
        y = edge(j, top);
      cells.push({
        key: [z, ((i % n) + n) % n, j].join('/'),
        x,
        y,
        w: edge(i + 1, left) - x,
        h: edge(j + 1, top) - y,
      });
    }
  return cells.sort(
    (a, b) =>
      Math.hypot(a.x + size / 2 - w / 2, a.y + size / 2 - h / 2) -
      Math.hypot(b.x + size / 2 - w / 2, b.y + size / 2 - h / 2),
  );
}

export function paintStreets(m, g, c, w, h, r) {
  const opacity = soften(115, 215, c.s);
  const z = within(Math.round(Math.log2((360 * c.s) / 600)), 7, 14);
  const tiles = m.tiles;
  tiles.begin();
  const cells = opacity ? viewport(c, w, h, r, z) : [];
  for (const cell of cells) cell.layer = tiles.read(cell.key);
  const moving = m.goal || m.keys.size;
  tiles.end(!moving);
  if (!opacity) {
    m.lastZoom = null;
    return false;
  }
  const now = performance.now();
  const labels = [];
  g.save();
  if (c.s > 215 && (moving || cells.some((cell) => !cell.layer))) {
    g.fillStyle = 'rgba(247,246,235,' + soften(215, 550, c.s) * 0.91 + ')';
    g.fillRect(0, 0, w, h);
  }
  // Reuse the previous zoom during a flight without requesting extra tiles.
  if (m.lastZoom && m.lastZoom !== z && Math.abs(m.lastZoom - z) <= 2) {
    g.globalAlpha = opacity;
    const previous = viewport(c, w, h, r, m.lastZoom);
    for (const { key, x, y, w, h } of previous) {
      const cached = tiles.peek(key);
      if (cached) g.drawImage(cached.data, x, y, w, h);
    }
  }
  let complete = true;
  for (const { layer, x, y, w, h } of cells) {
    if (!layer) {
      complete = false;
      continue;
    }
    const alpha = reduce() ? 1 : soften(0, 240, now - layer.ready);
    if (alpha < 1) {
      complete = false;
      m.repaint();
    }
    g.globalAlpha = opacity * alpha;
    g.drawImage(layer.data, x, y, w, h);
    for (const label of layer.labels)
      labels.push({ ...label, x: x + label.x * w, y: y + label.y * h, alpha: alpha * opacity });
  }
  if (complete) m.lastZoom = z;
  g.restore();
  return labels;
}

export function streetNames(m, g, labels, free, block) {
  const used = new Set(m.pins.filter((p) => !m.pinNodes.get(p.key)?.hidden).map((p) => p.name));
  if (m.picking) used.add(m.picking.city);
  const mobile = m.w < 760;
  const limit = mobile ? 4 : 10;
  let count = 0;
  if (m.picking) {
    block(m.w / 2, m.h / 2 - 10, 38, 38);
    block(m.w / 2, 46, Math.min(220, m.w / 2), 42);
  }
  g.save();
  g.lineWidth = 3;
  g.strokeStyle = '#f9f7ef';
  g.lineJoin = 'round';
  g.font = '500 12px AtlasSC,Voyage,sans-serif';
  for (const { text: raw, x, y, town, alpha } of labels.sort((a, b) => a.rank - b.rank)) {
    if (count >= limit) break;
    const text = regionLabel(raw);
    if (used.has(text) || used.has(text.replace(/市$/, '')) || alpha < 0.05) continue;
    const half = g.measureText(text).width / 2;
    if (half > (mobile ? 65 : 95) || !free(x, y, half + 13, 28)) continue;
    used.add(text);
    g.globalAlpha = alpha;
    g.fillStyle = town ? '#657067' : '#195956';
    const baseline = town ? y : y - 13;
    g.strokeText(text, x, baseline);
    g.fillText(text, x, baseline);
    if (!town) {
      g.beginPath();
      g.arc(x, y, 3, 0, 2 * Math.PI);
      g.stroke();
      g.fill();
      m.landmarks.push({ x, y, text, half });
    }
    block(x, y, Math.max(half + 20, mobile ? 54 : 74), mobile ? 38 : 48);
    count++;
  }
  g.restore();
}
