import { expect, it } from 'vitest';
import { plainPage } from '../src/plain-page';

it('the plain page tells the whole example, and stays true in any week', () => {
  const page = plainPage();
  const text = page.replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/\s+/g, ' ');
  for (const part of ['Ask two people', 'Swap Friday night for Saturday early.', 'The fewest it takes is two people. If Kofi and Grace say yes, every shift is covered.', 'could swap, but that leaves Friday night short', "Why isn't one person enough for Saturday early?", 'Check rest against the week before or after.']) {
    expect(text).toContain(part);
  }
  expect(page.match(/<ul>.*<\/ul>/)![0].match(/<li>/g)).toHaveLength(3);
  expect(text).not.toMatch(/\d (January|February|March|April|May|June|July|August|September|October|November|December)|202\d/);
});
