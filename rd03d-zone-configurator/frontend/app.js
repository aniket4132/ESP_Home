// =============================================================================
// RD-03D mmWave Radar Zone Configurator
// =============================================================================
// Vanilla JS — top-down floor plan with furniture, zones, and live tracking.
// =============================================================================

'use strict';

// ---------------------------------------------------------------------------
// 1. FURNITURE CATALOG (dimensions in mm)
// ---------------------------------------------------------------------------

const FURNITURE_CATALOG = {
  // Bedroom
  'bed-single':    { label: 'Single Bed',     cat: 'bedroom', w: 900,  d: 2000, icon: '🛏️' },
  'bed-double':    { label: 'Double Bed',     cat: 'bedroom', w: 1350, d: 1900, icon: '🛏️' },
  'bed-queen':     { label: 'Queen Bed',      cat: 'bedroom', w: 1600, d: 2000, icon: '🛏️' },
  'bed-king':      { label: 'King Bed',       cat: 'bedroom', w: 1800, d: 2000, icon: '🛏️' },
  'nightstand':    { label: 'Nightstand',     cat: 'bedroom', w: 450,  d: 450,  icon: '🪑' },
  'dresser':       { label: 'Dresser',        cat: 'bedroom', w: 1200, d: 500,  icon: '🗄️' },
  'wardrobe':      { label: 'Wardrobe',       cat: 'bedroom', w: 1000, d: 600,  icon: '🚪' },
  // Living
  'sofa-2seat':    { label: '2-Seat Sofa',    cat: 'living',  w: 1800, d: 900,  icon: '🛋️' },
  'sofa-3seat':    { label: '3-Seat Sofa',    cat: 'living',  w: 2400, d: 900,  icon: '🛋️' },
  'armchair':      { label: 'Armchair',       cat: 'living',  w: 800,  d: 800,  icon: '💺' },
  'coffee-table':  { label: 'Coffee Table',   cat: 'living',  w: 1200, d: 600,  icon: '☕' },
  'tv-stand':      { label: 'TV Stand',       cat: 'living',  w: 1500, d: 400,  icon: '📺' },
  'bookshelf':     { label: 'Bookshelf',      cat: 'living',  w: 800,  d: 300,  icon: '📚' },
  // Dining
  'dining-table-4':{ label: 'Dining Table (4)', cat: 'dining', w: 1200, d: 800,  icon: '🍽️' },
  'dining-table-6':{ label: 'Dining Table (6)', cat: 'dining', w: 1800, d: 900,  icon: '🍽️' },
  'dining-chair':  { label: 'Chair',          cat: 'dining',  w: 450,  d: 450,  icon: '🪑' },
  // Office
  'desk':          { label: 'Desk',           cat: 'office',  w: 1400, d: 700,  icon: '🖥️' },
  'office-chair':  { label: 'Office Chair',   cat: 'office',  w: 600,  d: 600,  icon: '💺' },
  'filing-cabinet':{ label: 'Filing Cabinet', cat: 'office',  w: 400,  d: 600,  icon: '🗄️' },
  // Bathroom
  'bathtub':       { label: 'Bathtub',        cat: 'bathroom', w: 700,  d: 1700, icon: '🛁' },
  'shower':        { label: 'Shower',         cat: 'bathroom', w: 900,  d: 900,  icon: '🚿' },
  'toilet':        { label: 'Toilet',         cat: 'bathroom', w: 400,  d: 650,  icon: '🚽' },
  'sink':          { label: 'Sink',           cat: 'bathroom', w: 500,  d: 400,  icon: '🚰' },
};

// Colours
const TARGET_COLORS = ['#f97316', '#3b82f6', '#a855f7'];
const TARGET_NAMES  = ['Target 1', 'Target 2', 'Target 3'];
const TRAIL_LENGTH  = 30;

const ZONE_FILL = {
  detection: 'rgba(20, 184, 166, 0.15)',
  exclusion: 'rgba(239, 68, 68, 0.15)',
  entry:     'rgba(34, 197, 94, 0.15)',
};
const ZONE_FILL_OCC = {
  detection: 'rgba(20, 184, 166, 0.30)',
  exclusion: 'rgba(239, 68, 68, 0.30)',
  entry:     'rgba(34, 197, 94, 0.30)',
};
const ZONE_STROKE = {
  detection: '#14b8a6',
  exclusion: '#ef4444',
  entry:     '#22c55e',
};

// ---------------------------------------------------------------------------
// 2. STATE
// ---------------------------------------------------------------------------

const state = {
  connected: false,
  connecting: false,
  deviceIp: localStorage.getItem('deviceIp') || '',
  targets: [
    { x: 0, y: 0, speed: 0, distance: 0, active: false },
    { x: 0, y: 0, speed: 0, distance: 0, active: false },
    { x: 0, y: 0, speed: 0, distance: 0, active: false },
  ],
  trails: [[], [], []],
  zones: JSON.parse(localStorage.getItem('zones') || '[]'),
  furniture: JSON.parse(localStorage.getItem('furniture') || '[]'),
  roomWidth: parseFloat(localStorage.getItem('roomWidth') || '6'),
  roomDepth: parseFloat(localStorage.getItem('roomDepth') || '6'),
  sensorWall: localStorage.getItem('sensorWall') || 'bottom',
  demoMode: localStorage.getItem('demoMode') !== 'false',
  settingsOpen: false,

  // Discovered lights/switches from ESPHome
  discoveredLights: {},  // { entityId: { name, type:'light'|'switch', state:'ON'|'OFF' } }
  // Placed lights on the floor plan (persisted)
  placedLights: JSON.parse(localStorage.getItem('placedLights') || '[]'),
  // placedLight = { id, entityId, name, x, y, autoZoneId, isOn }
};

// ---------------------------------------------------------------------------
// 3. ESPHOME SSE CONNECTION
// ---------------------------------------------------------------------------

let eventSource = null;
let reconnectTimer = null;
let reconnectDelay = 1000;

function connectToDevice(ip) {
  if (!ip) { showToast('Enter a device IP address', 'warning'); return; }
  disconnect();
  state.deviceIp = ip.trim();
  state.connecting = true;
  localStorage.setItem('deviceIp', state.deviceIp);
  updateStatusUI();

  const url = `http://${state.deviceIp}/events`;
  try { eventSource = new EventSource(url); } catch (e) {
    showToast(`Connection error: ${e.message}`, 'error');
    state.connecting = false; updateStatusUI(); return;
  }

  eventSource.addEventListener('open', () => {
    state.connected = true;
    state.connecting = false;
    reconnectDelay = 1000;
    updateStatusUI();
    showToast(`Connected to ${state.deviceIp}`, 'success');
  });

  eventSource.addEventListener('state', handleEvent);

  eventSource.addEventListener('error', () => {
    state.connected = false;
    state.connecting = false;
    updateStatusUI();
    if (eventSource) { eventSource.close(); eventSource = null; }
    if (!state.demoMode) {
      showToast(`Disconnected — retrying in ${(reconnectDelay/1000).toFixed(0)}s`, 'warning');
      reconnectTimer = setTimeout(() => {
        reconnectDelay = Math.min(reconnectDelay * 2, 30000);
        connectToDevice(state.deviceIp);
      }, reconnectDelay);
    }
  });
}

function disconnect() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (eventSource) { eventSource.close(); eventSource = null; }
  state.connected = false;
  state.connecting = false;
  reconnectDelay = 1000;
  updateStatusUI();
}

// Throttle sidebar updates to avoid excessive DOM writes
let lastSidebarUpdate = 0;
const SIDEBAR_THROTTLE = 200; // ms

function handleEvent(event) {
  let data;
  try { data = JSON.parse(event.data); } catch { return; }

  const id = data.id || '';
  const rawValue = parseFloat(data.value ?? data.state);
  const idx = 0; // single-target sensor

  switch (id) {
    case 'sensor-target_x':
      if (!isNaN(rawValue)) {
        state.targets[idx].x = rawValue / 1000;
        state.targets[idx].active = true;
        recordTrail(idx);
      }
      break;
    case 'sensor-target_y':
      if (!isNaN(rawValue)) {
        state.targets[idx].y = rawValue / 1000;
        state.targets[idx].active = true;
        recordTrail(idx);
      }
      break;
    case 'sensor-target_speed':
      if (!isNaN(rawValue)) state.targets[idx].speed = rawValue / 100;
      break;
    case 'sensor-target_distance':
      if (!isNaN(rawValue)) state.targets[idx].distance = rawValue / 1000;
      break;
    case 'sensor-target_angle':
      if (!isNaN(rawValue)) state.targets[idx].angle = rawValue;
      break;
    case 'binary_sensor-presence_detected': {
      const present = (data.state === 'ON' || data.value === 'ON');
      state.targets[idx].active = present;
      if (!present) {
        state.targets[idx].x = 0; state.targets[idx].y = 0;
        state.targets[idx].speed = 0; state.targets[idx].distance = 0;
      }
      break;
    }
    default: {
      // ── Discover lights & switches from SSE ──
      if (id.startsWith('light-') || id.startsWith('switch-')) {
        const entityType = id.startsWith('light-') ? 'light' : 'switch';
        const entityId = id;
        const entityState = data.state || data.value || 'OFF';
        const entityName = (data.id || '').replace(/^(light|switch)-/, '').replace(/_/g, ' ');

        // Track discovered entity
        const isNew = !state.discoveredLights[entityId];
        state.discoveredLights[entityId] = {
          name: entityName,
          type: entityType,
          state: entityState,
        };

        // Update placed lights state
        for (const pl of state.placedLights) {
          if (pl.entityId === entityId) {
            pl.isOn = (entityState === 'ON');
          }
        }

        // Refresh UI if new entity discovered
        if (isNew) updateLightsPanel();
        break;
      }

      // Multi-target fallback
      const cleanId = id.replace(/^sensor-/, '');
      const m = cleanId.match(/^target_(\d+)_(x|y|speed|distance)$/);
      if (m) {
        const mi = parseInt(m[1], 10) - 1;
        const prop = m[2];
        if (mi >= 0 && mi < state.targets.length && !isNaN(rawValue)) {
          state.targets[mi][prop] = rawValue;
          state.targets[mi].active = true;
          if (prop === 'x' || prop === 'y') recordTrail(mi);
        }
      }
      break;
    }
  }

  // Throttled sidebar refresh
  const now = performance.now();
  if (now - lastSidebarUpdate > SIDEBAR_THROTTLE) {
    lastSidebarUpdate = now;
    updateTargetCards();
    updatePresenceCard();
    updateZoneCards();
    updateLightPlacedCards();
    runLightAutomation();
  }
}

function recordTrail(idx) {
  const t = state.targets[idx];
  const trail = state.trails[idx];
  trail.push({ x: t.x, y: t.y, ts: performance.now() });
  if (trail.length > TRAIL_LENGTH) trail.shift();
}

// ---------------------------------------------------------------------------
// 4. CANVAS RENDERING — Floor Plan
// ---------------------------------------------------------------------------

let canvas, ctx;
let animFrameId = null;
let pulsePhase = 0;

// Zone drawing
let zoneDrawing = null;
let selectedZoneType = 'detection';

// Furniture dragging
let dragFurniture = null; // { index, offsetX, offsetY }
let selectedFurnitureIdx = -1;

function initCanvas() {
  canvas = document.getElementById('floor-canvas');
  ctx = canvas.getContext('2d');
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  // Mouse events
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('contextmenu', onContextMenu);

  // Touch
  canvas.addEventListener('touchstart', onTouchStart, { passive: false });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd);

  renderLoop();
}

function resizeCanvas() {
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  canvas.style.width = rect.width + 'px';
  canvas.style.height = rect.height + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function cw() { return canvas.width / (window.devicePixelRatio || 1); }
function ch() { return canvas.height / (window.devicePixelRatio || 1); }

// Coordinate transform: world (metres) → canvas pixels
// The room fills the canvas with padding. Sensor is on the chosen wall.
function getTransform() {
  const W = cw(), H = ch();
  const pad = 40;
  const rw = state.roomWidth, rd = state.roomDepth;
  const scaleX = (W - pad * 2) / rw;
  const scaleY = (H - pad * 2) / rd;
  const scale = Math.min(scaleX, scaleY);
  const roomPxW = rw * scale;
  const roomPxH = rd * scale;
  const ox = (W - roomPxW) / 2;
  const oy = (H - roomPxH) / 2;
  return { scale, ox, oy, roomPxW, roomPxH };
}

function worldToCanvas(wx, wy) {
  const { scale, ox, oy, roomPxH } = getTransform();
  const wall = state.sensorWall;
  let cx, cy;
  if (wall === 'bottom') {
    cx = ox + (wx + state.roomWidth / 2) * scale;
    cy = oy + (state.roomDepth - wy) * scale;
  } else if (wall === 'top') {
    cx = ox + (state.roomWidth / 2 - wx) * scale;
    cy = oy + wy * scale;
  } else if (wall === 'left') {
    cx = ox + wy * scale;
    cy = oy + (wx + state.roomDepth / 2) * scale;
  } else { // right
    cx = ox + (state.roomWidth - wy) * scale;
    cy = oy + (state.roomDepth / 2 - wx) * scale;
  }
  return { x: cx, y: cy };
}

function canvasToWorld(cx, cy) {
  const { scale, ox, oy } = getTransform();
  const wall = state.sensorWall;
  let wx, wy;
  if (wall === 'bottom') {
    wx = (cx - ox) / scale - state.roomWidth / 2;
    wy = state.roomDepth - (cy - oy) / scale;
  } else if (wall === 'top') {
    wx = state.roomWidth / 2 - (cx - ox) / scale;
    wy = (cy - oy) / scale;
  } else if (wall === 'left') {
    wy = (cx - ox) / scale;
    wx = (cy - oy) / scale - state.roomDepth / 2;
  } else {
    wy = state.roomWidth - (cx - ox) / scale;
    wx = state.roomDepth / 2 - (cy - oy) / scale;
  }
  return { x: wx, y: wy };
}

function worldToCanvasRect(x, y, wMetres, dMetres) {
  // x, y = top-left corner in room coordinates (metres from left wall, metres from top wall)
  const { scale, ox, oy } = getTransform();
  return {
    x: ox + x * scale,
    y: oy + y * scale,
    w: wMetres * scale,
    h: dMetres * scale,
  };
}

function canvasToRoom(cx, cy) {
  const { scale, ox, oy } = getTransform();
  return {
    x: (cx - ox) / scale,
    y: (cy - oy) / scale,
  };
}

function metresToPx(m) { return m * getTransform().scale; }

// ---------------------------------------------------------------------------
// Render Loop
// ---------------------------------------------------------------------------

function renderLoop() {
  pulsePhase += 0.04;
  render();
  animFrameId = requestAnimationFrame(renderLoop);
}

function render() {
  const W = cw(), H = ch();
  ctx.clearRect(0, 0, W, H);

  // Background
  ctx.fillStyle = '#0f1117';
  ctx.fillRect(0, 0, W, H);

  drawRoom();
  drawGrid();
  drawFurniture();
  drawLights();
  drawZones();
  drawZonePreview();
  drawTrails();
  drawTargets();
  drawSensor();
}

function drawRoom() {
  const { ox, oy, roomPxW, roomPxH } = getTransform();

  // Room floor
  ctx.fillStyle = '#141625';
  ctx.fillRect(ox, oy, roomPxW, roomPxH);

  // Room walls
  ctx.strokeStyle = '#3b3f5c';
  ctx.lineWidth = 2;
  ctx.strokeRect(ox, oy, roomPxW, roomPxH);
}

function drawGrid() {
  const { scale, ox, oy, roomPxW, roomPxH } = getTransform();
  const rw = state.roomWidth, rd = state.roomDepth;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  ctx.font = '10px Inter, system-ui, sans-serif';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.30)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  // Vertical lines
  for (let m = 1; m < rw; m++) {
    const x = ox + m * scale;
    ctx.beginPath();
    ctx.moveTo(x, oy);
    ctx.lineTo(x, oy + roomPxH);
    ctx.stroke();
    ctx.fillText(`${m}m`, x, oy + roomPxH + 4);
  }

  // Horizontal lines
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let m = 1; m < rd; m++) {
    const y = oy + m * scale;
    ctx.beginPath();
    ctx.moveTo(ox, y);
    ctx.lineTo(ox + roomPxW, y);
    ctx.stroke();
    ctx.fillText(`${m}m`, ox - 6, y);
  }
}

function drawFurniture() {
  for (let i = 0; i < state.furniture.length; i++) {
    const f = state.furniture[i];
    const r = worldToCanvasRect(f.x, f.y, f.w, f.d);
    const selected = (i === selectedFurnitureIdx);

    // Fill
    ctx.fillStyle = selected ? 'rgba(99, 102, 241, 0.15)' : 'rgba(100, 116, 139, 0.12)';
    ctx.fillRect(r.x, r.y, r.w, r.h);

    // Border
    ctx.strokeStyle = selected ? '#6366f1' : 'rgba(148, 163, 184, 0.30)';
    ctx.lineWidth = selected ? 2 : 1;
    ctx.setLineDash(selected ? [] : [4, 3]);
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.setLineDash([]);

    // Label
    const cat = FURNITURE_CATALOG[f.typeId];
    if (cat && r.w > 30 && r.h > 20) {
      ctx.font = `${Math.min(11, r.h * 0.3)}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = selected ? '#a5b4fc' : 'rgba(148, 163, 184, 0.55)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = cat.icon + ' ' + cat.label;
      ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2, r.w - 8);
    }

    // Resize handle (bottom-right) when selected
    if (selected) {
      ctx.fillStyle = '#6366f1';
      ctx.fillRect(r.x + r.w - 5, r.y + r.h - 5, 10, 10);
    }
  }
}

function drawZones() {
  for (const zone of state.zones) {
    const type = zone.type || 'detection';
    const occupied = isZoneOccupied(zone);

    // Convert zone corners from room coordinates to canvas
    const r = worldToCanvasRect(
      Math.min(zone.x1, zone.x2), Math.min(zone.y1, zone.y2),
      Math.abs(zone.x2 - zone.x1), Math.abs(zone.y2 - zone.y1)
    );

    // Fill
    ctx.fillStyle = occupied ? ZONE_FILL_OCC[type] : ZONE_FILL[type];
    ctx.fillRect(r.x, r.y, r.w, r.h);

    // Border
    ctx.strokeStyle = ZONE_STROKE[type];
    ctx.lineWidth = occupied ? 2.5 : 1.5;
    ctx.setLineDash(type === 'exclusion' ? [6, 4] : []);
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.setLineDash([]);

    // Label
    ctx.font = 'bold 11px Inter, system-ui, sans-serif';
    ctx.fillStyle = ZONE_STROKE[type];
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(zone.name || `Zone ${zone.id}`, r.x + 4, r.y + 4);

    if (occupied) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = '10px Inter, system-ui, sans-serif';
      ctx.fillText('● occupied', r.x + 4, r.y + 18);
    }
  }
}

function drawZonePreview() {
  if (!zoneDrawing) return;
  const r = worldToCanvasRect(
    Math.min(zoneDrawing.x1, zoneDrawing.x2), Math.min(zoneDrawing.y1, zoneDrawing.y2),
    Math.abs(zoneDrawing.x2 - zoneDrawing.x1), Math.abs(zoneDrawing.y2 - zoneDrawing.y1)
  );
  ctx.save();
  ctx.setLineDash([6, 3]);
  ctx.strokeStyle = ZONE_STROKE[selectedZoneType];
  ctx.lineWidth = 2;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = ZONE_FILL[selectedZoneType];
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.setLineDash([]);
  ctx.restore();
}

function drawTrails() {
  for (let i = 0; i < 3; i++) {
    const trail = state.trails[i];
    if (trail.length < 2) continue;
    for (let j = 1; j < trail.length; j++) {
      const from = worldToCanvas(trail[j - 1].x, trail[j - 1].y);
      const to = worldToCanvas(trail[j].x, trail[j].y);
      const alpha = (j / trail.length) * 0.6;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.strokeStyle = hexToRgba(TARGET_COLORS[i], alpha);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function drawTargets() {
  for (let i = 0; i < 3; i++) {
    const t = state.targets[i];
    if (!t.active) continue;
    const pos = worldToCanvas(t.x, t.y);
    const pulse = 6 + Math.sin(pulsePhase + i * 1.2) * 3;

    // Glow
    const glow = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, pulse + 12);
    glow.addColorStop(0, hexToRgba(TARGET_COLORS[i], 0.35));
    glow.addColorStop(1, hexToRgba(TARGET_COLORS[i], 0));
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, pulse + 12, 0, Math.PI * 2);
    ctx.fillStyle = glow;
    ctx.fill();

    // Dot
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, pulse, 0, Math.PI * 2);
    ctx.fillStyle = TARGET_COLORS[i];
    ctx.fill();

    // Core
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();

    // Label
    ctx.font = 'bold 11px Inter, system-ui, sans-serif';
    ctx.fillStyle = TARGET_COLORS[i];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(TARGET_NAMES[i], pos.x, pos.y - pulse - 6);

    // Distance + speed
    ctx.font = '10px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
    ctx.textBaseline = 'top';
    ctx.fillText(`${t.distance.toFixed(2)}m · ${t.speed.toFixed(2)}m/s`, pos.x, pos.y + pulse + 6);
  }
}

function drawSensor() {
  const { ox, oy, roomPxW, roomPxH } = getTransform();
  const wall = state.sensorWall;
  let sx, sy;
  if (wall === 'bottom') { sx = ox + roomPxW / 2; sy = oy + roomPxH; }
  else if (wall === 'top') { sx = ox + roomPxW / 2; sy = oy; }
  else if (wall === 'left') { sx = ox; sy = oy + roomPxH / 2; }
  else { sx = ox + roomPxW; sy = oy + roomPxH / 2; }

  // Draw sensor icon
  ctx.save();
  ctx.translate(sx, sy);

  // Triangle pointing inward
  const inward = { bottom: -1, top: 1, left: 1, right: -1 };
  const horizontal = (wall === 'left' || wall === 'right');
  const dir = inward[wall];

  ctx.beginPath();
  if (horizontal) {
    ctx.moveTo(0, -8);
    ctx.lineTo(0, 8);
    ctx.lineTo(dir * 10, 0);
  } else {
    ctx.moveTo(-8, 0);
    ctx.lineTo(8, 0);
    ctx.lineTo(0, dir * 10);
  }
  ctx.closePath();
  ctx.fillStyle = '#6366f1';
  ctx.fill();

  // Arcs
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    const r = 6 * i;
    if (horizontal) {
      const start = dir > 0 ? -Math.PI * 0.35 : Math.PI * 0.65;
      const end = dir > 0 ? Math.PI * 0.35 : Math.PI * 1.35;
      ctx.arc(0, 0, r, start, end);
    } else {
      const start = dir > 0 ? Math.PI * 0.15 : -Math.PI * 0.85;
      const end = dir > 0 ? Math.PI * 0.85 : -Math.PI * 0.15;
      ctx.arc(0, 0, r, start, end);
    }
    ctx.strokeStyle = `rgba(99, 102, 241, ${0.5 - i * 0.12})`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.restore();

  // Label
  ctx.font = '9px Inter, system-ui, sans-serif';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
  ctx.textAlign = 'center';
  ctx.textBaseline = wall === 'bottom' ? 'top' : wall === 'top' ? 'bottom' : 'middle';
  const lx = wall === 'left' ? sx - 20 : wall === 'right' ? sx + 20 : sx;
  const ly = wall === 'bottom' ? sy + 14 : wall === 'top' ? sy - 14 : sy;
  ctx.fillText('RD-03D', lx, ly);
}

// ---------------------------------------------------------------------------
// 5. CANVAS INTERACTION
// ---------------------------------------------------------------------------

function getCanvasXY(e) {
  const rect = canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

function onMouseDown(e) {
  if (e.button !== 0) return;
  const { x, y } = getCanvasXY(e);
  const room = canvasToRoom(x, y);

  // Check if clicking on a placed light first (lights are on top)
  for (let i = state.placedLights.length - 1; i >= 0; i--) {
    const pl = state.placedLights[i];
    const dx = room.x - pl.x, dy = room.y - pl.y;
    if (Math.sqrt(dx * dx + dy * dy) < 0.25) {
      selectedLightIdx = i;
      selectedFurnitureIdx = -1;
      dragLight = { index: i, offsetX: dx, offsetY: dy };
      updateLightPlacedCards();
      updateFurnitureListCards();
      return;
    }
  }

  // Check if clicking on existing furniture
  for (let i = state.furniture.length - 1; i >= 0; i--) {
    const f = state.furniture[i];
    if (room.x >= f.x && room.x <= f.x + f.w && room.y >= f.y && room.y <= f.y + f.d) {
      selectedFurnitureIdx = i;
      selectedLightIdx = -1;
      dragFurniture = { index: i, offsetX: room.x - f.x, offsetY: room.y - f.y };
      updateFurnitureListCards();
      return;
    }
  }

  // Not on anything — start zone drawing
  selectedFurnitureIdx = -1;
  selectedLightIdx = -1;
  updateFurnitureListCards();
  zoneDrawing = { x1: room.x, y1: room.y, x2: room.x, y2: room.y };
}

function onMouseMove(e) {
  const { x, y } = getCanvasXY(e);
  const room = canvasToRoom(x, y);

  if (dragLight) {
    const pl = state.placedLights[dragLight.index];
    pl.x = clamp(room.x - dragLight.offsetX, 0.15, state.roomWidth - 0.15);
    pl.y = clamp(room.y - dragLight.offsetY, 0.15, state.roomDepth - 0.15);
    return;
  }

  if (dragFurniture) {
    const f = state.furniture[dragFurniture.index];
    f.x = Math.max(0, Math.min(state.roomWidth - f.w, room.x - dragFurniture.offsetX));
    f.y = Math.max(0, Math.min(state.roomDepth - f.d, room.y - dragFurniture.offsetY));
    return;
  }

  if (zoneDrawing) {
    zoneDrawing.x2 = clamp(room.x, 0, state.roomWidth);
    zoneDrawing.y2 = clamp(room.y, 0, state.roomDepth);
  }
}

function onMouseUp(e) {
  if (dragLight) {
    dragLight = null;
    updateLightZoneAssociations();
    updateLightPlacedCards();
    return;
  }

  if (dragFurniture) {
    dragFurniture = null;
    saveFurniture();
    return;
  }

  if (zoneDrawing) {
    const dx = Math.abs(zoneDrawing.x2 - zoneDrawing.x1);
    const dy = Math.abs(zoneDrawing.y2 - zoneDrawing.y1);
    if (dx > 0.15 && dy > 0.15) {
      createZone(zoneDrawing.x1, zoneDrawing.y1, zoneDrawing.x2, zoneDrawing.y2, selectedZoneType);
      // Re-check light associations since new zone was added
      updateLightZoneAssociations();
      updateLightPlacedCards();
    }
    zoneDrawing = null;
  }
}

function onContextMenu(e) {
  e.preventDefault();
  const { x, y } = getCanvasXY(e);
  const room = canvasToRoom(x, y);

  // Try lights first
  for (let i = state.placedLights.length - 1; i >= 0; i--) {
    const pl = state.placedLights[i];
    const dx = room.x - pl.x, dy = room.y - pl.y;
    if (Math.sqrt(dx * dx + dy * dy) < 0.25) {
      if (confirm(`Remove "${capitalize(pl.name)}" from floor plan?`)) {
        removePlacedLight(i);
      }
      return;
    }
  }

  // Try furniture
  for (let i = state.furniture.length - 1; i >= 0; i--) {
    const f = state.furniture[i];
    if (room.x >= f.x && room.x <= f.x + f.w && room.y >= f.y && room.y <= f.y + f.d) {
      if (confirm(`Delete "${FURNITURE_CATALOG[f.typeId]?.label || 'item'}"?`)) {
        deleteFurniture(i);
      }
      return;
    }
  }

  // Try zones
  for (let i = state.zones.length - 1; i >= 0; i--) {
    const z = state.zones[i];
    const minX = Math.min(z.x1, z.x2), maxX = Math.max(z.x1, z.x2);
    const minY = Math.min(z.y1, z.y2), maxY = Math.max(z.y1, z.y2);
    if (room.x >= minX && room.x <= maxX && room.y >= minY && room.y <= maxY) {
      if (confirm(`Delete "${z.name}"?`)) deleteZone(z.id);
      return;
    }
  }
}

// Touch wrappers
function onTouchStart(e) {
  e.preventDefault();
  const t = e.touches[0];
  onMouseDown({ button: 0, clientX: t.clientX, clientY: t.clientY });
}
function onTouchMove(e) {
  e.preventDefault();
  const t = e.touches[0];
  onMouseMove({ clientX: t.clientX, clientY: t.clientY });
}
function onTouchEnd(e) {
  onMouseUp({});
}

// ---------------------------------------------------------------------------
// 6. ZONE MANAGEMENT
// ---------------------------------------------------------------------------

let nextZoneId = parseInt(localStorage.getItem('nextZoneId') || '1', 10);

function isZoneOccupied(zone) {
  for (const t of state.targets) {
    if (!t.active) continue;
    // Convert target world coords to room coords for comparison
    const { scale, ox, oy } = getTransform();
    const tPos = worldToCanvas(t.x, t.y);
    const tRoom = canvasToRoom(tPos.x, tPos.y);
    const minX = Math.min(zone.x1, zone.x2), maxX = Math.max(zone.x1, zone.x2);
    const minY = Math.min(zone.y1, zone.y2), maxY = Math.max(zone.y1, zone.y2);
    if (tRoom.x >= minX && tRoom.x <= maxX && tRoom.y >= minY && tRoom.y <= maxY) return true;
  }
  return false;
}

function createZone(x1, y1, x2, y2, type) {
  const id = nextZoneId++;
  const zone = {
    id, name: `${capitalize(type)} Zone ${id}`,
    x1, y1, x2, y2, type: type || 'detection',
  };
  state.zones.push(zone);
  saveZones();
  updateZoneCards();
  showToast(`Created ${zone.name}`, 'success');
}

function deleteZone(id) {
  state.zones = state.zones.filter(z => z.id !== id);
  saveZones();
  updateZoneCards();
  showToast('Zone deleted', 'info');
}

function saveZones() {
  localStorage.setItem('zones', JSON.stringify(state.zones));
  localStorage.setItem('nextZoneId', String(nextZoneId));
}

function setZoneType(type) {
  selectedZoneType = type;
  document.querySelectorAll('.zone-type-btn').forEach(btn => {
    btn.classList.toggle('zone-toolbar__btn--active', btn.dataset.type === type);
  });
}

// ---------------------------------------------------------------------------
// 7. FURNITURE MANAGEMENT
// ---------------------------------------------------------------------------

let nextFurnitureId = parseInt(localStorage.getItem('nextFurnId') || '1', 10);

function addFurniture(typeId) {
  const cat = FURNITURE_CATALOG[typeId];
  if (!cat) return;
  const wm = cat.w / 1000; // mm → m
  const dm = cat.d / 1000;
  // Place in centre of room
  const f = {
    id: nextFurnitureId++,
    typeId,
    x: (state.roomWidth - wm) / 2,
    y: (state.roomDepth - dm) / 2,
    w: wm,
    d: dm,
  };
  state.furniture.push(f);
  selectedFurnitureIdx = state.furniture.length - 1;
  saveFurniture();
  updateFurnitureListCards();
  showToast(`Added ${cat.label}`, 'success');
}

function deleteFurniture(index) {
  state.furniture.splice(index, 1);
  selectedFurnitureIdx = -1;
  saveFurniture();
  updateFurnitureListCards();
  showToast('Furniture removed', 'info');
}

function saveFurniture() {
  localStorage.setItem('furniture', JSON.stringify(state.furniture));
  localStorage.setItem('nextFurnId', String(nextFurnitureId));
}

// ---------------------------------------------------------------------------
// 7b. LIGHT SYSTEM — Discovery, Placement, and Zone Automation
// ---------------------------------------------------------------------------

let nextLightPlaceId = parseInt(localStorage.getItem('nextLightPlaceId') || '1', 10);
let dragLight = null; // { index, offsetX, offsetY } when dragging a placed light
let selectedLightIdx = -1;

// Track zone occupancy changes to avoid sending repeated API calls
const zoneOccState = {}; // { zoneId: boolean }

// ── Draw lights on canvas ────────────────────────────────────────────────────

function drawLights() {
  const { scale } = getTransform();
  for (let i = 0; i < state.placedLights.length; i++) {
    const pl = state.placedLights[i];
    const r = worldToCanvasRect(pl.x - 0.15, pl.y - 0.15, 0.30, 0.30);
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const radius = Math.max(12, r.w / 2);
    const selected = (i === selectedLightIdx);

    if (pl.isOn) {
      // Glow effect when ON
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 3);
      glow.addColorStop(0, 'rgba(234, 179, 8, 0.25)');
      glow.addColorStop(0.5, 'rgba(234, 179, 8, 0.08)');
      glow.addColorStop(1, 'rgba(234, 179, 8, 0)');
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 3, 0, Math.PI * 2);
      ctx.fillStyle = glow;
      ctx.fill();
    }

    // Outer circle
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = pl.isOn ? 'rgba(234, 179, 8, 0.25)' : 'rgba(100, 116, 139, 0.15)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#6366f1' : (pl.isOn ? '#eab308' : 'rgba(148, 163, 184, 0.4)');
    ctx.lineWidth = selected ? 2.5 : 1.5;
    ctx.stroke();

    // Bulb icon (emoji)
    ctx.font = `${Math.min(16, radius)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('💡', cx, cy);

    // Label
    ctx.font = '9px Inter, system-ui, sans-serif';
    ctx.fillStyle = pl.isOn ? '#eab308' : 'rgba(148, 163, 184, 0.5)';
    ctx.textBaseline = 'top';
    const name = pl.name.length > 15 ? pl.name.slice(0, 13) + '…' : pl.name;
    ctx.fillText(name, cx, cy + radius + 3);

    // Zone badge
    if (pl.autoZoneId) {
      const zone = state.zones.find(z => z.id === pl.autoZoneId);
      if (zone) {
        ctx.font = 'bold 8px Inter, system-ui, sans-serif';
        ctx.fillStyle = ZONE_STROKE[zone.type] || '#14b8a6';
        ctx.fillText('⬤ ' + (zone.name || 'Zone'), cx, cy + radius + 14);
      }
    }
  }
}

// ── Place a discovered light onto the floor plan ─────────────────────────────

function placeLightOnFloor(entityId) {
  const disc = state.discoveredLights[entityId];
  if (!disc) { showToast('Light not found', 'warning'); return; }

  // Check if already placed
  if (state.placedLights.find(pl => pl.entityId === entityId)) {
    showToast(`"${disc.name}" is already on the floor plan`, 'warning');
    return;
  }

  const pl = {
    id: nextLightPlaceId++,
    entityId,
    name: disc.name,
    x: state.roomWidth / 2,   // Place at center
    y: state.roomDepth / 2,
    autoZoneId: null,
    isOn: disc.state === 'ON',
  };

  state.placedLights.push(pl);
  selectedLightIdx = state.placedLights.length - 1;
  savePlacedLights();
  updateLightPlacedCards();
  showToast(`Placed "${disc.name}" — drag it into a zone`, 'success');
}

function removePlacedLight(index) {
  state.placedLights.splice(index, 1);
  selectedLightIdx = -1;
  savePlacedLights();
  updateLightPlacedCards();
  showToast('Light removed from floor plan', 'info');
}

function savePlacedLights() {
  localStorage.setItem('placedLights', JSON.stringify(state.placedLights));
  localStorage.setItem('nextLightPlaceId', String(nextLightPlaceId));
}

// ── Auto-associate placed lights with zones ──────────────────────────────────

function findZoneAtPoint(x, y) {
  for (const zone of state.zones) {
    const minX = Math.min(zone.x1, zone.x2), maxX = Math.max(zone.x1, zone.x2);
    const minY = Math.min(zone.y1, zone.y2), maxY = Math.max(zone.y1, zone.y2);
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
      return zone;
    }
  }
  return null;
}

function updateLightZoneAssociations() {
  for (const pl of state.placedLights) {
    const zone = findZoneAtPoint(pl.x, pl.y);
    pl.autoZoneId = zone ? zone.id : null;
  }
  savePlacedLights();
}

// ── Light automation engine ──────────────────────────────────────────────────
// Runs every throttle cycle: if a zone is occupied → turn on associated lights
// If zone becomes empty → turn off associated lights

let lastAutomationRun = 0;
const AUTOMATION_COOLDOWN = 2000; // Don't send commands more often than 2s

function runLightAutomation() {
  if (!state.connected && !state.demoMode) return;
  if (state.placedLights.length === 0) return;

  const now = performance.now();

  for (const zone of state.zones) {
    if (zone.type === 'exclusion') continue; // Don't automate exclusion zones
    const occ = isZoneOccupied(zone);
    const prevOcc = zoneOccState[zone.id] || false;

    if (occ !== prevOcc) {
      zoneOccState[zone.id] = occ;

      // Find lights in this zone
      const lightsInZone = state.placedLights.filter(pl => pl.autoZoneId === zone.id);
      for (const pl of lightsInZone) {
        if (occ && !pl.isOn) {
          controlLight(pl.entityId, 'turn_on');
          pl.isOn = true;
        } else if (!occ && pl.isOn) {
          controlLight(pl.entityId, 'turn_off');
          pl.isOn = false;
        }
      }
    }
  }
}

function controlLight(entityId, action) {
  if (!state.connected || !state.deviceIp) {
    console.log(`[Demo] Would ${action} ${entityId}`);
    // In demo mode, just toggle state visually
    for (const pl of state.placedLights) {
      if (pl.entityId === entityId) {
        pl.isOn = (action === 'turn_on');
      }
    }
    updateLightPlacedCards();
    return;
  }

  // entityId is like "switch-my_led" or "light-bedroom_light"
  const parts = entityId.match(/^(light|switch)-(.+)$/);
  if (!parts) return;
  const type = parts[1];   // 'light' or 'switch'
  const name = parts[2];   // e.g. 'my_led'

  const url = `http://${state.deviceIp}/${type}/${name}/${action}`;
  console.log(`[Light Control] POST ${url}`);

  fetch(url, { method: 'POST' })
    .then(res => {
      if (res.ok) {
        showToast(`${capitalize(name.replace(/_/g, ' '))} ${action === 'turn_on' ? 'ON' : 'OFF'}`, 'success');
      } else {
        showToast(`Failed to ${action} (HTTP ${res.status})`, 'error');
      }
    })
    .catch(err => {
      showToast(`Control error: ${err.message}`, 'error');
    });
}

// Manual toggle from sidebar
function manualToggleLight(index) {
  const pl = state.placedLights[index];
  if (!pl) return;
  const action = pl.isOn ? 'turn_off' : 'turn_on';
  controlLight(pl.entityId, action);
}

// ── UI: Discovered lights panel (left sidebar) ──────────────────────────────

function updateLightsPanel() {
  const container = document.getElementById('lights-list');
  const emptyMsg = document.getElementById('lights-empty-msg');
  if (!container) return;

  const entries = Object.entries(state.discoveredLights);
  if (entries.length === 0) {
    if (emptyMsg) emptyMsg.style.display = '';
    return;
  }
  if (emptyMsg) emptyMsg.style.display = 'none';

  // Remove old buttons (keep empty msg)
  container.querySelectorAll('.furniture-item').forEach(el => el.remove());

  for (const [entityId, info] of entries) {
    const alreadyPlaced = state.placedLights.some(pl => pl.entityId === entityId);
    const btn = document.createElement('button');
    btn.className = 'furniture-item';
    btn.dataset.id = entityId;
    btn.textContent = `${info.state === 'ON' ? '💡' : '🔌'} ${capitalize(info.name)}`;
    btn.style.flex = '1 1 100%';
    if (alreadyPlaced) {
      btn.style.opacity = '0.5';
      btn.title = 'Already placed on floor plan';
    }
    btn.onclick = () => placeLightOnFloor(entityId);
    container.appendChild(btn);
  }
}

// ── UI: Placed lights cards (right sidebar) ──────────────────────────────────

function updateLightPlacedCards() {
  const container = document.getElementById('lights-placed-cards');
  const badge = document.getElementById('lights-placed-badge');
  if (!container) return;
  if (badge) badge.textContent = state.placedLights.length;

  if (state.placedLights.length === 0) {
    container.innerHTML = '<p class="sidebar-empty">Place lights from the left panel onto zones to automate them.</p>';
    return;
  }

  container.innerHTML = '';
  state.placedLights.forEach((pl, i) => {
    const zone = pl.autoZoneId ? state.zones.find(z => z.id === pl.autoZoneId) : null;
    const div = document.createElement('div');
    div.className = `light-card ${pl.isOn ? 'light-card--on' : ''}`;
    div.innerHTML = `
      <span class="light-card__icon">${pl.isOn ? '💡' : '🔌'}</span>
      <div class="light-card__info">
        <span class="light-card__name">${capitalize(pl.name)}</span>
        <span class="light-card__zone">${zone ? '⬤ ' + zone.name : '⚠ Not in a zone'}</span>
      </div>
      <span class="light-card__state light-card__state--${pl.isOn ? 'on' : 'off'}">${pl.isOn ? 'ON' : 'OFF'}</span>
      <button class="light-card__toggle" onclick="manualToggleLight(${i})" title="Toggle">⏻</button>
      <button class="light-card__delete" onclick="removePlacedLight(${i})" title="Remove">✕</button>
    `;
    container.appendChild(div);
  });
}

// ---------------------------------------------------------------------------
// 8. DEMO MODE
// ---------------------------------------------------------------------------

let demoTimer = null;
let demoTime = 0;

function startDemo() {
  state.demoMode = true;
  state.targets[0].active = true;
  state.targets[1].active = true;
  state.targets[2].active = false;
  state.trails = [[], [], []];
  demoTime = 0;
  if (demoTimer) clearInterval(demoTimer);
  demoTimer = setInterval(updateDemo, 100);

  // Simulate discovering some lights in demo mode
  state.discoveredLights['switch-demo_light'] = { name: 'demo light', type: 'switch', state: 'OFF' };
  state.discoveredLights['light-ceiling_lamp'] = { name: 'ceiling lamp', type: 'light', state: 'OFF' };
  state.discoveredLights['switch-desk_lamp'] = { name: 'desk lamp', type: 'switch', state: 'OFF' };
  updateLightsPanel();

  showToast('Demo mode started — add lights from the left panel!', 'info');
}

function stopDemo() {
  if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
  state.demoMode = false;
  state.targets.forEach(t => { t.active = false; });
  state.trails = [[], [], []];
}

function updateDemo() {
  demoTime += 0.1;
  const rw = state.roomWidth, rd = state.roomDepth;

  // Target 1: figure-8
  const t1 = state.targets[0];
  const t1x = Math.sin(demoTime * 0.5) * rw * 0.25;
  const t1y = Math.sin(demoTime * 1.0) * rd * 0.15 + rd * 0.5;
  const t1spd = Math.sqrt((t1x - t1.x) ** 2 + (t1y - t1.y) ** 2) / 0.1;
  t1.x = t1x; t1.y = t1y;
  t1.distance = Math.sqrt(t1x * t1x + t1y * t1y);
  t1.speed = t1spd;
  recordTrail(0);

  // Target 2: random walk
  const t2 = state.targets[1];
  if (!t2._vx) { t2._vx = 0.3; t2._vy = 0.2; t2.x = 0; t2.y = rd * 0.3; }
  if (Math.random() < 0.05) {
    t2._vx += (Math.random() - 0.5) * 0.6;
    t2._vy += (Math.random() - 0.5) * 0.6;
  }
  t2._vx = clamp(t2._vx, -0.8, 0.8);
  t2._vy = clamp(t2._vy, -0.8, 0.8);
  let nx = t2.x + t2._vx * 0.1;
  let ny = t2.y + t2._vy * 0.1;
  const hw = rw / 2 * 0.8;
  if (nx < -hw || nx > hw) { t2._vx *= -1; nx = clamp(nx, -hw, hw); }
  if (ny < 0.3 || ny > rd * 0.85) { t2._vy *= -1; ny = clamp(ny, 0.3, rd * 0.85); }
  t2.speed = Math.sqrt(t2._vx ** 2 + t2._vy ** 2);
  t2.x = nx; t2.y = ny;
  t2.distance = Math.sqrt(nx * nx + ny * ny);
  recordTrail(1);

  updateTargetCards();
  updatePresenceCard();
  updateZoneCards();
  updateLightPlacedCards();
  runLightAutomation();
}

// ---------------------------------------------------------------------------
// 9. SETTINGS
// ---------------------------------------------------------------------------

function openSettings() {
  state.settingsOpen = true;
  populateSettingsForm();
  document.getElementById('settings-overlay').classList.add('modal-overlay--open');
}

function closeSettings() {
  state.settingsOpen = false;
  document.getElementById('settings-overlay').classList.remove('modal-overlay--open');
}

// Close on backdrop click
document.addEventListener('DOMContentLoaded', () => {
  const overlay = document.getElementById('settings-overlay');
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeSettings();
  });
});

function populateSettingsForm() {
  const el = (id) => document.getElementById(id);
  if (el('setting-ip')) el('setting-ip').value = state.deviceIp;
  if (el('setting-room-width')) el('setting-room-width').value = state.roomWidth;
  if (el('setting-room-depth')) el('setting-room-depth').value = state.roomDepth;
  if (el('setting-demo-mode')) el('setting-demo-mode').checked = state.demoMode;
  // Sensor wall
  document.querySelectorAll('.sensor-pos-btn').forEach(btn => {
    btn.classList.toggle('sensor-pos-btn--active', btn.dataset.wall === state.sensorWall);
  });
}

function setSensorWall(wall) {
  state.sensorWall = wall;
  localStorage.setItem('sensorWall', wall);
  document.querySelectorAll('.sensor-pos-btn').forEach(btn => {
    btn.classList.toggle('sensor-pos-btn--active', btn.dataset.wall === wall);
  });
}

function saveSettings() {
  const el = (id) => document.getElementById(id);
  const ip = el('setting-ip');
  const w = el('setting-room-width');
  const d = el('setting-room-depth');
  const demo = el('setting-demo-mode');

  if (ip) { state.deviceIp = ip.value.trim(); localStorage.setItem('deviceIp', state.deviceIp); }
  if (w) { state.roomWidth = Math.max(1, parseFloat(w.value) || 6); localStorage.setItem('roomWidth', String(state.roomWidth)); }
  if (d) { state.roomDepth = Math.max(1, parseFloat(d.value) || 6); localStorage.setItem('roomDepth', String(state.roomDepth)); }

  if (demo) {
    const wantDemo = demo.checked;
    localStorage.setItem('demoMode', String(wantDemo));
    if (wantDemo && !state.demoMode) { disconnect(); startDemo(); }
    else if (!wantDemo && state.demoMode) { stopDemo(); }
  }

  // Update room label
  document.getElementById('room-dims-label').textContent =
    `${state.roomWidth.toFixed(1)}m × ${state.roomDepth.toFixed(1)}m`;

  showToast('Settings saved', 'success');
  closeSettings();
  updateStatusUI();
}

function toggleConnection() {
  if (state.connected || state.connecting) {
    disconnect();
    showToast('Disconnected', 'info');
  } else {
    if (state.demoMode) {
      stopDemo();
      const demo = document.getElementById('setting-demo-mode');
      if (demo) demo.checked = false;
      localStorage.setItem('demoMode', 'false');
    }
    connectToDevice(state.deviceIp);
  }
  updateConnectButton();
}

function updateConnectButton() {
  const btn = document.getElementById('btn-connect');
  if (!btn) return;
  if (state.connected) {
    btn.textContent = 'Disconnect';
    btn.className = 'btn btn--danger';
  } else {
    btn.textContent = 'Connect';
    btn.className = 'btn btn--primary';
  }
}

// ---------------------------------------------------------------------------
// 10. UI UPDATES
// ---------------------------------------------------------------------------

function updateStatusUI() {
  const dot = document.getElementById('topbar-dot');
  const text = document.getElementById('topbar-status-text');
  if (!dot || !text) return;

  if (state.connected) {
    dot.className = 'status-dot status-dot--connected';
    text.textContent = `Connected — ${state.deviceIp}`;
  } else if (state.connecting) {
    dot.className = 'status-dot status-dot--connecting';
    text.textContent = 'Connecting…';
  } else if (state.demoMode) {
    dot.className = 'status-dot status-dot--demo';
    text.textContent = 'Demo Mode';
  } else {
    dot.className = 'status-dot status-dot--disconnected';
    text.textContent = 'Disconnected';
  }
  updateConnectButton();
}

function updatePresenceCard() {
  const activeCount = state.targets.filter(t => t.active).length;
  const card = document.getElementById('presence-card');
  const icon = document.getElementById('presence-icon');
  const label = document.getElementById('presence-label');
  const detail = document.getElementById('presence-detail');
  const badge = document.getElementById('target-count-badge');

  if (activeCount > 0) {
    card.classList.add('presence-card--active');
    icon.className = 'presence-card__icon presence-card__icon--active';
    label.textContent = 'Presence Detected';
    detail.textContent = `${activeCount} target${activeCount > 1 ? 's' : ''} active`;
  } else {
    card.classList.remove('presence-card--active');
    icon.className = 'presence-card__icon presence-card__icon--inactive';
    label.textContent = 'No Presence';
    detail.textContent = '0 targets active';
  }
  if (badge) badge.textContent = activeCount;
}

function updateTargetCards() {
  for (let i = 0; i < 3; i++) {
    const card = document.getElementById(`target-card-${i}`);
    if (!card) continue;
    const t = state.targets[i];

    // Active styling
    card.classList.toggle('target-card--active', t.active);

    // Status badge
    const status = document.getElementById(`target-${i}-status`);
    if (status) {
      status.textContent = t.active ? 'Active' : 'Inactive';
      status.className = `target-card__status target-card__status--${t.active ? 'active' : 'inactive'}`;
    }

    // Coords
    const coords = document.getElementById(`target-${i}-coords`);
    if (coords) coords.textContent = `(${t.x.toFixed(2)}, ${t.y.toFixed(2)})`;

    const dist = document.getElementById(`target-${i}-distance`);
    if (dist) dist.textContent = `${t.distance.toFixed(2)} m`;

    const spd = document.getElementById(`target-${i}-speed`);
    if (spd) spd.textContent = `${t.speed.toFixed(2)} m/s`;
  }
}

function updateZoneCards() {
  const container = document.getElementById('zone-cards');
  if (!container) return;

  const badge = document.getElementById('zone-count-badge');
  if (badge) badge.textContent = state.zones.length;

  if (state.zones.length === 0) {
    container.innerHTML = '<p class="sidebar-empty">No zones defined. Draw on the floor plan to create one.</p>';
    return;
  }

  container.innerHTML = '';
  for (const zone of state.zones) {
    const occ = isZoneOccupied(zone);
    const div = document.createElement('div');
    div.className = 'zone-card';
    div.innerHTML = `
      <div class="zone-card__left">
        <span class="zone-card__dot" style="background:${ZONE_STROKE[zone.type]}"></span>
        <span class="zone-card__name">${zone.name}</span>
        <span class="zone-card__type">${zone.type}</span>
      </div>
      <span class="zone-card__occ zone-card__occ--${occ ? 'occupied' : 'empty'}">${occ ? '● Occ' : '○ Empty'}</span>
      <button class="zone-card__delete" onclick="deleteZone(${zone.id})" title="Delete">✕</button>
    `;
    container.appendChild(div);
  }
}

function updateFurnitureListCards() {
  const container = document.getElementById('furniture-list-cards');
  const badge = document.getElementById('furniture-count-badge');
  if (!container) return;
  if (badge) badge.textContent = state.furniture.length;

  if (state.furniture.length === 0) {
    container.innerHTML = '<p class="sidebar-empty">No furniture placed. Use the left panel to add items.</p>';
    return;
  }

  container.innerHTML = '';
  state.furniture.forEach((f, i) => {
    const cat = FURNITURE_CATALOG[f.typeId];
    const div = document.createElement('div');
    div.className = `furn-list-card ${i === selectedFurnitureIdx ? 'furn-list-card--selected' : ''}`;
    div.innerHTML = `
      <span class="furn-list-card__name">${cat ? cat.icon + ' ' + cat.label : f.typeId}</span>
      <button class="furn-list-card__delete" onclick="deleteFurniture(${i})" title="Delete">✕</button>
    `;
    div.addEventListener('click', (e) => {
      if (e.target.closest('.furn-list-card__delete')) return;
      selectedFurnitureIdx = i;
      updateFurnitureListCards();
    });
    container.appendChild(div);
  });
}

// ---------------------------------------------------------------------------
// 11. FURNITURE PANEL TOGGLE
// ---------------------------------------------------------------------------

function toggleFurniturePanel() {
  const panel = document.getElementById('furniture-panel');
  panel.classList.toggle('furniture-panel--collapsed');
  setTimeout(resizeCanvas, 300);
}

function toggleCategory(cat) {
  const items = document.querySelector(`[data-category="${cat}"]`);
  if (items) items.classList.toggle('furniture-category__items--open');
}

// ---------------------------------------------------------------------------
// 12. TOAST
// ---------------------------------------------------------------------------

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => {
    toast.classList.remove('show');
    toast.addEventListener('transitionend', () => toast.remove());
  }, 3000);
}

// ---------------------------------------------------------------------------
// 13. INIT
// ---------------------------------------------------------------------------

function init() {
  initCanvas();
  updateStatusUI();
  updateTargetCards();
  updatePresenceCard();
  updateZoneCards();
  updateFurnitureListCards();
  updateLightsPanel();
  updateLightPlacedCards();
  updateLightZoneAssociations();

  // Room dims label
  document.getElementById('room-dims-label').textContent =
    `${state.roomWidth.toFixed(1)}m × ${state.roomDepth.toFixed(1)}m`;

  if (state.demoMode) {
    startDemo();
  } else if (state.deviceIp) {
    connectToDevice(state.deviceIp);
  }

  console.log('[RD-03D Zone Configurator] Initialised ✓');
}

document.addEventListener('DOMContentLoaded', init);

// ---------------------------------------------------------------------------
// HELPERS
// ---------------------------------------------------------------------------

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
