# Finance portal

One site for the books of Expresswash and Goalhub. It lives in `finance/`, shares the code in `src/`, and uses the same Supabase project and ledger as Expresswash.

| Task | Command |
| --- | --- |
| Run it here | `npm run dev:finance` (port 8081) |
| Build it | `npm run build:finance` (into `dist-finance/`) |
| Database checks | `psql "$DATABASE_URL" -f supabase/tests/finance.sql` (rolled back at the end, for a test database only) |

## Who can open it

- People with the role `finance`, `admin` or `super_admin` (the owner). An admin sees the books here only after the second sign-in step.
- Above the finance limit, and for every manual entry, the owner or an admin approves. An admin never approves their own request above the limit. Only the owner signs a month, changes limits and VAT, and adds or removes people.
- Everyone types a code from an authenticator app at each sign-in. The first sign-in shows the code to scan. The database also refuses the finance role without this step.
- A session ends after 30 minutes without activity.
- The owner adds and removes finance managers under Settings, People.

## Addresses

`/:business` is `all`, `expresswash` or `goalhub`. `all` is for looking only.

Each business's pages wear its own colours, logo and fonts. `all`, settings and history are neutral and show both logos. The looks are set in `finance/src/finance.css`, and the logos and photos are in `finance/public/brand/`.

| Page | Address |
| --- | --- |
| Home | `/:business/home` |
| Money in | `/:business/money-in`, `/:business/money-in/:payment` |
| Money out | `/:business/money-out`, `.../expenses/new`, `.../expenses/:id`, `.../transfers/new` |
| Receipts | `/:business/money-out/receipts`, `.../new`, `.../:receipt` |
| Supplier bills | `/:business/money-out/bills/new`, `.../:bill` |
| Money owed | `/:business/money-owed`, `/:business/money-owed/:invoice` |
| Approvals | `/:business/approvals`, `/:business/approvals/:request` |
| Reconcile | `/:business/reconcile/:account` (`bank`, `mpesa`, `mpesa_goalhub`, `cash`, `stuck`) |
| Ledger | `/:business/ledger`, `.../new`, `.../:entry` |
| Reports | `/:business/reports/profit-and-loss`, `balance-sheet`, `cash-flow`, `vat`, `money-owed`, `event-tickets` |
| Month close | `/:business/month-close/2026-12` |
| Contacts | `/:business/contacts`, `.../:contact` |
| Settings | `/settings/accounts`, `limits`, `vat`, `people` |
| History | `/history` |

Dates, searches and pages are in the address (`?from=2026-12-01&to=2026-12-31`).

## Order of release

1. Database: every migration in `supabase/migrations`, in order.
2. Edge functions: all of them, including the new `read-receipt`.
3. The Expresswash site, then the `group-finance` site in `render.yaml`.
4. In Supabase: turn on authenticator app codes (Authentication, Multi-factor), and add the portal address to the allowed redirect addresses.
5. In the portal: set approval limits, VAT and the day the books start, then add opening balances as a manual entry.

## Edge function settings

| Name | Used for |
| --- | --- |
| `SITE_URL` | Links in messages |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Email, including payment reminders |
| `ANTHROPIC_API_KEY` | Reading receipts and bills from a photo. Without it people type the figures |
| `LEDGER_INGEST_SECRET` | Events from Goalhub. The same value is set in Goalhub |
| `PESAPAL_*` | Payments and refunds |
