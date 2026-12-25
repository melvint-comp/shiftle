import { describe, expect, it } from 'vitest';
import { sampleRota } from '../src/engine/sample';
import { applyPlan, repair } from '../src/engine/solve';
import type { Person, Rota } from '../src/engine/types';
import { FRIDAY_EVENING, TWO_SHIFTS, idOf, pasted } from './fixtures';
import { allowed, slowSolve } from './slow-solver';

// `npm run proof` runs only this file, and prints how many answers were compared and how many disagreed.

const HOW_MANY = 4000;
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Small teams over four days, with someone off for one to three shifts. The same ones every time. */
function* smallRotas(seed = 7): Generator<{ rota: Rota; days: number[]; now: number }> {
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const whole = (n: number) => Math.floor(rand() * n);
  for (let n = 0; ; n++) {
    const people = Array.from({ length: 4 + whole(3) }, (_, i): Person => ({
      id: `p${i}`, name: `p${i}`, skilled: rand() < 0.45, noNights: rand() < 0.3, maxHours: [16, 24, 32][whole(3)],
      off: rand() < 0.3 ? [whole(4)] : [], noAsks: rand() < 0.05, helped: rand() < 0.2 ? ['2026-12-14'] : [],
    }));
    const weeks = Object.fromEntries(people.map((p, i) => [
      p.id, DAY_NAMES.map((_, d) => (d < 4 && rand() < (i ? 0.45 : 0.75) ? 'ELN'[whole(3)] : null)),
    ]));
    const shifts = [['E', 'Early', 420, 900], ['L', 'Late', 840, 1320], ['N', 'Night', 1305, 1875]].map(([id, name, start, end]) => ({
      id, name, code: id, start, end, need: 1 + whole(2), needSkilled: rand() < 0.4 ? 1 : 0,
    })) as Rota['shifts'];
    const away: Rota['away'] = rand() < 0.3 ? { p1: [0, 1, 2, 3].filter((d) => !weeks.p1[d]).slice(0, 1) } : {};
    // A third of them are checked on Tuesday at noon, when some shifts have already started.
    const now = n % 3 ? -1440 : 1440 + 720;
    const upcoming = weeks.p0.flatMap((s, d) => (s && d * 1440 + shifts.find((x) => x.id === s)!.start > now ? [d] : []));
    const days = upcoming.slice(0, 1 + whole(3));
    if (!days.length) continue;
    yield { rota: { place: 'Test', weekStart: '2026-12-21', skillName: 'trained', minRestHours: 11, maxRunDays: 3, shifts, people, weeks, away }, days, now };
  }
}

describe('the app and the slower solver', () => {
  it('agree on the fewest people, and on how much is asked of them, for small random rotas', () => {
    const rotas = smallRotas();
    const wrong: { case: number; size: number; problem: string; rota: Rota; days: number[]; now: number }[] = [];
    const seen: Record<string, number> = {};
    const off: Record<number, number> = {};
    let fewer = 0, onlyFreer = 0;
    for (let n = 0; n < HOW_MANY; n++) {
      const { rota, days, now } = rotas.next().value as { rota: Rota; days: number[]; now: number };
      const absence = { personId: 'p0', days };
      const fail = (problem: string) => wrong.push({ case: n, size: rota.people.length * 10 + days.length, problem, rota, days, now });
      const { plans } = repair({ rota, absence, now });
      const app = plans.length && plans[0].asks.length <= 3 ? { size: plans[0].asks.length, burden: plans[0].burden } : null;
      const one = slowSolve({ rota, absence, now }, 'one', 3);
      const any = slowSolve({ rota, absence, now }, 'any', one ? one.size : 3);

      if (app?.size !== one?.size || app?.burden !== one?.burden) {
        fail(`the app says ${JSON.stringify(app)}, the slower solver ${JSON.stringify(one && { size: one.size, burden: one.burden })}`);
      }
      for (const plan of plans) {
        const after = applyPlan(rota, absence, plan.asks);
        const ids = plan.asks.map((a) => a.personId);
        if (new Set(ids).size !== ids.length) fail('someone is asked twice');
        for (const p of rota.people) {
          if (p.id !== 'p0' && !allowed(rota, p, rota.weeks[p.id], after.weeks[p.id], now)) fail(`${p.id}'s new week breaks a rule`);
        }
      }
      if (one && (!any || any.size > one.size)) fail('the freer search missed a plan that the stricter one found');
      if (one && any && any.size < one.size) fewer++;
      if (!one && any) onlyFreer++;
      const size = app ? String(app.size) : 'none up to 3';
      seen[size] = (seen[size] ?? 0) + 1;
      off[days.length] = (off[days.length] ?? 0) + 1;
    }
    console.log([
      `Compared: ${HOW_MANY}. Disagreed: ${wrong.length}.`,
      `People asked: ${JSON.stringify(seen)}. Shifts missed: ${JSON.stringify(off)}.`,
      `If people could change more than one shift, ${fewer} would need fewer people, and ${onlyFreer} more would have a plan of up to 3.`,
    ].join('\n'));
    if (wrong.length) console.log('Smallest one that disagrees:', JSON.stringify(wrong.sort((a, b) => a.size - b.size)[0]));
    expect(wrong.map((w) => `rota ${w.case}: ${w.problem}`)).toEqual([]);
    for (const size of ['1', '2', '3']) expect(seen[size], `rotas that need ${size}`).toBeGreaterThan(100);
    for (const shifts of [1, 2, 3]) expect(off[shifts], `rotas with ${shifts} shifts missed`).toBeGreaterThan(500);
  }, 120_000);
});

describe('the example rota, on Friday at 18:40', () => {
  const rota = sampleRota();
  const now = FRIDAY_EVENING;
  const pairs = ['grace+hana', 'grace+kofi', 'hana+owen', 'kofi+owen'];
  const names = (groups: string[][]) => groups.map((g) => [...g].sort().join('+')).sort();

  /** The answers a separate search gave before this file was written. */
  const expected = (id: string, day: number): string[] => {
    if ((id === 'kofi' || id === 'hana') && day === 4) return ['grace', 'owen'];
    if (id === 'grace') return ['hana+owen', 'kofi+owen'];
    if (id === 'owen') return ['grace+hana', 'grace+kofi'];
    return pairs;
  };
  const upcoming = rota.people.flatMap((p) => rota.weeks[p.id].flatMap((s, day) =>
    (s && day * 1440 + rota.shifts.find((x) => x.id === s)!.start > now ? [[p.id, day] as const] : [])));

  const check = (personId: string, days: number[], want: string[], declined: string[] = []) => {
    const input = { rota, absence: { personId, days }, now, declined };
    for (const freedom of ['one', 'any'] as const) {
      expect(names(slowSolve(input, freedom, 4)?.groups ?? []), `${freedom} change`).toEqual(want);
    }
    const { plans, complete } = repair(input);
    expect(complete).toBe(true);
    const app = new Set(names(plans.map((p) => p.asks.map((a) => a.personId))));
    expect(app.size > 0).toBe(want.length > 0);
    for (const group of app) expect(want).toContain(group);
  };

  it.each(upcoming)('%s off on day %i', (id, day) => check(id, [day], expected(id, day)));
  it('Dana off on Saturday and Sunday', () => check('dana', [5, 6], ['grace+hana+kofi+owen']));
  it('Dana off on Saturday, after Grace and Owen say no', () => check('dana', [5], [], ['grace', 'owen']));
});

describe('where one person could take both shifts', () => {
  const people = (text: string) => {
    const rota = pasted(text);
    const input = { rota, absence: { personId: idOf(rota, 'Alex'), days: [5, 6] }, now: FRIDAY_EVENING };
    return {
      app: repair(input).plans[0]?.asks.length ?? null,
      one: slowSolve(input, 'one', 4)?.size ?? null,
      any: slowSolve(input, 'any', 4)?.size ?? null,
    };
  };
  it('the app asks two people, though one could do it with two changes', () => {
    expect(people(TWO_SHIFTS)).toEqual({ app: 2, one: 2, any: 1 });
  });
  it('the app finds nothing when that one person is the only one left', () => {
    expect(people(TWO_SHIFTS.split('\n').slice(0, 2).join('\n'))).toEqual({ app: null, one: null, any: 1 });
  });
});
