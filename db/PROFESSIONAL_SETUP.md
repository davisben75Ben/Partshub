# PartsHub Professional backend setup

The GitHub code is prepared, but production registration must not be switched on until these external resources are configured and tested.

## 1. Create the D1 database
1. In Cloudflare, create a D1 database named \`partshub-professional\` (or use the existing PartsHub D1 database if one is already provisioned and its schema has been reviewed).
2. Bind it to the Worker as \`PARTSHUB_DB\`.
3. Apply \`db/professional-schema.sql\` with Wrangler against the intended database.
4. Do not put a made-up database UUID in \`wrangler.jsonc\`; use the actual ID returned by Cloudflare.

## 2. Configure Cloudflare Access
Create an Access application covering only \`/api/professional/*\` on the PartsHub hostname. Configure an identity provider and an allow policy for intended shop users. Keep \`/api/stripe/webhook\` outside Access so Stripe can deliver signed events.

Set Worker variables:
- \`ACCESS_TEAM_DOMAIN\`: exact issuer, e.g. \`https://your-team.cloudflareaccess.com\`
- \`ACCESS_AUD\`: the Access application's actual audience tag
- \`PUBLIC_APP_URL\`: canonical PartsHub origin

The Worker verifies the Access JWT signature, issuer, audience and expiry using the team's published signing keys. It does not trust an email header supplied by the browser.

## 3. Configure Stripe
Create two recurring Prices in Stripe and set their IDs as Worker secrets/variables:
- \`STRIPE_SECRET_KEY\` (secret)
- \`STRIPE_PRICE_MONTHLY\` (monthly shop membership Price ID)
- \`STRIPE_PRICE_ANNUAL\` (annual shop membership Price ID)
- \`STRIPE_WEBHOOK_SECRET\` (secret)

Configure a Stripe webhook endpoint at \`/api/stripe/webhook\` for:
- \`checkout.session.completed\`
- \`customer.subscription.created\`
- \`customer.subscription.updated\`
- \`customer.subscription.deleted\`

The Worker verifies the Stripe signature and uses subscription events to update membership status. It does not store card numbers.

## 4. Invite workflow
Shop owners/admins can create a time-limited, single-use invitation link for a named employee. Until an email delivery provider is configured, the link must be copied and sent by the shop administrator. The invited employee must authenticate using the exact invited email address.

## 5. Before production
- Test owner registration, employee invitation/acceptance, role restrictions and multiple shop locations.
- Test successful, failed, canceled and past-due subscription events using Stripe test mode.
- Configure rate limiting and monitoring.
- Review privacy policy, retention, terms and data-provider licensing.
- Only then add \`professional.html\` to the production asset-copy command and deploy.

No real shop account, sign-in, billing or technical reference data is active merely because these files are committed.
