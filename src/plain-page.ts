import { HEADLINE, LIMITS, PRIVACY, SOURCE } from './about';
import { COUNT, WEEK_LIMIT, coverSentence, minimumSentence, nearAnotherWeek, whyHeading } from './cover';
import { DAY_NAMES, weekAfter } from './engine/rules';
import { SAMPLE_ABSENCE, sampleRota } from './engine/sample';
import { repair, whyNotAlone } from './engine/solve';
import { describeAsk, listNames, nameOf } from './words';

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What the page says without JavaScript, for people and programs that read it that way. It's made during the build
 * by running the real search on the example, so it can't disagree with the app. It names days and never dates,
 * because it has to stay true whenever it's read. public/look.js hides it from everyone who does have JavaScript.
 */
export function plainPage(): string {
  const rota = sampleRota();
  const now = rota.sampleNow!;
  const input = { rota, absence: SAMPLE_ABSENCE, now };
  const result = repair(input);
  const { asks } = result.plans[0];
  const name = (id: string) => escape(nameOf(rota, id));
  const reasons = whyNotAlone(input);
  // One reason each from three people: somebody in the plan, to show why they aren't enough, and two who don't fit.
  const inPlan = reasons.find((r) => r.personId === asks[0].personId)!;
  const others = reasons.filter((r) => !asks.some((a) => a.personId === r.personId) && r.reasons.length === 1 && !/already|swap/.test(r.reasons[0]));
  const second = others[0];
  const third = others.find((r) => r.reasons[0].split(' ')[0] !== second.reasons[0].split(' ')[0])!;
  const away = nameOf(rota, SAMPLE_ABSENCE.personId);

  return `<div class="plain-page">
      <main>
        <h1>${escape(HEADLINE)}</h1>
        <p>Shiftle is for people who run the rota for a small team, such as a care home. When someone can't work, it finds the fewest people to ask, says what each of them would be taking on, and explains why the others don't fit.</p>
        <p>This is the plain version of the page. The app needs JavaScript. If someone sent you a link to answer, turn JavaScript on and open the link again.</p>
        <h2>An example</h2>
        <p>It's ${DAY_NAMES[Math.floor(now / 1440)]} evening at ${escape(rota.place)}, an invented care home. ${escape(away)} can't work tomorrow's early. There are ${rota.people.length - 1} other people on the team. Who do you need to ask?</p>
        <h3>Ask ${COUNT[asks.length]}</h3>
        <ol>${asks.map((a) => {
          const person = rota.people.find((p) => p.id === a.personId)!;
          return `<li><b>${name(a.personId)}:</b> ${escape(describeAsk(rota, a))} That makes ${escape(weekAfter(rota, person, rota.weeks[person.id], a))}.</li>`;
        }).join('')}</ol>
        <p>${escape(minimumSentence(asks.length, [], result.proven))} If ${listNames(asks.map((a) => name(a.personId)))} say yes, ${escape(coverSentence(rota, SAMPLE_ABSENCE, asks, now).text)}${nearAnotherWeek(asks) ? ` ${WEEK_LIMIT}` : ''}</p>
        <h3>${escape(whyHeading(rota, result, 0).title)}</h3>
        <ul>${[inPlan, second, third].map((r) => `<li><b>${name(r.personId)}:</b> ${escape(capital(r.reasons.join('; ')))}.</li>`).join('')}</ul>
        <p>In the app, everyone else has a reason too, and you can paste your own rota from a spreadsheet.</p>
        <h2>Privacy</h2>
        <p>${escape(PRIVACY)}</p>
        <p>${escape(LIMITS)}</p>
        <p><a href="${SOURCE.href}">${SOURCE.text}</a></p>
      </main>
    </div>`;
}
