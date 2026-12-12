# Security Summary

**Reviewed Files**: 15 source files (`server.ts`, `server/*.ts`, `shared/types.ts`, `src/**/*.ts(x)`) + dependency audit (`bun audit`: 0 vulnerabilities across 261 packages)
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Rate-Limit IP Spoofing | `server/security.ts` | 281 | Rate limiters could be bypassed by sending spoofed `X-Forwarded-For` headers from a client request. | Medium | Fixed | Switched client key extraction to Express `req.ip` with `app.set('trust proxy', 1)` so only the trusted proxy hop determines the client address. |
| Bot Session Eviction & Input Bounds | `server/telegramBot.ts`, `server.ts` | 30–36, 1075, 65–69 | Web simulator chats shared the same in-memory session pool as live Telegram users and accepted arbitrary `sessionId` strings without a dedicated endpoint rate limit. | Medium | Fixed | Split `tgSessions` and `simSessions` into isolated maps, restricted simulator `sessionId` to `[a-zA-Z0-9_-]`, and added a dedicated 60 req/min rate limiter on `/api/bot/simulate`. |
| Spreadsheet Formula Injection | `src/components/AdminConsoleView.tsx` | 170–173 | Exported order CSV files wrote customer names, addresses, and comments directly into cells, allowing spreadsheet apps to evaluate leading `=`, `+`, `-`, or `@` payloads as formulas. | Medium | Fixed | Added `sanitizeCsvCell` to prefix leading `=`, `+`, `-`, `@`, tab, and carriage-return characters with an apostrophe (`'`) before CSV quoting. |
| Passcode Strength & Timestamp Drift | `server/security.ts` | 98–104, 361–368 | First-run admin setup accepted whitespace-only or single-character repeated passcodes, and Mini App signature verification did not reject future-dated `auth_date` timestamps. | Medium | Fixed | Added whitespace and repeated-character rejection on admin passcode claim and bounded `auth_date` to `<= nowSec + 60` (24-hour window). |
| Missing CSP & URL Scheme Guard | `server/security.ts`, `server/telegramBot.ts`, `src/components/BotSimulatorView.tsx` | 244–252, 1174, 184–189 | Responses lacked a strict `Content-Security-Policy` header, outbound Telegram API calls did not validate the token shape, and simulator `webAppUrl` parsing did not explicitly check the HTTPS protocol. | Low | Fixed | Added `Content-Security-Policy` and `Cross-Origin-Opener-Policy` headers, validated the Telegram token format before building API URLs, and enforced `u.protocol === 'https:'` in the UI parser. |
| Bot Token Exposure in Chat History | `.env` / AI Studio Secrets | — | The Telegram bot token was previously pasted directly into chat during initial setup, meaning it exists in conversation logs. | High | Needs Follow-Up | Token is isolated server-side in gitignored `.env` and never sent to browsers; regenerate the token via `@BotFather` (`/revoke`) and store the fresh value in AI Studio Secrets (`TELEGRAM_BOT_TOKEN`). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & Token Isolation | `server/telegramBot.ts`, `server.ts` | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, and `ADMIN_PASSCODE` are read strictly on the server via `process.env`; no secrets appear in client bundles or tracked source files. |
| Telegram Mini App Integrity | `server/security.ts`, `server.ts` | `/api/orders` validates `telegramInitData` using constant-time HMAC-SHA256 (`WebAppData` key derivation) and a 24-hour timestamp window (`verifyTelegramInitData`). |
| Webhook Authentication | `server.ts`, `server/security.ts` | `/api/telegram/webhook` requires an exact constant-time match on `x-telegram-bot-api-secret-token` against `TELEGRAM_WEBHOOK_SECRET` and logs unauthorized attempts. |
| Server-Authoritative Pricing | `server/store.ts`, `server/catalog.ts` | Order totals and unit prices are always looked up from the server catalog by validated SKU (`^[a-zA-Z0-9_-]{1,32}$`); client prices are never accepted. |
| Catalog Path Confinement | `server/catalog.ts` | Resolves the product data file via `path.resolve` confined to `public/assets/aistudio/` with no user-controlled filesystem paths. |
| Admin Access Control | `server/security.ts`, `server.ts` | Admin passcode is salted and hashed with `crypto.scryptSync`, checked with `crypto.timingSafeEqual`, and protected by ephemeral HMAC-signed Bearer tokens and `authLimiter` (12 req/min). |
| Safe Rendering & Telegram HTML Escaping | `server/telegramBot.ts`, `src/**/*.tsx` | All Telegram `HTML` replies escape user/catalog text via `escapeHtml()`, and React components render text through standard JSX bindings with zero `dangerouslySetInnerHTML` calls. |

---

## PoC Verification

### 1. Rate-Limiter Client IP Spoofing
#### Summary
| Field | Value |
|---|---|
| Issue Type | Rate-Limit Bypass via Untrusted Proxy Header |
| Impact | Medium |
| Affected File | `server/security.ts:281` |
| Test Scenario | `POST /api/admin/login` with spoofed `X-Forwarded-For: 203.0.113.10, 198.51.100.2` headers rotating per request. |

#### How It Was Fixed
Configured Express with `app.set('trust proxy', 1)` (`server.ts:45`) and updated `createRateLimiter` (`server/security.ts:281`) to key buckets on `req.ip || req.socket.remoteAddress`, ignoring client-forged leftmost `X-Forwarded-For` hops.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `POST /api/admin/login` with forged `X-Forwarded-For` header | Enters `authLimiter` middleware (`server.ts:253`) |
| 2 | Express resolves `req.ip` using `trust proxy = 1` (last trusted hop only) | Spoofed leftmost IPs ignored |
| 3 | `createRateLimiter` (`server/security.ts:281–303`) increments bucket for `req.ip` and blocks after 12 requests/min | **Handled Safely (HTTP 429)** |

#### Conclusion
**Fix Verified** — Rotating `X-Forwarded-For` headers in client requests no longer resets rate-limit buckets.

---

### 2. Simulator & Telegram Session Isolation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Pool Memory Eviction & Unsanitized Session Identifier |
| Impact | Medium |
| Affected File | `server/telegramBot.ts:30–36,1075`, `server.ts:65–69,185` |
| Test Scenario | `POST /api/bot/simulate` with `{"sessionId": "../../admin\n\tflood", "text": "/start"}` sent at high volume. |

#### How It Was Fixed
Separated live bot sessions (`tgSessions`) from web simulator sessions (`simSessions`), sanitized `sessionId` to alphanumeric/dash/underscore characters, and added `simulatorLimiter` (60 req/min) on `/api/bot/simulate`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request hits `POST /api/bot/simulate` (`server.ts:185`) | Checked by `simulatorLimiter` (60/min limit) |
| 2 | `simulateBotStep` (`server/telegramBot.ts:1075–1077`) strips non-`[a-zA-Z0-9_-]` chars and prepends `sim:` | Special characters removed |
| 3 | `getOrCreateSession` (`server/telegramBot.ts:35–36`) routes `sim:...` keys exclusively into `simSessions` | **Handled Safely (`tgSessions` untouched)** |

#### Conclusion
**Fix Verified** — Simulator traffic and malformed session IDs cannot corrupt or evict active Telegram customer sessions.

---

### 3. CSV Spreadsheet Formula Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Untrusted Formula Evaluation in Exported CSV |
| Impact | Medium |
| Affected File | `src/components/AdminConsoleView.tsx:170–173` |
| Test Scenario | Customer order placed with name `=CMD\|'/C calc'!A0` exported via `Экспорт CSV` in the admin panel. |

#### How It Was Fixed
Added `sanitizeCsvCell` in `handleExportCsv` to detect any cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r` and prepend a leading apostrophe (`'`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Admin clicks `Экспорт CSV` (`src/components/AdminConsoleView.tsx:168`) | Calls `sanitizeCsvCell(order.customerName)` |
| 2 | Regex `/^[=+\-@\t\r]/` matches `=CMD|'/C calc'!A0` at line 171 | Prepends `'` -> `'=CMD|'/C calc'!A0` |
| 3 | Wrapped in double quotes (`"'=CMD|'/C calc'!A0"`) and downloaded as UTF-8 CSV | **Handled Safely (inert text cell)** |

#### Conclusion
**Fix Verified** — Spreadsheet software treats prefixed cells as plain text instead of executable formulas.

---

### 4. Tampered or Future-Dated Telegram Mini App Signature
#### Summary
| Field | Value |
|---|---|
| Issue Type | Authentication Signature & Timestamp Window Check |
| Impact | High |
| Affected File | `server/security.ts:320–368`, `server.ts:136–154` |
| Test Scenario | `POST /api/orders` submitting `telegramInitData` with valid-looking hex `hash`, tampered `user` ID, or future `auth_date = now + 3600`. |

#### How It Was Fixed
`verifyTelegramInitData` computes the Telegram `WebAppData` HMAC-SHA256 digest with constant-time comparison (`crypto.timingSafeEqual`) and verifies `authDateSec > 0 && authDateSec <= nowSec + 60 && nowSec - authDateSec <= 86400`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request hits `POST /api/orders` with `telegramInitData` (`server.ts:135–138`) | Passed to `verifyTelegramInitData` |
| 2 | HMAC-SHA256 comparison (`server/security.ts:355`) and timestamp bounds (`server/security.ts:361–368`) run | Tampered hash or skewed `auth_date` rejected |
| 3 | Server logs security warning and returns HTTP `401` (`server.ts:145`) before `createStoreOrder` | **Handled Safely (Order Rejected)** |

#### Conclusion
**Fix Verified** — Forged or expired Telegram Mini App identities are rejected with HTTP 401 before order creation.
