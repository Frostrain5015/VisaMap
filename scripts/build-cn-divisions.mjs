// Build topologically consistent WGS-84 China mainland province (31) and prefecture-level city
// boundaries from Aliyun DataV GeoAtlas. Shared boundaries are extracted into topological arcs
// and simplified ONCE per arc so adjacent polygons match vertex-for-vertex with zero double lines,
// and interior borders are exported separately from national borders/coastlines.
import { writeFile } from 'node:fs/promises';

const BASE = 'https://geo.datav.aliyun.com/areas_v3/bound';
const EXCLUDED_PROVS = new Set([710000, 810000, 820000]); // TW, HK, MO have dedicated jurisdictions
const MUNICIPALITIES = new Set([110000, 120000, 310000, 500000]);

const SHORT_PROV = {
  110000: '北京',
  120000: '天津',
  130000: '河北',
  140000: '山西',
  150000: '内蒙古',
  210000: '辽宁',
  220000: '吉林',
  230000: '黑龙江',
  310000: '上海',
  320000: '江苏',
  330000: '浙江',
  340000: '安徽',
  350000: '福建',
  360000: '江西',
  370000: '山东',
  410000: '河南',
  420000: '湖北',
  430000: '湖南',
  440000: '广东',
  450000: '广西',
  460000: '海南',
  500000: '重庆',
  510000: '四川',
  520000: '贵州',
  530000: '云南',
  540000: '西藏',
  610000: '陕西',
  620000: '甘肃',
  630000: '青海',
  640000: '宁夏',
  650000: '新疆',
};

function sqDistSeg(p, a, b) {
  let x = a[0],
    y = a[1];
  let dx = b[0] - x,
    dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b[0];
      y = b[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p[0] - x;
  dy = p[1] - y;
  return dx * dx + dy * dy;
}

function simplifyDP(pts, sqTol) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxSq = 0,
      index = -1;
    for (let i = first + 1; i < last; i++) {
      const sq = sqDistSeg(pts[i], pts[first], pts[last]);
      if (sq > maxSq) {
        index = i;
        maxSq = sq;
      }
    }
    if (maxSq > sqTol && index > 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

function ringArea(ring) {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

function roundPt([x, y]) {
  return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
}

function vKey([x, y]) {
  return Math.round(x * 1e5) + ',' + Math.round(y * 1e5);
}

function edgeKey(a, b) {
  return a < b ? a + '|' + b : b + '|' + a;
}

// Topologically simplify a FeatureCollection whose adjacent polygons share vertices.
// Returns { polysById: Map<id, rings[][][]>, internalArcs: Point[][] }.
function simplifyTopology(features, tol, minArea) {
  const sqTol = tol * tol;
  const vertexCoords = new Map();
  const edgeOwners = new Map(); // ek -> Set(ownerId)
  const edgeVerts = new Map(); // ek -> [va, vb]
  const adj = new Map(); // v -> Set(ek)

  // Clean rings per feature (remove tiny island slivers, deduplicate consecutive quantized points)
  const cleaned = new Map();
  for (const feat of features) {
    const id = String(feat.properties.adcode);
    const geom = feat.geometry;
    const rawPolys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    const keptPolys = [];
    let biggestPoly = null,
      biggestArea = -1;

    for (const poly of rawPolys) {
      const area = ringArea(poly[0]);
      if (area > biggestArea) {
        biggestArea = area;
        biggestPoly = poly;
      }
      if (area < minArea && rawPolys.length > 1) continue;
      keptPolys.push(poly);
    }
    if (!keptPolys.length && biggestPoly) keptPolys.push(biggestPoly);

    const featPolys = [];
    for (const poly of keptPolys) {
      const rings = [];
      for (let r = 0; r < poly.length; r++) {
        if (r > 0 && ringArea(poly[r]) < minArea * 2) continue;
        const keys = [];
        for (const pt of poly[r]) {
          const k = vKey(pt);
          if (!vertexCoords.has(k)) vertexCoords.set(k, pt);
          if (keys.length === 0 || keys[keys.length - 1] !== k) keys.push(k);
        }
        if (keys.length > 1 && keys[0] !== keys[keys.length - 1]) keys.push(keys[0]);
        if (keys.length < 4) continue;
        rings.push(keys);
        for (let i = 0; i < keys.length - 1; i++) {
          const a = keys[i],
            b = keys[i + 1];
          if (a === b) continue;
          const ek = edgeKey(a, b);
          if (!edgeOwners.has(ek)) {
            edgeOwners.set(ek, new Set());
            edgeVerts.set(ek, a < b ? [a, b] : [b, a]);
          }
          edgeOwners.get(ek).add(id);
          if (!adj.has(a)) adj.set(a, new Set());
          if (!adj.has(b)) adj.set(b, new Set());
          adj.get(a).add(ek);
          adj.get(b).add(ek);
        }
      }
      if (rings.length) featPolys.push(rings);
    }
    cleaned.set(id, featPolys);
  }

  const ownerSig = (ek) => [...edgeOwners.get(ek)].sort().join(',');
  const otherVert = (ek, v) => {
    const [a, b] = edgeVerts.get(ek);
    return a === v ? b : a;
  };

  // A vertex is a junction if degree !== 2 or its 2 incident edges belong to different owner sets.
  const isJunction = (v) => {
    const inc = adj.get(v);
    if (!inc || inc.size !== 2) return true;
    const [e1, e2] = inc;
    return ownerSig(e1) !== ownerSig(e2);
  };

  const visited = new Set();
  const arcs = []; // { pts: Point[], internal: boolean }
  const dirEdgeToArc = new Map(); // "u>v" -> { arcId, forward }

  function traceArc(startV, firstEdge) {
    const verts = [startV];
    const edges = [];
    let curV = startV;
    let curE = firstEdge;
    while (true) {
      visited.add(curE);
      edges.push(curE);
      const nextV = otherVert(curE, curV);
      verts.push(nextV);
      if (nextV === startV || isJunction(nextV)) break;
      const inc = adj.get(nextV);
      let nextE = null;
      for (const e of inc) {
        if (e !== curE && !visited.has(e)) {
          nextE = e;
          break;
        }
      }
      if (!nextE) break;
      curV = nextV;
      curE = nextE;
    }
    const rawPts = verts.map((k) => vertexCoords.get(k));
    let simp;
    if (verts[0] === verts[verts.length - 1] && rawPts.length >= 5) {
      // Closed ring without junctions (e.g. island): split at farthest point so DP doesn't collapse loop
      let farIdx = 1,
        farDist = -1;
      for (let i = 1; i < rawPts.length - 1; i++) {
        const d = (rawPts[i][0] - rawPts[0][0]) ** 2 + (rawPts[i][1] - rawPts[0][1]) ** 2;
        if (d > farDist) {
          farDist = d;
          farIdx = i;
        }
      }
      const p1 = simplifyDP(rawPts.slice(0, farIdx + 1), sqTol);
      const p2 = simplifyDP(rawPts.slice(farIdx), sqTol);
      simp = [...p1, ...p2.slice(1)].map(roundPt);
    } else {
      simp = simplifyDP(rawPts, sqTol).map(roundPt);
    }

    const arcId = arcs.length;
    const internal = edgeOwners.get(firstEdge).size >= 2;
    arcs.push({ pts: simp, internal });
    for (let i = 0; i < verts.length - 1; i++) {
      dirEdgeToArc.set(verts[i] + '>' + verts[i + 1], { arcId, forward: true });
      dirEdgeToArc.set(verts[i + 1] + '>' + verts[i], { arcId, forward: false });
    }
  }

  // First trace all arcs starting from junctions
  for (const [v, inc] of adj) {
    if (!isJunction(v)) continue;
    for (const ek of inc) {
      if (!visited.has(ek)) traceArc(v, ek);
    }
  }
  // Then trace remaining pure closed loops (islands / enclaves)
  for (const [ek, [va]] of edgeVerts) {
    if (!visited.has(ek)) traceArc(va, ek);
  }

  // Reassemble every polygon ring from the exact shared simplified arcs
  const polysById = new Map();
  for (const [id, featPolys] of cleaned) {
    const outPolys = [];
    for (const rings of featPolys) {
      const outRings = [];
      for (const keys of rings) {
        const n = keys.length - 1;
        let rot = 0;
        for (let i = 0; i < n; i++) {
          if (isJunction(keys[i])) {
            rot = i;
            break;
          }
        }
        const ordered = rot === 0 ? keys : [...keys.slice(rot, n), ...keys.slice(0, rot + 1)];
        const outPts = [];
        let lastArcKey = '';
        for (let i = 0; i < ordered.length - 1; i++) {
          const ref = dirEdgeToArc.get(ordered[i] + '>' + ordered[i + 1]);
          if (!ref) continue;
          const ak = ref.arcId + ':' + (ref.forward ? 1 : 0);
          if (ak === lastArcKey) continue;
          lastArcKey = ak;
          const seg = ref.forward ? arcs[ref.arcId].pts : [...arcs[ref.arcId].pts].reverse();
          for (const pt of seg) {
            const prev = outPts[outPts.length - 1];
            if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) outPts.push(pt);
          }
        }
        if (outPts.length >= 3) {
          const first = outPts[0],
            last = outPts[outPts.length - 1];
          if (first[0] !== last[0] || first[1] !== last[1]) outPts.push(first);
          if (outPts.length >= 4) outRings.push(outPts);
        }
      }
      if (outRings.length) outPolys.push(outRings);
    }
    polysById.set(id, outPolys);
  }

  const internalArcs = arcs.filter((a) => a.internal && a.pts.length >= 2).map((a) => a.pts);
  return { polysById, internalArcs };
}

function shortCityName(name) {
  return (
    name
      .replace(
        /(?:回族|藏族|羌族|彝族|苗族|侗族|布依族|土家族|壮族|瑶族|白族|傣族|景颇族|傈僳族|哈尼族|纳西族|朝鲜族|蒙古族|蒙古|黎族|哈萨克族|哈萨克|柯尔克孜族|柯尔克孜|维吾尔族|维吾尔|锡伯族|锡伯|自治州|自治县|地区|盟|市)+$/,
        '',
      )
      .trim() || name
  );
}

async function fetchJson(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((res) => setTimeout(res, 1000 * attempt));
    }
  }
}

const china = await fetchJson(`${BASE}/100000_full.json`);
const mainlandProvFeats = china.features.filter((f) => {
  const code = Number(f.properties.adcode);
  return code && !EXCLUDED_PROVS.has(code) && SHORT_PROV[code];
});

// 1. Topologically simplify all 31 provinces together (shared provincial borders simplified ONCE)
const provTopo = simplifyTopology(mainlandProvFeats, 0.016, 0.008);
const provinceItems = [];
const cityItems = [];
const cityInternalBorders = [];

for (const feat of mainlandProvFeats) {
  const code = Number(feat.properties.adcode);
  const fullName = feat.properties.name;
  const shortName = SHORT_PROV[code];
  const centerRaw = feat.properties.centroid || feat.properties.center;
  const center = roundPt(centerRaw);
  const polys = provTopo.polysById.get(String(code)) || [];
  provinceItems.push([String(code), shortName, fullName, center, polys]);

  if (MUNICIPALITIES.has(code)) {
    cityItems.push([String(code), String(code), shortName, fullName, center, polys]);
    continue;
  }

  // 2. Topologically simplify cities within each province (shared municipal borders simplified ONCE)
  const provFull = await fetchJson(`${BASE}/${code}_full.json`);
  const validCities = provFull.features.filter((cf) => Number(cf.properties.adcode));
  const cityTopo = simplifyTopology(validCities, 0.009, 0.002);
  cityInternalBorders.push(...cityTopo.internalArcs);

  for (const cfeat of validCities) {
    const ccode = Number(cfeat.properties.adcode);
    const cfull = cfeat.properties.name;
    const cshort = shortCityName(cfull);
    const ccenterRaw = cfeat.properties.centroid || cfeat.properties.center;
    const ccenter = roundPt(ccenterRaw);
    const cpolys = cityTopo.polysById.get(String(ccode)) || [];
    cityItems.push([String(ccode), String(code), cshort, cfull, ccenter, cpolys]);
  }
}

const provPayload = JSON.stringify({ items: provinceItems, borders: provTopo.internalArcs });
const cityPayload = JSON.stringify({ items: cityItems, borders: cityInternalBorders });
await writeFile('data/atlas/cn-provinces.json', provPayload);
await writeFile('data/atlas/cn-cities.json', cityPayload);
console.log(
  `Built ${provinceItems.length} provinces (${provTopo.internalArcs.length} shared prov arcs, ${(provPayload.length / 1024).toFixed(1)} KB) and ${cityItems.length} prefecture cities (${cityInternalBorders.length} shared city arcs, ${(cityPayload.length / 1024).toFixed(1)} KB).`,
);
