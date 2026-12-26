import { describe, expect, it } from 'vitest';
import { applyPlan, repair } from '../src/engine/solve';
import type { Person, Plan, Rota } from '../src/engine/types';
import { type Answer, allowed, slowSolve } from './slow-solver';

// `npm run proof` runs this file and proof-example.test.ts, and prints how many answers were compared and how many disagreed.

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
    const shifts = [['E', 'Early', 420, 900], ['L', 'Late', 840, 1320], ['N', 'Night', 1305, 1875]].map(([id, name, start, end], i) => ({
      id, name, code: id, start, end, need: 1 + whole(2), needSkilled: rand() < 0.4 ? 1 : 0,
      // In a quarter of them, each shift has a different day when it doesn't run.
      ...(n % 4 === 1 && { days: [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== (n + i) % 4) }),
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
    let fewer = 0, onlyFreer = 0, both = 0;
    for (let n = 0; n < HOW_MANY; n++) {
      const { rota, days, now } = rotas.next().value as { rota: Rota; days: number[]; now: number };
      const absence = { personId: 'p0', days };
      const fail = (problem: string) => wrong.push({ case: n, size: rota.people.length * 10 + days.length, problem, rota, days, now });
      const { plans, spread, proven } = repair({ rota, absence, now });
      const best = (list: Plan[]) => (list.length && list[0].asks.length <= 3 ? { size: list[0].asks.length, burden: list[0].burden } : null);
      const app = best(plans);
      const appOne = best(spread.length || plans.some((p) => p.asks.some((a) => a.more)) ? spread : plans);
      const one = slowSolve({ rota, absence, now }, 'one', 3);
      const any = slowSolve({ rota, absence, now }, 'any', 3);
      const same = (a: Pick<Answer, 'size' | 'burden'> | null, b: Answer | null, what: string) => {
        if (a?.size !== b?.size || a?.burden !== b?.burden) fail(`${what}: the app says ${JSON.stringify(a)}, the slower solver ${JSON.stringify(b && { size: b.size, burden: b.burden })}`);
      };

      if (!proven) fail('the app stopped before it had checked everything');
      // The headline claim: nobody could do it with fewer people, whatever changes they made.
      if (app?.size !== any?.size) fail(`fewest people: the app says ${app?.size}, the slower solver ${any?.size}`);
      same(appOne, one, 'one change each');
      if (any && any.size !== one?.size) same(app, any, 'several changes');
      if (spread.length) both++;
      for (const plan of [...plans, ...spread]) {
        const after = applyPlan(rota, absence, plan.asks);
        const ids = plan.asks.map((a) => a.personId);
        if (new Set(ids).size !== ids.length) fail('someone is asked twice');
        for (const p of rota.people) {
          if (p.id !== 'p0' && !allowed(rota, p, rota.weeks[p.id], after.weeks[p.id], now)) fail(`${p.id}'s new week breaks a rule`);
        }
      }
      if (one && any && any.size < one.size) fewer++;
      if (!one && any) onlyFreer++;
      const size = app ? String(app.size) : 'none up to 3';
      seen[size] = (seen[size] ?? 0) + 1;
      off[days.length] = (off[days.length] ?? 0) + 1;
    }
    console.log([
      `Compared: ${HOW_MANY}. Disagreed: ${wrong.length}.`,
      `People asked: ${JSON.stringify(seen)}. Shifts missed: ${JSON.stringify(off)}.`,
      `Letting people change several shifts needed fewer people ${fewer} times, and found a plan of up to 3 people ${onlyFreer} times when one change each could not.`,
      `Both choices were offered ${both} times.`,
    ].join('\n'));
    if (wrong.length) console.log('Smallest one that disagrees:', JSON.stringify(wrong.sort((a, b) => a.size - b.size)[0]));
    expect(wrong.map((w) => `rota ${w.case}: ${w.problem}`)).toEqual([]);
    for (const size of ['1', '2', '3']) expect(seen[size], `rotas that need ${size}`).toBeGreaterThan(100);
    for (const shifts of [1, 2, 3]) expect(off[shifts], `rotas with ${shifts} shifts missed`).toBeGreaterThan(500);
  }, 120_000);
});
