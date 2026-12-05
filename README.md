# ZERO LEAK — Budget Audit Radar

Competition-ready local website for transparent expense auditing. It includes a server-backed demo login, seeded claims, exact integer-paise accounting, CSV import/export, duplicate reference detection, receipt date and amount checks, category budget checks, an explainable disputed vault, a live audit radar, reports, local persistence, and an optional server-side Groq receipt extraction endpoint.

## Run locally

Requirements: Node.js 20 or newer.

```powershell
npm test
npm start
```

Open the landing page at `http://localhost:3000`. **Open full demo** starts a guest workspace with its own sample data and budget. Use its sample CSV, receipt parser, radar, vault, reports, and export, or enter your own test claims. **Try an audit example** runs an individual scenario through the same rules without saving a claim. **Create a workspace** starts a personal account with an empty ledger.

Demo credentials:

- Email: `demo@zeroleak.local`
- Password: `ZeroLeak@123`

The server stores personal, guest, and legacy sample claims separately. Without `DATABASE_URL` it uses `data/transactions.json`. With PostgreSQL configured, the server initializes the schema for users, sessions, budgets, and claims. **Reset demo data** restores the current demo’s sample claims and budget. Login uses a salted scrypt hash and an HttpOnly session cookie.

## Deterministic audit rules

The server converts claim amounts to integer paise and checks the payment reference, supplied receipt dates and amounts, category limits, and the workspace total budget. The approved balance changes only for approved claims. The disputed vault lists each rule a claim triggered. **Audit rules** shows the exact categories and checks in the app. The guest demo uses local receipt parsing. A signed-in workspace can also use Groq when configured.

## Optional Groq receipt intelligence

The frontend calls `/api/receipt-intelligence`. The server reads `GROQ_API_KEY` and `GROQ_MODEL` from the process environment and never exposes the credential to the browser. The endpoint requires the authenticated session. Without a key, the local parser remains available.

```powershell
Copy-Item .env.example .env
$env:GROQ_API_KEY = "your-groq-key"
$env:GROQ_MODEL = "llama-3.1-8b-instant"
npm start
```

Do not commit `.env` or paste a live credential into source, screenshots, logs, or a public repository. Revoke any credential that has been shared in chat and create a fresh one for judging.

## Hosted database + frontend/backend deployment

1. Create a hosted PostgreSQL database with Neon, Supabase, Railway, or another PostgreSQL provider and copy its pooled `DATABASE_URL`.
2. Create a private Vercel project from this folder. The included `vercel.json` sends the same deployment to the Node backend, so the frontend and API share one origin.
3. Add `DATABASE_URL`, `GROQ_API_KEY` (optional), `GROQ_MODEL`, and `NODE_ENV=production` as Vercel environment variables. Do not add secrets to the repository.
4. Deploy. On the first request/start, the backend creates the tables shown in `db/schema.sql`, seeds the demo account and claims, and then serves the dashboard.

With PostgreSQL configured, each account can sign in from another device and access its saved budget and ledger.

## CSV import format

Use `merchant,reference,amount,date,category` as headers. Add `receiptDate`, `receiptAmount`, or `note` as needed. Dates use `YYYY-MM-DD`. The server audits up to 250 rows per upload in CSV order. Download reports as CSV from the Reports screen or the top bar.

## Vercel

The included `vercel.json` routes the Node server as a Vercel function. Import this folder as a private Vercel project, set `DATABASE_URL`, `GROQ_API_KEY` and optionally `GROQ_MODEL` in the project environment variables, then deploy. Never put the key in `public/` or frontend code.
