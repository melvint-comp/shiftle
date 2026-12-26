import { applyAsk, brokenRules, burdenOf, gains, gives, needOf, slotKey, slotName, slotStart } from './rules';
import type { Absence, Ask, Gap, Person, Plan, RepairInput, RepairResult, Rota, Slot, Week, WhyNot } from './types';
import { type Position, widerPlans } from './wider';

export const MAX_ASKS = 4;
/** How many equally small plans to offer. */
export const MAX_PLANS = 5;
const MAX_STEPS = 2_000_000;

interface Cover {
  people: number;
  skilled: number;
}
type Coverage = Map<string, Cover>;

const allSlots = (rota: Rota): Slot[] =>
  Array.from({ length: 7 }, (_, day) => rota.shifts.map((s) => ({ day, shiftId: s.id })))
    .flat()
    .sort((a, b) => slotStart(rota, a) - slotStart(rota, b));

function count(cover: Coverage, slot: Slot, person: Person, by: 1 | -1) {
  const c = cover.get(slotKey(slot))!;
  c.people += by;
  if (person.skilled) c.skilled += by;
}

function coverageOf(rota: Rota, weeks: Record<string, Week>): Coverage {
  const cover: Coverage = new Map(allSlots(rota).map((slot) => [slotKey(slot), { people: 0, skilled: 0 }]));
  for (const person of rota.people) {
    weeks[person.id].forEach((shiftId, day) => {
      if (shiftId) count(cover, { day, shiftId }, person, 1);
    });
  }
  return cover;
}

const without = (week: Week, days: number[]): Week => week.map((s, day) => (days.includes(day) ? null : s));

interface Situation {
  weeks: Record<string, Week>;
  cover: Coverage;
  /** What each shift must keep. One that was already short before the absence only has to get no worse. */
  target: Coverage;
  slots: Slot[];
  askable: Person[];
}

function situationOf({ rota, absence, accepted = [], declined = [] }: RepairInput): Situation {
  const slots = allSlots(rota);
  const before = coverageOf(rota, rota.weeks);
  const target: Coverage = new Map(
    slots.map((slot) => {
      const need = needOf(rota, slot);
      const had = before.get(slotKey(slot))!;
      return [slotKey(slot), { people: Math.min(need.people, had.people), skilled: Math.min(need.skilled, had.skilled) }];
    }),
  );
  const weeks = { ...rota.weeks, [absence.personId]: without(rota.weeks[absence.personId], absence.days) };
  for (const ask of accepted) weeks[ask.personId] = applyAsk(weeks[ask.personId], ask);
  const unavailable = new Set([absence.personId, ...declined, ...accepted.map((a) => a.personId)]);
  const askable = rota.people.filter((p) => !p.noAsks && !unavailable.has(p.id));
  return { weeks, cover: coverageOf(rota, weeks), target, slots, askable };
}

function gapsIn({ cover, target, slots }: Pick<Situation, 'cover' | 'target' | 'slots'>): Gap[] {
  const gaps: Gap[] = [];
  for (const slot of slots) {
    const key = slotKey(slot);
    const have = cover.get(key)!;
    const want = target.get(key)!;
    const people = Math.max(0, want.people - have.people);
    const skilled = Math.max(0, want.skilled - have.skilled);
    if (people || skilled) gaps.push({ slot, people, skilled });
  }
  return gaps;
}

/** How far each shift is above (or, if negative, below) what it must keep. */
function roomIn({ cover, target, slots }: Situation) {
  const spare = (of: keyof Cover) => slots.map((slot) => cover.get(slotKey(slot))![of] - target.get(slotKey(slot))![of]);
  return { people: spare('people'), skilled: spare('skilled') };
}

const startOf = ({ rota, now, prefer }: RepairInput, situation: Situation): Position => ({
  rota, now, slots: situation.slots, weeks: situation.weeks, askable: situation.askable, ...roomIn(situation),
  prefer: new Set(prefer), keyOf: askKey,
});

/** Every single change that would put this person on `slot`, allowed or not. */
function changesInto(week: Week, personId: string, slot: Slot): Ask[] {
  const held = week[slot.day];
  if (held === slot.shiftId) return [];
  if (held) return [{ personId, to: slot, from: { day: slot.day, shiftId: held } }];
  const asks: Ask[] = [{ personId, to: slot }];
  week.forEach((shiftId, day) => {
    if (shiftId) asks.push({ personId, to: slot, from: { day, shiftId } });
  });
  return asks;
}

function move(cover: Coverage, person: Person, ask: Ask, direction: 1 | -1) {
  count(cover, ask.to, person, direction);
  if (ask.from) count(cover, ask.from, person, direction === 1 ? -1 : 1);
}

export const askKey = (a: Ask) => `${a.personId}>${gains(a).map(slotKey).join('+')}<${gives(a).map(slotKey).join('+')}`;
const planKey = (asks: Ask[]) => asks.map(askKey).sort().join('|');
const groupOf = (asks: Ask[]) => asks.map((a) => a.personId).sort().join('|');

interface Option {
  person: Person;
  ask: Ask;
  key: string;
  burden: number;
  /** Positions in `slots`. `from` is -1 when the person gives nothing up. */
  to: number;
  from: number;
}

/**
 * Finds a plan that asks the fewest people, and the gentlest few of that size.
 *
 * First it looks at plans where each person makes one change, which is the least anyone can be asked. It rules out every
 * 1-person plan, then every 2-person plan, and so on. Always working on one unfilled shift loses nothing: in any plan
 * that works, somebody has to fill it.
 *
 * Then `widerPlans` checks whether fewer people could do it by changing several shifts. If so, both kinds are returned,
 * because one person taking two shifts is a bigger thing to ask, and the choice is the manager's.
 *
 * A long absence can have hundreds of thousands of equally small plans. Only the gentlest
 * MAX_PLANS are kept, each with different people, and a branch is dropped once it can't be gentler than those.
 */
export function repair(input: RepairInput): RepairResult {
  const { rota, now, prefer = [] } = input;
  const situation = situationOf(input);
  const { slots, weeks, askable } = situation;
  const gaps = gapsIn(situation);
  if (!gaps.length) return { gaps, plans: [{ asks: [], burden: 0 }], complete: true, searchedTo: 0, spread: [], proven: true };

  // With one change each, a person's options never depend on anyone else's, so work them all out first.
  const position = new Map(slots.map((slot, i) => [slotKey(slot), i]));
  const options: Option[][] = slots.map((slot, to) =>
    askable
      .flatMap((person) =>
        changesInto(weeks[person.id], person.id, slot)
          .filter((ask) => !brokenRules(rota, person, weeks[person.id], ask, now).length)
          .map((ask) => ({
            person, ask, key: askKey(ask), to,
            from: ask.from ? position.get(slotKey(ask.from))! : -1,
            burden: burdenOf(rota, person, weeks[person.id], ask, now).reduce((n, i) => n + i.points, 0),
          })),
      )
      .sort((a, b) => a.burden - b.burden),
  );
  const cheapest = options.map((list) => list[0]?.burden ?? Infinity);
  const cheapestOfAll = Math.min(...cheapest);

  const { people, skilled } = roomIn(situation);
  /** The fewest people who could fill this shift: one ask fills at most one place. */
  const missing = (i: number) => Math.max(0, -people[i], -skilled[i]);
  const shift = (o: Option, by: 1 | -1) => {
    const skill = o.person.skilled ? by : 0;
    people[o.to] += by;
    skilled[o.to] += skill;
    if (o.from >= 0) {
      people[o.from] -= by;
      skilled[o.from] -= skill;
    }
  };

  let steps = 0;
  const plans: Plan[] = [];
  const chosen: Option[] = [];
  const used = new Set<Person>();
  const preferred = new Set(prefer);
  // Plans found so far that keep the same number of preferred asks, and how many more are wanted.
  let batch: (Plan & { key: string; group: string })[] = [];
  let room = MAX_PLANS;

  const pick = (o: Option) => {
    used.add(o.person);
    chosen.push(o);
    shift(o, 1);
  };
  const unpick = (o: Option) => {
    shift(o, -1);
    chosen.pop();
    used.delete(o.person);
  };

  // The same people can often swap round in several ways. Only the gentlest is worth offering.
  const record = (burden: number) => {
    const asks = chosen.map((o) => o.ask);
    const [key, group] = [planKey(asks), groupOf(asks)];
    if (plans.some((p) => groupOf(p.asks) === group)) return;
    const same = batch.find((p) => p.group === group);
    if (same && (same.burden - burden || same.key.localeCompare(key)) <= 0) return;
    batch = [...batch.filter((p) => p !== same), { asks, burden, key, group }]
      .sort((a, b) => a.burden - b.burden || a.key.localeCompare(b.key)).slice(0, room);
  };

  /** `left` is how many more people to ask, `total` how many places are still empty. */
  const search = (left: number, total: number, burden: number) => {
    if (!total) return record(burden);
    if (total > left) return;
    // Take the empty shift with the fewest options, and add up the least the others could cost.
    let gap = -1;
    let rest = (left - total) * cheapestOfAll;
    for (let i = 0; i < slots.length; i++) {
      const n = missing(i);
      if (!n) continue;
      if (!options[i].length) return;
      rest += n * cheapest[i];
      if (gap < 0 || options[i].length < options[gap].length) gap = i;
    }
    rest -= cheapest[gap];
    const needsSkill = people[gap] >= 0;
    for (const o of options[gap]) {
      if (steps >= MAX_STEPS) return;
      if (batch.length === room && burden + o.burden + rest >= batch[room - 1].burden) return;
      if (used.has(o.person) || (needsSkill && !o.person.skilled) || preferred.has(o.key)) continue;
      steps++;
      const before = missing(gap) + (o.from >= 0 ? missing(o.from) : 0);
      pick(o);
      const after = total - before + missing(gap) + (o.from >= 0 ? missing(o.from) : 0);
      if (after < left) search(left - 1, after, burden + o.burden);
      unpick(o);
    }
  };

  const wanted = preferred.size ? options.flat().filter((o) => preferred.has(o.key)) : [];
  /** Puts `keep` of the preferred asks in the plan, in every possible way, then searches for the rest. */
  const keeping = (keep: number, from: number, left: number, burden: number) => {
    if (!keep) return search(left, slots.reduce((n, _, i) => n + missing(i), 0), burden);
    for (let i = from; i < wanted.length; i++) {
      if (used.has(wanted[i].person)) continue;
      pick(wanted[i]);
      keeping(keep - 1, i + 1, left - 1, burden + wanted[i].burden);
      unpick(wanted[i]);
    }
  };

  let size = 0;
  while (size < MAX_ASKS && !plans.length && steps < MAX_STEPS) {
    size++;
    for (let keep = Math.min(size, wanted.length); keep >= 0 && plans.length < MAX_PLANS; keep--) {
      batch = [];
      room = MAX_PLANS - plans.length;
      keeping(keep, 0, size, 0);
      plans.push(...batch.map(({ asks, burden }) => ({ asks, burden })));
    }
  }

  // Once a size works, every smaller one has been ruled out, even if the limit was reached along the way.
  const complete = plans.length > 0 || steps < MAX_STEPS;
  const wider = widerPlans(startOf(input, situation), plans.length ? size - 1 : MAX_ASKS, MAX_PLANS);
  if (!wider.plans.length) return { gaps, plans, spread: [], complete, proven: complete && wider.complete, searchedTo: size };
  return { gaps, plans: wider.plans, spread: plans, complete: true, proven: true, searchedTo: wider.plans[0].asks.length };
}

/** Whether this person could fix it all by themselves, if they changed as many shifts as it takes. */
const couldAlone = (start: Position, person: Person) => widerPlans({ ...start, askable: [person] }, 1, 1).plans.length > 0;

/** For everyone who can't fix the whole problem alone, the reason. */
export function whyNotAlone(input: RepairInput): WhyNot[] {
  const { rota, now, absence, declined = [], accepted = [] } = input;
  const situation = situationOf(input);
  const { weeks, cover } = situation;
  const gap = gapsIn(situation)[0];
  if (!gap) return [];
  const start = startOf(input, situation);

  const explain = (person: Person): string[] => {
    const week = weeks[person.id];
    if (declined.includes(person.id)) return ['not being asked this time'];
    if (accepted.some((a) => a.personId === person.id)) return ['already helping'];
    if (week[gap.slot.day] === gap.slot.shiftId) return ['already on this shift'];
    if (person.noAsks) return ['would rather not be asked to cover'];
    if (!gap.people && !person.skilled) return [`not ${rota.skillName}`];
    if (couldAlone(start, person)) return [];

    const asks = changesInto(week, person.id, gap.slot);
    const extraShift = brokenRules(rota, person, week, asks[0], now);
    const allowed = asks.filter((ask) => !brokenRules(rota, person, week, ask, now).length);
    if (!allowed.length) return extraShift;

    let reason = '';
    for (const ask of allowed) {
      move(cover, person, ask, 1);
      const left = gapsIn(situation)[0];
      move(cover, person, ask, -1);
      if (!left) return [];
      if (reason) continue;
      if (slotKey(left.slot) === slotKey(gap.slot)) {
        reason = left.people ? 'one person is not enough for this gap' : `not ${rota.skillName}, which this shift needs`;
      } else if (ask.from && slotKey(left.slot) === slotKey(ask.from)) {
        reason = `could swap, but that leaves ${slotName(rota, left.slot)} short`;
      } else {
        reason = `could cover this, but ${slotName(rota, left.slot)} would still be short`;
      }
    }
    return asks[0].from ? [reason] : [...extraShift, reason];
  };

  return rota.people
    .filter((p) => p.id !== absence.personId)
    .map((p) => ({ personId: p.id, reasons: explain(p) }))
    .filter((w) => w.reasons.length > 0);
}

/** The shifts left worse off than before the absence, once these people have made their changes. */
export const gapsAfter = (rota: Rota, absence: Absence, accepted: Ask[]): Gap[] =>
  gapsIn(situationOf({ rota, absence, accepted, now: 0 }));

/** Shifts below their staffing level. */
export function existingShortfalls(rota: Rota): Gap[] {
  const slots = allSlots(rota);
  const target: Coverage = new Map(slots.map((slot) => [slotKey(slot), needOf(rota, slot)]));
  return gapsIn({ slots, target, cover: coverageOf(rota, rota.weeks) });
}

/** Shifts with somebody on them, on a day the rules say they don't run. If that person drops out, nobody would be asked. */
export const unplannedShifts = (rota: Rota): Slot[] =>
  allSlots(rota).filter(({ day, shiftId }) =>
    rota.shifts.find((s) => s.id === shiftId)!.days?.includes(day) === false && rota.people.some((p) => rota.weeks[p.id][day] === shiftId));

/** The rota once everyone has agreed. The absent person is marked away, so nobody asks them to cover those days. */
export function applyPlan(rota: Rota, absence: Absence, asks: Ask[]): Rota {
  const weeks = { ...rota.weeks, [absence.personId]: without(rota.weeks[absence.personId], absence.days) };
  for (const ask of asks) weeks[ask.personId] = applyAsk(weeks[ask.personId], ask);
  const helped = new Set(asks.map((a) => a.personId));
  return {
    ...rota,
    weeks,
    away: {
      ...rota.away,
      [absence.personId]: [...new Set([...(rota.away[absence.personId] ?? []), ...absence.days])].sort(),
    },
    people: rota.people.map((p) => (helped.has(p.id) ? { ...p, helped: [...p.helped, rota.weekStart].slice(-20) } : p)),
  };
}
