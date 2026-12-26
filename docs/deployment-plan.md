# Deployment Plan

**Progress:** steps 1 to 4 were done on 25 December 2026. Preview works. Production was first deployed on 26 December 2026 at 00:00 Malaysia time (deployment `p9azcvns0g`), and both migrations are applied there. A version that can ask one person to take several shifts went live there at 04:56 the same night (`unaaplb604`), and the step 4 checks passed on it in automated browsers. Check 4 still needs a real phone on mobile data. Step 6 is done. Prices and limits were checked the same day. Commands are for PowerShell. `<account>` stands for the 12-digit AWS account number.

**The new name.** The app was called Smallest Ask until 26 December 2026 and is now Shiftle. An Amplify app can't be renamed, so Shiftle is a new one, called `shiftle`:

- It went live at https://shiftle.amplify.app on 26 December 2026 at 16:02 Malaysia time (deployment `8kfwy0bq9k`). Each environment has its own database, with both migrations applied.
- Its roles, `shiftle-preview-minimal` and `shiftle-production-minimal`, are copies of the ones in step 1, limited to `shiftle`.
- The checks in step 4 passed there in automated browsers. Nobody has tried it on a real phone yet.
- The CLI skipped its own database check on this deployment, because the image it needs isn't on the computer. The same two migrations passed that check on Shiftle's preview.

To deploy Shiftle, use `aws amplifygen3 deploy --app shiftle --env preview`, then `--env production` once preview has been checked.

The rest of this plan is the record for the first app, `smallest-ask`, which is still running as a fallback. The permissions, costs and checks are the same for both.

## Where Things Stand

This is how things stood before the repair, on 25 December 2026. **Since then:** both environments use the narrow roles, and preview deployment `5cebkmis1t` succeeded. It skipped the first migration and applied the second, and every check in step 4 passed in automated browsers. Production followed, and works.

| | |
|---|---|
| App | `smallest-ask` in Mumbai (`ap-south-1`). Gen 3 apps are identified by name, not by a separate ID |
| Preview | Deployment `p78cvesrb3` failed. The site returns 404 |
| Production | Deployment `v7gt0brz3t` failed. The site returns 404 |
| Why they failed | `npm ci` had no `package-lock.json`. The project has one now |
| Databases | Two, both running, both with **no rows** |
| Connected repository, variables, custom domains, integrations | None |
| Roles | One for each environment, both with `PowerUserAccess` |
| Used so far | 0.34 of 100 free BCU-hours. No sign of any charge |

**The migration problem.** Both databases ran the first version of `20261225120000_create_reply_links.sql`. The file was edited afterwards. Amplify stores a checksum of every migration it has applied and stops the deployment if the file is different.

**The fix, which is done.** That file is back to exactly what AWS applied, and its checksum matches the one stored in both databases. The later changes are in a second file, `20261225230000_confirm_and_take_back.sql`. The two together give exactly the same database as before. A test fails if anyone edits the first file again, and `.gitattributes` stops Git changing its line endings.

### Repair or Start Again?

| | A. Repair it (recommended) | B. Delete and recreate it |
|---|---|---|
| Steps | Deploy. Amplify skips the first migration and applies the second | Delete the app, wait, create it again, deploy |
| What's lost | Nothing | Both databases with no snapshot, the deployment history and the settings. No useful data |
| What stays | Everything | Log groups, `AmplifyGen3ServiceRole` and your files. The two old roles go with the app |
| Would it fix the migration? | Yes. The first file matches | Yes. The record is inside the databases |
| Main risk | The narrower roles are untested, which is just as true of B | It can't be undone, and the name might not be free straight away |
| Cost | $0 expected | $0 expected |

If A fails, nothing is lost and B is still there. The steps for B are [at the end](#if-the-repair-doesnt-work).

## What Gets Created

```
Visitor ── HTTPS ──► Amplify Hosting (CDN)      serves the built files
   │
   └── HTTPS ─────► Amplify Data API ──► Postgres      reply links only
```

| Resource | Purpose | Lasts until | Could it cost money? |
|---|---|---|---|
| Amplify app, with preview and production | Hosting, builds, HTTPS address | You delete it | Not on Basic. It pauses at its limits |
| One backend, with a database for each environment | Reply links and answers | You delete it | Not on Basic. It pauses at its limits |
| Managed firewall | Basic protection, on by default | The app is deleted | Included |
| Two execution roles | Let Amplify build and write logs | You delete them | No |
| `AmplifyGen3ServiceRole` | Lets the Amplify service set up logs and connections | You delete it | No |
| CloudWatch log groups | Build, access and database logs | You delete them | After 5 GB a month |

Nothing beyond Amplify and its logs is needed: no Lambda, S3 bucket, network or separate database.

**Region: Mumbai (`ap-south-1`).** It's one of [nine regions with Gen 3 backends](https://docs.aws.amazon.com/amplify/latest/userguide/quotas-chapter.md), it's the CLI's current default, and the existing app is there. The page itself is served from a CDN, so region mostly affects reply links.

**How reply links work**

1. The manager's browser asks the Data API to save each request. The database makes a random code and keeps only its SHA-256 hash.
2. The code goes in the link after `#`, so it isn't sent when the page loads.
3. The reply page sends the code to a database function, which returns that one request or records the answer.
4. The manager's page checks for answers every 4 seconds at first, then every 30.

## Permissions

### The App's Own Role

The CLI attaches `PowerUserAccess` to each role it creates. **This app doesn't need it.** It has no server code: the visitor's browser talks to the Data API directly, so the role only has to run builds and write their logs.

The commands in step 1 replace it with a role that has only these permissions:

| Permission | Limited to |
|---|---|
| `logs:CreateLogGroup`, `logs:CreateLogStream`, `logs:PutLogEvents` | This app's build log group |
| `amplifygen3:Connect` | This environment's backend, in this account |
| `signin:CreateOAuth2Token` | The Amplify sign-in principal in this account |

Only the Amplify service can use the role, and only for this app and environment. This follows [AWS's guide to custom roles](https://docs.aws.amazon.com/amplify/latest/userguide/add-IAM-roles.md).

AWS's policy checker found no problems with it. In AWS's simulator, the preview role can write its build log and reach its own backend, but not production's, and it can't use S3, EC2 or IAM. **Preview and production have both been deployed with their own narrow role since then**, and their build logs and reply links work.

| | Narrow role | `PowerUserAccess` |
|---|---|---|
| Can do | Write this app's build logs, reach its own backend | Use almost every AWS service in the account |
| If a dependency's install script were malicious | It could reach this app's logs and backend | It could read, change or create almost anything, and run up costs |
| Setup | Step 1 below | None |

No operation in this project is known to need more than the narrow role.

### The Amplify Service Role

`AmplifyGen3ServiceRole` uses [a policy that AWS manages](https://docs.aws.amazon.com/aws-managed-policy/latest/reference/AmplifyGen3ServiceRolePolicy.md). It's broader than this app needs, covering logs, storage discovery and DNS records. Gen 3 requires it.

### The Person Deploying

The CLI currently signs in with a role that has full access to the account. That works, and it's needed once for step 1, which creates roles. After that, this is enough to deploy and to read logs:

```json
{ "Version": "2012-10-17", "Statement": [
  { "Effect": "Allow",
    "Action": ["amplifygen3:Get*", "amplifygen3:List*", "amplifygen3:CreateDeployment", "amplifygen3:UpdateEnvironment", "amplifygen3:ResumeBackend"],
    "Resource": ["arn:aws:amplifygen3:ap-south-1:<account>:app/smallest-ask", "arn:aws:amplifygen3:ap-south-1:<account>:app/smallest-ask/*"] },
  { "Effect": "Allow",
    "Action": ["amplifygen3:ListApps", "amplifygen3:CreateSourceUpload", "amplifygen3:GetSourceUpload"], "Resource": "*" },
  { "Effect": "Allow", "Action": "iam:PassRole",
    "Resource": ["arn:aws:iam::<account>:role/smallest-ask-preview-minimal", "arn:aws:iam::<account>:role/smallest-ask-production-minimal"],
    "Condition": { "StringEquals": { "iam:PassedToService": "amplifygen3.amazonaws.com" } } },
  { "Effect": "Allow", "Action": "iam:GetRole",
    "Resource": ["arn:aws:iam::<account>:role/smallest-ask-preview-minimal", "arn:aws:iam::<account>:role/smallest-ask-production-minimal"] },
  { "Effect": "Allow", "Action": ["logs:FilterLogEvents", "logs:GetLogEvents", "logs:DescribeLogStreams"],
    "Resource": "arn:aws:logs:ap-south-1:<account>:log-group:/aws/amplifygen3/smallest-ask/*" }
]}
```

It passes AWS's policy checker, and it can't delete the app or hand Amplify any other role. It hasn't been used for a real deployment. For one person deploying twice, setting it up is optional.

### Secrets

| Item | How it's protected |
|---|---|
| Database password | The app never has one. Amplify manages the database |
| Backend address and publishable key | Set by Amplify during the build. Both are meant to be public |
| Reply links | Random codes, stored as hashes, that stop working after 3 days |
| AWS sign-in | Stays in your CLI profile, never in the project |

### What Changes Once It's Public

- **Anyone can call the eight public functions.** Someone could use up the 300 link sets an hour, or keep the database awake until its monthly allowance runs out. Links would stop working and the rest of the app would carry on.
- **Access logs include visitors' IP addresses.** At the current settings, Amplify samples 5% of production requests and keeps them for 7 days.
- **Another site could show the reply page inside a frame.** A static site here can't set the header that prevents it. The risk is low, because an attacker would need someone's private link.
- **Whoever has a reply link can answer it.** There's no sign-in, so send each link only to the person it's for.

## Costs

**Expected cost: $0 a month for a small demo.** That's an estimate, not a bill.

| Item | Free allowance a month | Estimated use | If it runs out |
|---|---|---|---|
| Amplify Basic plan | $0 | | |
| Requests | 1 million | About 24,000, plus checks for answers | Pauses |
| Data transfer | 100 GB | About 0.4 GB | Pauses |
| Database capacity | 100 BCU-hours | About 38 | Backend pauses until the 1st, then you resume it |
| Build compute | 5 vCPU-hours, 400 GB-hours | Under 1%, going by the figures below | Pauses |
| Storage | 1 GB a branch, 2 GB an account | Under 1 MB | Backend pauses |
| CloudWatch logs | 5 GB | Far below 1 GB | $0.67 per GB written, $0.03 per GB stored |

**Assumptions:** 3,000 visits a month at about 145 KB each, and 10 reply-link sessions a day that each keep the database awake for 15 minutes. A BCU is Amplify's unit of database capacity. The smallest size is 0.5, so the allowance covers about 200 waking hours a month.

**Measured so far, on 26 December 2026**

These come from the [usage page](https://console.aws.amazon.com/amplifygen3/plan/usage), which also shows that the account is on the Basic plan.

- **Database:** 1.5 BCU-hours, across preview and production, including all testing. The page shows an allowance of 200, but the pricing page says 100, so this plan counts on 100.
- **Builds:** 71.3 of 18,000 vCPU-seconds, and 129.9 of 1,440,000 GB-seconds, for 13 deployments.
- **Requests:** 1,791 of 1,000,000. Data transfer and storage both show as 0.
- **Keeping the backend awake:** the [scheduled job](testing-plan.md#3-keep-it-running-while-its-judged) wakes one database for about 5 minutes every other day, which should come to under 1 BCU-hour a month.
- **Anything else that could cost money:** no Lambda functions, S3 buckets, databases or servers in Mumbai. The log groups were still reported as empty.

**What to know about the free plan**

- "Amplify never bills you on Basic", according to [the pricing page](https://aws.amazon.com/amplify/pricing/). You can't buy extra on Basic, so things pause.
- The database sleeps after 5 minutes without traffic and wakes on the next request.
- After 7 days without use, the backend pauses until someone [resumes it](https://docs.aws.amazon.com/amplify/latest/userguide/backend-capacity.html).
- A page that's waiting for replies keeps the database awake. It stops checking after 30 minutes without anyone using it, and starts again when they come back.
- The allowances are the same in every region. The log prices above are for Mumbai.
- This AWS account is on the [Free account plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html). It isn't charged unless it's upgraded, and it closes when its credits run out or on 25 June 2027, which is after judging.

Sources: [Amplify pricing](https://aws.amazon.com/amplify/pricing/), [Amplify plans and limits](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html), [backend capacity](https://docs.aws.amazon.com/amplify/latest/userguide/backend-capacity.html), [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/). The Mumbai log prices come from the AWS Price List API.

## Steps

Run one step at a time, and check the result before you go on. Steps 1, 3, 5 and 6 each need a clear yes from the account owner first.

### Before You Start

- Node 22.12 or later, and AWS CLI 2.44.8 or later.
- You're in the project folder, and it contains `package-lock.json`.
- `npm ci`, `npm test`, `npm run test:e2e` and `npm run build` all pass.

There are no environment variables to set. Amplify provides both during the build.

```powershell
aws sts get-caller-identity
aws configure get region
aws amplifygen3 app list
```

### 1. Create the Narrower Roles and Use Them

```powershell
$account = aws sts get-caller-identity --query Account --output text
$region  = 'ap-south-1'
$app     = 'smallest-ask'

foreach ($envName in 'preview', 'production') {
  $role   = "smallest-ask-$envName-minimal"
  $envArn = "arn:aws:amplifygen3:${region}:${account}:app/$app/environment/$envName"
  $logArn = "arn:aws:logs:${region}:${account}:log-group:/aws/amplifygen3/$app/build"

  @"
{ "Version": "2012-10-17", "Statement": [{
  "Effect": "Allow",
  "Principal": { "Service": "amplifygen3.amazonaws.com" },
  "Action": "sts:AssumeRole",
  "Condition": { "StringEquals": { "aws:SourceAccount": "$account", "aws:SourceArn": "$envArn" } }
}]}
"@ | Set-Content -Encoding ascii "$env:TEMP\trust.json"

  @"
{ "Version": "2012-10-17", "Statement": [
  { "Effect": "Allow", "Action": "logs:CreateLogGroup", "Resource": "${logArn}:*" },
  { "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": "${logArn}:log-stream:*" },
  { "Effect": "Allow", "Action": "amplifygen3:Connect", "Resource": "$envArn/branch/*",
    "Condition": { "StringEquals": { "aws:ResourceAccount": "$account" } } },
  { "Effect": "Allow", "Action": "signin:CreateOAuth2Token",
    "Resource": "arn:aws:signin:${region}:${account}:service-principal/amplifygen3.amazonaws.com" }
]}
"@ | Set-Content -Encoding ascii "$env:TEMP\permissions.json"

  aws iam create-role --role-name $role --assume-role-policy-document "file://$env:TEMP\trust.json"
  aws iam put-role-policy --role-name $role --policy-name minimal --policy-document "file://$env:TEMP\permissions.json"
  aws amplifygen3 env edit --app $app --env $envName --role-arn "arn:aws:iam::${account}:role/$role"
}
```

Check that both environments use the new roles:

```powershell
aws amplifygen3 env get --app smallest-ask --env preview --output json
aws amplifygen3 env get --app smallest-ask --env production --output json
```

### 2. Check the Project Once More

```powershell
npm ci
npm test
npm run build
```

### 3. Deploy to Preview

```powershell
aws amplifygen3 deploy --app smallest-ask --env preview
```

Amplify uploads the project folder, apart from ignored files, then applies the second migration and builds the site. The upload includes the documents, but only `dist` is served to the public.

A message that the role is "still propagating" usually clears in a minute or two, because the role is new. If a permission is missing, stop and read the log. Add only the permission it names.

```powershell
aws amplifygen3 deployment list --app smallest-ask --env preview
aws amplifygen3 logs get --app smallest-ask --env preview --log-type deployment --deployment-id <id>
```

### 4. Check Preview

Use the address printed after `Visit:`.

```powershell
aws amplifygen3 migration list --app smallest-ask --env preview
aws amplifygen3 backend info --app smallest-ask --env preview
```

Both migrations should show as applied. Then test it by hand, using only the made-up example. **Every one of these must work before production:**

1. The site opens in a private window with no AWS sign-in. Refreshing `/reply` isn't a 404.
2. **Add yes or no links** appears and works. If it's missing, the build didn't receive the backend settings.
3. In the browser's network panel, requests go to an address ending in `.backend.amplify.app`. That's the real backend, not the local stand-in on `127.0.0.1:4801`.
4. A yes from a phone, on mobile data, appears on the first screen.
5. A no on another link changes the plan and keeps the yes.
6. With no answer, **No answer from …, try someone else** finds another plan.
7. After a yes, choosing **Sorry, I can't after all** on the reply page is noticed before the rota changes.
8. After **Update the rota**, a person who's working sees that it's confirmed, and a person who isn't needed sees that.
9. A link with one character changed is refused, with a clear message.
10. The requests sent contain a first name, the workplace's name and the shifts involved, and never the name of the person who's off.
11. The public can't read either table. Both of these should return a permission error, not rows:

```powershell
curl.exe -i "<backend address>/rest/requests" -H "apikey: <publishable key>"
curl.exe -i "<backend address>/rest/asks" -H "apikey: <publishable key>"
```

On 26 December 2026, all four requests (both tables, in preview and production) were refused with status 401 and code `42501`. The public description of the API lists the eight functions and no tables. Amplify's own database check (`aws amplifygen3 db lint`, which needs Docker) found no errors in either environment. Its only two warnings say that the public can't reach these tables, which is the intention.

### 5. Deploy to Production

Only after everything in step 4 works, and with a separate yes:

```powershell
aws amplifygen3 deploy --app smallest-ask --env production
```

Production has its own empty database, so repeat every check in step 4 using `production`. Then put the address in the README, the article and the checklist.

### 6. Remove the Two Unused Roles

Done on 26 December 2026. The two roles the CLI made, whose names started with `Amplify-smallest-ask-`, are deleted. One of them still had `PowerUserAccess`. Both environments had already been deploying with the narrow roles, and both sites kept working. Only these two roles should be left:

```powershell
aws iam list-roles --query "Roles[?contains(RoleName,'smallest-ask')].RoleName" --output text
# smallest-ask-preview-minimal    smallest-ask-production-minimal
```

### If Something Goes Wrong Later

```powershell
aws amplifygen3 deployment list --app smallest-ask --env production
aws amplifygen3 rollback help
```

A rollback restores the site but not the database.

## Keeping Costs Under Control

- Check the [Amplify usage page](https://console.aws.amazon.com/amplifygen3/plan/usage) once a week during judging. If anything passes half its allowance, stop and find out why.
- Group changes into one deployment, because every deployment uses build compute.
- Set a small monthly budget with an email alert in [AWS Budgets](https://console.aws.amazon.com/billing/home#/budgets). [Budget alerts are free](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/).
- Stay on Amplify's Basic plan and the AWS Free account plan.
- Follow [the checks for the judging period](testing-plan.md#3-keep-it-running-while-its-judged), so the backend doesn't pause.
- To see what you've really been charged, open **Bills** in the [Billing console](https://console.aws.amazon.com/billing/home). It's free. The Cost Explorer API charges for each request.

## Removing Everything

Wait until judging is over. This is permanent.

```powershell
# 1. The app, its deployments and both databases
aws amplifygen3 app delete --app smallest-ask

# 2. The two roles from step 1
foreach ($envName in 'preview', 'production') {
  aws iam delete-role-policy --role-name "smallest-ask-$envName-minimal" --policy-name minimal
  aws iam delete-role --role-name "smallest-ask-$envName-minimal"
}

# 3. Logs. List them, then delete each one
aws logs describe-log-groups --log-group-name-prefix /aws/amplifygen3/smallest-ask --query "logGroups[].logGroupName"
aws logs delete-log-group --log-group-name <name>
```

If you have no other Gen 3 apps, delete `AmplifyGen3ServiceRole` in the [IAM console](https://console.aws.amazon.com/iam/home#/roles). Delete the budget too, if you made one.

**Check that nothing is left.** Each of these should show nothing for `smallest-ask`:

```powershell
aws amplifygen3 app list
aws iam list-roles --query "Roles[?contains(RoleName,'smallest-ask')].RoleName"
aws logs describe-log-groups --log-group-name-prefix /aws/amplifygen3/smallest-ask
aws logs describe-delivery-sources --query "deliverySources[?contains(name,'smallest-ask')].name"
aws logs describe-delivery-destinations --query "deliveryDestinations[?contains(name,'smallest-ask')].name"
```

In the console, look under [Amplify](https://console.aws.amazon.com/amplifygen3/), CloudWatch → Log groups, and IAM → Roles, with the region set to Mumbai. Check [Billing](https://console.aws.amazon.com/billing/home) again a few days later, because charges can take time to appear.

## If the Repair Doesn't Work

This is option B. It permanently deletes the app and both databases, so it needs a separate yes.

1. Check that there are still no rows worth keeping.
2. `aws amplifygen3 app delete --app smallest-ask`
3. Wait until `aws amplifygen3 app list` no longer shows it.
4. `aws amplifygen3 create --name smallest-ask`. If the name isn't available, change `name` in `amplify.jsonc` and use the new name everywhere in this plan.
5. Carry on from step 1. Both migrations run from the start, and the tests already cover that.
