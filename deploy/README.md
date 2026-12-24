# Putting Cricket O'Clock on AWS

One template builds everything on one small server in your AWS account:

```
visitors ── HTTPS ──> Caddy ──> app server 1 ──┐
                            └─> app server 2 ──┴──> Postgres + Redis
```

Two app servers share one match. If one stops, the other carries on, and updates replace one at a time.

We rehearsed this set-up with 40 fans connected, killed one app server and then replaced both: every fan got every ball in order, and none of 647 page requests failed. GitHub repeats a smaller version on every push. The five parts used about 325 MB of memory.

## Cost

New AWS accounts (opened since 15 July 2025) start with $100 in credits and a free plan of up to six months, and this server size can be used on it. Without credits, expect about $14 a month in Mumbai: the server, a fixed address and a 20 GB disk. Check current prices on the AWS website, and set a budget alert under **Billing > Budgets**.

## Go live (about 15 minutes, mostly waiting)

1. Sign in to [the AWS console](https://console.aws.amazon.com) and choose **Asia Pacific (Mumbai)** at the top right.
2. Open **CloudFormation > Create stack > With new resources**.
3. Choose **Upload a template file**, pick `deploy/aws.yaml` from this repo, then **Next**.
4. Stack name: `cricket`. Type a new **AdminPassword** and paste your **GroqKey**. Leave the rest, then **Next**.
5. On the next page tick the box that says it may create IAM resources (it lets you open a terminal on your own server), then **Next** and **Submit**.
6. Wait until the stack says **CREATE_COMPLETE**. It says so only once the site really answers over HTTPS.
7. Open the **Outputs** tab. **Site** holds your live link, the address starting with `https://`.

Then check it from your computer: `npm run test:live -- https://your-link`

## Publish new code

Push to `main`. In the stack's **Outputs**, open **Terminal** and run:

```bash
sudo cricket-update
```

## If something goes wrong

- **The stack failed:** the **Events** tab says at which step. Delete the stack, then create it again. To keep the server for a look inside, choose **Preserve successfully provisioned resources** under the failure options first.
- **See what the site is doing:** in the terminal, `cd /opt/cricket/deploy && sudo docker compose logs --tail 50 app1 app2`
- **Change the Groq key:** `sudo nano /opt/cricket/deploy/.env`, then `sudo cricket-update`.
- **Turn it all off:** delete the stack in CloudFormation. This deletes the server and its data, and stops the cost.

## Good to know

- The passwords are in the server's start-up settings, which anyone who can sign in to your AWS account can read. Don't share the account.
- No login port is open to the internet. The terminal goes through AWS.
- The free address ends in `sslip.io` or `nip.io`, public services that turn an IP address into a name so the site can have HTTPS. The site answers on both, and **Site** shows the one that was checked. To use your own domain, point it at the server's address and fill in **SiteName**.
