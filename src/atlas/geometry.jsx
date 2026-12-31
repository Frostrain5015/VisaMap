import { within } from './shared.jsx';
import { allDestinations } from '../destinations.ts';
import { RES } from './resources.jsx';
const pi = Math.PI,
  proj = (lat) => (Math.log(Math.tan(pi / 4 + (within(lat, -85, 85) * pi) / 360)) * 180) / pi;
const project = ([x, y]) => [x, proj(y)];
const wrap = (a, b) => a + 360 * Math.round((b - a) / 360);
const anchors = new Map([
  ...allDestinations.map((d) => [d.code, d.center]),
  ...RES.world.map(([code, anchor]) => [code, anchor]),
]);
const shapes = RES.world.map(([code, anchor, rings]) => {
  let path = new Path2D(),
    minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (let part of rings)
    for (let ring of part) {
      let start = true;
      for (const pair of ring) {
        let [x, y] = project(pair);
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
  return { code, path, minX, maxX, minY, maxY };
});

export { proj, wrap, project, anchors, shapes, pi };
