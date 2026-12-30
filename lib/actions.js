import { randomUUID } from 'node:crypto';
import { MATCH_OPTIONS, PLAYERS, plan, record, schedule, timeLeft } from '../public/logic.js';

export class ActionError extends Error {}
const check = (ok, message) => { if (!ok) throw new ActionError(message); };

export function initialState() {
  return {
    config: { totalMinutes: 120, matchMinutes: 10, extra: false },
    teams: ['#d62839', '#1d5fd1', '#f4b400', '#20242b'].map((color, i) => ({
      name: `Equipo ${i + 1}`, color, players: Array(PLAYERS).fill(''),
    })),
    matches: {},
    timer: null,
  };
}

const clean = (value, max) => {
  check(typeof value === 'string', 'Texto inválido.');
  return value.trim().replace(/\s+/g, ' ').slice(0, max);
};

const handlers = {
  setConfig(s, { totalMinutes, matchMinutes, extra }) {
    check(Number.isInteger(totalMinutes) && totalMinutes > 0 && totalMinutes <= 1440, 'La duración del torneo debe ser de hasta 24 horas.');
    check(MATCH_OPTIONS.includes(matchMinutes), 'Elegí 5, 10 o 15 minutos por partido.');
    const config = { totalMinutes, matchMinutes, extra: extra === true };
    const { count } = plan(config);
    check(count > 0, 'En ese tiempo no entra una rueda completa de 6 partidos.');
    const used = Object.entries(s.matches).filter(([, m]) => m.done || m.goals.length).map(([id]) => Number(id));
    if (s.timer) used.push(s.timer.match);
    check(used.every((id) => id < count), `Ya hay datos cargados hasta el partido ${Math.max(...used) + 1}, y con esa duración solo entran ${count}.`);
    s.config = config;
  },

  setTeam(s, { team, name, color, players }) {
    check(Number.isInteger(team) && s.teams[team], 'Ese equipo no existe.');
    check(typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color), 'Color inválido.');
    check(Array.isArray(players) && players.length === PLAYERS, `Cada equipo tiene ${PLAYERS} jugadores.`);
    s.teams[team] = {
      name: clean(name, 24) || `Equipo ${team + 1}`,
      color,
      players: players.map((p) => clean(p, 30)),
    };
  },

  // El id lo pone el celular: si reintenta por mala señal, el gol no se carga dos veces.
  addGoal(s, { match, team, player, id = randomUUID() }) {
    const m = findMatch(s, match);
    check(m.teams.includes(team), 'Ese equipo no juega este partido.');
    check(Number.isInteger(player) && player >= 0 && player < PLAYERS, 'Elegí qué jugador hizo el gol.');
    check(typeof id === 'string' && /^[0-9a-f-]{32,36}$/.test(id), 'Gol inválido.');
    const rec = edit(s, match);
    if (rec.goals.some((g) => g.id === id)) return;
    check(rec.goals.length < 99, 'Demasiados goles para un partido.');
    rec.goals.push({ id, team, player });
  },

  removeGoal(s, { match, goal }) {
    findMatch(s, match);
    const rec = edit(s, match);
    rec.goals = rec.goals.filter((g) => g.id !== goal);
  },

  finish(s, { match }) {
    findMatch(s, match);
    edit(s, match).done = true;
    if (s.timer?.match === match) s.timer = null;
  },

  reopen(s, { match }) {
    findMatch(s, match);
    edit(s, match).done = false;
  },

  timerStart(s, { match }, now) {
    findMatch(s, match);
    check(!record(s, match).done, 'Ese partido ya terminó.');
    if (s.timer && s.timer.match !== match) {
      check(false, `Primero finalizá o reiniciá el partido ${s.timer.match + 1}.`);
    }
    if (!s.timer) {
      s.timer = { match, remainingMs: s.config.matchMinutes * 60_000, startedAt: now };
    } else if (s.timer.startedAt === null) {
      s.timer.startedAt = now;
    }
  },

  timerPause(s, _, now) {
    if (!s.timer || s.timer.startedAt === null) return;
    s.timer = { ...s.timer, remainingMs: timeLeft(s.timer, now), startedAt: null };
  },

  timerReset(s) { s.timer = null; },

  resetResults(s) { s.matches = {}; s.timer = null; },
};

function findMatch(s, id) {
  const match = Number.isInteger(id) ? schedule(s.config)[id] : undefined;
  check(match, 'Ese partido no existe.');
  return match;
}
const edit = (s, id) => (s.matches[id] ??= { goals: [], done: false });

// Devuelve un estado nuevo; el original no se toca.
export function apply(state, action, now = Date.now()) {
  check(action && typeof action === 'object' && Object.hasOwn(handlers, action.type), 'Acción desconocida.');
  const next = structuredClone(state);
  handlers[action.type](next, action, now);
  return next;
}
