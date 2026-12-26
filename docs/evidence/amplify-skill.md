# How the Amplify Skill Was Installed and Used

This is the record for the competition's rule that the Amplify skill from the AWS Agent Toolkit must be installed and used.

Shiftle was called Smallest Ask until 26 December 2026. The records below are unchanged, so they show the old name.

## Installed

Checked on 25 December 2026 with AWS CLI 2.44.8. This is one entry from the full list:

```
$ aws agent-toolkit list-installed-skills
{
    "agent": "Claude Code",
    "name": "aws-amplify",
    "path": "C:\\Users\\User/.claude/skills\\aws-amplify\\SKILL.md"
}
```

The skill's metadata file reads `{"version": "v3"}`.

## Used

These times come from Claude Code's own session record. All are in UTC on 25 December 2026, which is 8 hours behind Malaysia:

| Time | What happened |
|---|---|
| 11:33:34 | Claude Code loaded the skill (`Launching skill: aws-amplify`), before any design or code |
| 11:33 to 11:36 | Read the references on environments, migrations, access rules, the Data API client, routes and deployment |
| 12:00 to 12:05 | Read the sign-in and deployment references while writing the configuration |
| 12:38 to 12:48 | Read the permissions, logs and migration references for the deployment plan |
| 19:48:37 | Claude Code loaded the skill again, before checking the live app's access, roles and usage |
| 19:48 to 19:52 | Read the references on environments, deployment, the database and prebuilt deployments |

This is the skill running on this project in Claude Code, early on 26 December 2026, Malaysia time. The picture is cropped at the bottom. It was taken just before the release shown below, so production is one version behind:

![Claude Code after /aws-amplify, listing the production and preview deployments of Smallest Ask](skill-in-claude-code.png)

This is what the references changed:

| Reference | What it changed |
|---|---|
| `SKILL.md` | Chose Gen 3 over Gen 2 |
| `backend-environments.md` | The free backend pauses after 7 days without use, so the rota and the search were designed to run without it. Later, it's also why there's [a job that keeps the backend awake](../testing-plan.md#3-keep-it-running-while-its-judged) (commit `a351cf0`) |
| `backend-auth-grants-rls.md`, `backend-auth-policies.md` | The public can't read the tables. Functions use `security definer` with an empty `search_path`, and private helpers have their own schema |
| `backend-migrations-create.md` | The migration's file name and format |
| `backend-page-with-login.md` | How `vite.config.ts` passes the backend's address and public key to the browser |
| `core-routes.md` | `spa_fallback` for the `/reply` page. The content policy is in the page itself, because a static site can't set headers |
| `backend-sdk-client.md` | The Data API client. The app uses the smaller `postgrest-js` package, because `npm audit` flagged the full client's sign-in library and this app has no sign-in |
| `backend-deploy.md`, `deployment-deploy.md`, `integration-custom.md`, `backend-migrations-applied.md` | [The deployment plan](../deployment-plan.md), including the narrower permissions, and moving later changes into a second migration because the first had already been applied |

## Deployed

The first successful deployment, to preview, on 25 December 2026 at 15:46 UTC. This is the CLI's own output, with symbols simplified and the account number hidden. The two earlier attempts, that same day, failed.

```
Deploying to App "smallest-ask"
-> Uploading files
OK Files uploaded in 1.4s

DeploymentID 5cebkmis1t created in Environment preview!
  -> Queued...
  -> In progress...
  OK Migrations applied in 10s (1 applied, 1 skipped)
  OK Built in 5.9s
  OK Deployed in 1.5s
  OK Deployment succeeded! (19s)
```

A later version going to production, still under the old name, on 25 December 2026 at 20:56 UTC. This is the CLI's own output, without the console link:

```
Deploying to App "smallest-ask"
-> Uploading files
OK Files uploaded in 1.0s

DeploymentID unaaplb604 created in Environment production!
  Visit:    https://smallest-ask.amplify.app
  -> Queued...
  -> In progress...
  OK Migrations applied in 22s (0 applied, 2 skipped)
  OK Built in 2.1s
  OK Deployed in 1.6s
  OK Deployment succeeded! (29s)
OK Backend READY on branch production: no new migrations, 2 already applied; /health answers 200
OK https://smallest-ask.amplify.app answers 200 after 1s
The change reaches all visitors in about 5 to 10 seconds.
```

Shiftle going to production under its new name, on 26 December 2026 at 08:02 UTC. This is the CLI's own output from the end of the upload, without the console links and some repeated lines:

```
OK Files uploaded in 0.9s

DeploymentID 8kfwy0bq9k created in Environment production!
  -> Queued...
  -> In progress...
  OK Migrations applied in 22s (2 applied)
  OK Built in 4.0s
  OK Deployed in 1.9s
  OK Deployment succeeded! (30s)
  Visit:    https://shiftle.amplify.app
OK https://shiftle.amplify.app answers 200 after 2s
```
