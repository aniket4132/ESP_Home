// =============================================================================
// RD-03D Zone Configurator — Backend Server
// =============================================================================
// Lightweight Express server that:
//   1. Serves the frontend static files
//   2. Proxies SSE from ESPHome device (avoids CORS)
//   3. Persists zone/furniture config
// =============================================================================

const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = parseInt(process.env.PORT || '8099', 10);

// ── HA Ingress path handling ────────────────────────────────────────────────
const INGRESS_PATH = process.env.INGRESS_PATH || '';

if (INGRESS_PATH) {
  app.use((req, res, next) => {
    if (req.url.startsWith(INGRESS_PATH)) {
      req.url = req.url.slice(INGRESS_PATH.length) || '/';
    }
    next();
  });
}

// ── JSON body parsing ───────────────────────────────────────────────────────
app.use(express.json());

// ── Static files (frontend) ─────────────────────────────────────────────────
const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir));

// ── Config persistence ──────────────────────────────────────────────────────
const CONFIG_DIR = process.env.CONFIG_DIR || path.join(__dirname, '..', 'config');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

function ensureConfigDir() {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

function loadConfig() {
  ensureConfigDir();
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (e) {
    return { zones: [], furniture: [], roomWidth: 6, roomDepth: 6, sensorWall: 'bottom', deviceIp: '' };
  }
}

function saveConfig(data) {
  ensureConfigDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2));
}

app.get('/api/config', (req, res) => {
  res.json(loadConfig());
});

app.post('/api/config', (req, res) => {
  saveConfig(req.body);
  res.json({ ok: true });
});

// ── SSE Proxy ───────────────────────────────────────────────────────────────
app.get('/api/events', (req, res) => {
  const ip = req.query.ip;
  if (!ip) {
    res.status(400).json({ error: 'Missing ip query parameter' });
    return;
  }

  const url = 'http://' + ip + '/events';

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const proxyReq = http.get(url, (proxyRes) => {
    proxyRes.on('data', (chunk) => {
      res.write(chunk);
    });
    proxyRes.on('end', () => {
      res.end();
    });
    proxyRes.on('error', (err) => {
      res.write('event: error\ndata: ' + JSON.stringify({ message: err.message }) + '\n\n');
      res.end();
    });
  });

  proxyReq.on('error', (err) => {
    res.write('event: error\ndata: ' + JSON.stringify({ message: err.message }) + '\n\n');
    res.end();
  });

  req.on('close', () => {
    proxyReq.destroy();
  });
});

// ── Health check ────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', version: '1.0.0' });
});

// ── Start ───────────────────────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
  console.log('[RD-03D Backend] Listening on port ' + PORT);
  if (INGRESS_PATH) console.log('[RD-03D Backend] Ingress path: ' + INGRESS_PATH);
});
