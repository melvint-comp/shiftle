import { describe, expect, it } from 'vitest';
import { coverSentence, leavingShort, minimumSentence, nearAnotherWeek, tradeOff, whyHeading } from '../src/cover';
import { sampleRota } from '../src/engine/sample';
import { applyPlan, askKey, gapsAfter, repair, whyNotAlone } from '../src/engine/solve';
import type { Absence, Ask } from '../src/engine/types';
import { askedBefore, linksOf, newCase, notesFor, offered, retire, showing, strandedAsks, underWay } from '../src/store';
import { askMessage, linkLabel } from '../src/words';
import { FRIDAY_EVENING as now, SHORT_TEAM, TWO_SHIFTS, idOf, pasted } from './fixtures';

const dana: Absence = { personId: 'dana', days: [5] };
const kofi: Ask = { personId: 'kofi', to: { day: 5, shiftId: 'E' }, from: { day: 4, shiftId: 'N' } };
const grace: Ask = { personId: 'grace', to: { day: 4, shiftId: 'N' } };

describe('what the page says about cover', () => {
  it('says every shift is covered only when it is', () => {
    const rota = sampleRota();
    expect(coverSentence(rota, dana, [kofi, grace], now)).toEqual({ full: true, text: 'every shift is covered.' });
  });

  it('says how far the absent person\'s own shift is from the rule, and counts the others', () => {
    const rota = pasted(SHORT_TEAM);
    const absence = { personId: idOf(rota, 'Alex'), days: [5] };
    const { asks } = repair({ rota, absence, now }).plans[0];
    expect(asks.map((a) => a.personId)).toEqual([idOf(rota, 'Dee')]);
    expect(coverSentence(rota, absence, asks, now)).toEqual({
      full: false,
      text: 'This puts Saturday early back to 2 people. Your rules ask for 3, including 1 medication-trained. 6 other upcoming shifts are still short.',
    });
  });

  it('says the gap is filled when only other shifts are short', () => {
    const rota = sampleRota();
    rota.weeks.femi[6] = null;
    expect(coverSentence(rota, dana, [kofi, grace], now).text).toBe("This fills Dana's gap. 1 other upcoming shift is still short.");
  });

  it('ignores a short shift that has already started, but does not call the whole week covered', () => {
    const rota = sampleRota();
    rota.weeks.priya[0] = null;
    expect(coverSentence(rota, dana, [kofi, grace], now)).toEqual({ full: true, text: 'every upcoming shift is covered.' });
  });

  it('checks the same things when nobody needs asking', () => {
    const rota = sampleRota();
    rota.weeks.callum[5] = 'E';
    rota.people.forEach((p) => { p.skilled = p.id !== 'dana'; });
    expect(coverSentence(rota, dana, [], now).text).toBe("There are still enough people on without them. 1 other upcoming shift is still short.");
    rota.people.forEach((p) => { p.skilled = false; });
    expect(coverSentence(rota, dana, [], now).text).toMatch(/^Saturday early would still be short of 1 medication-trained person\. \d+ other upcoming shifts are still short\.$/);
  });
});

describe('what the page says about the fewest people', () => {
  it('says how few it takes once everything has been checked', () => {
    expect(minimumSentence(2, [], true)).toBe('The fewest it takes is two people.');
    expect(minimumSentence(2, ['Kofi'], true)).toBe('Keeping the yes from Kofi, the fewest more to ask is two people.');
    expect(minimumSentence(0, [], true)).toBe('No plan works with up to four people.');
    expect(minimumSentence(0, ['Kofi'], true)).toBe('Keeping the yes from Kofi, no plan works with up to four more people.');
  });

  it('claims only one change each if the wider search ran out of time', () => {
    expect(minimumSentence(2, [], false)).toBe('If each person changes one shift, the fewest is two people.');
    expect(minimumSentence(2, ['Kofi'], false)).toBe('Keeping the yes from Kofi, the fewest more to ask is two people, if each changes one shift.');
    expect(minimumSentence(0, [], false)).toBe('No plan works with up to four people changing one shift each.');
  });
});

describe('the choices and the heading above the reasons', () => {
  const rota = sampleRota();
  const answer = (personId: string, days: number[], accepted: Ask[] = [], declined: string[] = []) => {
    const result = repair({ rota, absence: { personId, days }, now, accepted, declined });
    return { size: result.plans[0]?.asks.length, result, heading: whyHeading(rota, result, accepted.length) };
  };

  it('matches an answer of one, two, four and none', () => {
    expect(answer('kofi', [4])).toMatchObject({ size: 1, heading: { title: 'Why not someone else for Friday night?', about: '' } });
    expect(answer('dana', [5])).toMatchObject({ size: 2, heading: { title: "Why isn't one person enough for Saturday early?", about: '' } });
    expect(answer('dana', [5, 6])).toMatchObject({
      size: 4, heading: { title: "Why isn't one person enough?", about: 'These reasons are about Saturday early. Sunday early needs someone too.' },
    });
    expect(answer('grace', [5, 6])).toMatchObject({
      size: undefined, heading: { title: 'Why is there no plan?', about: 'These reasons are about Saturday night. Sunday night needs someone too.' },
    });
  });

  it('names the shift that is short now, which after a yes to a swap is a different one', () => {
    expect(answer('dana', [5], [kofi]).heading.title).toBe('Why not someone else for Friday night?');
    expect(answer('dana', [5], [kofi], ['grace', 'owen']).heading.title).toBe('Why is there no plan for Friday night?');
  });

  it('claims only what was checked', () => {
    const { result } = answer('dana', [5]);
    expect(whyHeading(rota, { ...result, proven: false }, 1).title).toBe("Why isn't one more person changing one shift enough for Saturday early?");
  });

  it('never offers the same people twice', () => {
    for (const days of [[5], [6], [5, 6]]) {
      const { plans, spread } = answer('dana', days).result;
      for (const list of [plans, spread]) {
        const groups = list.map((p) => p.asks.map((a) => a.personId).sort().join());
        expect(new Set(groups).size).toBe(groups.length);
      }
    }
    expect(answer('dana', [5, 6]).result.plans).toHaveLength(1);
  });

  it('falls back to the first plan if the saved choice is no longer there', () => {
    const { result } = answer('dana', [5]);
    expect(showing({ ...newCase(dana), choice: 9 }, result)).toBe(result.plans[0]);
  });
});

describe('the reminder about other weeks', () => {
  const ask = (to: number, from?: number): Ask => ({ personId: 'x', to: { day: to, shiftId: 'E' }, ...(from !== undefined && { from: { day: from, shiftId: 'E' } }) });

  it('is there when a plan changes a Monday, Saturday or Sunday shift, and only then', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((day) => nearAnotherWeek([ask(day)]))).toEqual([true, false, false, false, false, true, true]);
    expect(nearAnotherWeek([ask(2, 6)])).toBe(true);
    expect(nearAnotherWeek([ask(2, 3), ask(1)])).toBe(false);
    expect(nearAnotherWeek([{ ...ask(2), more: { to: [{ day: 5, shiftId: 'E' }], from: [] } }])).toBe(true);
    expect(nearAnotherWeek([])).toBe(false);
  });
});

describe('links the plan has moved on from', () => {
  const rota = sampleRota();
  const key = askKey(grace);
  const open = { ...newCase(dana), manage: 'm', contacted: { [key]: grace }, links: { [key]: { ref: 'g', token: 't' }, [askKey(kofi)]: { ref: 'k', token: 'u' } } };
  const moved = retire(open, [key]);

  it('never count as live again, even if the plan changes back', () => {
    expect(Object.keys(moved.links)).toEqual([askKey(kofi)]);
    expect(moved.retired).toEqual([{ ref: 'g', token: 't', personId: 'grace' }]);
    expect(retire(moved, [key])).toBe(moved);
    expect([askedBefore(open, grace), askedBefore(moved, grace)]).toEqual([false, true]);
  });

  it('are still closed when the plan is dropped', () => {
    expect(linksOf(rota, moved)).toEqual({ manage: 'm', refs: ['k', 'g'], names: ['Kofi', 'Grace'] });
    expect(underWay({ ...newCase(dana), retired: moved.retired })).toBe(true);
    expect([linksOf(rota, null), linksOf(rota, newCase(dana))]).toEqual([null, null]);
  });
});

describe('when one person could take both shifts', () => {
  const rota = pasted(TWO_SHIFTS);
  const [alex, bea, chidi] = ['Alex', 'Bea', 'Chidi'].map((n) => idOf(rota, n));
  const absence = { personId: alex, days: [5, 6] };
  const result = repair({ rota, absence, now });
  const both = (personId: string): Ask => ({ personId, to: { day: 5, shiftId: 'E' }, more: { to: [{ day: 6, shiftId: 'E' }], from: [] } });

  it('offers that person, and also two people for one shift each', () => {
    expect(result.plans.map((p) => p.asks)).toEqual([[both(bea)], [both(chidi)]]);
    expect(result.spread[0].asks.map((a) => [a.personId, a.to.day, a.more]).sort()).toEqual([[bea, 5, undefined], [chidi, 6, undefined]].sort());
    expect(applyPlan(rota, absence, [both(bea)]).weeks[bea]).toEqual([null, null, null, null, null, 'E', 'E']);
  });

  it('says what each choice asks', () => {
    expect(tradeOff(rota, result, result.plans[0])).toEqual({
      text: 'This asks Bea to change more than one shift. You could spread it out instead.', other: 'Ask Bea and Chidi for one shift each',
    });
    expect(tradeOff(rota, result, result.spread[0])).toEqual({
      text: 'This asks for one shift each. Bea could do it alone, by changing more than one shift.', other: 'Ask only Bea',
    });
    expect(tradeOff(sampleRota(), repair({ rota: sampleRota(), absence: dana, now }), { asks: [], burden: 0 })).toBeNull();
  });

  it('never gives a reason why somebody can\'t, when they can', () => {
    expect(whyNotAlone({ rota, absence, now })).toEqual([]);
  });

  it('asks Chidi for both once Bea says no, and says the new message replaces the old one', () => {
    const one: Ask = { personId: chidi, to: { day: 6, shiftId: 'E' } };
    const c = { ...newCase(absence), spread: true, contacted: { [askKey(one)]: one }, out: { [bea]: 'no' as const } };
    const next = repair({ rota, absence, now, declined: [bea], prefer: Object.keys(c.contacted) });
    expect(offered(c, next)[0].asks).toEqual([both(chidi)]);
    expect(strandedAsks(c, [both(chidi)])).toEqual([]);
    expect([askedBefore(c, both(chidi)), askedBefore(c, one)]).toEqual([true, false]);
    expect(askMessage(rota, both(chidi), false, undefined, true)).toMatch(/^Hi Chidi, it's .+\. This replaces my last message\. Could you work Saturday .+ and Sunday .+\?/);
  });

  it('sends one message with every change in it', () => {
    const swap: Ask = { ...both(bea), from: { day: 3, shiftId: 'L' } };
    expect(askMessage(rota, swap, false)).toMatch(/Could you work Saturday \d+ \w+, early \(07:00 to 15:00\) and Sunday \d+ \w+, early \(07:00 to 15:00\) instead of Thursday \d+ \w+, late \(14:00 to 22:00\)\? It's fine to say no\. Please keep to your usual shifts until I confirm\./);
    expect(notesFor(rota, { ...newCase(absence), accepted: [swap] }, [swap])[0].text).toMatch(/you're working Saturday .+ and Sunday .+\. You're no longer working Thursday/);
    expect(notesFor(rota, { ...newCase(absence), accepted: [swap] }, [])[0].text).toMatch(/not needed for the shifts I messaged you about/);
  });
});

describe('what fits on a reply link', () => {
  const rota = { ...sampleRota(new Date(2026, 11, 25)) };
  const slots = (n: number, shiftId = 'N') => Array.from({ length: n }, (_, day) => ({ day, shiftId }));

  it('gives one shift in full and shortens several, always within the 80 characters the database allows', () => {
    expect(linkLabel(rota, [{ day: 5, shiftId: 'E' }])).toBe('Saturday 26 December, early (07:00 to 15:00)');
    expect(linkLabel(rota, [{ day: 5, shiftId: 'E' }, { day: 6, shiftId: 'E' }])).toBe('Sat 26 Dec early 07:00 to 15:00 and Sun 27 Dec early 07:00 to 15:00');
    expect(linkLabel(rota, slots(3))).toBe('Mon 21 Dec night 21:45, Tue 22 Dec night 21:45 and Wed 23 Dec night 21:45');
    expect(linkLabel(rota, slots(4))).toBe('Mon 21 Dec night, Tue 22 Dec night, Wed 23 Dec night and Thu 24 Dec night');
    for (const n of [1, 2, 3, 4]) expect(linkLabel(rota, slots(n))!.length).toBeLessThanOrEqual(80);
  });

  it('gives up on the link, not the message, when the list is too long', () => {
    expect(linkLabel(rota, slots(6))).toBeNull();
    const long = { ...rota, shifts: rota.shifts.map((s) => ({ ...s, name: 'Twilight mid' })) };
    expect(linkLabel(long, slots(2))!.length).toBeLessThanOrEqual(80);
  });
});

describe('a dead end after somebody said yes', () => {
  const rota = sampleRota();
  const stuck = { ...newCase(dana), accepted: [kofi], out: { grace: 'no' as const, owen: 'no' as const } };

  it('has no plan left, and keeping the swap moves the gap to Friday night', () => {
    expect(repair({ rota, absence: dana, now, accepted: [kofi], declined: ['grace', 'owen'] }).plans).toEqual([]);
    expect(gapsAfter(rota, dana, [kofi])).toEqual([{ slot: { day: 4, shiftId: 'N' }, people: 1, skilled: 0 }]);
    expect(gapsAfter(rota, dana, [])).toEqual([{ slot: { day: 5, shiftId: 'E' }, people: 1, skilled: 1 }]);
  });

  it('offers both endings, with the one that changes nobody\'s shift first', () => {
    expect(leavingShort(rota, dana, [kofi])).toEqual([
      { working: [], text: 'Leave Saturday early short, and keep Kofi on Friday night' },
      { working: [kofi], text: "Keep Kofi's swap. Friday night will be short instead" },
    ]);
  });

  it('puts a yes that only helps first', () => {
    const extra: Ask = { personId: 'priya', to: { day: 6, shiftId: 'E' } };
    const both = { personId: 'dana', days: [5, 6] };
    const [first, second] = leavingShort(rota, both, [extra]);
    expect(first).toEqual({ working: [extra], text: "Keep Priya's extra shift. Saturday early will still be short" });
    expect(second).toEqual({ working: [], text: "Leave Saturday early and Sunday early short, and change nobody's shift" });
  });

  it('tells Kofi the truth either way', () => {
    expect(notesFor(rota, stuck, [])).toEqual([{ name: 'Kofi', text: expect.stringMatching(/^Hi Kofi, you're not needed for the shift I messaged you about/) }]);
    expect(notesFor(rota, stuck, [kofi])).toEqual([{ name: 'Kofi', text: expect.stringMatching(/It's confirmed/) }]);
    expect(applyPlan(rota, dana, []).weeks.kofi[4]).toBe('N');
  });
});
