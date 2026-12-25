import { describe, expect, it } from 'vitest';
import { coverSentence, leavingShort, minimumSentence } from '../src/cover';
import { sampleRota } from '../src/engine/sample';
import { applyPlan, gapsAfter, repair } from '../src/engine/solve';
import type { Absence, Ask } from '../src/engine/types';
import { newCase, notesFor } from '../src/store';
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
  it('claims only what was searched: one change each', () => {
    expect(minimumSentence(2, [])).toBe('If each person changes one shift, the fewest is two people.');
    expect(minimumSentence(2, ['Kofi'])).toBe('Keeping the yes from Kofi, the fewest more to ask is two people, if each changes one shift.');
    expect(minimumSentence(0, [])).toBe('No plan works with up to four people changing one shift each.');
    expect(minimumSentence(0, ['Kofi'])).toBe('Keeping the yes from Kofi, no plan works with up to four more people changing one shift each.');
  });

  it('still asks two people where one could do both shifts, which is why the wording is limited', () => {
    const rota = pasted(TWO_SHIFTS);
    const plans = repair({ rota, absence: { personId: idOf(rota, 'Alex'), days: [5, 6] }, now }).plans;
    expect(plans[0].asks).toHaveLength(2);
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
