# ZERO LEAK — Budget Audit Radar

Competition-ready local website for transparent expense auditing. It includes a private guest demo, seeded claims, exact integer-paise accounting, CSV import/export, duplicate reference detection, receipt date and amount checks, category budget checks, an explainable disputed vault, a live audit radar, reports, local persistence, and an optional server-side Groq receipt extraction endpoint.

## Run locally

Requirements: Node.js 20 or newer.

```powershell
npm ci
npm test
npm start
```

Open the landing page at `http://localhost:3000`. **Open full demo** starts a guest workspace with its own sample data and budget. Use its sample CSV, receipt parser, radar, vault, reports, and export, or enter your own test claims. **Try an audit example** runs an individual scenario through the same rules without saving a claim. **Create a workspace** starts a personal account with an empty ledger.

Use **Open full demo** for isolated sample data. Shared demo sign-in is disabled.

The server stores personal, guest, and legacy sample claims separately. Without `DATABASE_URL` it uses `data/transactions.json`. With PostgreSQL configured, the server initializes the schema for users, sessions, budgets, and claims. **Reset demo data** restores the current demo’s sample claims and budget. Login uses a salted scrypt hash and an HttpOnly session cookie.

## Deterministic audit rules

The server converts claim amounts to integer paise and checks the payment reference, required receipt dates and amounts, expense area caps, and the workspace total budget. The approved balance changes only for approved claims. The disputed vault lists each rule a claim triggered. **Audit rules** shows the workspace's caps and checks.

## Receipt images and autofill

Choose a PNG, JPEG, or WebP image up to 10 MB in **Transactions → Scan receipt** or attach it while adding a claim. The browser reads the image using bundled English OCR, including a contrast adjustment for dark screenshots. The scanner proposes the merchant, final total, receipt date, and payment reference. The sample receipt button scans a synthetic UPI screenshot locally.

When Groq is configured, uploading an image in a personal workspace also sends a resized copy to Groq to help read the receipt. ZERO LEAK saves only the claim fields the user submits. Autofill preserves fields the user has entered and leaves differences between the two readings for manual review. If Groq is unavailable, local OCR and manual entry are available.

## Budget allocation and overlap checks

Use **Budget allocation** or **Add an expense area** in a claim to create a category with its own cap. The selector, CSV audit, reports, and audit rules use the same saved areas. Caps share the workspace total and cannot be lowered below previously approved spend in the area.

The server checks normalized names, established aliases, and parent/child wording before creating an area. For example, Car and Auto fares belong under Travel, and Staff Lunch belongs under Meals. With Groq configured, a personal workspace can opt into a semantic check that compares the proposed name and description with its saved areas. Local checks remain available without Groq, and the form directs an overlapping name to its existing area.

## AI configuration

The authenticated `/api/receipts/scan` endpoint reads `GROQ_API_KEY` and `GROQ_VISION_MODEL` on the server. Configure an image-capable Groq model for scanning. `GROQ_MODEL` controls the separate text model used for category comparisons. The audit rules independently determine all claim outcomes.

```powershell
$env:GROQ_API_KEY = "your-groq-key"
$env:GROQ_VISION_MODEL = "qwen/qwen3.8-27b"
$env:GROQ_MODEL = "llama-3.1-8b-instant"
npm start
```

Do not commit `.env` or paste a live credential into source, screenshots, logs, or a public repository. Revoke any credential that has been shared in chat and create a fresh one for judging.

## Hosted database + frontend/backend deployment

1. Create a hosted PostgreSQL database with Neon, Supabase, Railway, or another PostgreSQL provider and copy its pooled `DATABASE_URL`.
2. Import the GitHub repository into Vercel. The included `vercel.json` serves the frontend and Node API from the same origin. You can also create and connect Neon to the Vercel project through the Vercel Marketplace.
3. Add `DATABASE_URL` to the project's Production environment, or use the value injected by the Neon integration. To enable AI, add `GROQ_API_KEY` and optionally set `GROQ_VISION_MODEL` and `GROQ_MODEL`.
4. Deploy. On the first request/start, the backend creates the tables shown in `db/schema.sql`, seeds the demo account and claims, and then serves the dashboard.

With PostgreSQL configured, each account can sign in from another device and access its saved budget and ledger.

## CSV import format

Use `merchant,reference,amount,date,category` as headers. Include receiptDate and receiptAmount for approval. The note column is optional. Dates use `YYYY-MM-DD`. The server audits up to 250 rows per upload in CSV order. Download reports as CSV from the Reports screen or the top bar.


## Deployment limits

Configure DATABASE_URL on Vercel for shared counters and persistent workspaces. The local JSON mode uses process-local counters. Login allows 40 attempts per IP and 10 per email per 15 minutes. Registration allows 8 attempts and guest creation allows 12 per IP per hour. AI reservations across both features are limited to 20 per user and 300 globally per UTC day, including failed provider calls. Windows reset at fixed UTC boundaries. Guest ledgers hold 200 claims and personal ledgers hold 5,000. Missing receipt fields dispute new claims. Entered values do not prove receipt authenticity. Historical claims are unchanged.
