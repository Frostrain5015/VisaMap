import type { MultiPolygon, Polygon, Position } from 'geojson';

type Point = [number, number];
function ringArea(ring: Position[]): number {
  return (
    ring.reduce((sum, p, index) => {
      const q = ring[(index + 1) % ring.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0) / 2
  );
}
function containsRing(point: Point, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (
      a[1] > point[1] !== b[1] > point[1] &&
      point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  return inside;
}
function contains(point: Point, rings: Position[][]): boolean {
  return containsRing(point, rings[0]) && !rings.slice(1).some((ring) => containsRing(point, ring));
}
// Use the largest connected polygon, never the centroid of distant islands together.
// If its area centroid is outside a concave coastline, choose a nearby interior point.
export function flagAnchor(geometry: Polygon | MultiPolygon): Point {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const rings = [...polygons].sort(
    (a, b) => Math.abs(ringArea(b[0])) - Math.abs(ringArea(a[0])),
  )[0];
  const ring = rings[0];
  const area = ringArea(ring);
  let x = 0,
    y = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 1) % ring.length];
    const cross = p[0] * q[1] - q[0] * p[1];
    x += (p[0] + q[0]) * cross;
    y += (p[1] + q[1]) * cross;
  }
  const centroid: Point = area === 0 ? [ring[0][0], ring[0][1]] : [x / (6 * area), y / (6 * area)];
  if (contains(centroid, rings)) return centroid;
  const minX = Math.min(...ring.map((p) => p[0])),
    maxX = Math.max(...ring.map((p) => p[0]));
  const minY = Math.min(...ring.map((p) => p[1])),
    maxY = Math.max(...ring.map((p) => p[1]));
  let closest: Point | null = null;
  let distance = Infinity;
  for (let i = 0; i < 32; i++)
    for (let j = 0; j < 32; j++) {
      const point: Point = [
        minX + ((maxX - minX) * (i + 0.5)) / 32,
        minY + ((maxY - minY) * (j + 0.5)) / 32,
      ];
      const d = (point[0] - centroid[0]) ** 2 + (point[1] - centroid[1]) ** 2;
      if (d < distance && contains(point, rings)) {
        closest = point;
        distance = d;
      }
    }
  return closest ?? [ring[0][0], ring[0][1]];
}

export function pointInGeometry(point: Point, geometry: Polygon | MultiPolygon): boolean {
  return geometry.type === 'Polygon'
    ? contains(point, geometry.coordinates)
    : geometry.coordinates.some((rings) => contains(point, rings));
}
