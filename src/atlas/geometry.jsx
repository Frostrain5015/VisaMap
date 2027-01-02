/**
 * 墨卡托投影与国家多边形预处理模块：
 * 预计算所有国家/地区边界的 Path2D、包围盒及最大连续陆地几何中心（用于国旗落点）。
 */
import { within } from './shared.jsx';
import { allDestinations } from '../destinationDirectory.ts';
import { RES } from './resources.jsx';

const pi = Math.PI,
  proj = (lat) => (Math.log(Math.tan(pi / 4 + (within(lat, -85, 85) * pi) / 360)) * 180) / pi,
  unproj = (y) => ((2 * Math.atan(Math.exp((y * pi) / 180)) - pi / 2) * 180) / pi;
const project = ([x, y]) => [x, proj(y)];
const wrap = (a, b) => a + 360 * Math.round((b - a) / 360);

// Compute largest contiguous landmass polygon area & geometric centroid in projected space
// so multi-entry territories (e.g. AU mainland + remote reefs) always anchor on the mainland.
function largestLandCentroid(rings) {
  let bestArea = -1,
    bestAnchor = null;
  for (const part of rings) {
    const outer = part[0];
    if (!outer || outer.length < 3) continue;
    let signedArea = 0,
      cx = 0,
      cy = 0;
    const baseLng = outer[0][0];
    for (let i = 0; i < outer.length; i++) {
      const [x0Raw, lat0] = outer[i];
      const [x1Raw, lat1] = outer[(i + 1) % outer.length];
      const x0 = wrap(x0Raw, baseLng),
        y0 = proj(lat0),
        x1 = wrap(x1Raw, baseLng),
        y1 = proj(lat1);
      const cross = x0 * y1 - x1 * y0;
      signedArea += cross;
      cx += (x0 + x1) * cross;
      cy += (y0 + y1) * cross;
    }
    const area = Math.abs(signedArea) / 2;
    if (area > bestArea) {
      bestArea = area;
      if (area > 1e-6) {
        bestAnchor = [wrap(cx / (3 * signedArea), 0), unproj(cy / (3 * signedArea))];
      }
    }
  }
  return { area: Math.max(0, bestArea), anchor: bestAnchor };
}

const anchors = new Map(allDestinations.map((d) => [d.code, d.center]));
const bestPolygonArea = new Map();

const shapes = RES.world.map(([code, fallbackAnchor, rings]) => {
  const path = new Path2D();
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const part of rings) {
    for (const ring of part) {
      let start = true;
      for (const pair of ring) {
        const [x, y] = project(pair);
        if (start) path.moveTo(x, y);
        else path.lineTo(x, y);
        start = false;
        minX = Math.min(x, minX);
        maxX = Math.max(x, maxX);
        minY = Math.min(y, minY);
        maxY = Math.max(y, maxY);
      }
      path.closePath();
    }
  }
  const { area, anchor } = largestLandCentroid(rings);
  const prevArea = bestPolygonArea.get(code) ?? -1;
  if (area > prevArea) {
    bestPolygonArea.set(code, area);
    anchors.set(code, anchor ?? fallbackAnchor);
  }
  return { code, path, minX, maxX, minY, maxY };
});

const shapesByCode = new Map();
for (const shape of shapes) {
  if (!shapesByCode.has(shape.code)) shapesByCode.set(shape.code, []);
  shapesByCode.get(shape.code).push(shape);
}

export { proj, unproj, wrap, project, anchors, shapes, shapesByCode, pi };
