# Contact form CAPTCHA: Cloudflare Turnstile

## Why

Since the form went live (18 Nov 2026), the Lambda logs show **17 messages delivered, and 15 of them arrived with no anti-bot token at all**, which means no JavaScript ran: a bot posting straight at `/api/contact`. The PR #14 filters catch some (honeypot 4, blocked name 4, repeated fields 2 since 1 Dec), but about one bot message a day still gets through. Logs hold drop reasons only, never message bodies.

Turnstile is Cloudflare's free CAPTCHA. Most real visitors never see it; a few get a single "Verify you are human" click. Bots that skip JavaScript can't get a token at all, which is exactly the traffic getting through today.

## How it works

1. The contact form (on the home page) loads Cloudflare's script only when the visitor scrolls near the form, so the hero is never slowed.
2. The widget quietly checks the browser and puts a one-use token in the form.
3. The Lambda asks Cloudflare (`siteverify`) whether the token is real, was solved on `haki.tools` or `www.haki.tools`, and was for this form.
4. Real token: the existing checks (honeypot, signed timestamp, spam heuristics) run as before and the email is sent.
   - Bad token: the bot gets the usual fake "thanks" and nothing is sent (log reason `spam:turnstile`).
   - No token: nothing is sent, and the visitor is told so (log reason `spam:turnstile-missing`). With JavaScript they see "Please complete the verification check above the button"; without JavaScript they land on `/contact/verify/`, which asks them to turn JavaScript on or email you.
   - Cloudflare unreachable, or the secret in SSM is wrong: the message is **let through** to the other filters (fail open), so a Cloudflare outage or a typo never loses a real customer. A wrong secret also logs `TURNSTILE_MISCONFIGURED`.

**Without JavaScript**, the form can no longer send. Before this change, that is how all the spam arrived. Visitors without JavaScript see a note under the form, and the `/contact/verify/` page, both giving your email address.

## Your steps (Everett)

Do these in order. Each step is safe on its own: nothing is blocked until step 4.

### 1. Approve and apply the infrastructure change

Line **C7** in [HOSTING-AND-COSTS.md](HOSTING-AND-COSTS.md): one new SSM parameter, $0/month (standard tier). If you approve it, `terraform apply` creates the parameter holding the placeholder `unset`, lets the Lambda read it, ships the new Lambda code, and updates the site's security headers to allow Cloudflare's script. While the value is `unset`, Turnstile stays off and the form works exactly as it does today.

### 2. Create the Turnstile widget (free)

1. Go to <https://dash.cloudflare.com/sign-up> and create a free account (no card needed). You do **not** add your domain to Cloudflare, and nothing changes at Namecheap.
2. In the left menu choose **Turnstile**, then **Add widget**.
3. Widget name: `haki.tools contact form`.
4. Hostnames: add `haki.tools` and `www.haki.tools`. (Add `localhost` only if you want to test the real key locally; not needed.)
5. Widget mode: **Managed**.
6. "Would you like to opt for pre-clearance?": **No**.
7. Click **Create**. You'll see two keys:
   - **Site key** (starts with `0x`). Public by design: it goes in the website's code.
   - **Secret key**. Private: it goes only in AWS (step 4). Leave the page open.

### 3. Put the site key in the website

Send the site key to Claude (it is public), or paste it yourself into `site/src/config/site.ts`:

```ts
const TURNSTILE_SITE_KEY = '0x...your site key...';
```

Merge and let the site deploy. The widget now runs and sends tokens, but the Lambda still ignores them (the secret is still `unset`).

### 4. Put the secret key in AWS (turns the check on)

Run this in your own terminal. It asks for the secret without showing it and keeps it out of your shell history:

```bash
read -rs "TS_SECRET?Turnstile secret key: " && aws ssm put-parameter --profile haki-tools --region us-east-1 --name /haki/contact/turnstile-secret --type SecureString --overwrite --value "$TS_SECRET" && unset TS_SECRET
```

Paste the secret key, press Enter. Within about 5 minutes the Lambda picks it up and the check is on.

To confirm it saved without printing it (you should see version 2 or higher):

```bash
aws ssm get-parameter --profile haki-tools --region us-east-1 --name /haki/contact/turnstile-secret --query Parameter.Version
```

### 5. Check it

Send yourself a message from <https://haki.tools/#contact>. It should arrive as before. Then, over the next days, the logs should show `spam:turnstile-missing` instead of spam arriving.

To turn the check off again at any time: run step 4 with the value `unset`.

## Local development

`npm run dev` uses Cloudflare's published always-pass test site key (`1x00000000000000000000AA`), so the form works at http://localhost:4321 with no account. The tests use the same key with Cloudflare's script stubbed out, and the Lambda tests mock `siteverify`. The test secret `1x0000000000000000000000000000000AA` passes every token; never put it in SSM.
