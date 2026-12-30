// Genera copias livianas de public/logros/*.png en public/logros/web.
// Los originales no se modifican. Uso: npm run logos
import { mkdir, readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const source = fileURLToPath(new URL('../public/logros', import.meta.url));
const target = join(source, 'web');
await mkdir(target, { recursive: true });

const files = (await readdir(source)).filter((f) => f.toLowerCase().endsWith('.png'));
await Promise.all(files.map(async (file) => {
  const out = join(target, `${basename(file, '.png')}.webp`);
  await sharp(join(source, file))
    .trim({ background: '#00000000', threshold: 20 }) // saca el margen transparente
    .resize(480, 480, { fit: 'contain', background: '#00000000' })
    .webp({ quality: 85 })
    .toFile(out);
  console.log(`${basename(out)}: ${Math.round((await stat(out)).size / 1024)} KB`);
}));
