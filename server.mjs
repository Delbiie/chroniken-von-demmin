/**
 * Zero-dependency HTTP server + high-speed in-memory cached real-map tile proxy
 * for HANSESTADT DEMMIN — Das echte Stadt-Brettspiel.
 *
 * Streams 100% real, watermark-free map tiles of Demmin, Germany:
 *  - antique   -> OpenTopoMap (real German relief, forests, Peene/Tollense/Trebel rivers!)
 *  - streets   -> OpenStreetMap Germany (tile.openstreetmap.de — real German street map!)
 *  - satellite -> Esri World Imagery (real high-res aerial photography of Demmin!)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const tileMemCache = new Map();
const routeMemCache = new Map();

async function fetchAndCacheRoute(fromLon, fromLat, toLon, toLat) {
  const fLon = Number(fromLon).toFixed(5);
  const fLat = Number(fromLat).toFixed(5);
  const tLon = Number(toLon).toFixed(5);
  const tLat = Number(toLat).toFixed(5);
  const key = `${fLon},${fLat};${tLon},${tLat}`;
  const cached = routeMemCache.get(key);
  if (cached) return cached;

  const url = `https://router.project-osrm.org/route/v1/foot/${fLon},${fLat};${tLon},${tLat}?overview=full&geometries=geojson`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'ChronikenVonDemminRPG/2.0 (real street pathfinding)' },
    signal: AbortSignal.timeout(4000),
  });
  if (!resp.ok) throw new Error(`OSRM HTTP ${resp.status}`);
  const data = await resp.json();
  const route = data.routes?.[0];
  if (!route || !route.geometry?.coordinates?.length) {
    throw new Error('No OSRM route');
  }
  const coords = route.geometry.coordinates.map(([lon, lat]) => [
    Number(lat.toFixed(6)),
    Number(lon.toFixed(6)),
  ]);
  const startPt = [Number(fromLat), Number(fromLon)];
  const endPt = [Number(toLat), Number(toLon)];
  if (Math.hypot(coords[0][0] - startPt[0], coords[0][1] - startPt[1]) > 0.00004) {
    coords.unshift(startPt);
  }
  const last = coords[coords.length - 1];
  if (Math.hypot(last[0] - endPt[0], last[1] - endPt[1]) > 0.00004) {
    coords.push(endPt);
  }
  const entry = {
    source: 'osrm',
    distanceM: Math.max(20, Math.round(route.distance)),
    coords,
  };
  routeMemCache.set(key, entry);
  if (routeMemCache.size > 1500) {
    routeMemCache.delete(routeMemCache.keys().next().value);
  }
  return entry;
}

async function handleRouteApi(req, res) {
  try {
    const parsed = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const fromParts = (parsed.searchParams.get('from') || '').split(',').map(Number);
    const toParts = (parsed.searchParams.get('to') || '').split(',').map(Number);
    if (
      fromParts.length !== 2 ||
      toParts.length !== 2 ||
      fromParts.some((n) => !Number.isFinite(n)) ||
      toParts.some((n) => !Number.isFinite(n))
    ) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Invalid coordinates' }));
      return;
    }
    const entry = await fetchAndCacheRoute(fromParts[0], fromParts[1], toParts[0], toParts[1]);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    });
    res.end(JSON.stringify(entry));
  } catch (err) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ fallback: true, error: err.message }));
  }
}

function buildUpstreamTileUrl(style, z, x, y) {
  if (style === 'satellite') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
  }
  if (style === 'streets') {
    return `https://tile.openstreetmap.de/${z}/${x}/${y}.png`;
  }
  // 'antique' -> Esri World Topo Map (supports all zooms 13-18 with crisp relief, rivers & roads)
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;
}

async function fetchAndCacheTile(style, z, x, y) {
  const cacheKey = `${style}/${z}/${x}/${y}`;
  const cached = tileMemCache.get(cacheKey);
  if (cached) return cached;

  const upstream = buildUpstreamTileUrl(style, z, x, y);
  let resp = await fetch(upstream, {
    headers: {
      'User-Agent': 'HansestadtDemminTabletop/2.0 (educational tabletop boardgame)',
      Accept: 'image/png,image/jpeg,image/*;q=0.9',
    },
  });
  // Graceful fallback to Esri World Street Map if OSM-DE rate-limits a high-zoom tile
  if (!resp.ok && style === 'streets') {
    const fb = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;
    resp = await fetch(fb, {
      headers: { 'User-Agent': 'HansestadtDemminTabletop/2.0' },
    });
  }
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const arrayBuf = await resp.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  const contentType = resp.headers.get('content-type') || 'image/png';
  const entry = { buf, contentType };
  tileMemCache.set(cacheKey, entry);
  if (tileMemCache.size > 600) {
    tileMemCache.delete(tileMemCache.keys().next().value);
  }
  return entry;
}

async function handleTileProxy(req, res, match) {
  const [, style, z, x, y] = match;
  try {
    const entry = await fetchAndCacheTile(style, z, x, y);
    res.writeHead(200, {
      'Content-Type': entry.contentType,
      'Cache-Control': 'public, max-age=86400',
    });
    res.end(entry.buf);
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end(`Tile error: ${err.message}`);
  }
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/route') {
    handleRouteApi(req, res);
    return;
  }

  const tileMatch = urlPath.match(/^\/tiles\/(antique|streets|satellite)\/(\d+)\/(\d+)\/(\d+)$/);
  if (tileMatch) {
    handleTileProxy(req, res, tileMatch);
    return;
  }

  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.resolve(__dirname, relPath);

  if (!fullPath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Hansestadt Demmin tabletop running at http://127.0.0.1:${PORT}`);
  // Pre-warm Demmin's core z=14 tiles for instant zero-flicker loading!
  const warmCoords = [];
  for (let x = 8783; x <= 8787; x++) {
    for (let y = 5267; y <= 5270; y++) {
      warmCoords.push([14, x, y]);
    }
  }
  Promise.allSettled(warmCoords.map(([z, x, y]) => fetchAndCacheTile('antique', z, x, y))).catch(() => {});
});
