# Move Expresswash to another Supabase project

Target project: `airzodpllaoeuvntzqki`. This sets up the project from empty. It does not copy customers, orders, staff sign-ins or books from the earlier project. The live site keeps using the earlier project until part D.

All commands run in the Mac's Terminal and need Node and git. Passwords and keys go only into Supabase, Vercel or the Terminal prompt, never into a chat.

## A. Link and look (changes nothing in the database)

```
git clone -b claude/project-thread-lg5sis https://github.com/newtvn/expresswash-ke.git expresswash-new
cd expresswash-new
npx supabase@latest login
npx supabase@latest link --project-ref airzodpllaoeuvntzqki
npx supabase@latest db query --remote --read-only -f supabase/new-project/1-look.sql
```

Go on only if it says 0 people, 0 updates and 0 tables. If it shows anything else, stop: the project already holds something, and that decides the next step.

## B. Build the database and the functions

Run these one at a time and stop at the first error.

```
npx supabase@latest db query --remote -f supabase/new-project/2-prepare.sql
npx supabase@latest db push --remote --dry-run
npx supabase@latest db push --remote
npx supabase@latest db query --remote --read-only -f supabase/new-project/3-confirm.sql
npx supabase@latest functions deploy create-user generate-pdf read-receipt refund-payment send-notification stk-push --use-api
npx supabase@latest functions deploy payment-callback ledger-ingest --use-api --no-verify-jwt
npx supabase@latest functions deploy notification-worker --use-api
```

The dry run should list 114 updates. Every row of the confirm step should say OK.

## C. Settings in the new Supabase project

1. Authentication, URL Configuration: set the Site URL to `https://www.expresscarpets.co.ke`, and add `https://www.expresscarpets.co.ke/**` and `https://expresswash-ke.vercel.app/**` to the redirect URLs.
2. Authentication, Sign In / Providers: turn on Google with the existing client ID and secret. In Google Cloud, add `https://airzodpllaoeuvntzqki.supabase.co/auth/v1/callback` to that client's authorised redirect addresses.
3. Integrations, Vault: add two secrets, `supabase_url` with `https://airzodpllaoeuvntzqki.supabase.co`, and `service_role_key` with this project's service role key. The scheduled messages need them.
4. Edge Functions, Secrets: add `SITE_URL` (`https://www.expresscarpets.co.ke`), `PAYMENT_PROVIDER`, `PESAPAL_ENVIRONMENT` (`live`), `PESAPAL_CONSUMER_KEY`, `PESAPAL_CONSUMER_SECRET`, `PESAPAL_IPN_ID`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and `LEDGER_INGEST_SECRET` (a new long random value). `ANTHROPIC_API_KEY` is optional.
5. PesaPal: register `https://airzodpllaoeuvntzqki.supabase.co/functions/v1/payment-callback` as a payment notification address. The ID it gives is `PESAPAL_IPN_ID`. The earlier ID belongs to the earlier project.

## D. Point the live site at it

In Vercel, open the Expresswash project, then Settings, Environment Variables. For Production, change:

- `VITE_SUPABASE_URL` to `https://airzodpllaoeuvntzqki.supabase.co`
- `VITE_SUPABASE_ANON_KEY` to this project's anon key (Supabase, Project Settings, API Keys)

Nothing changes for customers until the next deploy, which happens when the release is merged.

## E. Make the owner

After the release is live, sign up on the site with the owner's email. Then run this in the Supabase SQL editor, with that email in place of the example:

```sql
UPDATE public.profiles SET role = 'super_admin' WHERE email = 'owner@example.com';
```
