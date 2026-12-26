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

/** How many people a shift needs that day, and how many of them with the key skill. */
export function needOf(rota: Rota, slot: Slot): { people: number; skilled: number } {
  const { need, needSkilled, days } = shiftOf(rota, slot.shiftId);
  if (days && !days.includes(slot.day)) return { people: 0, skilled: 0 };
  return { people: need, skilled: rota.skillName.trim() ? needSkilled : 0 };
}

export const weekHours = (rota: Rota, week: Week) =>
  week.reduce((sum, id) => sum + (id ? hoursOf(shiftOf(rota, id)) : 0), 0);

/** Every shift this person would take on, earliest first. */
export const gains = (ask: Ask): Slot[] => [ask.to, ...(ask.more?.to ?? [])];
/** Every shift they'd stop working, earliest first. */
export const gives = (ask: Ask): Slot[] => [...(ask.from ? [ask.from] : []), ...(ask.more?.from ?? [])];

export function applyAsk(week: Week, ask: Ask): Week {
  const next = [...week];
  for (const slot of gives(ask)) next[slot.day] = null;
  for (const slot of gains(ask)) next[slot.day] = slot.shiftId;
  return next;
}

const round = (hours: number) => Math.round(hours * 10) / 10;

/** Every rule a single change would break, in plain words. Empty means the person may do it. `wider.ts` checks several at once. */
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

const minutesOf = (shifts: ShiftType[]) => shifts.reduce((n, s) => n + s.end - s.start, 0);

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
  const after = applyAsk(week, ask);
  return gains(ask).some((slot) => !isNight(shiftOf(rota, slot.shiftId)) && [1, 2].some((back) => {
    const id = after[slot.day - back];
    return Boolean(id && isNight(shiftOf(rota, id)));
  }));
}

/** The most days in a row that would include a shift they've taken on. */
function longestRun(after: Week, ask: Ask): number {
  return Math.max(...gains(ask).map(({ day }) => {
    let run = 1;
    for (let d = day - 1; d >= 0 && after[d]; d--) run++;
    for (let d = day + 1; d < 7 && after[d]; d++) run++;
    return run;
  }));
}

/** What their week would look like if they said yes, for the manager to weigh up. */
export function weekAfter(rota: Rota, person: Person, week: Week, ask: Ask): string {
  const after = applyAsk(week, ask);
  const run = longestRun(after, ask);
  const hours = `${round(weekHours(rota, after))} of ${round(person.maxHours)} hours this week`;
  return run >= 3 ? `${hours}, with ${run} days in a row` : hours;
}

/** How much we are asking of someone, itemised so it can be shown and argued with. */
export function burdenOf(rota: Rota, person: Person, week: Week, ask: Ask, now: number): BurdenItem[] {
  const taken = gains(ask).map((s) => shiftOf(rota, s.shiftId));
  const given = gives(ask).map((s) => shiftOf(rota, s.shiftId));
  const items: BurdenItem[] = [];
  const swaps = Math.min(taken.length, given.length);
  const extra = taken.length - swaps;
  if (swaps) items.push({ points: swaps * 2, why: swaps === 1 ? 'swaps one shift for another' : `swaps ${swaps} shifts for others` });
  if (extra) {
    const hours = round((minutesOf(taken) - minutesOf(given)) / 60);
    items.push({
      points: extra * 4,
      why: taken.length === 1 ? `works an extra ${hours}h on a day off` : `works ${extra} extra ${extra === 1 ? 'shift' : 'shifts'} (${hours}h)`,
    });
  }
  // Losing a shift can mean losing pay.
  const lost = given.length - swaps;
  if (lost) items.push({ points: lost * 2, why: `works ${lost} fewer ${lost === 1 ? 'shift' : 'shifts'} than planned` });
  const nights = taken.filter(isNight).length - given.filter(isNight).length;
  if (nights > 0) items.push({ points: nights * 2, why: nights === 1 ? 'takes on a night' : `takes on ${nights} nights` });
  if (comesOffNights(rota, week, ask)) items.push({ points: 3, why: 'has only just come off a night' });
  const first = Math.min(...[...gains(ask), ...gives(ask)].map((s) => slotStart(rota, s)));
  const notice = (first - now) / 60;
  if (notice < 12) items.push({ points: 2, why: 'gets under 12h notice' });
  else if (notice < 24) items.push({ points: 1, why: 'gets under 24h notice' });
  const helped = recentHelp(rota, person);
  if (helped > 0) {
    items.push({ points: helped * 2, why: `has already helped ${helped === 1 ? 'once' : `${helped} times`} in the last 4 weeks` });
  }
  return items;
}
