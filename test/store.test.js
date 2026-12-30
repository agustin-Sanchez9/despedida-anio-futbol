import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDatabaseUrl } from '../lib/store.js';

test('acepta la cadena de Session pooler', () => {
  const url = parseDatabaseUrl(' postgresql://postgres.abc:clave123@aws-0-sa-east-1.pooler.supabase.com:5432/postgres\n');
  assert.equal(url.hostname, 'aws-0-sa-east-1.pooler.supabase.com');
});

test('explica los errores sin mostrar la contraseña', () => {
  for (const [text, hint] of [
    ['postgresql://postgres.abc:[YOUR-PASSWORD]@x.pooler.supabase.com:5432/postgres', /YOUR-PASSWORD/],
    ['postgresql://postgres:secreta@db.abc.supabase.co:5432/postgres', /Session pooler/],
    ['https://secreta.supabase.co', /postgresql/],
    ['postgresql://postgres:secreta/#x@host:5432/postgres', /letras y números/],
  ]) {
    assert.throws(() => parseDatabaseUrl(text), (e) => hint.test(e.message) && !/secreta/.test(e.message));
  }
});
