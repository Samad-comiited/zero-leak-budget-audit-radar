# Security controls and release checks

This checklist maps the 20 requested topics to this Node app. Local tests exercise application logic. They cannot certify the deployed proxy, database or browser.

| # | Topic | Control or deployment responsibility |
|---|---|---|
| 1 | HTTP/2 Rapid Reset | Vercel terminates HTTP/2. Confirm edge protections with the provider. Node timeouts only apply to the standalone server. |
| 2 | 52-character username | The app uses an email and a display name. There is no universal 52-character threshold. Reject overlong input and keep valid names intact. |
| 3 | SAML | No SAML provider or assertion consumer. |
| 4 | OAuth email identity | No OAuth. Local registration does not prove mailbox ownership. Do not use an unverified address to link identities. |
| 5 | GraphQL aliases | Fixed REST endpoints only. |
| 6 | Second-factor replay | No second factor is offered. If introduced, require expiring, single-use challenges. |
| 7 | Regex denial of service | Bound amount and email inputs, split email labels and limit JSON size, field count and depth. Review future patterns separately. |
| 8 | JWT algorithms | No JWT verifier. Sessions use opaque random tokens. |
| 9 | Request smuggling | Use strict Node parsing, origin-form paths and reject conflicting framing. Vercel controls parsing before the function. |
| 10 | Cache poisoning | Default to no-store for pages and API responses. Only packaged OCR assets explicitly opt into public caching. |
| 11 | Client IP | Trust the single platform address on Vercel and the socket locally. Missing or ambiguous addresses share one quota. Verify the platform overwrites its header in preview. |
| 12 | Views and row-level security | No SQL views in the schema. The server scopes claims by user. Keep database access private. This does not establish database-level RLS. |
| 13 | Token randomness | Sessions use 32 random bytes from Node crypto. Random counter cleanup is unrelated to authentication. |
| 14 | Timing | Perform scrypt and a fixed-length comparison for known and unknown users. Timing parity across database operations is not guaranteed. Registration status still reveals duplicates. |
| 15 | Padding oracle | No custom block cipher or decryption endpoint. |
| 16 | Prototype pollution | Reject reserved JSON keys and category names. Use own properties for limit lookup. |
| 17 | Template injection | No dynamic server template engine. Keep browser text escaped and retain the same-origin script policy. |
| 18 | External XML entities | JSON body readers accept application/json only. No XML parser. |
| 19 | WebSocket hijacking | No WebSocket endpoint. Browser writes with Fetch Metadata must be same-origin. |
| 20 | Unicode identity | Normalize display names to NFC and payment references to NFKC for comparison. Reject invisible format characters in new email addresses. This does not detect all lookalikes. |

Before rollout, run the Node tests, verify guest access and OCR in a preview, and check PostgreSQL quota persistence across instances. Confirm that any upstream proxies preserve the trusted IP boundary. Do not assume the local tests cover those steps.
