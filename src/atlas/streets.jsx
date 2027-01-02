/**
 * 街道矢量瓦片合成绘制模块：
 * 负责将 Worker 栅格化的街道瓦片以平滑交叉渐变叠绘至主 Canvas，
 * 并在缩放期间使用祖先/子瓦片兜底避免闪烁，同时输出防遮挡地名标注。
 */
import { mapFontStack } from './fonts';
import { regionLabel } from '../regionNames.ts';
import { within, reduce } from './shared.jsx';
import { snapZoom } from './tiles';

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
      const tx = ((i % n) + n) % n;
      const x = edge(i, left),
        y = edge(j, top);
      cells.push({
        z,
        tx,
        ty: j,
        key: `${z}/${tx}/${j}`,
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
  const rawZ = within(Math.round(Math.log2((360 * c.s) / 600)), 7, 14);
  const z = snapZoom(rawZ);
  const tiles = m.tiles;
  tiles.begin(opacity ? z : 0);
  const cells = opacity ? viewport(c, w, h, r, z) : [];
  for (const cell of cells) cell.layer = tiles.read(cell.key);
  const moving = m.goal || m.keys.size;
  tiles.end(!moving);
  if (!opacity) {
    return false;
  }

  const now = performance.now();
  const labels = [];
  g.save();

  // First pass: paint ancestor/child pyramid fallbacks for any cell not yet fully opaque, so zooming never flashes blank.
  let anyUncovered = false;
  for (const cell of cells) {
    const exactAlpha = cell.layer ? (reduce() ? 1 : soften(0, 220, now - cell.layer.ready)) : 0;
    if (exactAlpha >= 1) continue;
    let covered = false;
    const ancestor = tiles.findAncestor(cell.z, cell.tx, cell.ty);
    if (ancestor) {
      const img = ancestor.layer.data;
      g.globalAlpha = opacity;
      g.drawImage(
        img,
        ancestor.sx * img.width,
        ancestor.sy * img.height,
        ancestor.sw * img.width,
        ancestor.sh * img.height,
        cell.x,
        cell.y,
        cell.w,
        cell.h,
      );
      covered = true;
      if (!cell.layer) {
        for (const label of ancestor.layer.labels) {
          if (
            label.x >= ancestor.sx &&
            label.x < ancestor.sx + ancestor.sw &&
            label.y >= ancestor.sy &&
            label.y < ancestor.sy + ancestor.sh
          ) {
            labels.push({
              ...label,
              x: cell.x + ((label.x - ancestor.sx) / ancestor.sw) * cell.w,
              y: cell.y + ((label.y - ancestor.sy) / ancestor.sh) * cell.h,
              alpha: opacity,
            });
          }
        }
      }
    } else {
      const children = tiles.findChildren(cell.z, cell.tx, cell.ty);
      if (children.length) {
        g.globalAlpha = opacity;
        for (const child of children) {
          g.drawImage(
            child.layer.data,
            cell.x + child.dx * cell.w,
            cell.y + child.dy * cell.h,
            child.dw * cell.w,
            child.dh * cell.h,
          );
        }
        covered = children.length >= 4;
      }
    }
    if (!covered) anyUncovered = true;
  }

  if (anyUncovered && c.s > 215) {
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(247,246,235,' + soften(215, 550, c.s) * 0.78 + ')';
    for (const cell of cells) {
      if (cell.layer) continue;
      if (
        !tiles.findAncestor(cell.z, cell.tx, cell.ty) &&
        !tiles.findChildren(cell.z, cell.tx, cell.ty).length
      ) {
        g.fillRect(cell.x, cell.y, cell.w, cell.h);
      }
    }
  }

  // Second pass: paint crisp exact-zoom tiles with smooth fade-in over pyramid placeholders.
  let complete = true;
  for (const { layer, x, y, w, h } of cells) {
    if (!layer) {
      complete = false;
      continue;
    }
    const alpha = reduce() ? 1 : soften(0, 220, now - layer.ready);
    if (alpha < 1) {
      complete = false;
      m.repaint();
    }
    g.globalAlpha = opacity * alpha;
    g.drawImage(layer.data, x, y, w, h);
    for (const label of layer.labels)
      labels.push({ ...label, x: x + label.x * w, y: y + label.y * h, alpha: alpha * opacity });
  }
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
  g.font = '500 12px ' + mapFontStack;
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
