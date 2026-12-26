import { burdenOf } from '../src/engine/rules';
import type { Absence, Ask, Person, Rota, Week } from '../src/engine/types';

/**
 * A second, slower way to find the fewest people, used only to check the app's answers.
 *
 * It tries every group of people and every allowed week for each of them, then counts the finished rota.
 * It has its own copy of the rules, written from the README, so a mistake in the app's rules shows up as a disagreement.
 * It shares one thing with the app: `burdenOf`, the points for how much a change asks of someone. Those are judgement
 * calls, so there's no right answer to check them against.
 */

/** 'one' allows each person the single change the app looks for. 'any' allows any changes to their week. */
export type Freedom = 'one' | 'any';

export interface Answer {
  size: number;
  /** Everyone who could be asked together, by id, for every group of that size. */
  groups: string[][];
  /** The least asked of any group. For 'any', every change has to be needed, or an extra swap could look gentler than it is. */
  burden: number;
}

const DAYS = [0, 1, 2, 3, 4, 5, 6];
/** Added to a group that works, but only with a change nobody needs. */
const NEEDLESS = 1_000_000;

/** Whether someone may work `after` instead of `before`. Things that were already true of their week don't count against it. */
export function allowed(rota: Rota, person: Person, before: Week, after: Week, now: number): boolean {
  const shift = (id: string) => rota.shifts.find((s) => s.id === id)!;
  const begins = (day: number, id: string) => day * 1440 + shift(id).start;
  const finishes = (day: number, id: string) => day * 1440 + shift(id).end;
  const minutes = (week: Week) => week.reduce((sum, id) => sum + (id ? shift(id).end - shift(id).start : 0), 0);

  const isNew = DAYS.map((d) => after[d] !== null && after[d] !== before[d]);
  for (const d of DAYS) {
    if (after[d] === before[d]) continue;
    const [was, is] = [before[d], after[d]];
    if (was && begins(d, was) <= now) return false;
    if (!is) continue;
    if (begins(d, is) <= now || person.off.includes(d) || (rota.away[person.id] ?? []).includes(d)) return false;
    if (person.noNights && shift(is).end > 1440) return false;
  }
  for (const a of DAYS) for (const b of DAYS) {
    if (a >= b || !after[a] || !after[b] || !(isNew[a] || isNew[b])) continue;
    if (begins(b, after[b]!) - finishes(a, after[a]!) < rota.minRestHours * 60) return false;
  }
  if (minutes(after) > person.maxHours * 60 && minutes(after) > minutes(before)) return false;
  // Every unbroken stretch of days that includes a new shift.
  for (const first of DAYS) for (const last of DAYS) {
    if (last - first + 1 <= rota.maxRunDays) continue;
    const stretch = DAYS.slice(first, last + 1);
    if (stretch.every((d) => after[d]) && stretch.some((d) => isNew[d])) return false;
  }
  return true;
}

/** Every way to make one change: work one more shift, and perhaps give one up. */
function singleChanges(rota: Rota, id: string): { week: Week; ask: Ask }[] {
  const now = rota.weeks[id];
  const list: { week: Week; ask: Ask }[] = [];
  for (const day of DAYS) for (const { id: shiftId } of rota.shifts) {
    if (now[day] === shiftId) continue;
    for (const from of now[day] ? [day] : [null, ...DAYS.filter((d) => now[d])]) {
      const week = now.map((s, d) => (d === day ? shiftId : d === from ? null : s));
      list.push({ week, ask: { personId: id, to: { day, shiftId }, from: from === null ? undefined : { day: from, shiftId: now[from]! } } });
    }
  }
  return list;
}

/** Every different week they could work, leaving out extra shifts that nobody is needed for, since those can't help. */
function anyChanges(rota: Rota, id: string, needed: (day: number, shiftId: string) => boolean): { week: Week; ask: Ask }[] {
  const now = rota.weeks[id];
  let weeks: Week[] = [[]];
  for (const day of DAYS) {
    const choices = [...new Set([now[day], null, ...rota.shifts.map((s) => s.id).filter((s) => needed(day, s))])];
    weeks = weeks.flatMap((w) => choices.map((c) => [...w, c]));
  }
  return weeks.filter((w) => w.some((s, d) => s !== now[d])).flatMap((week) => {
    const to = DAYS.filter((d) => week[d] && week[d] !== now[d]).map((day) => ({ day, shiftId: week[day]! }));
    const from = DAYS.filter((d) => now[d] && week[d] !== now[d]).map((day) => ({ day, shiftId: now[day]! }));
    if (!to.length) return []; // Only giving shifts up can't fill a gap.
    return [{ week, ask: { personId: id, to: to[0], from: from[0], more: { to: to.slice(1), from: from.slice(1) } } }];
  });
}

export function slowSolve(
  { rota, absence, now, declined = [] }: { rota: Rota; absence: Absence; now: number; declined?: string[] },
  freedom: Freedom, max: number,
): Answer | null {
  // Two numbers for each shift of the week: people spare, and people with the key skill spare. Below zero means short.
  const places = DAYS.flatMap((day) => rota.shifts.map((s) => ({ day, s })));
  const at = (day: number, id: string) => 2 * (day * rota.shifts.length + rota.shifts.findIndex((s) => s.id === id));
  const target = places.flatMap(({ day, s }) => {
    const on = rota.people.filter((p) => rota.weeks[p.id][day] === s.id);
    if (s.days && !s.days.includes(day)) return [0, 0];
    return [Math.min(s.need, on.length), Math.min(s.needSkilled, on.filter((p) => p.skilled).length)];
  });
  const spare = target.map((n) => -n);
  const add = (person: Person, week: Week, by: number, into: number[]) => week.forEach((id, day) => {
    if (!id) return;
    into[at(day, id)] += by;
    if (person.skilled) into[at(day, id) + 1] += by;
  });
  for (const p of rota.people) {
    add(p, p.id === absence.personId ? rota.weeks[p.id].map((s, d) => (absence.days.includes(d) ? null : s)) : rota.weeks[p.id], 1, spare);
  }

  const people = rota.people.filter((p) => p.id !== absence.personId && !p.noAsks && !declined.includes(p.id));
  const options = people.map((p) => {
    const before = rota.weeks[p.id];
    const changes = freedom === 'one'
      ? singleChanges(rota, p.id)
      : anyChanges(rota, p.id, (day, id) => target[at(day, id)] > 0 || target[at(day, id) + 1] > 0);
    return changes.filter((c) => allowed(rota, p, before, c.week, now)).map(({ week, ask }) => {
      const difference = (from: Week, to: Week) => {
        const change = target.map(() => 0);
        add(p, from, -1, change);
        add(p, to, 1, change);
        return change.flatMap((n, i) => (n ? [i, n] : []));
      };
      const moved = difference(before, week);
      // For each day that changes, try leaving it as it was, and try not working it. If a rule allows that and nobody
      // is left short, the change isn't needed.
      const undo = freedom === 'one' ? [] : DAYS.filter((d) => week[d] !== before[d])
        .flatMap((d) => [...new Set([before[d], null])].filter((s) => s !== week[d]).map((s) => week.map((x, i) => (i === d ? s : x))))
        .filter((w) => allowed(rota, p, before, w, now))
        .map((w) => difference(week, w));
      return { moved, undo, cost: burdenOf(rota, p, before, ask, now).reduce((n, i) => n + i.points, 0) };
    });
  });

  /** The least this group could be asked for, once each of them has changed their week. Infinity if nothing works. */
  const chosen: { undo: number[][] }[] = [];
  const staysCovered = (moved: number[]) => moved.every((n, k) => k % 2 === 1 || spare[n] + moved[k + 1] >= 0);
  const lightest = (group: number[], i: number): number => {
    if (i === group.length) {
      if (!spare.every((n) => n >= 0)) return Infinity;
      return chosen.some((o) => o.undo.some(staysCovered)) ? NEEDLESS : 0;
    }
    let best = Infinity;
    for (const option of options[group[i]]) {
      const { moved, cost } = option;
      chosen.push(option);
      for (let k = 0; k < moved.length; k += 2) spare[moved[k]] += moved[k + 1];
      best = Math.min(best, cost + lightest(group, i + 1));
      for (let k = 0; k < moved.length; k += 2) spare[moved[k]] -= moved[k + 1];
      chosen.pop();
    }
    return best;
  };
  const groupsOf = (size: number, from = 0): number[][] =>
    size === 0 ? [[]] : people.flatMap((_, i) => (i < from ? [] : groupsOf(size - 1, i + 1).map((rest) => [i, ...rest])));

  for (let size = 0; size <= max; size++) {
    const works = groupsOf(size).map((group) => ({ group, burden: lightest(group, 0) })).filter((g) => g.burden < Infinity);
    if (works.length) {
      return { size, burden: Math.min(...works.map((g) => g.burden)), groups: works.map((g) => g.group.map((i) => people[i].id)) };
    }
  }
  return null;
}
