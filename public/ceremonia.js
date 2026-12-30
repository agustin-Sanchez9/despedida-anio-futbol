// Entrega de medallas a pantalla completa. Quien conduce toca para revelar cada una.
const box = document.querySelector('#ceremony');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SUSPENSE = 1900;

let show = null; // { medals, index, phase, ... } mientras está abierta
let timer;
let stopConfetti = () => {};

export function openCeremony(options) {
  show = { ...options, index: 0, phase: 'wait' };
  for (const m of options.medals) new Image().src = m.icon; // para que no aparezcan tarde
  draw();
  box.showModal();
  $('[data-step]')?.focus();
}

const $ = (sel) => box.querySelector(sel);

function draw() {
  const { medals, index, phase } = show;
  const m = medals[index];
  const last = index === medals.length - 1;
  const shown = phase === 'shown';
  box.dataset.phase = phase;
  box.classList.toggle('final', last);
  box.innerHTML = `<div class="stage">
    <div class="stage-top"><span>Medalla ${index + 1} de ${medals.length}</span><button type="button" data-step="exit">Salir</button></div>
    <h2>${esc(m.title)}</h2>
    <div class="medal"><img src="${m.icon}" alt=""></div>
    ${shown ? `<div class="reveal" role="status">
      <div class="winners${m.rows.length > 2 ? ' many' : ''}">${m.rows.map((r) => `<div style="background:${r.bg};color:${r.fg}"><b>${esc(r.name)}</b>${r.extra.map((t) => `<small>${esc(t)}</small>`).join('')}</div>`).join('')}</div>
      ${m.more ? `<p>y ${m.more} más</p>` : ''}<p class="num">${m.num}</p><p class="joke">${esc(m.joke)}</p></div>
    <div class="steps"><button class="btn" type="button" data-step="share">Compartir</button>
      ${last ? '<button class="btn" type="button" data-step="summary">Compartir resumen</button>' : ''}
      <button class="btn main" type="button" data-step="next">${last ? 'Terminar' : 'Siguiente'}</button></div>`
    : `<p class="tease">${phase === 'drum' ? 'Y el premio es para…' : last ? 'La última. La que vinieron a buscar.' : '¿Quién se la lleva?'}</p>
    <div class="steps"><button class="btn main" type="button" data-step="reveal"${phase === 'drum' ? ' disabled' : ''}>Revelar</button></div>`}
  </div>`;
}

const steps = {
  reveal() {
    if (show.phase !== 'wait') return;
    show.phase = 'drum';
    draw();
    const final = show.index === show.medals.length - 1;
    const wait = calm() ? 600 : final ? SUSPENSE * 1.6 : SUSPENSE;
    drumroll(show.audio(), wait / 1000);
    timer = setTimeout(() => {
      show.phase = 'shown';
      draw();
      fanfare(show.audio(), final);
      $('[data-step=next]').focus({ preventScroll: true });
      if (final) {
        show.onFinish();
        if (!calm()) stopConfetti = confetti(show.medals[show.index].rows.map((r) => r.bg));
      }
    }, wait);
  },
  next() {
    if (show.index === show.medals.length - 1) return box.close();
    show.index++;
    show.phase = 'wait';
    draw();
    $('[data-step=reveal]').focus({ preventScroll: true });
  },
  share: (el) => show.shareMedal(el, show.medals[show.index]),
  summary: (el) => show.shareSummary(el),
  exit: () => box.close(),
};

box.addEventListener('click', (e) => {
  const el = e.target.closest('[data-step]');
  if (el) steps[el.dataset.step](el);
});
box.addEventListener('close', () => {
  clearTimeout(timer);
  stopConfetti();
  const { onClose } = show;
  show = null;
  onClose();
});

/* ---------- Sonido ---------- */

function drumroll(audio, seconds) {
  if (!audio) return;
  const noise = audio.createBuffer(1, audio.sampleRate * 0.05, audio.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  for (let t = 0; t < seconds - 0.1; t += 0.055) {
    const hit = audio.createBufferSource();
    const gain = audio.createGain();
    hit.buffer = noise;
    gain.gain.value = 0.06 + 0.22 * (t / seconds);
    hit.connect(gain).connect(audio.destination);
    hit.start(audio.currentTime + t);
  }
}

function fanfare(audio, final) {
  if (!audio) return;
  const notes = final ? [523, 523, 523, 659, 784, 1047] : [523, 659, 784];
  notes.forEach((hz, i) => {
    const at = audio.currentTime + i * 0.13;
    const length = i === notes.length - 1 ? 0.9 : 0.16;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.3, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + length);
  });
}

/* ---------- Confeti ---------- */

function confetti(teamColors) {
  const el = document.createElement('canvas');
  el.className = 'confetti';
  box.append(el);
  const c = el.getContext('2d');
  const fit = () => { el.width = innerWidth; el.height = innerHeight; };
  fit();
  addEventListener('resize', fit);
  const palette = [...teamColors, '#ffd97a', '#ffffff'];
  const bits = Array.from({ length: 160 }, (_, i) => ({
    x: Math.random(), y: -Math.random() * 1.1, size: 6 + Math.random() * 8, speed: 0.16 + Math.random() * 0.2,
    sway: Math.random() * 6, spin: 2 + Math.random() * 5, color: palette[i % palette.length],
  }));
  const from = performance.now();
  let frame;
  const tick = (time) => {
    const t = (time - from) / 1000;
    c.clearRect(0, 0, el.width, el.height);
    for (const b of bits) {
      const y = b.y + t * b.speed;
      if (y < -0.05 || y > 1.05) continue;
      c.save();
      c.translate((b.x + Math.sin(t + b.sway) * 0.03) * el.width, y * el.height);
      c.rotate(t * b.spin);
      c.fillStyle = b.color;
      c.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
      c.restore();
    }
    if (t < 14) frame = requestAnimationFrame(tick); else stop();
  };
  const stop = () => { cancelAnimationFrame(frame); removeEventListener('resize', fit); el.remove(); };
  frame = requestAnimationFrame(tick);
  return stop;
}
