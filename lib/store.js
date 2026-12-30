import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Errores comunes al copiar la cadena. Nunca muestra la cadena: tiene la contraseña.
export function parseDatabaseUrl(text) {
  if (/\[YOUR-PASSWORD\]/i.test(text)) throw new Error('DATABASE_URL todavía dice [YOUR-PASSWORD]: reemplazalo por la contraseña de la base.');
  let url;
  try { url = new URL(text.trim()); } catch { /* se informa abajo */ }
  if (!url || !/^postgres(ql)?:$/.test(url.protocol) || !url.hostname) {
    throw new Error('DATABASE_URL no es válida. Debe empezar con postgresql:// y, si la contraseña tiene símbolos, conviene usar una solo con letras y números.');
  }
  if (/^db\..+\.supabase\.co$/.test(url.hostname)) {
    throw new Error('DATABASE_URL es la conexión directa de Supabase. Copiá la de Session pooler: la directa no funciona en Render.');
  }
  return url;
}

// Postgres (Supabase, Render, etc.): una sola fila con todo el torneo.
async function postgresStore(connectionString) {
  const url = parseDatabaseUrl(connectionString);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  url.searchParams.delete('sslmode'); // la opción ssl de abajo es la que manda
  const pool = new pg.Pool({
    connectionString: url.href,
    // Supabase firma con su propia CA, que Node no conoce.
    ssl: local ? false : { rejectUnauthorized: false },
    max: 3,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', (err) => console.error('Conexión inactiva perdida:', err.message));
  await pool.query('create table if not exists torneo (id int primary key, data jsonb not null, updated_at timestamptz not null default now())');
  // Sin políticas: en Supabase nadie puede leer ni escribir con la clave pública.
  await pool.query('alter table torneo enable row level security');
  return {
    async load() {
      const { rows } = await pool.query('select data from torneo where id = 1');
      return rows[0]?.data ?? null;
    },
    async save(data) {
      await pool.query(
        'insert into torneo (id, data) values (1, $1) on conflict (id) do update set data = excluded.data, updated_at = now()',
        [JSON.stringify(data)],
      );
    },
  };
}

// Archivo local: desarrollo o un volumen de Docker.
function fileStore(dir) {
  const path = join(dir, 'torneo.json');
  return {
    async load() {
      try {
        return JSON.parse(await readFile(path, 'utf8'));
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },
    async save(data) {
      await mkdir(dir, { recursive: true });
      const tmp = `${path}.tmp`;
      await writeFile(tmp, JSON.stringify(data, null, 2));
      await rename(tmp, path);
    },
  };
}

const defaultDir = fileURLToPath(new URL('../data', import.meta.url));

export const openStore = (databaseUrl, dataDir) =>
  databaseUrl ? postgresStore(databaseUrl) : fileStore(dataDir ? resolve(dataDir) : defaultDir);
