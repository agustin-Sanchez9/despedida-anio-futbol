// Reglas del torneo. Lo usan tanto el servidor como el navegador.

// Dos ruedas de 6 partidos; en cada rueda todos juegan contra todos.
export const SEQUENCE = [
  [1, 2], [3, 4], [1, 3], [2, 4], [1, 4], [2, 3],
  [2, 4], [1, 3], [1, 2], [3, 4], [1, 4], [2, 3],
];
export const ROUND = 6;
export const MATCH_OPTIONS = [5, 10, 15];
export const PLAYERS = 7;

export function plan({ totalMinutes, matchMinutes, extra }) {
  const fits = Math.floor(totalMinutes / matchMinutes);
  const full = Math.floor(fits / ROUND) * ROUND;
  const count = extra ? fits : full;
  return { fits, full, count, rounds: full / ROUND, leftover: totalMinutes - count * matchMinutes };
}

// Partidos con índices de equipo de 0 a 3.
export function schedule(config) {
  return Array.from({ length: plan(config).count }, (_, i) => {
    const [a, b] = SEQUENCE[i % SEQUENCE.length];
    return { id: i, round: Math.floor(i / ROUND) + 1, teams: [a - 1, b - 1] };
  });
}

export const record = (state, id) => state.matches[id] ?? { goals: [], done: false };

export function score(state, match) {
  const { goals } = record(state, match.id);
  return match.teams.map((t) => goals.filter((g) => g.team === t).length);
}

function tally(state, matches, ids) {
  const rows = new Map(ids.map((team) => [team, { team, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, dg: 0, pts: 0 }]));
  for (const m of matches) {
    if (!m.teams.every((t) => rows.has(t))) continue;
    const s = score(state, m);
    m.teams.forEach((t, i) => {
      const r = rows.get(t);
      const own = s[i];
      const other = s[1 - i];
      r.pj++;
      r.gf += own;
      r.gc += other;
      r.dg = r.gf - r.gc;
      if (own > other) { r.g++; r.pts += 3; }
      else if (own === other) { r.e++; r.pts++; }
      else r.p++;
    });
  }
  return rows;
}

// Puntos, diferencia de gol, goles a favor y resultado entre los empatados.
export function standings(state) {
  const played = schedule(state.config).filter((m) => record(state, m.id).done);
  const rows = [...tally(state, played, [0, 1, 2, 3]).values()];
  const same = (a, b) => a.pts === b.pts && a.dg === b.dg && a.gf === b.gf;
  for (const r of rows) {
    const tied = rows.filter((o) => same(o, r)).map((o) => o.team);
    const h = tally(state, played, tied).get(r.team);
    r.h2h = [h.pts, h.dg];
  }
  const cmp = (a, b) => b.pts - a.pts || b.dg - a.dg || b.gf - a.gf || b.h2h[0] - a.h2h[0] || b.h2h[1] - a.h2h[1];
  rows.sort((a, b) => cmp(a, b) || a.team - b.team);
  rows.forEach((r, i) => { r.pos = i && cmp(rows[i - 1], r) === 0 ? rows[i - 1].pos : i + 1; });
  return rows;
}

export function scorers(state) {
  const count = new Map();
  for (const m of schedule(state.config)) {
    for (const g of record(state, m.id).goals) {
      if (typeof g.player !== 'number') continue;
      const key = `${g.team}-${g.player}`;
      const row = count.get(key) ?? { team: g.team, player: g.player, goals: 0 };
      row.goals++;
      count.set(key, row);
    }
  }
  return [...count.values()].sort((a, b) => b.goals - a.goals || a.team - b.team || a.player - b.player);
}

export function timeLeft(timer, now) {
  return Math.max(0, timer.startedAt === null ? timer.remainingMs : timer.remainingMs - (now - timer.startedAt));
}

export const playerName = (state, team, player) =>
  state.teams[team].players[player] || `Jugador ${player + 1}`;

// Los de mayor valor (puede haber empate). Sin valores positivos no hay nadie.
function leaders(items, value) {
  const max = Math.max(0, ...items.map(value));
  return { value: max, items: max ? items.filter((x) => value(x) === max) : [] };
}

// Goleador: todos los goles cargados. El resto: solo partidos finalizados.
export function stats(state) {
  const all = schedule(state.config);
  const played = all.filter((m) => record(state, m.id).done).map((m) => ({ ...m, score: score(state, m) }));
  const table = standings(state);
  // Acá gana el menor y el 0 vale, pero solo entre los que ya jugaron.
  const active = table.filter((r) => r.pj > 0);
  const fewest = active.length ? Math.min(...active.map((r) => r.gc)) : 0;

  const pairs = [];
  for (let a = 0; a < 4; a++) {
    for (let b = a + 1; b < 4; b++) {
      const rows = tally(state, played, [a, b]);
      const [x, y] = [rows.get(a), rows.get(b)].sort((p, q) => q.g - p.g);
      pairs.push({ team: x.team, rival: y.team, wins: x.g, losses: y.g, draws: x.e, diff: x.g - y.g });
    }
  }

  // Campeón y último se definen recién cuando se jugó todo.
  const over = all.length > 0 && played.length === all.length;
  const bottom = table.at(-1);

  return {
    played: played.length,
    total: all.length,
    champion: leaders(over ? table.filter((r) => r.pos === 1) : [], (r) => r.pts),
    scorer: leaders(scorers(state), (r) => r.goals),
    mostFor: leaders(table, (r) => r.gf),
    mostAgainst: leaders(table, (r) => r.gc),
    leastAgainst: { value: fewest, items: active.filter((r) => r.gc === fewest) },
    // Si los cuatro empatan en todo, no hay último.
    last: { value: bottom.pts, items: over && bottom.pos > 1 ? table.filter((r) => r.pos === bottom.pos) : [] },
    draws: leaders(table, (r) => r.e),
    rivalry: leaders(pairs, (p) => p.diff),
    mostGoals: leaders(played, (m) => m.score[0] + m.score[1]),
    biggestWin: leaders(played, (m) => Math.abs(m.score[0] - m.score[1])),
  };
}
