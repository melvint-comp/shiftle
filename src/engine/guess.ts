import type { Rota, ShiftType } from './types';

/**
 * Works out how many people each shift seems to need: the fewest on it, out of the days when anyone is.
 * It's a guess, because the quietest day may already be short, so `checkNeeds` stays on until the manager has agreed.
 */
export function guessNeeds(rota: Rota): Rota {
  const shifts = rota.shifts.map((shift): ShiftType => {
    const on = Array.from({ length: 7 }, (_, day) => rota.people.filter((p) => rota.weeks[p.id][day] === shift.id).length);
    const days = on.flatMap((n, day) => (n ? [day] : []));
    const need = days.length ? Math.min(...days.map((day) => on[day])) : 1;
    return { ...shift, days, need, needSkilled: Math.min(shift.needSkilled, need) };
  });
  return { ...rota, shifts, checkNeeds: true };
}
