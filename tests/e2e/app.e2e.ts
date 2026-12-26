import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, type Page, expect, test } from '@playwright/test';
import { SHORT_TEAM, TWO_SHIFTS } from '../fixtures';

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  // In WebKit, Playwright's own screenshot styles are refused by the content policy. The app's styles are all in its CSS file.
  page.on('console', (m) => m.type() === 'error' && !/^Refused to apply a stylesheet/.test(m.text()) && errors.push(m.text()));
});

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
const begin = async (page: Page) => {
  await page.goto('/');
  await button(page, 'Find out who to ask').click();
  await expect(heading(page, 'Ask two people')).toBeVisible();
};
const settle = async (page: Page) => {
  await button(page, 'Kofi said yes').click();
  await button(page, 'Grace said yes').click();
  await button(page, 'Update the rota').click();
  await expect(heading(page, "The rota's updated")).toBeVisible();
};
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/${test.info().project.name}-${name}.png`, fullPage: true, animations: 'disabled' });
/** Automated checks only find some accessibility problems, but the ones they find are real. */
const checkAccess = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
};
const pasteRota = async (page: Page, text: string) => {
  await page.goto('/');
  await button(page, 'Use your own rota').click();
  await button(page, /^Paste a rota/).click();
  await page.getByLabel(/Copy it from your spreadsheet/).fill(text);
  await button(page, 'Use this rota').click();
};
const nameWorkplace = async (page: Page) => {
  await page.getByLabel(/What's your workplace called/).fill('Fern Court');
  await button(page, 'Show the messages').click();
};
const useOffice = (context: BrowserContext, tone: string) => context.addInitScript((chosen) => {
  localStorage.setItem('shiftle:look', 'office');
  localStorage.setItem('shiftle:tone', chosen);
}, tone);
const guess = (page: Page) => page.getByRole('region', { name: 'It looks like you need this many people. Is that right?' });

test('a first visitor fixes the example, tells people, and it survives a reload', async ({ page }) => {
  await page.goto('/');
  await shot(page, '1-home');
  await begin(page);
  await expect(page.getByText('The fewest it takes is two people.')).toBeVisible();
  await expect(page.getByText('That makes 38 of 40 hours this week, with 3 days in a row.')).toBeVisible();
  await page.getByText("Why isn't one person enough for Saturday early?").click();
  await shot(page, '2-plan');
  await settle(page);
  await page.reload();
  await expect(page.getByText(/^Thank you, Kofi\. It's confirmed/)).toBeVisible();
  await shot(page, '6-tell-people');
  await button(page, "I've told everyone").click();
  await expect(button(page, /^Early, Kofi, Saturday/)).toBeVisible();
  await expect(button(page, /, Dana, Saturday/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

const screens: Record<string, (page: Page) => Promise<unknown>> = {
  'the example': (page) => page.goto('/'),
  'the plan': async (page) => {
    await begin(page);
    await page.getByText("Why isn't one person enough for Saturday early?").click();
    await button(page, "Don't ask Grace this time").click();
  },
  'telling people': async (page) => { await begin(page); await settle(page); },
  'setting up, with a mistake': (page) => pasteRota(page, 'Sam\tE\tQ'),
  'the reply page': async (page) => {
    await begin(page);
    await button(page, 'Add yes or no links').click();
    const href = await page.getByRole('link', { name: 'See what Kofi sees' }).getAttribute('href');
    await page.goto(href!);
    await expect(heading(page, 'Kofi, could you help?')).toBeVisible();
    await checkAccess(page);
    await button(page, 'Yes, I can').click();
    await expect(heading(page, 'Thank you, Kofi')).toBeVisible();
  },
};
for (const [name, open] of Object.entries(screens)) {
  test(`accessibility scan: ${name}`, async ({ page }) => {
    await open(page);
    await checkAccess(page);
  });
}

test('shifts that stay short are never called covered', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 25, 18, 40));
  await pasteRota(page, SHORT_TEAM);
  // Set the example's stricter rules by hand: 3, 3 and 2 people every day, one of them with a skill.
  await button(page, 'Change it').click();
  await expect(heading(page, 'Shifts')).toBeFocused();
  await page.getByLabel(/A skill some shifts must have/).fill('medication-trained');
  for (const [shift, need] of [['Early', '3'], ['Late', '3'], ['Night', '2']]) {
    await page.getByLabel(`${shift}, people needed`).fill(need);
    await page.getByLabel(`${shift}, medication-trained people needed`).fill('1');
    for (const off of await page.locator(`button[aria-label*="${shift} runs on"][aria-pressed="false"]`).all().then((all) => all.reverse())) await off.click();
  }
  await button(page, 'Done').click();
  await expect(guess(page)).toHaveCount(0);
  await expect(page.getByText(/^Already short:/)).toBeVisible();
  await button(page, /^Early, Alex, Saturday/).click();
  const truth = page.getByText('This puts Saturday early back to 2 people. Your rules ask for 3, including 1 medication-trained. 6 other upcoming shifts are still short.');
  await expect(heading(page, 'Ask one person')).toBeVisible();
  await expect(truth).toBeVisible();
  await expect(page.getByText(/^Already short:/)).toBeVisible();
  await button(page, 'Dee said yes').click();
  await expect(heading(page, 'Everyone said yes')).toBeVisible();
  await expect(truth).toBeVisible();
  await expect(page.getByText(/every (upcoming )?shift is covered/)).toHaveCount(0);
  await checkAccess(page);
});

test('one person can take several shifts, or the manager can spread them out', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 25, 18, 40));
  await pasteRota(page, TWO_SHIFTS);
  await button(page, "Yes, that's right").click();
  await button(page, /^Early, Alex, Saturday/).click();
  await page.getByLabel('Sunday early').check();
  await expect(heading(page, 'Ask one person')).toBeVisible();
  await nameWorkplace(page);
  await expect(page.getByText('This asks Bea to change more than one shift. You could spread it out instead.')).toBeVisible();
  await expect(page.getByText('Work Saturday early and Sunday early.', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Why /)).toHaveCount(0); // Chidi could too, and is offered below.
  await expect(button(page, 'Ask Chidi')).toBeVisible();
  await checkAccess(page);
  await shot(page, '8-both-shifts');

  await button(page, 'Ask Bea and Chidi for one shift each').click();
  await expect(heading(page, 'Ask two people')).toBeFocused();
  await expect(page.getByText('This asks for one shift each. Bea could do it alone, by changing more than one shift.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/fewest it takes|enough\?/);
  await shot(page, '8-spread-out');
  await button(page, 'Ask only Bea').click();
  await expect(heading(page, 'Ask one person')).toBeFocused();
  expect(errors).toEqual([]);
});

test('one person can agree to several shifts on one link', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 25, 18, 40));
  await pasteRota(page, TWO_SHIFTS);
  await button(page, "Yes, that's right").click();
  await button(page, /^Early, Alex, Saturday/).click();
  await page.getByLabel('Sunday early').check();
  await nameWorkplace(page);
  await button(page, 'Add a yes or no link').click();
  const phone = await context.newPage();
  await phone.goto((await page.getByRole('link', { name: 'See what Bea sees' }).getAttribute('href'))!);
  await expect(phone.getByText('Sat 26 Dec early 07:00 to 15:00 and Sun 27 Dec early 07:00 to 15:00')).toBeVisible();
  await shot(phone, '8-reply');
  await button(phone, 'Yes, I can').click();
  await expect(heading(page, 'Everyone said yes')).toBeVisible();
  await button(page, 'Update the rota').click();
  await expect(button(page, /^Early, Bea, Saturday/)).toBeVisible();
  await expect(button(page, /^Early, Bea, Sunday/)).toBeVisible();
  await phone.reload();
  await expect(heading(phone, "It's confirmed. Thank you.")).toBeVisible();
  expect(errors).toEqual([]);
});

test('someone asked for one shift is told when the request changes', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 25, 18, 40));
  await pasteRota(page, TWO_SHIFTS);
  await button(page, "Yes, that's right").click();
  await button(page, /^Early, Alex, Saturday/).click();
  await page.getByLabel('Sunday early').check();
  await button(page, 'Ask Bea and Chidi for one shift each').click();
  await nameWorkplace(page);
  await button(page, 'Copy message to Chidi').click();
  await button(page, 'Bea said no').click();
  await expect(heading(page, 'Ask one person')).toBeVisible();
  await expect(page.getByText(/This replaces my last message\. Could you work Saturday/)).toBeVisible();
  await expect(page.getByText(/You won't need/)).toHaveCount(0);
});

for (const keep of [false, true]) test(`a dead end names the shift that is left short: ${keep ? 'keeping the swap' : 'changing nobody'}`, async ({ page, context }) => {
  await begin(page);
  await button(page, 'Add yes or no links').click();
  const link = await page.getByRole('link', { name: 'See what Kofi sees' }).getAttribute('href');
  await button(page, 'Kofi said yes').click();
  await button(page, 'Grace said no').click();
  await button(page, 'Owen said no').click();
  await expect(heading(page, 'No plan found')).toBeVisible();
  await expect(page.getByText(/^Keeping the yes from Kofi, no plan works/)).toBeVisible();
  const endings = page.getByRole('group', { name: 'If you stop here' }).getByRole('button');
  await expect(endings).toHaveText(['Leave Saturday early short, and keep Kofi on Friday night', "Keep Kofi's swap. Friday night will be short instead"]);
  await checkAccess(page);
  await shot(page, '7-dead-end');
  await endings.nth(keep ? 1 : 0).click();

  await expect(heading(page, `Dana is marked away. ${keep ? 'Friday night' : 'Saturday early'} is short.`)).toBeFocused();
  await expect(page.getByText(`Already short: ${keep ? 'Friday night' : 'Saturday early'}.`)).toBeVisible();
  await expect(button(page, /^Night, Kofi, Friday/)).toHaveCount(keep ? 0 : 1);
  await expect(button(page, /^Early, Kofi, Saturday/)).toHaveCount(keep ? 1 : 0);
  await expect(page.getByText(keep ? /^Thank you, Kofi\. It's confirmed/ : /^Hi Kofi, you're not needed for the shift/)).toBeVisible();
  const phone = await context.newPage();
  await phone.goto(link!);
  await expect(heading(phone, keep ? "It's confirmed. Thank you." : "You're not needed for this any more")).toBeVisible();
  expect(errors).toEqual([]);
});

/** Adds links to the example's plan and opens both, the way Kofi and Grace would. */
const sendLinks = async (page: Page, context: BrowserContext) => {
  await begin(page);
  await button(page, 'Add yes or no links').click();
  const open = async (name: string) => {
    const phone = await context.newPage();
    await phone.goto((await page.getByRole('link', { name: `See what ${name} sees` }).getAttribute('href'))!);
    await expect(heading(phone, `${name}, could you help?`)).toBeVisible();
    return phone;
  };
  return { kofi: await open('Kofi'), grace: await open('Grace') };
};
const NOT_NEEDED = "You're not needed for this any more";
/** A link is closed in the background, so look again until it says so. */
const says = (phone: Page, title: string) => expect(async () => {
  await phone.reload();
  await expect(heading(phone, title)).toBeVisible({ timeout: 2000 });
}).toPass({ timeout: 12_000 });

test('dropping a plan tells everyone with a link, including someone who said yes', async ({ page, context }) => {
  const { kofi, grace } = await sendLinks(page, context);
  await button(kofi, 'Yes, I can').click();
  await expect(heading(kofi, 'Thank you, Kofi')).toBeVisible();
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); return d.accept(); });
  await button(page, 'Use your own rota').click();
  expect(asked).toMatch(/covering for Dana\. Their links will say they're not needed, but you'll have to tell anyone you've messaged\./);
  await says(kofi, NOT_NEEDED);
  await expect(kofi.getByText('Thank you for saying yes.')).toBeVisible();
  await says(grace, NOT_NEEDED);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('if the links of a dropped plan can\'t be updated, the manager hears about it and can try again', async ({ page, context }) => {
  const { grace } = await sendLinks(page, context);
  await page.route('**/rpc/stand_down_request', (route) => route.abort());
  page.once('dialog', (d) => d.accept());
  await button(page, 'Use your own rota').click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText("We couldn't update the links for Kofi and Grace, so they may be out of date. Let them know they're not needed.");
  await checkAccess(page);
  await shot(page, '10-links-behind');
  await page.unroute('**/rpc/stand_down_request');
  await button(page, 'Try again').click();
  await expect(alert).toHaveCount(0);
  await says(grace, NOT_NEEDED);
});

test('a no given in person is thanked on the link, and a plan that changes back needs a new link', async ({ page, context }) => {
  const { kofi, grace } = await sendLinks(page, context);
  await button(page, 'No answer from Grace, try someone else').click();
  await says(grace, NOT_NEEDED);
  await button(page, 'Undo for Grace').click();
  await expect(heading(page, 'Grace')).toBeVisible();
  // The old link is closed for good, so the app must not wait for an answer on it.
  await expect(page.getByText('Waiting for Grace.')).toHaveCount(0);
  await button(page, 'Add a yes or no link').click();
  await grace.goto((await page.getByRole('link', { name: 'See what Grace sees' }).getAttribute('href'))!);
  await expect(heading(grace, 'Grace, could you help?')).toBeVisible();

  await button(page, 'Kofi said no').click();
  await says(kofi, 'Thanks for letting us know');
  await expect(kofi.getByText(/keep to your usual shifts\. If that's wrong, or you change your mind, tell Larkfield House directly\./)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a link that cannot be closed yet is tried again until it is', async ({ page, context }) => {
  await page.clock.install();
  const { grace } = await sendLinks(page, context);
  await page.route('**/rpc/withdraw_asks', (route) => route.abort());
  await button(page, 'No answer from Grace, try someone else').click();
  const behind = page.getByText("We can't update the links for Grace right now, so they may still ask for an answer. We'll keep trying.");
  await expect(behind).toBeVisible();
  await page.unroute('**/rpc/withdraw_asks');
  await page.clock.fastForward(15_000);
  await expect(behind).toHaveCount(0);
  await says(grace, NOT_NEEDED);
});

test('opening another link in the same tab shows the other person', async ({ page, context }) => {
  const { kofi, grace } = await sendLinks(page, context);
  const hash = new URL(grace.url()).hash;
  await kofi.evaluate((to) => { location.hash = to; }, hash);
  await expect(heading(kofi, 'Grace, could you help?')).toBeVisible();
  await expect(kofi.locator('main')).not.toContainText('Kofi');
  await button(kofi, "No, I can't").click();
  await expect(heading(kofi, 'Thanks for letting us know')).toBeVisible();
  await expect(page.getByText('Grace said no. Undo')).toBeVisible({ timeout: 12_000 });
});

test('undoing a confirmed change tells the people who thought they were working', async ({ page, context }) => {
  const { kofi } = await sendLinks(page, context);
  await settle(page);
  await says(kofi, "It's confirmed. Thank you.");
  await button(page, 'Undo the rota change').click();
  await expect(heading(page, 'The rota is back as it was')).toBeFocused();
  await expect(page.getByText(/^Hi Kofi, you're not needed for the shift I messaged you about/)).toBeVisible();
  await expect(button(page, /^Early, Dana, Saturday/)).toBeVisible();
  await says(kofi, NOT_NEEDED);
});

test('links that ran out before the plan was confirmed are not trusted to say so', async ({ page }) => {
  await begin(page);
  await button(page, 'Add yes or no links').click();
  await expect(page.getByRole('link', { name: 'See what Kofi sees' })).toBeVisible();
  // Expired links are deleted, and then there is no request to confirm. The database still answers "true".
  await page.route('**/rpc/request_status', (route) => route.fulfill({ json: null, headers: { 'access-control-allow-origin': '*' } }));
  await settle(page);
  await expect(page.getByText("We couldn't update the links for Kofi and Grace, so they may not say it's confirmed. These messages will.")).toBeVisible();
  await checkAccess(page);
});

test('two days off: no group of people is offered twice, and the reasons name their shift', async ({ page }) => {
  await begin(page);
  await expect(page.getByText('Check rest against the week before or after. This rota covers one week.')).toBeVisible();
  await page.getByLabel('Sunday early').check();
  await expect(heading(page, 'Ask four people')).toBeVisible();
  await expect(heading(page, 'Or, just as few')).toHaveCount(0);
  await page.getByText("Why isn't one person enough?").click();
  await expect(page.getByText('These reasons are about Saturday early. Sunday early needs someone too.')).toBeVisible();
  await checkAccess(page);
  await shot(page, '10-four-people');
  await page.getByLabel('Sunday early').uncheck();
  await button(page, 'Kofi said yes').click();
  await expect(page.getByText('Why not someone else for Friday night?')).toBeVisible();
});

test('a plan in the middle of the week has no reminder about other weeks', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 21, 6, 0));
  await pasteRota(page, 'Alex\t\t\tE\t\t\t\t\nBea\t\t\t\t\t\t\t');
  await button(page, "Yes, that's right").click();
  await button(page, /^Early, Alex, Wednesday/).click();
  await expect(heading(page, 'Ask one person')).toBeVisible();
  await expect(page.getByText(/^Check rest against/)).toHaveCount(0);
});

test('undo puts the rota back', async ({ page }) => {
  await begin(page);
  await settle(page);
  await button(page, 'Undo the rota change').click();
  await expect(button(page, /^Early, Dana, Saturday/)).toBeVisible();
});

test('a slip can be undone, and no answer is not a no', async ({ page }) => {
  await begin(page);
  await button(page, 'Kofi said no').click();
  await expect(page.getByText('Kofi said no. Undo')).toBeVisible();
  await expect(heading(page, 'Hana')).toBeVisible();
  await button(page, 'Undo for Kofi').click();
  await expect(heading(page, 'Kofi')).toBeVisible();

  await button(page, "Don't ask Grace this time").click();
  await expect(page.getByText('Not asking Grace. Undo')).toBeVisible();
  await button(page, 'Undo for Grace').click();

  await button(page, 'Kofi said yes').click();
  await expect(heading(page, 'Ask one more person')).toBeFocused();
  await button(page, "Undo Kofi's yes").click();
  await expect(heading(page, 'Ask two people')).toBeVisible();
});

test('people already messaged are never dropped without a word', async ({ page, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await begin(page);
  await button(page, 'Copy message to Grace').click();
  await expect(page.getByText('Copied. Paste it into a text or chat.')).toBeVisible();
  // WebKit never lets a test read the clipboard.
  if (browserName !== 'webkit') expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Hi Grace, it's Larkfield House\. .*It's fine to say no\./);

  page.once('dialog', (d) => d.dismiss());
  await button(page, 'Use your own rota').click();
  await expect(heading(page, 'Ask two people')).toBeVisible();

  await button(page, 'No answer from Grace, try someone else').click();
  await expect(page.getByText("You won't need Grace after all.")).toBeVisible();
  await button(page, 'Kofi said yes').click();
  await button(page, 'Owen said yes').click();
  await button(page, 'Update the rota').click();
  await expect(page.getByText(/^Hi Grace, you're not needed for the shift I messaged you about/)).toBeVisible();
});

test('reply links: a yes arrives, a no re-plans and keeps the yes, then everyone is told', async ({ page, context }) => {
  // It waits for two rounds of checking for replies, which can take 12 seconds each.
  test.setTimeout(45_000);
  const sent: string[] = [];
  page.on('request', (r) => r.url().includes('/rest/') && sent.push(r.postData() ?? ''));
  await begin(page);
  await button(page, 'Add yes or no links').click();
  const links = page.getByRole('link', { name: /^See what/ });
  await expect(links).toHaveCount(2);
  expect(sent.join()).not.toMatch(/dana/i);
  const [kofi, grace] = await links.evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));

  const phone = await context.newPage();
  await phone.goto(kofi);
  await expect(heading(phone, 'Kofi, could you help?')).toBeVisible();
  await expect(phone.getByText('Dana')).toHaveCount(0);
  await shot(phone, '3-reply');
  await button(phone, 'Yes, I can').click();
  await expect(heading(phone, 'Thank you, Kofi')).toBeVisible();

  const second = await context.newPage();
  await second.goto(grace);
  await button(second, "No, I can't").click();
  await expect(second.getByText("That's completely fine.")).toBeVisible();

  await page.bringToFront();
  await expect(page.getByText('said yes', { exact: true })).toBeVisible({ timeout: 12_000 });
  await expect(heading(page, 'Ask one more person')).toBeVisible({ timeout: 12_000 });
  await shot(page, '4-replan');
  await button(page, 'Add a yes or no link').click();
  await expect(links).toHaveCount(1);
  await button(page, 'Owen said yes').click();
  await button(page, 'Update the rota').click();
  await expect(heading(page, "The rota's updated")).toBeVisible();
  await phone.reload();
  await expect(heading(phone, "It's confirmed. Thank you.")).toBeVisible();
  expect(errors).toEqual([]);
});

test('a yes taken back is caught before the rota changes', async ({ page, context }) => {
  await begin(page);
  await button(page, 'Add yes or no links').click();
  const kofi = await page.getByRole('link', { name: 'See what Kofi sees' }).getAttribute('href');
  await button(page, 'Kofi said yes').click();
  await button(page, 'Grace said yes').click();
  // Hold back the regular check, so only the last one, on pressing the button, can catch it.
  let confirming = false;
  page.on('request', (r) => { confirming ||= r.url().endsWith('/rpc/confirm_request'); });
  await page.route('**/rpc/request_status', (route) => (confirming ? route.continue() : route.abort()));
  const phone = await context.newPage();
  await phone.goto(kofi!);
  await button(phone, 'Yes, I can').click();
  await button(phone, "Sorry, I can't after all").click();
  await expect(phone.getByText("That's completely fine.")).toBeVisible();
  await button(page, 'Update the rota').click();
  await expect(page.getByText('Kofi said no. Undo')).toBeVisible();
  await expect(heading(page, "The rota's updated")).toHaveCount(0);
});

test('someone who agrees in person still sees the truth on their link', async ({ page, context }) => {
  await begin(page);
  await button(page, 'Add yes or no links').click();
  const grace = await page.getByRole('link', { name: 'See what Grace sees' }).getAttribute('href');
  await settle(page);
  const phone = await context.newPage();
  await phone.goto(grace!);
  await expect(heading(phone, "It's confirmed. Thank you.")).toBeVisible();
  await expect(phone.getByText("You're working")).toBeVisible();
});

test('still works when the reply service is down', async ({ page }) => {
  await page.route('**/rest/**', (route) => route.abort());
  await begin(page);
  await button(page, 'Add yes or no links').click();
  await expect(page.getByText("Links aren't working right now.")).toBeVisible({ timeout: 20_000 });
  await settle(page);
});

test('a page left open stops checking for replies, and starts again when someone comes back', async ({ page }) => {
  await page.clock.install();
  let checks = 0;
  page.on('request', (r) => r.url().endsWith('/rest/rpc/request_status') && checks++);
  await begin(page);
  await button(page, 'Add yes or no links').click();
  await expect(page.getByText('Waiting for Kofi.')).toBeVisible();
  await page.clock.fastForward('31:00');
  await expect(page.getByText('Paused checking for replies.').first()).toBeVisible();
  const before = checks;
  await page.clock.fastForward('10:00');
  expect(checks).toBe(before);
  await page.getByText('Paused checking for replies.').first().click();
  await expect(page.getByText('Waiting for Kofi.')).toBeVisible();
  await expect.poll(() => checks).toBeGreaterThan(before);
});

test('a broken link explains itself', async ({ page }) => {
  for (const hash of ['', '#nonsense', `#${'a'.repeat(64)}`]) {
    await page.goto('about:blank');
    await page.goto(`/reply${hash}`);
    await expect(heading(page, "This link doesn't work any more")).toBeVisible();
  }
});

test('a manager brings their own rota, and mistakes are explained', async ({ page }) => {
  await pasteRota(page, 'Sam\tE\tQ');
  await shot(page, '5-setup');
  await expect(page.getByText(`Sam, Tue: "Q" isn't one of your shift codes.`)).toBeVisible();
  await page.getByLabel(/Copy it from your spreadsheet/).fill('Name,Mon,Tue,Wed,Thu,Fri,Sat,Sun\nSam,E,E,L,,,N,N\nAlex,off,L,E,E,AL,,');
  await button(page, 'Use this rota').click();
  await expect(page.getByText('Your rota is in, with 2 people.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('rowheader', { name: 'Alex' })).toBeVisible();
  await expect(page.getByText('An example.')).toHaveCount(0);
  await expect(heading(page, 'Your rota')).toBeVisible();
  await expect(guess(page)).toBeVisible(); // A guess stays a question until it's answered.
  await button(page, 'Edit your rota').click();
  await expect(page.getByLabel('Alex, Friday')).toHaveValue('away');
  expect(errors).toEqual([]);
});

test('starting your own rota shows three choices, and then one box', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Use your own rota').click();
  await expect(page.getByRole('table')).toHaveCount(0); // No grid of menus before there's a rota.
  await expect(heading(page, 'How would you like to start?')).toBeFocused();
  await checkAccess(page);
  await shot(page, '9-start');
  await button(page, /^Paste a rota/).click();
  await expect(page.getByLabel(/Copy it from your spreadsheet/)).toBeFocused();
  await checkAccess(page);
  await shot(page, '9-paste');
  expect(errors).toEqual([]);
});

test('a pasted rota gives a true answer straight away', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 25, 18, 40));
  await pasteRota(page, SHORT_TEAM);
  await expect(guess(page).getByRole('heading')).toBeFocused();
  await expect(guess(page).getByRole('listitem')).toHaveText([
    'Early 1 person07:00 to 15:00 Every day', 'Late 1 person14:00 to 22:00 Monday and Tuesday', 'Night 1 person21:45 to 07:15 Wednesday, Friday and Saturday',
  ]);
  await expect(guess(page)).toContainText('The week starts on Monday 21 December.');
  await expect(page.getByText(/^Already short|medication|Larkfield/)).toHaveCount(0);
  await checkAccess(page);
  await shot(page, '9-guess');
  await button(page, "Yes, that's right").click();
  await expect(guess(page)).toHaveCount(0);

  await button(page, /^Early, Alex, Saturday/).click();
  await expect(heading(page, "You don't need to ask anyone")).toBeVisible();
  await expect(page.getByText('There are still enough people on without them.', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the first message waits for the workplace's name", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 25, 18, 40));
  await pasteRota(page, SHORT_TEAM);
  await button(page, "Yes, that's right").click();
  await button(page, /^Night, Bea, Saturday/).click();
  await expect(heading(page, /^Ask/)).toBeVisible();
  await expect(page.getByRole('blockquote')).toHaveCount(0);
  await expect(button(page, /yes or no link/)).toHaveCount(0);
  await checkAccess(page);
  await shot(page, '9-name');
  await nameWorkplace(page);
  await expect(page.getByText(/^Hi \w+, it's Fern Court\./).first()).toBeVisible();
  await expect(heading(page, 'Fern Court')).toBeVisible();
  expect(errors).toEqual([]);
});

test('an unanswered guess is never hidden, and undoing a paste keeps the text', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 25, 18, 40));
  await pasteRota(page, SHORT_TEAM);
  await button(page, /^Early, Alex, Saturday/).click();
  await expect(page.getByText(/^Not checked yet: 1 on the early, 1 on the late and 1 on the night, worked out from your rota\./)).toBeVisible();
  await button(page, 'Alex can work after all').click();
  await button(page, 'Undo').click();
  await expect(page.getByLabel(/Copy it from your spreadsheet/)).toHaveValue(SHORT_TEAM);
  await button(page, 'Back to the example').click();
  await expect(heading(page, "It's Friday evening. Dana can't work tomorrow.")).toBeVisible();
});

test("looking at the example keeps the manager's own rota, and a plan in progress", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 25, 18, 40));
  await pasteRota(page, TWO_SHIFTS);
  await button(page, "Yes, that's right").click();
  await button(page, /^Early, Alex, Saturday/).click();
  await button(page, 'Bea said no').click();
  await button(page, 'See the example').click();
  await expect(heading(page, "It's Friday evening. Dana can't work tomorrow.")).toBeVisible();
  await begin(page); // Reloads the page, so this also checks that it's stored.
  await button(page, 'Back to your rota').click();
  await expect(page.getByText('Bea said no. Undo')).toBeVisible();
  await expect(page.getByRole('rowheader')).toHaveCount(3);

  page.once('dialog', (d) => d.accept());
  await button(page, 'Settings').click();
  await button(page, 'Delete my rota from this browser').click();
  await button(page, 'Back to the rota').click();
  await expect(button(page, 'Use your own rota')).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Chidi');
});

test('a shift on a day the rules leave out is pointed out', async ({ page }) => {
  await pasteRota(page, SHORT_TEAM);
  await button(page, "Yes, that's right").click();
  await button(page, 'Edit your rota').click();
  await page.getByLabel('Dee, Saturday').selectOption({ label: 'Late' });
  await expect(page.getByText(/Your rules say there's no Saturday late, but someone is on it\./)).toBeVisible();
  await button(page, 'Sa: Late runs on Saturdays').click();
  await expect(page.getByText(/Your rules say/)).toHaveCount(0);
  await expect(page.getByText(/^Already short/)).toHaveCount(0);
});

test('starting empty can be undone, and removing a person asks first', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Use your own rota').click();
  await button(page, /^Start empty/).click();
  await expect(page.getByRole('rowheader')).toHaveCount(1);
  await expect(page.getByText(/^Already short/)).toHaveCount(0);
  await checkAccess(page);
  await button(page, 'Add a person').click();
  await expect(page.getByLabel('Name', { exact: true }).last()).toBeFocused();
  page.once('dialog', (d) => d.dismiss());
  await button(page, 'Remove New person').click();
  await expect(page.getByRole('rowheader')).toHaveCount(2);
  await button(page, 'Undo').click();
  await button(page, /^Edit the example/).click();
  await expect(heading(page, 'Edit the example')).toBeVisible();
  await expect(page.getByRole('rowheader')).toHaveCount(14);
});

test('the whole plan works from the keyboard', async ({ page }) => {
  await page.goto('/');
  await button(page, /^Early, Dana, Saturday/).focus();
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Ask two people')).toBeFocused();
  await button(page, 'Kofi said yes').focus();
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Ask one more person')).toBeFocused();
  await button(page, 'Grace said yes').focus();
  await page.keyboard.press('Enter');
  await button(page, 'Update the rota').focus();
  await page.keyboard.press('Enter');
  await expect(heading(page, "The rota's updated")).toBeFocused();
});

test('the missed shift is in view, and the chain never crosses a shift name', async ({ page }) => {
  await begin(page);
  const board = page.getByRole('region', { name: "This week's rota" });
  const gap = board.locator('.gone');
  const [frame, box] = [(await board.boundingBox())!, (await gap.boundingBox())!];
  expect(box.x).toBeGreaterThanOrEqual(frame.x);
  expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 1);

  const crossed = await page.evaluate(() => {
    const hits: string[] = [];
    const svg = document.querySelector('.chain')!.getBoundingClientRect();
    const names = [...document.querySelectorAll('.joining, .leaving, .gone')].map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector('s') ?? el.firstChild!);
      return { text: el.textContent, box: range.getBoundingClientRect() };
    });
    document.querySelectorAll<SVGPathElement>('.chain path').forEach((path) => {
      const length = path.getTotalLength();
      for (let i = 0; i <= 200; i++) {
        const p = path.getPointAtLength((length * i) / 200);
        const [x, y] = [p.x + svg.left, p.y + svg.top];
        for (const { text, box: b } of names) if (x > b.left && x < b.right && y > b.top + 3 && y < b.bottom - 3) hits.push(text!);
      }
    });
    return [document.querySelectorAll('.chain path').length, [...new Set(hits)]];
  });
  expect(crossed).toEqual([3, []]);
});

test('the page never scrolls sideways', async ({ page }) => {
  await begin(page);
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await over()).toBeLessThanOrEqual(0);
  await button(page, 'Use your own rota').click();
  expect(await over()).toBeLessThanOrEqual(0);
  await pasteRota(page, SHORT_TEAM);
  expect(await over()).toBeLessThanOrEqual(0);
  await button(page, 'Change it').click();
  expect(await over()).toBeLessThanOrEqual(0);
});

test('the page can be read without JavaScript, and nobody else ever sees that version', async ({ browser, page, baseURL }) => {
  const plain = await (await browser.newContext({ javaScriptEnabled: false, baseURL })).newPage();
  await plain.goto('/');
  await expect(heading(plain, 'Ask two people')).toBeVisible();
  await expect(plain.getByText('Swap Friday night for Saturday early.')).toBeVisible();
  await expect(plain.getByRole('link', { name: 'How it works and source code' })).toHaveAttribute('href', 'https://github.com/melvint-comp/shiftle');
  await shot(plain, '10-plain');
  await plain.context().close();

  // Hold the app back, to see what somebody opening a reply link would see first.
  await page.route('**/assets/*.js', () => {});
  for (const path of ['/reply#x', '/']) {
    await page.goto(path, { waitUntil: 'commit' });
    await expect(page.locator('.plain-page')).toBeAttached();
    await expect(page.locator('.plain-page')).toBeHidden();
  }
});

test('the footer links to how it works', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'How it works and source code' })).toHaveAttribute('href', 'https://github.com/melvint-comp/shiftle');
  await expect(page.locator('.plain-page')).toHaveCount(0);
});

for (const tone of ['Light', 'Dark']) test(`settings: the ${tone.toLowerCase()} office design is kept, and its settings and plan are readable`, async ({ page }) => {
  await page.goto('/');
  await button(page, 'Settings').click();
  await expect(heading(page, 'Settings')).toBeFocused();
  await checkAccess(page);
  await button(page, /^Office formal/).click();
  await expect(button(page, /^Office formal/)).toHaveAttribute('aria-pressed', 'true');
  await checkAccess(page);
  await page.getByRole('radio', { name: tone, exact: true }).check();
  await checkAccess(page);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-tone', tone.toLowerCase());
  await expect(page.locator('html')).toHaveAttribute('data-look', 'office');
  await expect(heading(page, 'Settings')).toBeVisible();

  await button(page, 'Back to the rota').click();
  await expect(button(page, 'Settings')).toBeFocused();
  await button(page, 'Find out who to ask').click();
  await expect(heading(page, 'Ask two people')).toBeVisible();
  await checkAccess(page);
  await shot(page, `6-office-${tone.toLowerCase()}`);

  await button(page, 'Settings').click();
  await button(page, /^Wall planner/).click();
  await page.reload();
  await expect(page.locator('html')).not.toHaveAttribute('data-look', 'office');
  expect(errors).toEqual([]);
});

for (const look of ['wall planner', 'light office', 'dark office']) test(`the ${look} design is readable under the pointer`, async ({ page, context }) => {
  if (look !== 'wall planner') await useOffice(context, look.split(' ')[0]);
  await begin(page);
  for (const target of [button(page, 'Add yes or no links'), button(page, 'Kofi said yes'), button(page, 'Kofi said no'), page.getByRole('rowheader', { name: /^Kofi/ })]) {
    await target.hover();
    await page.evaluate(() => Promise.all(document.getAnimations().map((moving) => moving.finished)));
    const { violations } = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => n.failureSummary))).toEqual([]);
  }
});

for (const tone of ['light', 'dark']) test(`the ${tone} office design is readable when replying and telling people`, async ({ page, context }) => {
  await useOffice(context, tone);
  await begin(page);
  await button(page, 'Add yes or no links').click();
  const phone = await context.newPage();
  await phone.goto((await page.getByRole('link', { name: 'See what Kofi sees' }).getAttribute('href'))!);
  await expect(button(phone, 'Yes, I can')).toBeVisible();
  await expect(phone.locator('html')).toHaveAttribute('data-tone', tone);
  await checkAccess(phone);
  await page.bringToFront();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await settle(page);
  await checkAccess(page);
  expect(errors).toEqual([]);
});

for (const tone of ['light', 'dark']) test(`the ${tone} office design is readable when setting up`, async ({ page, context }) => {
  await useOffice(context, tone);
  await page.goto('/');
  await button(page, 'Use your own rota').click();
  await expect(page.locator('html')).toHaveAttribute('data-tone', tone);
  await checkAccess(page);
  await pasteRota(page, SHORT_TEAM);
  await checkAccess(page);
  await shot(page, `9-office-${tone}`);
  await button(page, 'Change it').click();
  await checkAccess(page);
  expect(errors).toEqual([]);
});

test('settings: a plan in progress is kept, the back button works, and movement can be turned off', async ({ page }) => {
  await begin(page);
  await button(page, 'Kofi said yes').click();
  await button(page, 'Settings').click();
  await page.getByLabel('Show movement').uncheck();
  await page.goBack();
  await expect(heading(page, 'Ask one more person')).toBeVisible();
  await page.reload();
  await expect(page.getByText('said yes', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(errors).toEqual([]);
});
