import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { ActionError, apply, initialState } from './lib/actions.js';
import { openStore } from './lib/store.js';

const production = process.env.NODE_ENV === 'production';
const { DATABASE_URL, DATA_DIR, EDITOR_PIN } = process.env;
if (production) {
  const missing = Object.entries({ 'DATABASE_URL (o DATA_DIR)': DATABASE_URL || DATA_DIR, EDITOR_PIN }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.error(`Faltan variables de entorno: ${missing.join(', ')}`);
    process.exit(1);
  }
}
const PIN = EDITOR_PIN || '1234';
if (!EDITOR_PIN) console.warn('EDITOR_PIN no está definido: se usa 1234 (solo desarrollo).');

// El token depende del PIN: si cambia el PIN, se cierran las sesiones de edición.
const secret = process.env.SESSION_SECRET || randomBytes(32).toString('hex');
const hmac = (text) => createHmac('sha256', secret).update(text).digest('hex');
const TOKEN = hmac(`editor:${PIN}`);
const equal = (a, b) => timingSafeEqual(Buffer.from(hmac(String(a))), Buffer.from(hmac(b)));

// Límite global de intentos fallidos, para que no se pueda adivinar el PIN.
const FAILS = 30;
const WINDOW = 10 * 60_000;
let failures = [];

let store;
let state;
try {
  store = await openStore(DATABASE_URL, DATA_DIR);
  state = (await store.load()) ?? initialState();
} catch (err) {
  console.error(`No se pudo abrir la base de datos: ${err.message}`);
  process.exit(1);
}
console.log(DATABASE_URL ? 'Guardando en la base de datos.' : 'Guardando en un archivo.');
let queue = Promise.resolve();
const clients = new Set();

const snapshot = () => JSON.stringify({ state, now: Date.now() });

// Los cambios se aplican de a uno: guardar primero, publicar después.
function dispatch(action) {
  const job = queue.then(async () => {
    const next = apply(state, action);
    await store.save(next);
    state = next;
    const message = `data: ${snapshot()}\n\n`;
    for (const res of clients) res.write(message);
  });
  queue = job.catch(() => {});
  return job;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));

app.get('/healthz', (_, res) => res.send('ok'));

app.get('/api/state', (_, res) => {
  res.set('Cache-Control', 'no-store').type('json').send(snapshot());
});

app.get('/api/events', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
  res.write(`retry: 2000\ndata: ${snapshot()}\n\n`);
  clients.add(res);
  req.on('close', () => clients.delete(res));
});
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25_000).unref();

app.post('/api/login', (req, res) => {
  const now = Date.now();
  failures = failures.filter((t) => now - t < WINDOW);
  if (failures.length >= FAILS) return res.status(429).json({ error: 'Demasiados intentos. Probá en unos minutos.' });
  if (!equal(req.body?.pin ?? '', PIN)) {
    failures.push(now);
    return res.status(401).json({ error: 'PIN incorrecto.' });
  }
  res.json({ token: TOKEN });
});

const isEditor = (req) => equal((req.get('authorization') ?? '').replace(/^Bearer /, ''), TOKEN);

app.get('/api/session', (req, res) => {
  res.set('Cache-Control', 'no-store').sendStatus(isEditor(req) ? 204 : 401);
});

app.post('/api/action', async (req, res) => {
  if (!isEditor(req)) return res.status(401).json({ error: 'Volvé a ingresar el PIN.' });
  try {
    await dispatch(req.body);
    res.type('json').send(snapshot());
  } catch (err) {
    if (err instanceof ActionError) return res.status(400).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo guardar. Probá de nuevo.' });
  }
});

app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Torneo en http://localhost:${port}`));

// Al detenerse, termina de guardar lo que esté en curso.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => queue.then(() => process.exit(0)));
}
