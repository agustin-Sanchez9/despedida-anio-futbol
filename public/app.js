import {
  MATCH_OPTIONS, plan, playerName, record, schedule, score, scorers, standings, stats, timeLeft,
} from './logic.js';

const $ = (sel, root = document) => root.querySelector(sel);
const main = $('#main');
const dialog = $('#dialog');
const toastEl = $('#toast');

// localStorage puede fallar en modo privado.
const saved = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* sin guardar */ } },
};

let state = null;
let offset = 0; // diferencia entre el reloj del servidor y el de este celular
let token = saved.get('token');
let tab = ['tabla', 'partidos', 'goles', 'equipos', 'estadisticas'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'tabla';
let sound = saved.get('sound') === null ? null : saved.get('sound') === '1';
let openMatch = null; // partido abierto en la ventana
let dialogHtml = '';

const now = () => Date.now() + offset;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const soundOn = () => sound ?? Boolean(token); // por defecto solo suena en modo editor

// Texto claro u oscuro según el color del equipo.
function onColor(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? '#15211a' : '#ffffff';
}
const colors = (t) => `style="--c:${state.teams[t].color};--on:${onColor(state.teams[t].color)}"`;
const dot = (t) => `<i class="dot" ${colors(t)}></i>`;
const teamName = (t) => esc(state.teams[t].name);

/* ---------- Comunicación ---------- */

function receive({ state: next, now: serverNow }) {
  state = next;
  offset = serverNow - Date.now();
  render();
}

async function post(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  }).catch(() => { throw new Error('No hay conexión. Probá de nuevo.'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && url === '/api/action') setToken(null);
    throw new Error(data.error ?? 'Algo falló. Probá de nuevo.');
  }
  return data;
}

let busy = false; // evita que un doble toque cargue dos goles
async function act(action) {
  if (busy) return false;
  busy = true;
  try {
    receive(await post('/api/action', action));
    return true;
  } catch (err) {
    toast(err.message);
    return false;
  } finally {
    busy = false;
  }
}

function connect() {
  const events = new EventSource('/api/events');
  events.onmessage = (e) => { $('#offline').hidden = true; receive(JSON.parse(e.data)); };
  events.onerror = () => {
    $('#offline').hidden = false;
    if (events.readyState === EventSource.CLOSED) setTimeout(connect, 3000);
  };
}

async function refresh() {
  try {
    const res = await fetch('/api/state');
    if (res.ok) receive(await res.json());
  } catch { /* EventSource ya avisa que no hay conexión */ }
}
// Respaldo por si se corta el canal; también evita que Render duerma la app mientras alguien la mira.
setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); keepAwake(); } });

function setToken(value) {
  token = value;
  saved.set('token', value);
  if (!value) dialog.close();
  render();
}

let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  // Dentro de la ventana abierta, para que no quede tapado por ella.
  (dialog.open ? dialog : document.body).append(toastEl);
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 4500);
}

/* ---------- Pantallas ---------- */

function currentMatch() {
  const all = schedule(state.config);
  return state.timer ? all[state.timer.match] : all.find((m) => !record(state, m.id).done);
}

const clockText = (ms) => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const currentLeft = () => (state.timer ? timeLeft(state.timer, now()) : state.config.matchMinutes * 60_000);

function board() {
  const m = currentMatch();
  if (!m) {
    const top = standings(state).filter((r) => r.pos === 1);
    return `<section class="board"><div class="board-top">Torneo terminado</div>
      <div class="sides" style="grid-template-columns:1fr">${top.map((r) => `<div class="side" ${colors(r.team)}><b>${teamName(r.team)}</b>${top.length > 1 ? 'Empate en el primer puesto' : '¡Campeón!'}</div>`).join('')}</div></section>`;
  }
  const s = score(state, m);
  const { timer } = state;
  const running = timer && timer.startedAt !== null;
  const up = timer && currentLeft() === 0;
  const status = !timer ? 'Próximo partido' : up ? 'Tiempo cumplido' : running ? 'En juego' : 'En pausa';
  return `<section class="board" aria-label="Partido actual">
    <div class="board-top"><span>${status} · Partido ${m.id + 1}</span>
      <button class="sound" type="button" data-do="sound" aria-pressed="${soundOn()}">${soundOn() ? 'Alarma: sí' : 'Alarma: no'}</button></div>
    <div class="sides">${m.teams.map((t, i) => `<div class="side" ${colors(t)}><b>${teamName(t)}</b><output>${s[i]}</output>
      ${token ? `<button class="goal" type="button" data-do="goal" data-match="${m.id}" data-team="${t}" aria-label="Gol de ${teamName(t)}">+ Gol</button>` : ''}</div>`).join('')}</div>
    <div class="clock${up ? ' up' : ''}" id="clock">${up ? '¡Tiempo!' : clockText(currentLeft())}</div>
    ${token ? `<div class="controls">
      ${up ? '' : running ? '<button class="btn" type="button" data-do="pause">Pausar</button>'
        : `<button class="btn main" type="button" data-do="start" data-match="${m.id}">${timer ? 'Seguir' : 'Iniciar'}</button>`}
      ${timer ? '<button class="btn" type="button" data-do="reset-clock">Reiniciar reloj</button>' : ''}
      <button class="btn${up ? ' main' : ''}" type="button" data-do="finish" data-match="${m.id}">Finalizar partido</button></div>` : ''}
  </section>`;
}

function tablaView() {
  const rows = standings(state).map((r) => `<tr><td class="pos">${r.pos}</td><td class="team">${dot(r.team)}${teamName(r.team)}</td>
    <td>${r.pj}</td><td>${r.g}</td><td>${r.e}</td><td>${r.p}</td><td>${r.gf}</td><td>${r.gc}</td><td>${r.dg > 0 ? '+' : ''}${r.dg}</td><td class="pts">${r.pts}</td></tr>`);
  const heads = [['PJ', 'Partidos jugados'], ['G', 'Ganados'], ['E', 'Empatados'], ['P', 'Perdidos'], ['GF', 'Goles a favor'], ['GC', 'Goles en contra'], ['DG', 'Diferencia de gol'], ['Pts', 'Puntos']];
  return `${board()}<section><h2>Posiciones</h2><div class="table"><table>
    <thead><tr><th><span aria-label="Posición">#</span></th><th class="team">Equipo</th>${heads.map(([a, b]) => `<th><abbr title="${b}" style="text-decoration:none">${a}</abbr></th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>
    <p class="note" style="margin-top:8px">Los puntos se suman al finalizar cada partido. Desempate: diferencia de gol, goles a favor y resultado entre ellos.</p></section>`;
}

function planText(config) {
  const p = plan(config);
  const extra = p.count - p.full;
  const parts = [plural(p.count, 'partido', 'partidos')];
  if (p.rounds) parts.push(plural(p.rounds, 'rueda', 'ruedas') + (extra ? ` y ${extra} extra` : ''));
  if (p.leftover) parts.push(`sobran ${p.leftover} min`);
  return parts.join(' · ');
}
const durationText = (min) => [Math.floor(min / 60) && `${Math.floor(min / 60)} h`, min % 60 && `${min % 60} min`].filter(Boolean).join(' ');

function partidosView() {
  const all = schedule(state.config);
  const current = currentMatch();
  const rounds = Map.groupBy ? Map.groupBy(all, (m) => m.round) : all.reduce((map, m) => map.set(m.round, [...(map.get(m.round) ?? []), m]), new Map());
  const { config } = state;
  return `${board()}<section class="bar"><div><strong>${durationText(config.totalMinutes)}, partidos de ${config.matchMinutes} min</strong><p class="note">${planText(config)}</p></div>
    ${token ? '<button class="btn" type="button" data-do="config">Cambiar</button>' : ''}</section>
    ${[...rounds].map(([n, list]) => `<section><h2>Rueda ${n}</h2><div class="round">${list.map((m) => {
      const { done, goals } = record(state, m.id);
      const s = score(state, m);
      const live = state.timer?.match === m.id;
      const label = live ? 'en juego' : done ? 'final' : goals.length ? 'sin finalizar' : '';
      return `<button type="button" class="match${m === current ? ' now' : ''}" data-do="match" data-match="${m.id}">
        <span class="n">${m.id + 1}</span><span class="t">${dot(m.teams[0])}<span>${teamName(m.teams[0])}</span></span>
        <span class="r">${label ? `${s[0]} - ${s[1]}<small>${label}</small>` : 'vs'}</span>
        <span class="t">${dot(m.teams[1])}<span>${teamName(m.teams[1])}</span></span></button>`;
    }).join('')}</div></section>`).join('')}`;
}

function golesView() {
  const rows = scorers(state);
  return `<section><h2>Goleadores</h2>${rows.length ? `<ol class="list">${rows.map((r) => `<li>${dot(r.team)}<span class="grow">${esc(playerName(state, r.team, r.player))}<small>${teamName(r.team)}</small></span><strong>${r.goals}</strong></li>`).join('')}</ol>`
    : '<p class="empty">Todavía no hay goles. Acá va a aparecer quién hizo cada uno.</p>'}</section>`;
}

function equiposView() {
  return `<div class="teams">${state.teams.map((team, t) => `<section class="squad"><h2 ${colors(t)}>${esc(team.name)}</h2>
    <ol>${team.players.map((p) => (p ? `<li>${esc(p)}</li>` : '<li class="blank">Sin nombre</li>')).join('')}</ol>
    ${token ? `<button class="btn" type="button" data-do="team" data-team="${t}">Editar equipo</button>` : ''}</section>`).join('')}</div>`;
}

const winner = (t, name, extra = '') => `<div>${dot(t)}${name}${extra && `<small>${extra}</small>`}</div>`;
const teamWinner = (r) => winner(r.team, teamName(r.team));

// Resultado en grande y, debajo, los equipos en el mismo orden.
function matchResult(m, flip = false) {
  const [a, b] = flip ? [1, 0] : [0, 1];
  return `<div>${m.score[a]}-${m.score[b]}<small>${teamName(m.teams[a])} vs ${teamName(m.teams[b])}<br>Partido ${m.id + 1}</small></div>`;
}

// Tarjetas de logros. `icon` es el nombre del logo en public/logros (ver scripts/logos.js).
// En `joke`, n es el valor y tie indica que hay más de uno en la punta.
const STATS = [
  { key: 'champion', icon: 'campeon', title: 'Campeón', who: teamWinner, unit: ['punto', 'puntos'],
    joke: (n, tie) => (tie ? 'Comparten la copa. Y la discusión, hasta el año que viene.' : 'Van a hablar de esto hasta la próxima despedida.') },
  { key: 'scorer', icon: 'bota-oro', title: 'Bota de oro', unit: ['gol', 'goles'],
    who: (r) => winner(r.team, esc(playerName(state, r.team, r.player)), teamName(r.team)),
    joke: (n, tie) => (tie ? 'Comparten el premio. La humildad no la puso ninguno.' : n === 1 ? 'Con un gol le alcanza. Así viene el nivel.' : 'Desde hoy no baja a defender nunca más. Antes tampoco bajaba.') },
  { key: 'mostFor', icon: 'mas-goles', title: 'Más goles a favor', who: teamWinner, unit: ['gol', 'goles'],
    joke: (n, tie) => (tie ? 'Mucho ataque por todos lados. De marcar, ni hablemos.' : 'Atacan como si se enfriara el asado.') },
  { key: 'mostAgainst', icon: 'colador', title: 'Colador', who: teamWinner, unit: ['gol recibido', 'goles recibidos'],
    joke: (n, tie) => (tie ? 'Entre todos no arman una defensa.' : 'La defensa mandó un audio: está llegando.') },
  { key: 'leastAgainst', icon: 'guante-oro', title: 'Guante de oro', who: teamWinner, unit: ['gol recibido', 'goles recibidos'],
    joke: (n, tie) => (tie ? 'Empate técnico entre los que se cuelgan del travesaño.' : n === 0 ? 'Cero goles. O son un muro o nadie les pateó al arco.' : 'Estacionaron el micro en el área y se llevaron la llave.') },
  { key: 'rivalry', icon: 'paternidad', title: 'Mayor paternidad', unit: ['partido de ventaja', 'partidos de ventaja'],
    who: (p) => winner(p.team, teamName(p.team), `contra ${teamName(p.rival)}<br>${p.wins} G, ${p.draws} E, ${p.losses} P`),
    joke: (n, tie) => (tie ? 'Hay más de un hijo reconocido en este torneo.' : n === 1 ? 'Por ahora es apenas un tío que da consejos.' : 'Esto ya no es un clásico, es cuota alimentaria.') },
  { key: 'draws', icon: 'rey-empate', title: 'Rey del empate', who: teamWinner, unit: ['empate', 'empates'],
    joke: (n, tie) => (tie ? 'Empataron hasta en esto. No podía ser de otra manera.' : n === 1 ? 'Con un solo empate ya es rey. Monarquía barata.' : 'Ni frío ni calor. Cero grados.') },
  { key: 'mostGoals', icon: 'espectaculo', title: 'Espectáculo', unit: ['gol en un partido', 'goles en un partido'],
    who: (m) => matchResult(m),
    joke: (n) => (n <= 2 ? 'Y este fue el más entretenido. Imaginate los otros.' : 'Los arqueros estuvieron presentes, según la planilla.') },
  { key: 'biggestWin', icon: 'goleada', title: 'Mayor goleada', unit: ['gol de diferencia', 'goles de diferencia'],
    who: (m) => matchResult(m, m.score[1] > m.score[0]), // el ganador primero
    joke: (n) => (n === 1 ? 'Por un gol. Paliza, lo que se dice paliza, no fue.' : n === 2 ? 'Por dos. Todavía se pueden saludar.' : 'En algún momento había que parar el partido y pedir perdón.') },
  { key: 'last', icon: 'ultimo', title: 'Q.E.P.D.', unit: ['punto', 'puntos'],
    who: (r) => winner(r.team, teamName(r.team), 'Último puesto'),
    joke: (n, tie) => (tie ? 'Ni para salir últimos se pusieron de acuerdo.' : n === 0 ? 'Cero puntos. Hay que esforzarse para lograr algo así.' : 'Vinieron por el asado. El fútbol era una excusa.') },
];

function statCard({ key, icon, title, who, unit, joke }, { value, items }, over) {
  const rest = items.length - 4;
  const names = items.length
    ? items.slice(0, 4).map(who).join('') + (rest > 0 ? `<small>y ${rest} más</small>` : '')
    : `<div class="nobody">${over ? 'Nadie' : 'Por definirse'}</div>`;
  return `<article class="card${key === 'champion' ? ' wide' : ''}"><h3>${title}</h3><img src="logros/web/${icon}.webp" alt="" width="72" height="72">
    <div class="who">${names}</div>
    ${items.length ? `<p class="num">${value} ${unit[value === 1 ? 0 : 1]}</p><p class="joke">${joke(value, items.length > 1)}</p>` : ''}</article>`;
}

function estadisticasView() {
  const all = stats(state);
  const over = all.total > 0 && all.played === all.total;
  return `<section><h2>Estadísticas</h2>
    <p class="note" style="margin-bottom:12px">${over ? 'Torneo terminado. Estos números ya no se discuten.' : `Van ${all.played} de ${all.total} partidos. Todavía hay tiempo de pasar vergüenza.`}</p>
    <div class="cards">${STATS.map((s) => statCard(s, all[s.key], over)).join('')}</div></section>`;
}

const views = { tabla: tablaView, partidos: partidosView, goles: golesView, equipos: equiposView, estadisticas: estadisticasView };
let lastHtml = '';
let wasRunning = false;

function render() {
  if (!state) return;
  // Estadísticas solo se ve en modo editor.
  $('[data-tab=estadisticas]').hidden = !token;
  if (tab === 'estadisticas' && !token) {
    tab = 'tabla';
    history.replaceState(null, '', '#tabla');
  }
  const html = views[tab]();
  if (html !== lastHtml) {
    const f = document.activeElement?.closest?.('main [data-do]');
    const same = f && `[data-do="${f.dataset.do}"]${['match', 'team'].map((k) => (f.dataset[k] ? `[data-${k}="${f.dataset[k]}"]` : '')).join('')}`;
    main.innerHTML = lastHtml = html;
    if (same) $(same, main)?.focus({ preventScroll: true });
  }
  document.querySelectorAll('nav button').forEach((b) => {
    b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  });
  $('#editor').textContent = token ? 'Salir' : 'Editar';
  $('#editor').setAttribute('aria-label', token ? 'Salir del modo editor' : 'Entrar al modo editor');
  $('#editor').classList.toggle('on', Boolean(token));
  if (openMatch !== null && dialog.open) matchDialog(openMatch);
  keepAwake();
}

/* ---------- Cronómetro ---------- */

let audio;
document.addEventListener('pointerdown', () => {
  // Los navegadores solo permiten sonido después de un toque.
  audio ??= new (window.AudioContext ?? window.webkitAudioContext)();
  if (audio.state !== 'running') audio.resume();
});

function alarm() {
  if (!soundOn()) return;
  navigator.vibrate?.([500, 200, 500, 200, 900]);
  if (audio?.state !== 'running') return;
  for (let i = 0; i < 6; i++) {
    const at = audio.currentTime + i * 0.45;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'square';
    osc.frequency.value = i % 2 ? 700 : 940;
    gain.gain.setValueAtTime(0.35, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.4);
  }
}

setInterval(() => {
  if (!state) return;
  const running = Boolean(state.timer && state.timer.startedAt !== null);
  const left = currentLeft();
  if (running && left > 0) {
    const el = $('#clock');
    const text = clockText(left);
    if (el && el.textContent !== text) el.textContent = text;
  }
  if (wasRunning && running && left === 0) { alarm(); render(); }
  wasRunning = running && left > 0;
}, 200);

let lock = null;
async function keepAwake() {
  const want = Boolean(state?.timer && state.timer.startedAt !== null && timeLeft(state.timer, now()) > 0);
  if (!want) { lock?.release(); lock = null; return; }
  if (!navigator.wakeLock || document.hidden || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); } catch { /* batería baja o no permitido */ }
}

/* ---------- Ventanas ---------- */

function show(html) {
  dialog.innerHTML = dialogHtml = html;
  if (!dialog.open) dialog.showModal();
}
dialog.addEventListener('close', () => {
  openMatch = null;
  document.body.append(toastEl);
});
dialog.addEventListener('click', (e) => { if (e.target === dialog && !$('form', dialog)) dialog.close(); });

const closeActions = (label) => `<div class="actions"><button class="btn" type="button" data-do="close">Cancelar</button><button class="btn main">${label}</button></div>`;

function pinDialog() {
  show(`<form data-form="pin"><h2>Modo editor</h2>
    <label>PIN<input name="pin" type="password" inputmode="numeric" autocomplete="off" required autofocus></label>${closeActions('Entrar')}</form>`);
}

function teamDialog(t) {
  const team = state.teams[t];
  show(`<form data-form="team" data-team="${t}"><h2>Editar equipo</h2>
    <label>Nombre del equipo<input name="name" maxlength="24" value="${esc(team.name)}" autocomplete="off"></label>
    <label>Color<input name="color" type="color" value="${team.color}"></label>
    ${team.players.map((p, i) => `<label>Jugador ${i + 1}<input name="player" maxlength="30" value="${esc(p)}" autocomplete="off" autocapitalize="words"></label>`).join('')}
    ${closeActions('Guardar')}</form>`);
}

function configDialog() {
  const { totalMinutes, matchMinutes, extra } = state.config;
  show(`<form data-form="config"><h2>Duración</h2>
    <fieldset><legend>Duración del torneo</legend><div class="pair">
      <label>Horas<input name="hours" type="number" inputmode="numeric" min="0" max="24" value="${Math.floor(totalMinutes / 60)}"></label>
      <label>Minutos<input name="minutes" type="number" inputmode="numeric" min="0" max="59" value="${totalMinutes % 60}"></label></div></fieldset>
    <fieldset><legend>Duración de cada partido</legend><div class="options">${MATCH_OPTIONS.map((m) => `<label><input type="radio" name="match" value="${m}"${m === matchMinutes ? ' checked' : ''}><span>${m} min</span></label>`).join('')}</div></fieldset>
    <label class="check" id="extra"><input type="checkbox" name="extra"${extra ? ' checked' : ''}><span></span></label>
    <p class="preview" role="status"></p>${closeActions('Guardar')}
    <button class="btn danger" type="button" data-do="wipe">Borrar todos los resultados</button></form>`);
  previewConfig();
}

const readConfig = (form) => ({
  totalMinutes: (Number(form.hours.value) || 0) * 60 + (Number(form.minutes.value) || 0),
  matchMinutes: Number(form.match.value),
  extra: form.extra.checked,
});

function previewConfig() {
  const form = $('form[data-form=config]', dialog);
  if (!form) return;
  const config = readConfig(form);
  const p = plan(config);
  const spare = p.fits - p.full;
  $('#extra', form).hidden = !spare;
  $('#extra span', form).textContent = `Sumar ${spare === 1 ? 'el partido que entra' : `los ${spare} partidos que entran`} en el tiempo que sobra. ${spare % 2 ? 'Dos equipos van a jugar un partido más.' : 'Todos juegan la misma cantidad, pero no todos contra todos.'}`;
  $('.preview', form).textContent = p.count ? planText(config) : 'No entra una rueda completa de 6 partidos.';
  $('.btn.main', form).disabled = !p.count;
}
dialog.addEventListener('input', previewConfig);

function goalDialog(match, team) {
  openMatch = null;
  const option = (player, label) => `<button class="btn" type="button" data-do="score" data-match="${match}" data-team="${team}" data-player="${player}">${label}</button>`;
  show(`<div class="stack"><h2>${dot(team)}Gol de ${teamName(team)}</h2>
    <div class="pick">${state.teams[team].players.map((_, i) => option(i, esc(playerName(state, team, i)))).join('')}
    ${option('own', 'Gol en contra del rival')}${option('none', 'No sé quién lo hizo')}</div>
    <button class="btn" type="button" data-do="close">Cancelar</button></div>`);
}

function matchDialog(id) {
  const m = schedule(state.config)[id];
  if (!m) return dialog.close();
  openMatch = id;
  const { goals, done } = record(state, id);
  const s = score(state, m);
  const who = (g) => (g.player === 'own' ? 'En contra' : g.player === 'none' ? 'Sin identificar' : esc(playerName(state, g.team, g.player)));
  const html = `<div class="stack"><h2>Partido ${id + 1}</h2>
    <div class="board"><div class="sides">${m.teams.map((t, i) => `<div class="side" ${colors(t)}><b>${teamName(t)}</b><output>${s[i]}</output>
      ${token ? `<button class="goal" type="button" data-do="goal" data-match="${id}" data-team="${t}">+ Gol</button>` : ''}</div>`).join('')}</div></div>
    ${goals.length ? `<ul class="list">${goals.map((g) => `<li>${dot(g.team)}<span class="grow">${who(g)}</span>
      ${token ? `<button class="btn danger" type="button" data-do="undo" data-match="${id}" data-goal="${g.id}" aria-label="Quitar gol: ${who(g)}">Quitar</button>` : ''}</li>`).join('')}</ul>` : '<p class="empty">Sin goles.</p>'}
    ${token ? (done ? `<button class="btn" type="button" data-do="reopen" data-match="${id}">Volver a abrir el partido</button>`
      : `<button class="btn main" type="button" data-do="finish" data-match="${id}">Finalizar partido</button>`) : ''}
    <button class="btn" type="button" data-do="close">Cerrar</button></div>`;
  if (dialogHtml !== html || !dialog.open) show(html);
}

/* ---------- Acciones ---------- */

const clicks = {
  close: () => dialog.close(),
  sound() { sound = !soundOn(); saved.set('sound', sound ? '1' : '0'); render(); if (sound) navigator.vibrate?.(80); },
  goal: (d) => goalDialog(Number(d.match), Number(d.team)),
  async score(d) {
    const player = /^\d$/.test(d.player) ? Number(d.player) : d.player;
    if (await act({ type: 'addGoal', match: Number(d.match), team: Number(d.team), player })) dialog.close();
  },
  undo: (d) => act({ type: 'removeGoal', match: Number(d.match), goal: d.goal }),
  match: (d) => matchDialog(Number(d.match)),
  start: (d) => act({ type: 'timerStart', match: Number(d.match) }),
  pause: () => act({ type: 'timerPause' }),
  'reset-clock': () => confirm('¿Reiniciar el reloj de este partido? Los goles no se borran.') && act({ type: 'timerReset' }),
  async finish(d) {
    const id = Number(d.match);
    const m = schedule(state.config)[id];
    const s = score(state, m);
    const [a, b] = m.teams.map((t) => state.teams[t].name);
    if (confirm(`¿Finalizar el partido ${id + 1}?\n${a} ${s[0]} - ${s[1]} ${b}`) && await act({ type: 'finish', match: id })) dialog.close();
  },
  reopen: (d) => act({ type: 'reopen', match: Number(d.match) }),
  team: (d) => teamDialog(Number(d.team)),
  config: configDialog,
  async wipe() {
    if (confirm('¿Borrar todos los goles y resultados? No se puede deshacer. Los equipos se mantienen.') && await act({ type: 'resetResults' })) dialog.close();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]');
  if (el) clicks[el.dataset.do](el.dataset);
});

$('nav').addEventListener('click', (e) => {
  const next = e.target.closest('[data-tab]')?.dataset.tab;
  if (!next) return;
  tab = next;
  history.replaceState(null, '', `#${tab}`);
  render();
  scrollTo(0, 0);
});

const root = document.documentElement;
function setTheme(theme) {
  root.dataset.theme = theme;
  $('#theme').setAttribute('aria-pressed', theme === 'dark');
}
setTheme(root.dataset.theme);
$('#theme').addEventListener('click', () => {
  setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
  saved.set('theme', root.dataset.theme);
});
// Mientras no se elija a mano, acompaña al celular.
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  if (!saved.get('theme')) setTheme(e.matches ? 'dark' : 'light');
});

$('#editor').addEventListener('click', () => (token ? setToken(null) : pinDialog()));

const forms = {
  async pin(form) {
    try {
      setToken((await post('/api/login', { pin: form.pin.value })).token);
      return true;
    } catch (err) {
      toast(err.message);
      form.pin.select();
      return false;
    }
  },
  team: (form) => act({
    type: 'setTeam', team: Number(form.dataset.team), name: form.elements.name.value, color: form.color.value,
    players: [...form.querySelectorAll('[name=player]')].map((i) => i.value),
  }),
  config: (form) => act({ type: 'setConfig', ...readConfig(form) }),
};
dialog.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await forms[e.target.dataset.form](e.target)) dialog.close();
});

// Si el PIN cambió o el servidor se reinició, la sesión guardada ya no vale.
async function start() {
  if (token) {
    const res = await fetch('/api/session', { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    if (res?.status === 401) setToken(null);
  }
  connect();
}
start();
