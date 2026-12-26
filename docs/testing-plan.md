# Testing Plan

Automated tests cover the main journeys. This page is for the checks that need a person.

## 1. Try It with One or Two People

**Who:** someone who has arranged shift cover, in care or anywhere else. **Time:** 5 to 10 minutes each. **Data:** only the made-up example and the made-up rota below. Never use a real rota or real names.

Nobody who runs a real rota has tried the app yet. Until they do, "this feels fair" and "this is easy to follow" are our assumptions.

### Before You Start

Say: "I'm testing the app, not you. If something is confusing, that's useful. Please say what you're thinking as you go. You can stop at any time."

Ask if you may take notes. Don't record names, workplaces or anything about real colleagues. Don't explain the app first.

### Tasks

Read each one aloud, then stay quiet. If they're stuck for a minute, note where, then help.

1. "It's Friday evening, and Dana can't work tomorrow. Use this to sort it out." (home page)
2. "Grace says no. What would you do now?"
3. "Kofi and Owen both say yes. Finish the job." (watch whether they tell people)
4. On a phone, with the reply page open: "You've just been sent this. What is it asking, and what happens if you say no?"
5. If there's time: "Add this small team's week, then find cover for Sam's Tuesday."

```
Sam	Early	Early	Early
Priti	Late	Late		Late
Jo			Night	Night
Lee		away	Early	Early
```

### Questions Afterwards

1. What did the app suggest, and why do you think it chose those people?
2. Would you send those requests as they are? What would you change?
3. How would the people being asked feel about it?
4. Was anything missing that you'd need before deciding?
5. When would you not trust what it suggested?
6. How do you handle this today? What would be better or worse with this?

Avoid "Did you like it?" and "Was that easy?" They invite polite answers.

### Notes for Each Person

| | Notes |
|---|---|
| Date, and their experience in a few words (no name or workplace) | |
| Task 1: finished alone / with help / not finished, and time | |
| Task 2 | |
| Task 3 | |
| Task 4 | |
| Task 5 | |
| Where they stopped, went back or misread something | |
| Exact words worth remembering | |
| Would they send the requests? What would they change? | |
| When wouldn't they trust it? | |

Afterwards, write down what you saw separately from what you think it means. One or two people can show you problems. They can't prove that it works for everyone. Quote someone in the article only if they agree.

## 2. Check It on Real Devices

Do this on preview, then again on production. Automated WebKit tests are close to Safari, but they aren't an iPhone.

**iPhone, in Safari**

Tried on 26 December 2026, with no problems found. The **Settings** page and Office formal came later, so check those too.

- [ ] Open **Settings**, choose **Office formal**, then do the example again in **Light** and in **Dark**. Everything is easy to read.
- [ ] The home page is readable without zooming, and nothing scrolls sideways except the rota.
- [ ] Tap a shift. The plan comes into view.
- [ ] **Copy message** works, and the message pastes into Messages or WhatsApp with its link intact.
- [ ] If there's a Share button, the share sheet opens. Closing it does no harm.
- [ ] Open a reply link from a message, using mobile data. Answer it. The first screen updates.
- [ ] Lock the phone for a minute, unlock it, and check that the reply page is still right.
- [ ] Turn the phone sideways, then set larger text in Settings. Nothing is cut off.

**VoiceOver on iPhone, or Narrator on Windows**
- [ ] Each shift is read with the person, the day and the shift.
- [ ] After you choose a shift, the plan's heading is read.
- [ ] Yes and No are read as buttons, and the result is announced.

**Firefox on a computer**
- [ ] Do the whole example using only the keyboard. You can always see where you are.
- [ ] **Copy message** works.

## 3. Keep It Running While It's Judged

AWS pauses an unused free backend after 7 days. The data stays, but reply links stop working until somebody resumes it. The rota, the plans and marking answers by hand carry on.

**Do this check every 4 to 6 days: 1, 7, 11, 15, 16, 20, 24 and 28 January, then 1, 5, 9 and 13 February 2027.** It takes about 3 minutes. The first four dates cover the quiet weeks before judging starts on 16 January.

1. Open the public address in a private window. Find a plan and add links.
2. Open one link on your phone and say yes. The first screen should show it.
3. Reload the reply page. The answer should still be there.
4. Say no on the other link. The plan should change and keep the yes.
5. Reopen the link you made last time, if it's under 3 days old. Older ones should say they've expired.
6. Look at the [usage page](https://console.aws.amazon.com/amplifygen3/plan/usage).

If links don't work, run this, wait a few minutes and try again:

```powershell
aws amplifygen3 backend resume --app shiftle
```

**The backup.** A small GitHub job, [keep-backend-awake](../.github/workflows/keep-backend-awake.yml), calls the reply page's own database function every other day, using a link code that doesn't exist. It reads nobody's data and has no access to AWS. It's there in case someone forgets a check. It doesn't replace the check, because it can't tell whether a yes reaches the manager's screen.

It needs two repository variables, `BACKEND_URL` and `PUBLISHABLE_KEY`, under **Settings → Secrets and variables → Actions → Variables** on GitHub. Both are already public in the app. **This call does count as use.** On 26 December 2026, the earlier app's preview had been quiet since 03:55. One call at 04:02 moved its last use to 04:05. The job itself was first run by hand that same night, and succeeded. To check it again, run it from the **Actions** tab, then look at **Last used** about an hour later:

```powershell
aws amplifygen3 app get --app shiftle
```

If **Last used** doesn't move, the job isn't helping. Remove it and rely on the check above.

| Date | Links work | Answer saved | Plan changed | Usage | Notes |
|---|---|---|---|---|---|
| | | | | | |
