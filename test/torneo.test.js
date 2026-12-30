import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, initialState } from '../lib/actions.js';
import { plan, schedule, scorers, standings, stats, timeLeft } from '../public/logic.js';
import { overlay } from '../public/pendientes.js';

const run = (s, ...actions) => actions.reduce((acc, a) => apply(acc, a, a.now ?? 0), s);
const play = (s, match, ga, gb) => {
  const [a, b] = schedule(s.config)[match].teams;
  for (let i = 0; i < ga; i++) s = run(s, { type: 'addGoal', match, team: a, player: 0 });
  for (let i = 0; i < gb; i++) s = run(s, { type: 'addGoal', match, team: b, player: 1 });
  return run(s, { type: 'finish', match });
};

test('el orden de los partidos es el pedido y se repite', () => {
  const m = schedule({ totalMinutes: 180, matchMinutes: 10, extra: false });
  assert.equal(m.length, 18);
  const txt = m.map((x) => x.teams.map((t) => t + 1).join('-'));
  assert.deepEqual(txt.slice(0, 12), ['1-2', '3-4', '1-3', '2-4', '1-4', '2-3', '2-4', '1-3', '1-2', '3-4', '1-4', '2-3']);
  assert.deepEqual(txt.slice(12), txt.slice(0, 6));
});

test('redondea a ruedas completas salvo que se pidan extras', () => {
  assert.deepEqual(plan({ totalMinutes: 125, matchMinutes: 15, extra: false }), { fits: 8, full: 6, count: 6, rounds: 1, leftover: 35 });
  assert.equal(plan({ totalMinutes: 125, matchMinutes: 15, extra: true }).count, 8);
});

test('3 puntos por ganar, 1 por empatar, 0 por perder', () => {
  let s = play(initialState(), 0, 2, 1);
  s = play(s, 1, 0, 0);
  const t = standings(s);
  assert.deepEqual(t.map((r) => [r.team, r.pts]), [[0, 3], [2, 1], [3, 1], [1, 0]]);
  assert.deepEqual(t.map((r) => r.pos), [1, 2, 2, 4]);
});

test('un partido sin finalizar no suma puntos', () => {
  const s = run(initialState(), { type: 'addGoal', match: 0, team: 0, player: 3 });
  assert.ok(standings(s).every((r) => r.pts === 0));
  assert.deepEqual(scorers(s), [{ team: 0, player: 3, goals: 1 }]);
});

test('desempata por diferencia, luego goles a favor', () => {
  let s = play(initialState(), 0, 3, 0);
  s = play(s, 1, 1, 0);
  assert.deepEqual(standings(s).slice(0, 2).map((r) => r.team), [0, 2]);
  s = play(play(initialState(), 0, 1, 0), 1, 2, 1);
  assert.deepEqual(standings(s).slice(0, 2).map((r) => r.team), [2, 0]);
});

test('desempata por resultado entre ellos', () => {
  // 2 le gana 1-0 a 1; ambos terminan con 3 pts, 1-1 en goles.
  let s = play(initialState(), 0, 0, 1); // 1-2
  s = play(s, 2, 1, 0); // 1-3
  s = play(s, 3, 0, 1); // 2-4
  const t = standings(s);
  const [one, two] = [0, 1].map((x) => t.find((r) => r.team === x));
  assert.deepEqual([one.pts, one.dg, one.gf], [two.pts, two.dg, two.gf]);
  assert.ok(two.pos < one.pos);
});

test('cronómetro: inicia, pausa y sigue', () => {
  let s = run(initialState(), { type: 'timerStart', match: 0, now: 1000 }, { type: 'timerPause', now: 61_000 });
  assert.equal(timeLeft(s.timer, 999_999), 540_000);
  assert.throws(() => apply(s, { type: 'timerStart', match: 1 }), /partido 1/);
  s = run(s, { type: 'timerStart', match: 0, now: 100_000 });
  assert.equal(timeLeft(s.timer, 110_000), 530_000);
  assert.equal(run(s, { type: 'finish', match: 0 }).timer, null);
});

test('no deja achicar el torneo si se pierden resultados', () => {
  const s = play(initialState(), 11, 1, 0);
  assert.throws(() => apply(s, { type: 'setConfig', totalMinutes: 60, matchMinutes: 10 }), /partido 12/);
  assert.equal(schedule(run(s, { type: 'setConfig', totalMinutes: 60, matchMinutes: 5 }).config).length, 12);
});

test('rechaza datos inválidos', () => {
  const s = initialState();
  for (const a of [
    null, { type: 'toString' }, { type: 'finish', match: 12 },
    { type: 'addGoal', match: 0, team: 2, player: 0 },
    { type: 'addGoal', match: 0, team: 0, player: 'own' },
    { type: 'addGoal', match: 0, team: 0, player: 'none' },
    { type: 'addGoal', match: 0, team: 0, player: 7 },
    { type: 'setConfig', totalMinutes: 60, matchMinutes: 7 },
    { type: 'setConfig', totalMinutes: 20, matchMinutes: 10 },
    { type: 'setTeam', team: 0, name: 'x', color: 'red;}', players: Array(7).fill('') },
  ]) assert.throws(() => apply(s, a));
});

test('estadísticas vacías al empezar', () => {
  const s = stats(initialState());
  for (const k of ['champion', 'scorer', 'draws', 'leastAgainst', 'mostFor', 'mostAgainst', 'rivalry', 'mostGoals', 'biggestWin']) {
    assert.deepEqual(s[k], { value: 0, items: [] }, k);
  }
});

test('estadísticas con partidos jugados', () => {
  let s = play(initialState(), 0, 4, 1); // 1 le gana a 2
  s = play(s, 8, 1, 0); // 1 le gana a 2 otra vez
  s = run(s, { type: 'addGoal', match: 1, team: 2, player: 2 });
  s = play(s, 1, 2, 3); // 3-4 termina 3 a 3
  s = run(s, { type: 'addGoal', match: 2, team: 2, player: 3 }); // sin finalizar: no cuenta
  const r = stats(s);
  assert.deepEqual([r.played, r.total], [3, 12]);
  assert.deepEqual(r.scorer.items, [{ team: 0, player: 0, goals: 5 }]);
  assert.deepEqual(r.champion.items, []); // faltan partidos
  assert.deepEqual([r.mostFor.value, r.mostFor.items.map((x) => x.team)], [5, [0]]);
  assert.deepEqual([r.mostAgainst.value, r.mostAgainst.items.map((x) => x.team)], [5, [1]]);
  assert.deepEqual([r.leastAgainst.value, r.leastAgainst.items.map((x) => x.team)], [1, [0]]);
  assert.deepEqual(r.rivalry.items, [{ team: 0, rival: 1, wins: 2, losses: 0, draws: 0, diff: 2 }]);
  assert.deepEqual([r.mostGoals.value, r.mostGoals.items.map((m) => m.id)], [6, [1]]);
  assert.deepEqual([r.biggestWin.value, r.biggestWin.items.map((m) => m.id)], [3, [0]]);
});

test('en el historial, ventaja del segundo equipo y empates', () => {
  const s = play(play(initialState(), 0, 0, 1), 1, 0, 2);
  assert.deepEqual(stats(s).rivalry.items.map((p) => [p.team, p.rival]), [[1, 0], [3, 2]]);
});

test('hay campeón recién al terminar todos los partidos', () => {
  let s = run(initialState(), { type: 'setConfig', totalMinutes: 60, matchMinutes: 10 });
  const results = [[1, 0], [0, 0], [1, 0], [0, 0], [1, 0], [0, 0]]; // el equipo 1 gana los tres
  results.slice(0, 5).forEach(([a, b], i) => { s = play(s, i, a, b); });
  assert.deepEqual([stats(s).champion.items, stats(s).last.items], [[], []]);
  s = play(s, 5, 0, 0);
  assert.deepEqual([stats(s).champion.value, stats(s).champion.items.map((x) => x.team)], [9, [0]]);
});

test('si nada desempata, comparten el título', () => {
  let s = run(initialState(), { type: 'setConfig', totalMinutes: 60, matchMinutes: 10 });
  for (let i = 0; i < 6; i++) s = play(s, i, 0, 0);
  assert.equal(stats(s).champion.items.length, 4);
  assert.deepEqual(stats(s).last.items, []);
  assert.deepEqual([stats(s).draws.value, stats(s).draws.items.length], [3, 4]);
});

test('menos goles recibidos: el 0 cuenta y no entran los que no jugaron', () => {
  const s = play(initialState(), 0, 1, 0); // juegan solo 1 y 2
  const { leastAgainst } = stats(s);
  assert.deepEqual([leastAgainst.value, leastAgainst.items.map((x) => x.team)], [0, [0]]);
});

test('último puesto y rey del empate al terminar', () => {
  let s = run(initialState(), { type: 'setConfig', totalMinutes: 60, matchMinutes: 10 });
  // 1-2, 3-4, 1-3, 2-4, 1-4, 2-3: el 4 pierde todo; 1, 2 y 3 empatan entre ellos
  [[0, 0], [1, 0], [1, 1], [2, 0], [3, 0], [1, 1]].forEach(([a, b], i) => { s = play(s, i, a, b); });
  const r = stats(s);
  assert.deepEqual([r.last.value, r.last.items.map((x) => x.team)], [0, [3]]);
  assert.deepEqual([r.draws.value, r.draws.items.map((x) => x.team).sort()], [2, [0, 1, 2]]);
});

test('un gol reenviado con el mismo id no se carga dos veces', () => {
  const goal = { type: 'addGoal', match: 0, team: 0, player: 2, id: 'a'.repeat(32) };
  assert.equal(run(initialState(), goal, goal).matches[0].goals.length, 1);
  assert.throws(() => run(initialState(), { ...goal, id: '"><b>' }), /inválido/);
});

test('los goles pendientes se ven sin tocar el estado del servidor', () => {
  const goal = { type: 'addGoal', match: 0, team: 0, player: 2, id: 'b'.repeat(32) };
  const undo = { type: 'removeGoal', match: 0, goal: goal.id };
  const s = initialState();
  assert.deepEqual(scorers(overlay(s, [goal])), [{ team: 0, player: 2, goals: 1 }]);
  assert.deepEqual(s.matches, {});
  assert.equal(overlay(run(s, goal), [goal]).matches[0].goals.length, 1); // llegó, pero sin confirmación
  assert.equal(overlay(s, [goal, undo]).matches[0].goals.length, 0);
  assert.equal(run(s, goal, undo).matches[0].goals.length, 0);
});
