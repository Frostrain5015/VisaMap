import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const sourceUrl =
  'https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/9469f09/releaseData/gbOpen/KOR/ADM1/geoBoundaries-KOR-ADM1.geojson';
const cachePath = path.join(root, 'data/sources/korea-adm1.geojson');
let source;
try {
  source = await readFile(cachePath, 'utf8');
} catch {
  const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Regional boundary HTTP ${response.status}`);
  source = await response.text();
  JSON.parse(source); // Reject an unexpected Git LFS pointer or HTML before caching.
  await writeFile(cachePath, source);
}
const admin = JSON.parse(source);
const definitions = JSON.parse(
  await readFile(path.join(root, 'data/regional-overrides.json'), 'utf8'),
);
const worldSource = await readFile(path.join(root, 'public/data/world.geojson'), 'utf8');
const world = JSON.parse(worldSource);
const counts = [];
const regionCodes = new Set();
for (const region of definitions) {
  if (
    !/^[A-Z]{2}-[A-Z0-9]+$/.test(region.code) ||
    region.code === region.parentCode ||
    !/^[A-Z]{2}$/.test(region.parentCode)
  )
    throw new Error('Invalid region identity');
  if (
    regionCodes.has(region.code) ||
    world.features.some((feature) => feature.properties.code === region.code)
  )
    throw new Error(`Duplicate regional code ${region.code}`);
  regionCodes.add(region.code);
  if (
    region.policy?.tourismReminders !== undefined &&
    (!Array.isArray(region.policy.tourismReminders) ||
      !region.policy.tourismReminders.every((reminder) => typeof reminder === 'string'))
  )
    throw new Error(`Invalid regional reminders ${region.code}`);
  if (
    !Array.isArray(region.center) ||
    region.center.length !== 2 ||
    !region.center.every(Number.isFinite) ||
    !Number.isFinite(region.zoom) ||
    !['free', 'arrival', 'evisa', 'eta', 'required', 'permit', 'unknown'].includes(
      region.policy?.base,
    ) ||
    !Array.isArray(region.policy.sources) ||
    !region.policy.sources.length ||
    !region.policy.sources.every(
      (source) => typeof source.url === 'string' && source.url.startsWith('https://'),
    )
  )
    throw new Error(`Invalid regional policy ${region.code}`);
  const shape = region.geometry.adminShapeISO
    ? admin.features.find(
        (feature) => feature.properties.shapeISO === region.geometry.adminShapeISO,
      )
    : undefined;
  const country = world.features.find((feature) => feature.properties.code === region.parentCode);
  if ((!shape && !region.geometry.bounds) || !country || country.geometry.type !== 'MultiPolygon')
    throw new Error('Missing administrative shape or parent geometry');
  const points = shape?.geometry.coordinates.flat(shape.geometry.type === 'MultiPolygon' ? 2 : 1);
  const bbox = points
    ? [
        Math.min(...points.map((point) => point[0])),
        Math.min(...points.map((point) => point[1])),
        Math.max(...points.map((point) => point[0])),
        Math.max(...points.map((point) => point[1])),
      ]
    : region.geometry.bounds;
  if (
    !Array.isArray(bbox) ||
    bbox.length !== 4 ||
    !bbox.every(Number.isFinite) ||
    bbox[0] >= bbox[2] ||
    bbox[1] >= bbox[3]
  )
    throw new Error(`Invalid selection extent ${region.code}`);
  // Classify whole disconnected country polygons using the administrative extent.
  // Keep the existing coastline exactly, so parent/exception never overlap or leave slivers.
  const inside = (polygon) =>
    polygon
      .flat()
      .every(
        (point) =>
          point[0] >= bbox[0] - 0.05 &&
          point[0] <= bbox[2] + 0.05 &&
          point[1] >= bbox[1] - 0.05 &&
          point[1] <= bbox[3] + 0.05,
      );
  const selected = country.geometry.coordinates.filter(inside);
  const rest = country.geometry.coordinates.filter((polygon) => !inside(polygon));
  if (selected.length !== region.geometry.expectedPolygonCount || !rest.length)
    throw new Error(`Ambiguous regional partition ${region.code}`);
  country.geometry.coordinates = rest;
  world.features.push({
    type: 'Feature',
    properties: {
      code: region.code,
      parentCode: region.parentCode,
      name: region.name,
      labelX: region.center[0],
      labelY: region.center[1],
    },
    geometry: { type: 'MultiPolygon', coordinates: selected },
  });
  counts.push({
    code: region.code,
    parentCode: region.parentCode,
    selectedPolygons: selected.length,
    remainingPolygons: rest.length,
    selectionBounds: bbox,
    selectionBasis: shape
      ? 'geoBoundaries administrative extent'
      : 'Reviewed island extent in the original Natural Earth coastline',
  });
}
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
await writeFile(path.join(root, 'public/data/world-policy-regions.geojson'), JSON.stringify(world));
await writeFile(path.join(root, 'src/data/regional-policies.json'), json(definitions));
await writeFile(path.join(root, 'public/data/regional-policies.json'), json(definitions));
await writeFile(
  path.join(root, 'public/data/regional-provenance.json'),
  json({
    sourceUrl,
    sourceCommit: '9469f09',
    sourceSha256: createHash('sha256').update(source).digest('hex'),
    baseMapSha256: createHash('sha256').update(worldSource).digest('hex'),
    boundarySource: 'Natural Earth via geoBoundaries gbOpen KOR ADM1',
    boundaryYear: 2021,
    license: 'Public Domain',
    licenseUrl: 'https://www.naturalearthdata.com/about/terms-of-use/',
    extraction:
      'Administrative or reviewed island extents identify disconnected polygons in the existing Natural Earth 1:50m country coastline; display geometry is partitioned without duplication. Small islands absent from the base map are not invented.',
    regions: counts,
  }),
);
console.log(
  `Built ${counts.length} regional exception(s), preserving parent coastline partitions.`,
);
