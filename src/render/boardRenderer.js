/**
 * CHRONIKEN VON DEMMIN — Reworked Real-Demmin RPG Map Renderer
 *
 * Major Upgrades:
 *  1. Direct Live OSRM Real-Street Pathfinding (`/api/route`) with instant offline fallback:
 *     hovering or clicking ANY of Demmin's 36 locations traces the TRUE shortest walk
 *     down real Demmin streets, bridges & alleys — zero messy spiderweb clutter!
 *  2. Custom Vector-Drawn RPG Map Pins: distinct silhouettes for Safe Towns/Taverns
 *     (pointed shield pin), Dungeons (arcane octagon), Bosses (crowned crest),
 *     Danger Wilds (combat diamond), & River/Fishing sites (slate teardrop).
 *  3. Unmistakable Animated Hero "You Are Here" Beacon: pulsing cyan-gold radar ripple,
 *     pointed Avatar pin, floating "📍 DU / YOU" pill, walking heading chevron,
 *     active companion sidekick badge, & off-screen arrow if panned away!
 *  4. Dynamic Day/Sunset/Night lighting + Rain/Fog/Storm weather particle overlays!
 */

import {
  DEMMIN_CENTER,
  MAP_BOUNDS,
  LOCATIONS,
  LOCATION_BY_ID,
  findStreetPath,
} from '../data/demminMap.js';
import { QUESTS } from '../data/rpgWorld.js';
import { getTimePhase, getHeroClass, getActiveCompanion } from '../engine/rpgEngine.js';
import { pickLang } from '../i18n/translations.js';

const TILE_SIZE = 256;
const MIN_ZOOM = 12.6;
const MAX_ZOOM = 17.2;

const USE_LOCAL_PROXY =
  typeof window !== 'undefined' &&
  (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');

const TILE_STYLES = {
  antique: {
    url: (z, x, y) =>
      USE_LOCAL_PROXY
        ? `/tiles/antique/${z}/${x}/${y}?v=3`
        : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`,
    filter: 'sepia(0.22) saturate(1.12) contrast(1.04) brightness(0.97)',
    dark: false,
    attribution: '© Esri · OpenStreetMap · OSRM',
  },
  streets: {
    url: (z, x, y) =>
      USE_LOCAL_PROXY
        ? `/tiles/streets/${z}/${x}/${y}?v=3`
        : `https://tile.openstreetmap.de/${z}/${x}/${y}.png`,
    fallbackUrl: (z, x, y) =>
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
    filter: 'none',
    dark: false,
    attribution: '© OpenStreetMap Deutschland · OSRM',
  },
  satellite: {
    url: (z, x, y) =>
      USE_LOCAL_PROXY
        ? `/tiles/satellite/${z}/${x}/${y}?v=3`
        : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    filter: 'contrast(1.05) brightness(0.94)',
    dark: true,
    attribution: '© Esri · Maxar · OSRM',
  },
};

export function latLonToWorldPx(lat, lon, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function worldPxToLatLon(wx, wy, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lon = (wx / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lon };
}

export class DemminRpgMapRenderer {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.lang = 'de';
    this.mapStyle = 'streets';
    this.showAllLabels = false;
    this.tileCache = new Map();

    // Direct OSRM real-street route cache ("fromId->toId" => { coords, totalM, source })
    this.directRouteCache = new Map();
    this.pendingRouteFetches = new Set();

    this.cam = { ...DEMMIN_CENTER };
    this.targetCam = { ...DEMMIN_CENTER };

    this.isDragging = false;
    this.didDrag = false;
    this.dragStart = null;
    this.hoveredLocId = null;

    this.time = 0;
    this.lastTs = 0;
    this.popups = [];
    this.particles = [];

    // Smooth real-street polyline walker state
    this.walkAnim = null;
    this.footsteps = [];

    // Living Pomeranian birds soaring lazily across Demmin's Peene sky!
    this.skyBirds = Array.from({ length: 4 }, (_, i) => ({
      lat: 53.902 + i * 0.004,
      lon: 13.020 + i * 0.011,
      vx: 0.00055 + i * 0.00012,
      vy: (i % 2 === 0 ? 1 : -1) * 0.00018,
      phase: i * 1.7,
    }));

    // Pre-seed deterministic rain drops for zero-allocation weather FX
    this.rainDrops = Array.from({ length: 85 }, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 12 + Math.random() * 14,
      spd: 0.55 + Math.random() * 0.45,
    }));

    this._bindEvents();
    this.resize();
  }

  setLanguage(lang) {
    this.lang = lang;
  }

  setMapStyle(style) {
    if (TILE_STYLES[style]) this.mapStyle = style;
  }

  isWalking() {
    return Boolean(this.walkAnim);
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = Math.max(320, rect.width);
    this.viewH = Math.max(300, rect.height);
    this.canvas.width = Math.round(this.viewW * dpr);
    this.canvas.height = Math.round(this.viewH * dpr);
    this.dpr = dpr;
  }

  centerOnDemmin(immediate = false) {
    const fitZoom = this.viewW < 900 ? 13.4 : this.viewW > 1450 ? 14.1 : 13.85;
    this.targetCam = { lat: DEMMIN_CENTER.lat - 0.0005, lon: DEMMIN_CENTER.lon, zoom: fitZoom };
    if (immediate) this.cam = { ...this.targetCam };
  }

  centerOnHero(state, immediate = false) {
    const loc = LOCATION_BY_ID[state.locationId];
    if (!loc) return;
    this.flyTo(loc.lat, loc.lon, Math.max(14.8, this.cam.zoom));
    if (immediate) this.cam = { ...this.targetCam };
  }

  flyTo(lat, lon, zoom = 15.2) {
    this.targetCam = {
      lat: Math.max(MAP_BOUNDS.minLat, Math.min(MAP_BOUNDS.maxLat, lat)),
      lon: Math.max(MAP_BOUNDS.minLon, Math.min(MAP_BOUNDS.maxLon, lon)),
      zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)),
    };
  }

  zoomBy(delta) {
    this.targetCam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.targetCam.zoom + delta));
  }

  latLonToScreen(lat, lon) {
    const cPx = latLonToWorldPx(this.cam.lat, this.cam.lon, this.cam.zoom);
    const pPx = latLonToWorldPx(lat, lon, this.cam.zoom);
    return {
      x: this.viewW / 2 + (pPx.x - cPx.x),
      y: this.viewH / 2 + (pPx.y - cPx.y),
    };
  }

  /**
   * Resolves the TRUE direct real-Demmin street path via `/api/route` (cached OSRM foot routing),
   * falling back seamlessly to pre-baked OSRM graph `findStreetPath` if offline!
   */
  async resolveTravelPath(fromId, toId) {
    if (fromId === toId) return null;
    const key = `${fromId}->${toId}`;
    const cached = this.directRouteCache.get(key);
    if (cached && cached.source === 'osrm') return cached;

    const a = LOCATION_BY_ID[fromId];
    const b = LOCATION_BY_ID[toId];
    if (!a || !b) return findStreetPath(fromId, toId);

    try {
      if (USE_LOCAL_PROXY) {
        const resp = await fetch(`/api/route?from=${a.lon},${a.lat}&to=${b.lon},${b.lat}`);
        if (resp.ok) {
          const data = await resp.json();
          if (!data.fallback && Array.isArray(data.coords) && data.coords.length >= 2) {
            const entry = {
              coords: data.coords,
              totalM: data.distanceM,
              source: 'osrm',
            };
            this.directRouteCache.set(key, entry);
            return entry;
          }
        }
      } else {
        const osrmUrl = `https://router.project-osrm.org/route/v1/foot/${a.lon.toFixed(5)},${a.lat.toFixed(5)};${b.lon.toFixed(5)},${b.lat.toFixed(5)}?overview=full&geometries=geojson`;
        const resp = await fetch(osrmUrl, { signal: AbortSignal.timeout(3500) });
        if (resp.ok) {
          const data = await resp.json();
          const route = data.routes?.[0];
          if (route?.geometry?.coordinates?.length >= 2) {
            const coords = route.geometry.coordinates.map(([lon, lat]) => [
              Number(lat.toFixed(6)),
              Number(lon.toFixed(6)),
            ]);
            if (Math.hypot(coords[0][0] - a.lat, coords[0][1] - a.lon) > 0.00004) coords.unshift([a.lat, a.lon]);
            const last = coords[coords.length - 1];
            if (Math.hypot(last[0] - b.lat, last[1] - b.lon) > 0.00004) coords.push([b.lat, b.lon]);
            const entry = {
              coords,
              totalM: Math.max(20, Math.round(route.distance)),
              source: 'osrm',
            };
            this.directRouteCache.set(key, entry);
            return entry;
          }
        }
      }
    } catch {
      // Offline / pre-baked OSRM graph fallback below
    }

    const fb = findStreetPath(fromId, toId);
    if (fb) {
      const entry = { coords: fb.coords, totalM: fb.totalM, source: 'fallback' };
      this.directRouteCache.set(key, entry);
      return entry;
    }
    return null;
  }

  _prefetchHoverRoute(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    const key = `${fromId}->${toId}`;
    if (this.directRouteCache.get(key)?.source === 'osrm') return;
    if (this.pendingRouteFetches.has(key)) return;

    // Seed instant offline fallback so route appears immediately on frame 1!
    if (!this.directRouteCache.has(key)) {
      const fb = findStreetPath(fromId, toId);
      if (fb) {
        this.directRouteCache.set(key, { coords: fb.coords, totalM: fb.totalM, source: 'fallback' });
      }
    }

    this.pendingRouteFetches.add(key);
    this.resolveTravelPath(fromId, toId).finally(() => {
      this.pendingRouteFetches.delete(key);
    });
  }

  /**
   * Smooth hero walking animation along an exact OSRM street polyline!
   */
  startStreetWalk(coords, distanceM, onArrive) {
    if (!coords || coords.length < 2) {
      if (onArrive) onArrive();
      return;
    }
    const cumDist = [0];
    for (let i = 1; i < coords.length; i++) {
      const seg = Math.hypot(
        (coords[i][0] - coords[i - 1][0]) * 111320,
        (coords[i][1] - coords[i - 1][1]) * 65500
      );
      cumDist.push(cumDist[i - 1] + seg);
    }
    const totalLen = Math.max(1, cumDist[cumDist.length - 1]);
    const duration = Math.max(0.75, Math.min(2.3, 0.55 + distanceM / 1550));

    this.walkAnim = {
      coords,
      cumDist,
      totalLen,
      distanceM,
      elapsed: 0,
      duration,
      onArrive,
    };
  }

  _sampleWalkPosition() {
    const w = this.walkAnim;
    const t = Math.min(1, w.elapsed / w.duration);
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const targetDist = eased * w.totalLen;

    let idx = 0;
    while (idx < w.cumDist.length - 2 && w.cumDist[idx + 1] < targetDist) {
      idx++;
    }
    const segLen = Math.max(1e-6, w.cumDist[idx + 1] - w.cumDist[idx]);
    const localT = Math.max(0, Math.min(1, (targetDist - w.cumDist[idx]) / segLen));
    const a = w.coords[idx];
    const b = w.coords[idx + 1];
    const pA = this.latLonToScreen(a[0], a[1]);
    const pB = this.latLonToScreen(b[0], b[1]);
    const heading = Math.atan2(pB.y - pA.y, pB.x - pA.x);

    return {
      lat: a[0] + (b[0] - a[0]) * localT,
      lon: a[1] + (b[1] - a[1]) * localT,
      heading,
      progress: eased,
    };
  }

  _getTile(style, z, x, y) {
    const maxIdx = Math.pow(2, z);
    if (x < 0 || y < 0 || x >= maxIdx || y >= maxIdx) return null;
    const key = `${style}/${z}/${x}/${y}`;
    let entry = this.tileCache.get(key);
    if (!entry) {
      const img = new Image();
      if (USE_LOCAL_PROXY) img.crossOrigin = 'anonymous';
      else img.referrerPolicy = 'strict-origin-when-cross-origin';
      entry = { img, loaded: false, triedFallback: false };
      img.onload = () => {
        entry.loaded = true;
      };
      img.onerror = () => {
        if (!entry.triedFallback && TILE_STYLES[style].fallbackUrl) {
          entry.triedFallback = true;
          img.src = TILE_STYLES[style].fallbackUrl(z, x, y);
        }
      };
      img.src = TILE_STYLES[style].url(z, x, y);
      this.tileCache.set(key, entry);
      if (this.tileCache.size > 320) {
        this.tileCache.delete(this.tileCache.keys().next().value);
      }
    }
    return entry;
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.isDragging = true;
      this.didDrag = false;
      this.dragStart = {
        sx: e.clientX - rect.left,
        sy: e.clientY - rect.top,
        centerPx: latLonToWorldPx(this.cam.lat, this.cam.lon, this.cam.zoom),
        zoom: this.cam.zoom,
      };
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (this.isDragging && this.dragStart) {
        const dx = sx - this.dragStart.sx;
        const dy = sy - this.dragStart.sy;
        if (Math.hypot(dx, dy) > 5) this.didDrag = true;
        const ll = worldPxToLatLon(
          this.dragStart.centerPx.x - dx,
          this.dragStart.centerPx.y - dy,
          this.dragStart.zoom
        );
        this.cam.lat = Math.max(MAP_BOUNDS.minLat, Math.min(MAP_BOUNDS.maxLat, ll.lat));
        this.cam.lon = Math.max(MAP_BOUNDS.minLon, Math.min(MAP_BOUNDS.maxLon, ll.lon));
        this.targetCam.lat = this.cam.lat;
        this.targetCam.lon = this.cam.lon;
        return;
      }

      const hit = this._hitTestScreen(sx, sy);
      if (hit !== this.hoveredLocId) {
        this.hoveredLocId = hit;
        this.canvas.style.cursor = hit ? 'pointer' : 'grab';
      }
    });

    this.canvas.addEventListener('pointerup', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this.isDragging = false;
      if (!this.didDrag) {
        const hit = this._hitTestScreen(sx, sy);
        if (hit && this.callbacks.onLocationClick) {
          this.callbacks.onLocationClick(hit);
        }
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomBy(e.deltaY < 0 ? 0.45 : -0.45);
      },
      { passive: false }
    );
  }

  _hitTestScreen(sx, sy) {
    let best = null;
    let bestDist = 25;
    for (const loc of LOCATIONS) {
      const p = this.latLonToScreen(loc.lat, loc.lon);
      // Account for pointed pin height slightly above anchor
      const d = Math.hypot(sx - p.x, sy - (p.y - 6));
      if (d < bestDist) {
        bestDist = d;
        best = loc.id;
      }
    }
    return best;
  }

  ingestFx(fxList) {
    for (const fx of fxList) {
      if (fx.type === 'popup') {
        const loc = LOCATION_BY_ID[fx.locId];
        if (loc) {
          this.popups.push({
            lat: loc.lat,
            lon: loc.lon,
            text: fx.text,
            color: fx.color || '#fde047',
            life: 0,
            maxLife: 2.2,
          });
        }
      } else if (fx.type === 'burst') {
        const loc = LOCATION_BY_ID[fx.locId];
        if (loc) {
          const count = fx.big ? 36 : 18;
          for (let i = 0; i < count; i++) {
            const ang = (Math.PI * 2 * i) / count + Math.random() * 0.3;
            const spd = (fx.big ? 115 : 65) + Math.random() * 65;
            this.particles.push({
              lat: loc.lat,
              lon: loc.lon,
              dx: 0,
              dy: 0,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 24,
              color: fx.color || '#fbbf24',
              size: fx.big ? 4.5 : 3.2,
              life: 0,
              maxLife: 0.95 + Math.random() * 0.4,
            });
          }
        }
      }
    }
  }

  render(state, ts) {
    if (!this.lastTs) this.lastTs = ts;
    const dt = Math.min(0.05, (ts - this.lastTs) / 1000);
    this.lastTs = ts;
    this.time += dt;

    let heroLat = LOCATION_BY_ID[state.locationId].lat;
    let heroLon = LOCATION_BY_ID[state.locationId].lon;
    let walkingNow = false;
    let walkHeading = 0;

    if (this.walkAnim) {
      this.walkAnim.elapsed += dt;
      const pos = this._sampleWalkPosition();
      heroLat = pos.lat;
      heroLon = pos.lon;
      walkHeading = pos.heading;
      walkingNow = true;
      if (Math.random() < dt * 11) {
        this.footsteps.push({ lat: heroLat, lon: heroLon, life: 0, maxLife: 1.35 });
      }
      if (this.walkAnim.elapsed >= this.walkAnim.duration) {
        const cb = this.walkAnim.onArrive;
        this.walkAnim = null;
        if (cb) cb();
      }
    }

    const k = Math.min(1, dt * 8.5);
    this.cam.lat += (this.targetCam.lat - this.cam.lat) * k;
    this.cam.lon += (this.targetCam.lon - this.cam.lon) * k;
    this.cam.zoom += (this.targetCam.zoom - this.cam.zoom) * k;

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    this._drawTiles(ctx, state);
    this._drawLivingDemminAmbience(ctx, state, dt);
    this._drawRealStreetPath(ctx, state);
    this._drawLocations(ctx, state);
    this._drawHeroLocator(ctx, state, heroLat, heroLon, walkingNow, walkHeading);
    this._drawWeatherOverlay(ctx, state, dt);
    this._drawEffects(ctx, dt);
    this._drawAttribution(ctx);

    ctx.restore();
  }

  /**
   * Living Demmin Ambience:
   *  - Warm town lantern halos at Sunset & Night over safe Altstadt landmarks
   *  - Animated footsteps fading behind your walking Hero along real streets
   *  - Soaring Peene sea eagles / gulls drifting gently across the sky
   */
  _drawLivingDemminAmbience(ctx, state, dt) {
    const phase = getTimePhase(state);

    // 1. Warm Altstadt lantern glow at sunset & night!
    if (phase === 'night' || phase === 'sunset') {
      ctx.save();
      const alpha = phase === 'night' ? 0.34 : 0.16;
      for (const loc of LOCATIONS) {
        if (loc.danger !== 0) continue;
        const p = this.latLonToScreen(loc.lat, loc.lon);
        const r = 34 + Math.sin(this.time * 2.5 + loc.lat * 100) * 4;
        const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, r);
        g.addColorStop(0, `rgba(253, 224, 71, ${alpha})`);
        g.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. Hero footsteps along real streets
    for (let i = this.footsteps.length - 1; i >= 0; i--) {
      const fs = this.footsteps[i];
      fs.life += dt;
      if (fs.life >= fs.maxLife) {
        this.footsteps.splice(i, 1);
        continue;
      }
      const p = this.latLonToScreen(fs.lat, fs.lon);
      ctx.save();
      ctx.globalAlpha = (1 - fs.life / fs.maxLife) * 0.65;
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Gently soaring Peene Valley birds (subtle living world motion!)
    ctx.save();
    ctx.strokeStyle = phase === 'night' ? 'rgba(226,232,240,0.3)' : 'rgba(30, 41, 59, 0.42)';
    ctx.lineWidth = 1.6;
    for (const b of this.skyBirds) {
      b.lon += b.vx * dt;
      b.lat += b.vy * dt;
      if (b.lon > 13.09) b.lon = 12.99;
      if (b.lat > 53.93 || b.lat < 53.885) b.vy *= -1;
      const p = this.latLonToScreen(b.lat, b.lon);
      const wing = Math.sin(this.time * 6 + b.phase) * 3.5;
      ctx.beginPath();
      ctx.moveTo(p.x - 6, p.y + wing);
      ctx.quadraticCurveTo(p.x - 2, p.y - 3, p.x, p.y);
      ctx.quadraticCurveTo(p.x + 2, p.y - 3, p.x + 6, p.y + wing);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawTiles(ctx, state) {
    const style = TILE_STYLES[this.mapStyle] || TILE_STYLES.streets;
    ctx.fillStyle = style.dark ? '#16201a' : '#e6dfd0';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const tileZ = Math.max(12, Math.min(17, Math.round(this.cam.zoom)));
    const scaleFactor = Math.pow(2, this.cam.zoom - tileZ);
    const drawTileSize = TILE_SIZE * scaleFactor;

    const cPx = latLonToWorldPx(this.cam.lat, this.cam.lon, tileZ);
    const halfW = this.viewW / 2 / scaleFactor;
    const halfH = this.viewH / 2 / scaleFactor;

    const minTX = Math.floor((cPx.x - halfW) / TILE_SIZE) - 1;
    const maxTX = Math.floor((cPx.x + halfW) / TILE_SIZE) + 1;
    const minTY = Math.floor((cPx.y - halfH) / TILE_SIZE) - 1;
    const maxTY = Math.floor((cPx.y + halfH) / TILE_SIZE) + 1;

    ctx.save();
    if (style.filter && style.filter !== 'none') ctx.filter = style.filter;

    for (let tx = minTX; tx <= maxTX; tx++) {
      for (let ty = minTY; ty <= maxTY; ty++) {
        const sx = this.viewW / 2 + (tx * TILE_SIZE - cPx.x) * scaleFactor;
        const sy = this.viewH / 2 + (ty * TILE_SIZE - cPx.y) * scaleFactor;
        const entry = this._getTile(this.mapStyle, tileZ, tx, ty);
        if (entry && entry.loaded) {
          ctx.drawImage(
            entry.img,
            Math.floor(sx),
            Math.floor(sy),
            Math.ceil(drawTileSize) + 1,
            Math.ceil(drawTileSize) + 1
          );
        } else if (tileZ > 12) {
          const parent = this._getTile(this.mapStyle, tileZ - 1, Math.floor(tx / 2), Math.floor(ty / 2));
          if (parent && parent.loaded) {
            const subX = (tx % 2) * (parent.img.width / 2);
            const subY = (ty % 2) * (parent.img.height / 2);
            ctx.drawImage(
              parent.img,
              subX,
              subY,
              parent.img.width / 2,
              parent.img.height / 2,
              Math.floor(sx),
              Math.floor(sy),
              Math.ceil(drawTileSize) + 1,
              Math.ceil(drawTileSize) + 1
            );
          }
        }
      }
    }
    ctx.restore();

    // Dynamic Time-of-Day lighting wash
    const phase = getTimePhase(state);
    if (phase === 'sunset') {
      ctx.fillStyle = 'rgba(217, 119, 6, 0.13)';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    } else if (phase === 'night') {
      ctx.fillStyle = 'rgba(10, 20, 44, 0.36)';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    } else if (phase === 'morning') {
      ctx.fillStyle = 'rgba(254, 240, 180, 0.06)';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }

    // Framing vignette
    const grad = ctx.createRadialGradient(
      this.viewW / 2,
      this.viewH / 2,
      Math.min(this.viewW, this.viewH) * 0.44,
      this.viewW / 2,
      this.viewH / 2,
      Math.max(this.viewW, this.viewH) * 0.78
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(15, 10, 6, 0.40)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.viewW, this.viewH);
  }

  _traceCoords(ctx, coords) {
    if (!coords || coords.length < 2) return;
    ctx.beginPath();
    for (let i = 0; i < coords.length; i++) {
      const p = this.latLonToScreen(coords[i][0], coords[i][1]);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
  }

  /**
   * CLEAN, TRUE REAL-STREET PATHFINDING OVERLAY (No background spiderweb!)
   * Displays the EXACT real Demmin street path (via live OSRM `/api/route`)
   * whenever hovering a destination OR actively walking!
   */
  _drawRealStreetPath(ctx, state) {
    let activeCoords = null;
    let distM = 0;
    let isLiveOsrm = false;
    let targetId = null;

    if (this.walkAnim) {
      activeCoords = this.walkAnim.coords;
      distM = this.walkAnim.distanceM;
      isLiveOsrm = true;
    } else if (this.hoveredLocId && this.hoveredLocId !== state.locationId && !state.battle) {
      targetId = this.hoveredLocId;
      this._prefetchHoverRoute(state.locationId, this.hoveredLocId);
      const cached = this.directRouteCache.get(`${state.locationId}->${this.hoveredLocId}`);
      if (cached) {
        activeCoords = cached.coords;
        distM = cached.totalM;
        isLiveOsrm = cached.source === 'osrm';
      }
    }

    if (!activeCoords || activeCoords.length < 2) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. Soft outer glow halo so route pops effortlessly on Hanse, Stadtplan & Satellit!
    this._traceCoords(ctx, activeCoords);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 12;
    ctx.stroke();

    // 2. Crisp dark border casing
    this._traceCoords(ctx, activeCoords);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.lineWidth = 7.5;
    ctx.stroke();

    // 3. Solid luminous gold-cyan base road ribbon
    this._traceCoords(ctx, activeCoords);
    ctx.strokeStyle = this.walkAnim ? '#38bdf8' : '#f59e0b';
    ctx.lineWidth = 4.4;
    ctx.stroke();

    // 4. Animated marching directional highlights showing walking flow along Demmin streets!
    this._traceCoords(ctx, activeCoords);
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 12]);
    ctx.lineDashOffset = -this.time * 48;
    ctx.stroke();
    ctx.setLineDash([]);

    // 5. Pulsing target destination ring under hovered landmark
    if (targetId && LOCATION_BY_ID[targetId]) {
      const dp = this.latLonToScreen(LOCATION_BY_ID[targetId].lat, LOCATION_BY_ID[targetId].lon);
      const pulse = 18 + Math.sin(this.time * 6) * 4;
      ctx.beginPath();
      ctx.arc(dp.x, dp.y, pulse, 0, Math.PI * 2);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    ctx.restore();

    // 6. Floating Real-Street Distance & Walking Time Pill!
    if (distM > 0 && targetId && LOCATION_BY_ID[targetId]) {
      const dest = LOCATION_BY_ID[targetId];
      const pt = this.latLonToScreen(dest.lat, dest.lon);
      const mins = Math.max(1, Math.round(distM / 80));
      const kmTxt = distM >= 1000 ? `${(distM / 1000).toFixed(2)} km` : `${distM} m`;
      const routeTag = isLiveOsrm ? '🛣️' : '🚶';
      const txt = `${routeTag} ${kmTxt} · ~${mins} Min.`;

      ctx.save();
      ctx.font = '800 11.5px system-ui, sans-serif';
      const tw = ctx.measureText(txt).width + 18;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      this._roundRect(ctx, pt.x - tw / 2, pt.y + 18, tw, 22, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, pt.x, pt.y + 29.5);
      ctx.restore();
    }
  }

  /**
   * Custom Vector-Drawn RPG Marker Shapes!
   * Gives each landmark category a distinct, crisp silhouette instead of plain generic circles.
   */
  _drawPinShape(ctx, kind, size) {
    ctx.beginPath();
    if (kind === 'boss') {
      // Crowned Shield Crest (Haus Demmin Final Boss!)
      ctx.moveTo(0, -size * 1.25);
      ctx.lineTo(size * 0.48, -size * 0.85);
      ctx.lineTo(size * 1.0, -size * 1.05);
      ctx.lineTo(size * 0.95, 0.1 * size);
      ctx.quadraticCurveTo(size * 0.85, size * 0.85, 0, size * 1.25);
      ctx.quadraticCurveTo(-size * 0.85, size * 0.85, -size * 0.95, 0.1 * size);
      ctx.lineTo(-size * 1.0, -size * 1.05);
      ctx.lineTo(-size * 0.48, -size * 0.85);
      ctx.closePath();
    } else if (kind === 'dungeon') {
      // Arcane Octagonal Crest (Multi-Room Dungeons)
      const s = size * 1.04;
      const k = s * 0.44;
      ctx.moveTo(-k, -s);
      ctx.lineTo(k, -s);
      ctx.lineTo(s, -k);
      ctx.lineTo(s, k);
      ctx.lineTo(k, s);
      ctx.lineTo(-k, s);
      ctx.lineTo(-s, k);
      ctx.lineTo(-s, -k);
      ctx.closePath();
    } else if (kind === 'danger') {
      // Sharp Combat Diamond Crest (Lv.2 / Lv.3 Hunting Zones)
      const s = size * 1.12;
      ctx.moveTo(0, -s);
      ctx.lineTo(s, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s, 0);
      ctx.closePath();
    } else {
      // Crisp Pointed RPG Map-Pin Teardrop (Safe Hubs, Shops, Taverns, Fishing, Arena)
      const r = size * 0.92;
      ctx.arc(0, -size * 0.28, r, Math.PI * 0.78, Math.PI * 2.22);
      ctx.quadraticCurveTo(r * 0.55, size * 0.55, 0, size * 1.15);
      ctx.quadraticCurveTo(-r * 0.55, size * 0.55, -r * Math.cos(Math.PI * 0.22), -size * 0.28 + r * Math.sin(Math.PI * 0.22));
      ctx.closePath();
    }
  }

  _getPinCategory(loc) {
    if (loc.services?.includes('boss')) return { kind: 'boss', fill: '#7f1d1d', stroke: '#fde047' };
    if (loc.dungeonId) return { kind: 'dungeon', fill: '#3b0764', stroke: '#d8b4fe' };
    if (loc.services?.includes('arena')) return { kind: 'safe', fill: '#7c2d12', stroke: '#fb923c' };
    if (loc.danger === 0) return { kind: 'safe', fill: '#064e3b', stroke: '#6ee7b7' };
    if (loc.danger >= 2) {
      return {
        kind: 'danger',
        fill: loc.danger === 3 ? '#58111a' : '#451a03',
        stroke: loc.danger === 3 ? '#fb7185' : '#fbbf24',
      };
    }
    return { kind: 'river', fill: '#0f2942', stroke: '#7dd3fc' };
  }

  _drawLocations(ctx, state) {
    const activeMainQuest = QUESTS.find((q) => q.isMain && state.activeQuests.includes(q.id));
    const activeSideTargets = new Set(
      QUESTS.filter((q) => !q.isMain && state.activeQuests.includes(q.id)).map((q) => q.targetLoc)
    );

    const zoomScale = Math.max(0.84, Math.min(1.18, 0.84 + (this.cam.zoom - 13.3) * 0.14));
    const isZoomedOut = this.cam.zoom < 14.3;

    const screenPts = LOCATIONS.map((loc) => ({
      loc,
      pt: this.latLonToScreen(loc.lat, loc.lon),
    }));

    // PASS 1: Custom RPG Map Markers
    for (const { loc, pt } of screenPts) {
      const isHere = loc.id === state.locationId;
      const isHovered = loc.id === this.hoveredLocId;
      const isMainTarget = activeMainQuest && activeMainQuest.targetLoc === loc.id;
      const isSideTarget = activeSideTargets.has(loc.id);
      const isKeyPoi = Boolean(loc.dungeonId || loc.services?.includes('boss') || loc.services?.includes('arena') || loc.services?.includes('tavern'));

      // Keep zoomed-out view ultra-clean: minor Tier 2 points appear as tidy mini-dots until zoomed in or hovered!
      if (isZoomedOut && loc.tier > 1 && !isHere && !isHovered && !isMainTarget && !isSideTarget && !isKeyPoi) {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.beginPath();
        ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
        ctx.fillStyle = loc.danger === 0 ? '#065f46' : '#1e293b';
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.75)';
        ctx.lineWidth = 1.4;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const cat = this._getPinCategory(loc);
      const baseSize = loc.services?.includes('boss') ? 15.5 : loc.tier === 1 || isKeyPoi ? 13 : 10.5;
      const size = (isHovered ? 16.5 : isMainTarget ? 15 : baseSize) * zoomScale;

      ctx.save();
      ctx.translate(pt.x, pt.y - (cat.kind === 'safe' || cat.kind === 'river' ? size * 0.75 : 0));

      // Main Quest Golden Beacon Aura
      if (isMainTarget) {
        const pulse = size + 6 + Math.sin(this.time * 5) * 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, pulse, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(251, 191, 36, 0.25)';
        ctx.fill();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // Drop Shadow + Custom Vector Pin Body
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = isHovered ? 14 : 7;
      ctx.shadowOffsetY = 3;
      this._drawPinShape(ctx, cat.kind, size);
      ctx.fillStyle = isMainTarget ? '#78350f' : cat.fill;
      ctx.fill();
      ctx.restore();

      // Crisp Inner Highlight + Outer Rim
      this._drawPinShape(ctx, cat.kind, size);
      ctx.strokeStyle = isMainTarget ? '#fef08a' : isHovered ? '#38bdf8' : isSideTarget ? '#4ade80' : cat.stroke;
      ctx.lineWidth = isMainTarget || isHovered || isSideTarget ? 2.6 : 1.8;
      ctx.stroke();

      // Landmark Emblem
      const iconY = cat.kind === 'safe' || cat.kind === 'river' ? -size * 0.24 : 0.5;
      ctx.font = `${Math.round(size * 0.98)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(loc.icon, 0, iconY);

      // Tiny cleared checkmark for completed Dungeons
      if (loc.dungeonId && state.dungeonsCleared?.includes(loc.dungeonId)) {
        ctx.save();
        ctx.translate(size * 0.78, size * 0.65);
        ctx.fillStyle = '#16a34a';
        ctx.beginPath();
        ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '900 9px system-ui, sans-serif';
        ctx.fillText('✓', 0, 0.5);
        ctx.restore();
      }

      // Active Main / Side Quest Floating Badge (skip if Hero is already standing right here!)
      if (isMainTarget && !isHere) {
        const bounce = Math.sin(this.time * 5.2) * 3.5;
        ctx.save();
        ctx.translate(0, -size - 17 + bounce);
        ctx.fillStyle = '#b45309';
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 1.6;
        this._roundRect(ctx, -35, -9.5, 70, 18, 9);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fffbeb';
        ctx.font = '800 10px system-ui, sans-serif';
        ctx.fillText('⭐ QUEST', 0, 0.5);
        ctx.restore();
      } else if (isSideTarget) {
        ctx.save();
        ctx.translate(size * 0.85, -size * 0.82);
        ctx.fillStyle = '#16a34a';
        ctx.strokeStyle = '#dcfce7';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = '900 10px system-ui, sans-serif';
        ctx.fillText('!', 0, 0.5);
        ctx.restore();
      }

      ctx.restore();
    }

    // PASS 2: Clean Zero-Overlap Progressive Labels
    const isZoomedIn = this.cam.zoom >= 15.0 || this.showAllLabels;
    const ordered = [...screenPts].sort((a, b) => {
      const prio = (loc) =>
        (loc.id === this.hoveredLocId ? 1000 : 0) +
        (activeMainQuest?.targetLoc === loc.id ? 600 : 0) +
        (loc.id === state.locationId ? 500 : 0) +
        (loc.dungeonId ? 250 : 0) +
        (activeSideTargets.has(loc.id) ? 200 : 0) +
        (loc.tier === 1 ? 100 : 15);
      return prio(b.loc) - prio(a.loc);
    });

    const placed = [];
    // Reserve Hero locator pill & pin area so nearby Altstadt labels never collide with "DU / YOU"!
    const heroLoc = LOCATION_BY_ID[state.locationId];
    if (heroLoc) {
      const hp = this.latLonToScreen(heroLoc.lat, heroLoc.lon);
      placed.push({ x1: hp.x - 58, y1: hp.y - 72, x2: hp.x + 58, y2: hp.y + 8 });
    }
    const padX = isZoomedIn ? 6 : 16;
    const padY = isZoomedIn ? 5 : 14;
    const overlaps = (b) =>
      placed.some((p) => !(b.x2 < p.x1 || b.x1 > p.x2 || b.y2 < p.y1 || b.y1 > p.y2));

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const { loc, pt } of ordered) {
      // Hero's current spot already has the prominent "DU / YOU" locator pill!
      if (loc.id === state.locationId && loc.id !== this.hoveredLocId) continue;

      const isHovered = loc.id === this.hoveredLocId;
      const isSpecial = isHovered || activeMainQuest?.targetLoc === loc.id || Boolean(loc.dungeonId);
      if (!isZoomedIn && !isSpecial && loc.tier > 1) continue;

      const label = isHovered ? pickLang(loc.name, this.lang) : pickLang(loc.shortName, this.lang);
      ctx.font = isHovered
        ? '800 12px system-ui, sans-serif'
        : '700 10.6px system-ui, sans-serif';
      const tw = ctx.measureText(label).width + (isHovered ? 18 : 11);
      const th = isHovered ? 22 : 17;

      const slots = isHovered
        ? [{ cx: pt.x, cy: pt.y - 38 }]
        : [
            { cx: pt.x, cy: pt.y + 18 },
            { cx: pt.x, cy: pt.y - 28 },
            { cx: pt.x + tw / 2 + 16, cy: pt.y - 6 },
            { cx: pt.x - tw / 2 - 16, cy: pt.y - 6 },
          ];

      let chosen = null;
      for (const s of slots) {
        const box = {
          x1: s.cx - tw / 2 - padX,
          y1: s.cy - th / 2 - padY,
          x2: s.cx + tw / 2 + padX,
          y2: s.cy + th / 2 + padY,
        };
        if (isHovered || !overlaps(box)) {
          chosen = { ...s, box };
          break;
        }
      }
      if (!chosen) continue;
      if (!isHovered) placed.push(chosen.box);

      ctx.fillStyle = isHovered ? 'rgba(15, 23, 42, 0.96)' : 'rgba(20, 14, 9, 0.86)';
      ctx.strokeStyle = isHovered ? '#38bdf8' : 'rgba(217, 173, 89, 0.45)';
      ctx.lineWidth = isHovered ? 1.8 : 1;
      this._roundRect(ctx, chosen.cx - tw / 2, chosen.cy - th / 2, tw, th, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isHovered ? '#e0f2fe' : '#f5ebd6';
      ctx.fillText(label, chosen.cx, chosen.cy + 0.5);
    }
    ctx.restore();
  }

  /**
   * UNMISTAKABLE REWORKED HERO "YOU ARE HERE" LOCATOR!
   * Radar ripple on the ground + bold pointed Avatar Pin + "📍 DU / YOU" floating banner
   * + walking heading arrow + active Companion sidekick badge + off-screen edge compass!
   */
  _drawHeroLocator(ctx, state, lat, lon, walkingNow, walkHeading) {
    const p = this.latLonToScreen(lat, lon);
    const cls = getHeroClass(state);
    const comp = getActiveCompanion(state);

    // Off-screen Hero edge indicator if player scrolled away from themselves!
    const margin = 46;
    if (p.x < margin || p.x > this.viewW - margin || p.y < margin || p.y > this.viewH - margin) {
      const ang = Math.atan2(p.y - this.viewH / 2, p.x - this.viewW / 2);
      const ex = Math.max(54, Math.min(this.viewW - 54, this.viewW / 2 + Math.cos(ang) * (this.viewW * 0.42)));
      const ey = Math.max(96, Math.min(this.viewH - 130, this.viewH / 2 + Math.sin(ang) * (this.viewH * 0.36)));
      ctx.save();
      ctx.translate(ex, ey);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = '15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(state.hero.avatar, 0, 0.5);
      // Directional pointer
      ctx.rotate(ang);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(26, 0);
      ctx.lineTo(18, -6);
      ctx.lineTo(18, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }

    const bob = walkingNow ? Math.abs(Math.sin(this.time * 16)) * 6 : Math.sin(this.time * 3.2) * 2.2;

    ctx.save();
    ctx.translate(p.x, p.y);

    // 1. Expanding Cyan-Gold Radar Ripple on the Street!
    const rippleT = (this.time * 0.9) % 1;
    const rippleR = 12 + rippleT * 30;
    ctx.beginPath();
    ctx.arc(0, 0, rippleR, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - rippleT) * 0.85})`;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Solid Ground Anchor Disc
    ctx.beginPath();
    ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Walking directional chevron along real street curve!
    if (walkingNow) {
      ctx.save();
      ctx.rotate(walkHeading);
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(12, -6);
      ctx.lineTo(14.5, 0);
      ctx.lineTo(12, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 2. Active Companion Mini-Badge trailing beside the Hero!
    if (comp) {
      const cx = -24;
      const cy = -10 + Math.sin(this.time * 4.5 + 1) * 2.5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(comp.icon, 0, 0.5);
      ctx.restore();
    }

    // 3. Tall Pointed Hero Avatar Pin (points right down to your exact street spot!)
    ctx.save();
    ctx.translate(0, -bob);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;

    ctx.beginPath();
    ctx.arc(0, -24, 17, Math.PI * 0.78, Math.PI * 2.22);
    ctx.quadraticCurveTo(10, -8, 0, -1);
    ctx.quadraticCurveTo(-10, -8, -17 * Math.cos(Math.PI * 0.22), -24 + 17 * Math.sin(Math.PI * 0.22));
    ctx.closePath();
    ctx.fillStyle = cls.color;
    ctx.fill();
    ctx.restore();

    // Bright White + Gold Double Rim on Hero Pin
    ctx.save();
    ctx.translate(0, -bob);
    ctx.beginPath();
    ctx.arc(0, -24, 17, Math.PI * 0.78, Math.PI * 2.22);
    ctx.quadraticCurveTo(10, -8, 0, -1);
    ctx.quadraticCurveTo(-10, -8, -17 * Math.cos(Math.PI * 0.22), -24 + 17 * Math.sin(Math.PI * 0.22));
    ctx.closePath();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Hero Avatar Emoji
    ctx.font = '17px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.hero.avatar, 0, -23.5);

    // 4. High-Contrast "📍 DU / YOU" Nameplate Pill directly above Hero!
    const prefix = this.lang === 'de' ? '📍 DU' : '📍 YOU';
    const shortHero = state.hero.name.split(' ')[0].slice(0, 14);
    const pillText = `${prefix} · ${shortHero}`;
    ctx.font = '800 11px system-ui, sans-serif';
    const pw = ctx.measureText(pillText).width + 16;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    this._roundRect(ctx, -pw / 2, -62, pw, 19, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText(pillText, 0, -52);
    ctx.restore();

    ctx.restore();
  }

  _drawWeatherOverlay(ctx, state, dt) {
    const w = state.weather || 'clear';
    if (w === 'rain' || w === 'storm') {
      ctx.save();
      ctx.strokeStyle = w === 'storm' ? 'rgba(186, 230, 253, 0.45)' : 'rgba(186, 230, 253, 0.30)';
      ctx.lineWidth = 1.3;
      const speedMult = w === 'storm' ? 1.55 : 1.0;
      for (const drop of this.rainDrops) {
        drop.y += drop.spd * speedMult * dt;
        drop.x -= drop.spd * 0.16 * speedMult * dt;
        if (drop.y > 1.05) {
          drop.y = -0.05;
          drop.x = Math.random() * 1.1;
        }
        if (drop.x < -0.05) drop.x = 1.05;
        const sx = drop.x * this.viewW;
        const sy = drop.y * this.viewH;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - drop.len * 0.22, sy + drop.len);
        ctx.stroke();
      }
      ctx.restore();
    } else if (w === 'fog') {
      ctx.save();
      const drift = (this.time * 14) % this.viewW;
      const fogGrad = ctx.createLinearGradient(0, 0, 0, this.viewH);
      fogGrad.addColorStop(0, 'rgba(226, 232, 240, 0.14)');
      fogGrad.addColorStop(0.5, 'rgba(226, 232, 240, 0.08)');
      fogGrad.addColorStop(1, 'rgba(203, 213, 225, 0.18)');
      ctx.fillStyle = fogGrad;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
      // Soft rolling river-mist wisps
      ctx.fillStyle = 'rgba(241, 245, 249, 0.09)';
      for (let i = 0; i < 4; i++) {
        const cx = ((drift + i * (this.viewW * 0.35)) % (this.viewW + 240)) - 120;
        const cy = this.viewH * (0.25 + i * 0.18);
        ctx.beginPath();
        ctx.ellipse(cx, cy, 180, 42, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawEffects(ctx, dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.dx += pt.vx * dt;
      pt.dy += pt.vy * dt;
      pt.vy += 150 * dt;
      const base = this.latLonToScreen(pt.lat, pt.lon);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(base.x + pt.dx, base.y + pt.dy, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.popups.splice(i, 1);
        continue;
      }
      const prog = p.life / p.maxLife;
      const base = this.latLonToScreen(p.lat, p.lon);
      ctx.save();
      ctx.globalAlpha = prog < 0.72 ? 1 : (1 - prog) / 0.28;
      ctx.font = '800 13.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(p.text, base.x, base.y - 44 - prog * 38);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, base.x, base.y - 44 - prog * 38);
      ctx.restore();
    }
  }

  _drawAttribution(ctx) {
    const txt = TILE_STYLES[this.mapStyle]?.attribution || '';
    ctx.save();
    ctx.font = '500 10px system-ui, sans-serif';
    const w = ctx.measureText(txt).width + 12;
    ctx.fillStyle = 'rgba(18, 12, 7, 0.65)';
    this._roundRect(ctx, this.viewW - w - 10, this.viewH - 22, w, 16, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(240, 232, 214, 0.78)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, this.viewW - 16, this.viewH - 14);
    ctx.restore();
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
