// Aplica sobre el estado del servidor los goles cargados o quitados que todavía no se enviaron.
export function overlay(state, queue) {
  if (!state || !queue.length) return state;
  const matches = structuredClone(state.matches);
  for (const { type, match, goal, id, team, player } of queue) {
    const rec = (matches[match] ??= { goals: [], done: false });
    if (type === 'removeGoal') rec.goals = rec.goals.filter((g) => g.id !== goal);
    else if (!rec.goals.some((g) => g.id === id)) rec.goals.push({ id, team, player, pending: true });
  }
  return { ...state, matches };
}
