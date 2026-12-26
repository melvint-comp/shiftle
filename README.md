# Shiftle

**Try it: https://shiftle.amplify.app** There's an example ready to use, and no sign-in.

**Someone can't make their shift. Find the fewest people you need to ask, and what you'd be asking of them.**

> **Status, 26 December 2026:** live on AWS Amplify. Links to the video and article will go here.

![The rota with a two-person plan drawn on it, and the messages to send](docs/screenshots/plan.png)

## The Problem

It's Friday evening in a small care home and someone can't make tomorrow's early. The shift lead needs cover that respects rest breaks, weekly hours, days off and who is trained to give medication. Often nobody can simply step in, but somebody could if somebody else took *their* shift.

Working that out in your head is hard, so it's tempting to message everyone. That lands on a dozen people's evening off, when perhaps two of them could help.

Absences take real time. In a general workforce survey cited by [researchers at KU Leuven](https://lirias.kuleuven.be/retrieve/674323), supervisors spent an average of 3.3 hours a week on them. That figure isn't specific to care homes.

**Who it's for:** people who run the rota for a small team with real constraints. It was designed around care homes of about 10 to 60 staff. Clinics, kitchens and volunteer rotas have a similar problem.

**Where it comes from:** the person behind Shiftle has been asked to cover, and has had to find cover for university club events. They also build automations with n8n, Databricks and PikaPods, and help companies make deals. Automation makes it easy to message everyone. The harder and more useful part is working out who *not* to message.

## What It Does

1. **Tap the shift that needs cover.** You get the plan that asks the fewest people, drawn on the rota. If that means one person taking several shifts, you can spread them out over more people instead. That includes chains, where one person's swap opens a gap that somebody else fills.
2. **See what it means for them.** Each request shows its cost, such as "takes on a night" or "38 of 40 hours this week, with 3 days in a row". Everyone else has a reason beside their name, such as "Only 9h rest after Friday late".
3. **Send the message.** It's already written. You can add a private link so the person can tap yes or no.
4. **Someone says no, or doesn't answer?** The plan changes around them. It keeps every yes you already have. If there's no plan left, you choose which shift is left short, and the app names it.
5. **Everyone says yes?** Update the rota, then let people know. There's a thank-you for those working, and a message for anyone who's no longer needed.

<img src="docs/screenshots/reply.png" width="320" alt="What the person being asked sees: the shift they'd work, the shift it replaces, and equal yes and no buttons">

## Try It with Your Own Team

There's no sign-up. The example opens first, so you can look around safely.

1. Choose **Use your own rota**, then **Paste a rota**.
2. Copy your week from a spreadsheet and paste it in: names first, then Monday to Sunday. Put "away" for leave or sickness. Check that the shift times below the box match yours.
3. The app works out how many people each shift needs, from the fewest you have on it, and which days it runs. It asks if that's right. If your quietest day was already short, correct it there.
4. Tap the shift that needs covering.

If some shifts must have a trained person, name the skill in **Edit your rota**. Until you do, there's no skill rule. **See the example** takes you back to Larkfield House and keeps your rota for later.

Your rota stays in that browser, so anyone who uses it can see it. On a shared computer, use **Delete my rota from this browser** when you finish.

There are two designs: a bold wall planner, and Office formal, which is black, white and grey with a strict grid. Office formal comes in light and dark. Choose in **Settings**, where you can also turn off the animations. The choice stays in that browser.

![The Office formal design: the same plan in black, white and grey, with a red line between the shifts that change](docs/screenshots/office.png)

## Choices Made for the People on the Rota

- **Leave isn't a free day.** Someone marked away is never asked. Neither is someone who'd rather not be asked to cover.
- **Tiredness counts.** An early version suggested a 07:00 start for someone who had finished a night the morning before. It broke no rule, but it was a poor thing to ask. If there's an equally small plan, the app now avoids a day shift within two days of someone starting a night.
- **Favours are shared.** If you covered in the last four weeks, you're less likely to be asked again.
- **Nobody has to explain.** There's nowhere to record why someone is off, or why they said no. Messages never say who needs cover.
- **People can change their minds.** Staff can take back a yes until it's confirmed. The manager can undo any answer, and the rota change itself.
- **The manager decides.** The app suggests and shows its reasons. You can leave anyone out without saying why.

These choices come from thinking through the situation and testing the app. **No shift leads or care staff have tried it yet**, so some of them may be wrong.

## How It Finds the Smallest Plan

[`src/engine/solve.ts`](src/engine/solve.ts) checks every possible one-person plan, then every two-person plan, up to four people, with each person changing one shift. Then [`src/engine/wider.ts`](src/engine/wider.ts) checks whether fewer people could do it by changing several shifts each. There's no AI in the app.

- It works on one empty shift at a time. That misses nothing, because any working plan has to fill that shift somehow.
- **Fewer people can mean asking more of someone.** If one person could take two shifts, the app offers that, and also the plan that asks two people for one shift each. You choose.
- **It says so when it can't finish.** On a very hard rota the second check can run out of time. The app then only claims the fewest "if each person changes one shift".
- Between equally small plans, it picks the one that asks least of people. A long absence can have hundreds of thousands of them, so it keeps only the gentlest five and drops any branch that can't beat those. The points are judgement calls. They're all in `burdenOf` in [`src/engine/rules.ts`](src/engine/rules.ts), so you can see and change them.
- If a shift was already short, the plan only has to avoid making it worse. The page then says what is still short, by counting the rota again with the plan in place.

**Checking the answers.** A [second, slower solver](tests/slow-solver.ts) tries every group of people, with its own copy of the rules. On 4,000 small random rotas, with four to six people and someone off for one to three shifts, the two agreed every time, both on the fewest people, whatever changes they make, and on how much is asked of them. That covers plans of up to three people. It also checks the example rota for every shift still to come. `npm run proof` runs the comparison and prints the result.

This check has found two real mistakes. The first version of the app only looked at one change each, but said it had found the fewest people. On those 4,000 rotas, letting people change several shifts needs fewer people 341 times, and finds a plan of up to three people 331 times when one change each can't. These are tiny, difficult teams, so a real one may differ. Later, one rota in the 4,000 showed the app asking for the right number of people but taking a shift from someone who could have kept it. Now every plan hands back anything it didn't need to take.

**Speed.** On a laptop, the example took under 10 ms. Of 1,788 random rotas, with teams of 15 to 60 and someone off for two to five shifts, 99% took under 0.4 seconds and the slowest took 0.9. A safety limit keeps the page from freezing. In 53 of those rotas, all of them hard to cover, the second check reached it, and the app claims less.

## How It's Built

```
Browser                                    AWS Amplify Gen 3
┌──────────────────────────────┐           ┌──────────────────────────────┐
│ Rota, rules, plan search     │   page    │ Hosting                      │
│ Saved in this browser        │◄──────────┤ serves the built files       │
│                              │           │                              │
│ Reply links (optional)       │   HTTPS   │ Data API                     │
│  a first name and the shifts ┼──────────►│  └ Postgres, eight functions │
└──────────────────────────────┘           └──────────────────────────────┘
```

| Part of Amplify | What it does here |
|---|---|
| Hosting | Builds and serves the site, including the `/reply` page that staff open |
| Postgres and Data API | Hold reply links and answers. A row lock stops an answer and a confirmation from crossing |
| Migrations | [`migrations/`](migrations/) defines the whole database. Each deployment applies any new file. Never edit one that's been applied: a test checks this |

**The page can be read without JavaScript.** The build runs the search on the example and writes the answer into the page ([`src/plain-page.ts`](src/plain-page.ts)). Anyone with JavaScript goes straight to the app.

**The app doesn't depend on the database.** If it's asleep or paused, the rota and the search still work, and you can mark each answer by hand.

Built with React, TypeScript, Vite and Postgres. Tested with Vitest, PGlite, Playwright and axe.

## Privacy and Security

- Your rota stays in your browser. A reply link sends a first name, your workplace's name and the shift change to the server.
- Each link holds a random code. It comes after the `#`, so it isn't sent when the page loads. The database stores only a SHA-256 hash of it.
- The public can't read the tables. Visitors can only call eight functions, and each returns only what its code covers. [The database tests](tests/migration.test.ts) check this.
- When a plan changes or is dropped, the old links say the person isn't needed. If they can't be updated, the app tells you who to message.
- Links stop working after 3 days. Expired rows are deleted the next time anyone creates a link.
- The whole site can create at most 300 sets of links an hour. Someone could use that up on purpose. If so, new links stop for a while and the rest of the app carries on.
- A content security policy limits the page to its own files and its own backend.

## Run It on Your Computer

You need Node 22.12 or later.

```bash
npm ci
npm run dev
```

That runs everything except reply links, which need a database. To try those too, use the stand-in from the tests. It runs the real migration in a temporary Postgres.

```powershell
# Terminal 1
node tests/e2e/backend.mjs

# Terminal 2 (PowerShell)
$env:AMPLIFY_BACKEND_URL = 'http://127.0.0.1:4801'
$env:AMPLIFY_BACKEND_PUBLISHABLE_KEY = 'test-key'
npm run dev
```

### Tests

```bash
npm test                             # search, wording and database
npm run proof                        # compares the search with the slower solver, and prints the result
npx playwright install chromium      # once
npm run test:e2e                     # the full journey in a browser, at desktop and phone sizes
npx playwright install firefox webkit  # once, optional
npm run test:browsers                # the same journey in Firefox, and in WebKit at iPhone size
npm run build                        # type check and production build
```

They need neither Docker nor AWS. The browser tests use ports 4800 and 4801. To move them, set `TEST_PORT`. They include automated accessibility scans of each main screen. Those find only some problems, and nobody who uses assistive technology has tested the app yet.

### Build Settings

There's no `.env` file to fill in, and no secret in this project.

| Variable | Who sets it | What it's for |
|---|---|---|
| `AMPLIFY_BACKEND_URL` | Amplify, during a build | Address of the Data API. Without it, reply links are hidden |
| `AMPLIFY_BACKEND_PUBLISHABLE_KEY` | Amplify, during a build | A public key, safe in a browser |
| `CHROMIUM_PATH` | You, optional | Use a browser you already have for the tests |
| `TEST_PORT` | You, optional | Move the browser tests to another port |

### If Something Goes Wrong

- **"Cannot find type definition file for 'node'" or "'vite/client'":** the packages aren't installed. Run `npm ci`.
- **`npm ci` hangs or fails in Documents or Desktop on Windows:** Controlled Folder Access may be blocking Node. Keep the project in another folder, such as `C:\Users\you\dev`.

## Deploying

Read [the deployment plan](docs/deployment-plan.md) first. It covers permissions, costs, the exact commands and how to remove everything. [The testing plan](docs/testing-plan.md) has the checks that need a person. Deploy to preview and check it before you touch production.

## What It Costs

Amplify's Basic plan is $0 a month, and an allowance that runs out pauses instead of billing. CloudWatch logs are billed separately after 5 GB a month. There are no paid APIs. [The deployment plan](docs/deployment-plan.md#costs) has the figures and sources.

## Known Limits

- It looks at one Monday to Sunday week, so it can't see a shift worked the Sunday before. When a plan changes a Monday, Saturday or Sunday shift, it reminds you to check rest against the other week.
- Each person works at most one shift a day. A plan involves at most four people.
- A rota has three kinds of shift. You can change their names, codes and times, but not add a fourth.
- There's one key skill per rota.
- The number of people a shift needs is the same on every day it runs.
- It ignores clock changes, so a night that weekend may be an hour out.
- It follows the rules you enter. It doesn't know your contracts, your policies or the law.
- The rota lives in one browser. Clearing that browser's data deletes it.
- It's tested automatically in Chromium, Firefox and WebKit, the engine behind Safari. It was also tried by hand on a real iPhone on 26 December 2026, with no problems found. That was before the **Settings** page and Office formal were added.

## How It Was Made

Shiftle was made by a person and an AI coding assistant working together, on AWS Amplify.

- **[melvint-comp](https://github.com/melvint-comp)** led the project: the coordination, ideas, prompts, corrections and final decisions. That included asking for the **Settings** page and a second design, turning down designs that weren't right, trying the app on a real iPhone, and deciding what went live.
- **Claude Code**, Anthropic's coding assistant, wrote most of the code and tests, and the first drafts of the documents.
- **AWS Amplify** hosts the site and runs the database behind the reply links. It also keeps a separate preview, so each version can be checked before it goes live. Claude Code worked with the `aws-amplify` skill from the AWS Agent Toolkit. [How the skill was used](docs/evidence/amplify-skill.md) has the details.

## Licence

[MIT](LICENSE)
