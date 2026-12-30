// Imágenes para compartir en el grupo, dibujadas en el celular.
const W = 1080;
const INK = '#15211a';
const GOLD = '#ffd97a';
const PAPER = '#f3f6f1';
const TITLE = '"Barlow Condensed", "Arial Narrow", sans-serif';
const TEXT = 'Barlow, system-ui, sans-serif';

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});
const loadFonts = () => Promise.all(['700 40px "Barlow Condensed"', '400 40px Barlow', '600 40px Barlow']
  .map((f) => document.fonts.load(f, 'áñ1').catch(() => {}))); // sin internet usa la letra del sistema

function canvas(height) {
  const el = document.createElement('canvas');
  el.width = W;
  el.height = height;
  const c = el.getContext('2d');
  c.fillStyle = '#0b1f16';
  c.fillRect(0, 0, W, height);
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  return { el, c };
}

function glow(c, x, y, radius) {
  const g = c.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, '#2f7d57');
  g.addColorStop(1, '#2f7d5700');
  c.fillStyle = g;
  c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

// Escribe en una línea: achica la letra hasta `min` y, si aún no entra, corta con puntos suspensivos.
function line(c, text, x, y, { size, min = size * 0.6, width, weight = 700, family = TITLE, color = '#fff' }) {
  let s = size;
  const fits = (t) => c.measureText(t).width <= width;
  const font = () => { c.font = `${weight} ${s}px ${family}`; };
  for (font(); !fits(text) && s > min; font()) s -= 2;
  if (!fits(text)) {
    while (text && !fits(`${text}…`)) text = text.slice(0, -1);
    text = `${text.trimEnd()}…`;
  }
  c.fillStyle = color;
  c.fillText(text, x, y);
}

function wrap(c, text, width) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (c.measureText(next).width > width && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines;
}

const toBlob = (el) => new Promise((resolve, reject) => {
  el.toBlob((b) => (b ? resolve(b) : reject(new Error('Sin imagen'))), 'image/png');
});
const brand = () => `Torneo de fin de año ${new Date().getFullYear()}`;

export async function medalImage({ title, icon, rows, more, num, joke }) {
  const [img] = await Promise.all([loadImage(icon), loadFonts()]);
  const H = 1350;
  const { el, c } = canvas(H);

  c.font = `400 42px ${TEXT}`;
  const jokeLines = wrap(c, joke, 900);
  const rowHeight = ({ extra }) => (rows.length > 2 ? 80 : 124) + extra.length * 40;
  const panel = rows.reduce((sum, r) => sum + rowHeight(r), 0);
  const bottom = (more ? 50 : 0) + 100 + jokeLines.length * 54 + 50;
  const panelTop = H - bottom - panel;
  const medalSize = Math.min(560, panelTop - 270);
  const medalY = 220 + (panelTop - 220) / 2;

  glow(c, W / 2, medalY, 620);
  line(c, brand(), W / 2, 72, { size: 38, width: 960, weight: 400, family: TEXT, color: '#cfe3d7' });
  line(c, title, W / 2, 158, { size: 112, width: 960, color: GOLD });
  c.drawImage(img, (W - medalSize) / 2, medalY - medalSize / 2, medalSize, medalSize);

  let y = panelTop;
  for (const r of rows) {
    const h = rowHeight(r);
    const nameH = h - r.extra.length * 40;
    c.fillStyle = r.bg;
    c.fillRect(0, y, W, h);
    line(c, r.name, W / 2, y + nameH / 2 + (r.extra.length ? 8 : 4), { size: rows.length > 2 ? 62 : 100, width: 980, color: r.fg });
    r.extra.forEach((t, i) => line(c, t, W / 2, y + nameH + i * 40 + 10, { size: 34, width: 980, weight: 600, family: TEXT, color: r.fg }));
    y += h;
  }
  if (more) { line(c, `y ${more} más`, W / 2, y + 34, { size: 36, width: 900, weight: 400, family: TEXT }); y += 50; }
  line(c, num, W / 2, y + 58, { size: 60, width: 960, color: GOLD });
  jokeLines.forEach((t, i) => line(c, t, W / 2, y + 130 + i * 54, { size: 42, width: 960, weight: 400, family: TEXT }));
  return toBlob(el);
}

export async function summaryImage({ medals, table }) {
  const [images] = await Promise.all([Promise.all(medals.map((m) => loadImage(m.icon))), loadFonts()]);
  const all = medals.map((m, i) => ({ ...m, img: images[i] }));
  const champion = all.find((m) => m.key === 'champion');
  const rest = all.filter((m) => m !== champion);
  const names = (m) => (m.rows.length ? m.rows.map((r) => r.name).join(', ') + (m.more ? ` y ${m.more} más` : '') : 'Nadie');

  const cell = 176;
  const gridTop = 1010;
  const H = gridTop + Math.ceil(rest.length / 2) * cell + 40;
  const { el, c } = canvas(H);

  glow(c, W / 2, 330, 520);
  line(c, brand(), W / 2, 72, { size: 64, width: 980 });
  c.drawImage(champion.img, W / 2 - 170, 126, 340, 340);
  line(c, champion.rows.length > 1 ? 'Empate en el primer puesto' : 'Campeón', W / 2, 504, { size: 46, width: 980, color: GOLD });
  const bandW = W / champion.rows.length;
  champion.rows.forEach((r, i) => {
    c.fillStyle = r.bg;
    c.fillRect(i * bandW, 540, bandW, 116);
    line(c, r.name, (i + 0.5) * bandW, 602, { size: 88, min: 36, width: bandW - 40, color: r.fg });
  });

  // Tabla final
  const top = 656;
  const rowH = 62;
  const cols = [['PJ', 640, 'pj'], ['DG', 780, 'dg'], ['Pts', 950, 'pts']];
  c.fillStyle = PAPER;
  c.fillRect(0, top, W, 48 + table.length * rowH + 14);
  for (const [head, x] of cols) line(c, head, x, top + 30, { size: 28, width: 120, weight: 600, family: TEXT, color: '#56645b' });
  table.forEach((r, i) => {
    const y = top + 48 + rowH * (i + 0.5);
    line(c, String(r.pos), 70, y, { size: 44, width: 60, color: INK });
    c.fillStyle = r.color;
    c.fillRect(110, y - 16, 32, 32);
    c.strokeStyle = '#15211a59';
    c.strokeRect(110, y - 16, 32, 32);
    c.textAlign = 'left';
    line(c, r.name, 162, y, { size: 46, width: 420, color: INK });
    c.textAlign = 'center';
    for (const [, x, key] of cols) line(c, `${key === 'dg' && r.dg > 0 ? '+' : ''}${r[key]}`, x, y, { size: key === 'pts' ? 52 : 40, width: 120, color: INK });
  });

  // Las demás medallas, de a dos por fila
  c.textAlign = 'left';
  rest.forEach((m, i) => {
    const alone = i === rest.length - 1 && i % 2 === 0;
    const x = alone ? W / 4 + 30 : 30 + (i % 2) * (W / 2);
    const y = gridTop + Math.floor(i / 2) * cell;
    c.drawImage(m.img, x, y + 14, 148, 148);
    const at = { width: W / 2 - 200 };
    line(c, m.title, x + 164, y + 42, { ...at, size: 32, weight: 600, family: TEXT, color: GOLD });
    line(c, names(m), x + 164, y + 88, { ...at, size: 50, min: 32 });
    if (m.num) line(c, m.num, x + 164, y + 132, { ...at, size: 30, weight: 400, family: TEXT, color: '#cfe3d7' });
  });
  return toBlob(el);
}

// En el celular abre el menú de compartir (WhatsApp incluido); si no se puede, descarga la imagen.
export async function share(blob, name) {
  const slug = name.normalize('NFD').replace(/[\u0300-\u036f.]/g, '').toLowerCase().replace(/\s+/g, '-');
  const file = new File([blob], `${slug}.png`, { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return 'downloaded';
}
