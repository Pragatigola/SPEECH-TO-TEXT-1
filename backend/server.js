require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3001;
const DG_KEY = process.env.DEEPGRAM_API_KEY;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

const app = express();
app.use(cors());
app.use(express.json());

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS transcriptions (
      id SERIAL PRIMARY KEY,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

// ---------- CRUD ----------
app.get('/api/transcriptions', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM transcriptions ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Database error' }); }
});

app.post('/api/transcriptions', async (req, res) => {
  const text = (req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'text is required' });
  try {
    const { rows } = await pool.query('INSERT INTO transcriptions (text) VALUES ($1) RETURNING *', [text]);
    res.status(201).json(rows[0]);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Database error' }); }
});

app.put('/api/transcriptions/:id', async (req, res) => {
  const text = (req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'text is required' });
  try {
    const { rows } = await pool.query(
      'UPDATE transcriptions SET text = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [text, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Database error' }); }
});

app.delete('/api/transcriptions/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query('DELETE FROM transcriptions WHERE id = $1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Database error' }); }
});

// ---------- Serve built frontend (for deployment) ----------
const dist = path.join(__dirname, '..', 'frontend', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|ws).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// ---------- Real-time speech-to-text proxy ----------
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: '/ws/transcribe' });

wss.on('connection', (client) => {
  if (!DG_KEY) {
    client.send(JSON.stringify({ error: 'DEEPGRAM_API_KEY missing on server' }));
    return client.close();
  }

  const params = new URLSearchParams({
    model: 'nova-3',
    language: 'multi', // Hindi + English code-switching
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    interim_results: 'true',
    smart_format: 'true',
    punctuate: 'true',
    endpointing: '100',
  });

  const dg = new WebSocket(`wss://api.deepgram.com/v1/listen?${params}`, {
    headers: { Authorization: `Token ${DG_KEY}` },
  });

  const queue = [];

  dg.on('open', () => {
    queue.forEach((chunk) => dg.send(chunk));
    queue.length = 0;
  });

  dg.on('message', (data) => {
    if (client.readyState === WebSocket.OPEN) client.send(data.toString());
  });

  dg.on('error', (err) => {
    console.error('Deepgram error:', err.message);
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ error: 'Speech service error: ' + err.message }));
    }
  });

  dg.on('close', () => {
    if (client.readyState === WebSocket.OPEN) client.close();
  });

  client.on('message', (data, isBinary) => {
    if (!isBinary) {
      if (data.toString() === 'stop' && dg.readyState === WebSocket.OPEN) {
        dg.send(JSON.stringify({ type: 'CloseStream' })); // flushes final transcript
      }
      return;
    }
    if (dg.readyState === WebSocket.OPEN) dg.send(data);
    else if (dg.readyState === WebSocket.CONNECTING) queue.push(data);
  });

  client.on('close', () => {
    if (dg.readyState === WebSocket.OPEN) dg.send(JSON.stringify({ type: 'CloseStream' }));
    setTimeout(() => { if (dg.readyState !== WebSocket.CLOSED) dg.terminate(); }, 3000);
  });
});

initDb()
  .then(() => server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`)))
  .catch((e) => { console.error('DB init failed:', e.message); process.exit(1); });
