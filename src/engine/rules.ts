import type { Ask, Person, Rota, ShiftType, Slot, Week } from './types';

export const DAY = 1440;
export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function shiftOf(rota: Rota, id: string): ShiftType {
  const shift = rota.shifts.find((s) => s.id === id);
  if (!shift) throw new Error(`Unknown shift: ${id}`);
  return shift;
}

export const hoursOf = (shift: ShiftType) => (shift.end - shift.start) / 60;
export const isNight = (shift: ShiftType) => shift.end > DAY;
export const slotKey = (slot: Slot) => `${slot.day}:${slot.shiftId}`;
export const slotStart = (rota: Rota, slot: Slot) => slot.day * DAY + shiftOf(rota, slot.shiftId).start;
export const slotName = (rota: Rota, slot: Slot) =>
  `${DAY_NAMES[slot.day]} ${shiftOf(rota, slot.shiftId).name.toLowerCase()}`;

export const weekHours = (rota: Rota, week: Week) =>
  week.reduce((sum, id) => sum + (id ? hoursOf(shiftOf(rota, id)) : 0), 0);

export function applyAsk(week: Week, ask: Ask): Week {
  const next = [...week];
  if (ask.from) next[ask.from.day] = null;
  next[ask.to.day] = ask.to.shiftId;
  return next;
}

const round = (hours: number) => Math.round(hours * 10) / 10;

/** Every rule this change would break, in plain words. Empty means the person may do it. */
export function brokenRules(rota: Rota, person: Person, week: Week, ask: Ask, now: number): string[] {
  const { to, from } = ask;
  const shift = shiftOf(rota, to.shiftId);
  const reasons: string[] = [];

  if (slotStart(rota, to) <= now) reasons.push('the shift has already started');
  if (from && slotStart(rota, from) <= now) reasons.push('their own shift has already started');
  if (rota.away[person.id]?.includes(to.day)) reasons.push('away that day');
  if (person.off.includes(to.day)) reasons.push(`can't work ${DAY_NAMES[to.day]}s`);
  if (person.noNights && isNight(shift)) reasons.push("doesn't work nights");

  const held = week[to.day];
  if (held && from?.day !== to.day) {
    reasons.push(`already on the ${shiftOf(rota, held).name.toLowerCase()} that day`);
    return reasons;
  }

  const after = applyAsk(week, ask);
  const start = slotStart(rota, to);
  const end = to.day * DAY + shift.end;
  for (let day = 0; day < 7; day++) {
    const id = after[day];
    if (!id || day === to.day) continue;
    const other = shiftOf(rota, id);
    const rest = day < to.day ? start - (day * DAY + other.end) : day * DAY + other.start - end;
    if (rest < rota.minRestHours * 60) {
      const side = day < to.day ? 'after' : 'before';
      const gap = rest > 0 ? `only ${round(rest / 60)}h rest` : 'no rest';
      reasons.push(`${gap} ${side} ${slotName(rota, { day, shiftId: id })}`);
    }
  }

  const hours = weekHours(rota, after);
  // Someone already over their limit may still swap, provided their hours don't go up.
  if (hours > person.maxHours && hours > weekHours(rota, week)) {
    reasons.push(`would reach ${round(hours)}h, over their ${round(person.maxHours)}h limit`);
  }

  let run = 1;
  for (let d = to.day - 1; d >= 0 && after[d]; d--) run++;
  for (let d = to.day + 1; d < 7 && after[d]; d++) run++;
  if (run > rota.maxRunDays) reasons.push(`would be ${run} days in a row`);

  return reasons;
}

export interface BurdenItem {
  points: number;
  why: string;
}

const HELP_WINDOW_DAYS = 28;

/** Times this person has covered for someone in the four weeks up to this rota. */
export function recentHelp(rota: Rota, person: Person): number {
  const week = Date.parse(rota.weekStart);
  return person.helped.filter((date) => {
    const days = (week - Date.parse(date)) / 86_400_000;
    return days >= 0 && days <= HELP_WINDOW_DAYS;
  }).length;
}

/** Whether this would put someone on a day shift within two days of starting a night. */
function comesOffNights(rota: Rota, week: Week, ask: Ask): boolean {
  if (isNight(shiftOf(rota, ask.to.shiftId))) return false;
  const after = applyAsk(week, ask);
  return [1, 2].some((back) => {
    const id = after[ask.to.day - back];
    return Boolean(id && isNight(shiftOf(rota, id)));
  });
}

/** What their week would look like if they said yes, for the manager to weigh up. */
export function weekAfter(rota: Rota, person: Person, week: Week, ask: Ask): string {
  const after = applyAsk(week, ask);
  const { day } = ask.to;
  let run = 1;
  for (let d = day - 1; d >= 0 && after[d]; d--) run++;
  for (let d = day + 1; d < 7 && after[d]; d++) run++;
  const hours = `${round(weekHours(rota, after))} of ${round(person.maxHours)} hours this week`;
  return run >= 3 ? `${hours}, with ${run} days in a row` : hours;
}

/** How much we are asking of someone, itemised so it can be shown and argued with. */
export function burdenOf(rota: Rota, person: Person, week: Week, ask: Ask, now: number): BurdenItem[] {
  const shift = shiftOf(rota, ask.to.shiftId);
  const items: BurdenItem[] = [];
  if (ask.from) items.push({ points: 2, why: 'swaps one shift for another' });
  else items.push({ points: 4, why: `works an extra ${round(hoursOf(shift))}h on a day off` });
  if (isNight(shift) && !(ask.from && isNight(shiftOf(rota, ask.from.shiftId)))) {
    items.push({ points: 2, why: 'takes on a night' });
  }
  if (comesOffNights(rota, week, ask)) items.push({ points: 3, why: 'has only just come off a night' });
  const first = Math.min(slotStart(rota, ask.to), ask.from ? slotStart(rota, ask.from) : Infinity);
  const notice = (first - now) / 60;
  if (notice < 12) items.push({ points: 2, why: 'gets under 12h notice' });
  else if (notice < 24) items.push({ points: 1, why: 'gets under 24h notice' });
  const helped = recentHelp(rota, person);
  if (helped > 0) {
    items.push({ points: helped * 2, why: `has already helped ${helped === 1 ? 'once' : `${helped} times`} in the last 4 weeks` });
  }
  return items;
}
