# SmartDukaan technical guide

## Overview

```
Web app (IndexedDB)  ─┐
                      ├─ HTTPS + JWT ─►  Express API  ─►  MongoDB
Mobile app (SQLite)  ─┘
```

Each shop is a tenant identified by `businessId`. The server always takes it from the signed-in user, never from the request.

Roles are `owner`, `cashier` (with permission flags) and `super_admin` (separate login and token, not accepted on shop routes).

## Where things are

| Topic | File |
| --- | --- |
| Web offline data and sync | `frontend/src/services/db.js` |
| Mobile sync | `mobile/src/services/sync.js` |
| Mobile storage | `mobile/src/services/sqlite.js` (`sqlite.web.js` is its browser twin; keep both interfaces the same) |
| Bill upload, returns | `backend/src/controllers/billController.js` |
| Razorpay (a shop's UPI payments) | `backend/src/utils/razorpay.js`, `backend/src/utils/qrPayments.js`, `services/razorpayQr.js` in `frontend/src` and `mobile/src` (twins; change them together) |
| Password reset codes | `backend/src/controllers/recoveryController.js`, `backend/src/utils/sendCode.js` |
| Sign-in checks | `backend/src/middleware/auth.js` |
| Production configuration rules | `backend/src/config/env.js` |

The web and mobile sync code follow the same rules. Change them together.

## Environment variables

| Where | Name | Meaning |
| --- | --- | --- |
| backend | `MONGO_URI` | Database. Use a replica set (Atlas is one) so transactions work |
| backend | `JWT_SECRET` | Signs logins. In production the API refuses to run if it is missing or the example value |
| backend | `RAZORPAY_ENC_KEY` | Optional. Encrypts the shops' Razorpay secrets; without it `JWT_SECRET` is used. If the one in use changes, shops must enter their keys again |
| backend | `CORS_ORIGIN` | Comma-separated web addresses allowed to call the API |
| backend | `PORT` | Local port, default 5000 |
| backend | `ALLOW_DEV_OTP` | `true` returns the reset OTP in the reply. Ignored in production |
| backend | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Emails password reset codes. Off while `SMTP_HOST` is empty. Port 465 uses TLS at once, any other port must offer STARTTLS in production |
| backend | `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `MSG91_SENDER_ID` | Sends the same codes by SMS. Off while the key or template is empty. The template holds the code as `##OTP##` |
| backend | `SUPER_ADMIN_*` | Used only by `npm run seed:admin` |
| frontend | `VITE_API_URL` | API address, including `/api`. Read at build time |
| frontend | `VITE_SUPPORT_WHATSAPP` | Support number with country code. Empty hides the button |
| mobile | `EXPO_PUBLIC_API_URL` | API address, set in `eas.json` for builds |

## Offline sync

**Saving.** An action is written to the device in one transaction: the bill, stock, customer balance and ledger entry together. Bills carry `syncStatus`. Every other change goes into an `outbox` table.

**Uploading.** Pending bills and outbox entries go out in the order they were made, so a new product arrives before its bill, and a bill before its payment. This happens after each action, on reconnect, on return to the mobile app, and every minute while something is pending.

- Bills and money or stock changes carry a `clientTxnId`. The server ignores one it has already stored, so retries are safe.
- Network errors, 401, 408, 429, 5xx and suspended-shop replies are retried later.
- Any other refusal is recorded as `rejected` in the outbox and shown to the user. Refused bills stay pending with a `syncError`.

**Downloading.** Shop, products and customers are fetched in full. Bills are fetched by change date from a saved cursor, starting with 92 days. The effect of still-pending work is added on top of the server's numbers, so a refresh never undoes an unsent sale. If something is sold during the download, those numbers are fetched again.

**Bill numbers.** `<counter>D<device>-<yy>-<number>`, such as `C1D2-26-0001`: counter C1, device 2. At most 16 characters, as GST requires. The owner's counter is `OW`. A device gets its number once from `POST /shop/device` and keeps it, so two offline devices never print the same bill number. Each series continues from the highest number known to the device or the server (`shop.invoiceSeqs`). Until a device has a number, it uses the older `SD-<series>-<year>-<number>`.

**Returned items.** The bill itself becomes smaller, and `returns` keeps what came back and how it was repaid: Udhaar first, then cash, UPI and card. If nothing is left, the whole bill is returned.

**Bill sums.** `billMath.js` exists in the backend, web and mobile. Change all three together. The server refuses a bill whose sums do not add up, puts a cashier's bill on their own counter, and stores the purchase price of that day (`costPrice`), which only the owner sees.

## API

All paths start with `/api`. Send `Authorization: Bearer <token>`. Errors look like `{ "message": "..." }`, sometimes with a `code`.

| Method and path | Access |
| --- | --- |
| `POST /auth/register`, `/auth/login`, `/auth/forgot-password`, `/auth/reset-password` | Public, rate limited |
| `GET /auth/me` | Signed in |
| `POST /auth/change-password` | Owner; needs the current password. Ends all other sign-ins and returns a new token |
| `GET`, `POST /auth/recovery-email` · `POST /auth/recovery-email/confirm` | Owner; changing it needs the password and a code sent to the new email |
| `GET /shop/profile` · `PUT /shop/profile` | Signed in · owner |
| `POST /shop/device` | Signed in; gives the device its number for bill numbers |
| `GET /products` | Signed in; `purchasePrice` only for the owner |
| `POST /products`, `PUT /products/:id`, `DELETE /products/:id`, `POST /products/bulk-import` | `canManageProducts` |
| `GET /bills` | Signed in; a cashier gets only their own counter |
| `POST /bills/sync`, `POST /bills/:id/return` | `canBill`; a cashier can return only their own counter's bills |
| `GET`, `PUT`, `DELETE /payments/razorpay`, `GET /payments/unbilled`, `POST /payments/unbilled/:ref/settle` | Owner |
| `POST /payments/qr`, `GET /payments/qr/:ref`, `POST /payments/qr/:ref/close` | `canBill` |
| `GET /customers` | Signed in |
| `GET /customers/udhaar-transactions` | Signed in; without `canManageUdhaar`, only their own counter |
| `POST /customers`, `POST /customers/:id/udhaar-payment`, `GET /customers/:id/ledger` | `canManageUdhaar` |
| `/inventory/suppliers`, `GET /inventory/movements`, `POST /inventory/adjust` | `canManageProducts`; `unitCost` only for the owner |
| `GET /cash`, `POST /cash` · `DELETE /cash/:id` | `canViewReports`, own counter only · owner |
| `/staff` | Owner |
| `GET /salary?month=YYYY-MM`, `PUT /salary/:staffId/rate`, `PUT /salary/:staffId/attendance`, `POST /salary/:staffId/entries`, `DELETE /salary/entries/:id` | Owner |
| `GET /subscription` · `POST /subscription/upgrade` | Owner |
| `GET /support/contact` | Public |
| `GET /support/inbox` · `POST /support/tickets` · `POST /support/tickets/:id/reply` | Owner |
| `/admin/*` | Super admin token |
| `GET /health` | Public |

Plans and prices:

- The `SubscriptionPlan` collection is the only source of plan names and prices. `backend/src/utils/plans.js` holds the shared rules and fills an empty database once.
- `POST /subscription/upgrade` takes `planId`, `billingCycle` (`monthly` or `annual`) and the `amount` shown to the owner. A different current price returns 409 `PRICE_CHANGED`. The server always sets the amount.
- `starter` and `pro`, sent by old web pages, mean `BASIC` and `PREMIUM`.
- Payment status can go pending → successful or failed, failed → successful, successful → refunded. Payment and shop are saved in one transaction.
- Dashboard MRR is what each running shop last paid for its current plan, with a yearly payment divided by 12.

When a plan ends:

- `backend/src/utils/planAccess.js` holds the rules. New bills stop at the plan's end plus `planGraceDays`, unless `stopWhenPlanEnds` is off.
- Every shop sent to the apps carries `planAccess` (`endsAt`, `stopsAt`, `limits`), so the rule also works offline.
- `/bills/sync` reports a refused bill in `failed`; the device keeps it and it uploads after renewal. Bills made before the stop are accepted for 7 more days. Returns are always accepted.
- Over a plan limit, staff and product requests get 403 `PLAN_LIMIT`.

UPI payments that confirm themselves (Razorpay, optional for each shop):

- Each shop enters its own keys. They are checked with Razorpay, then the secret is stored encrypted in `RazorpayAccount` and never sent back. `shop.razorpayOn` tells the apps to use it.
- `POST /payments/qr` takes a `ref` made by the device and an `amount`. The same `ref` always gives the same single-use QR. The apps keep the `ref` with the cart and ask for its status every 3 seconds; there is no webhook to set up.
- The bill carries `payment.qrRef`. While saving it, the server links the payment to that one bill and sets `upiVerified` and `razorpayPaymentId` only if the shop's own QR was paid, for that amount, with live keys. The same fields sent by a device are ignored.
- Razorpay's errors are returned as 400, 409 or 424, never 401, because the apps sign out on a 401.
- `RAZORPAY_BASE_URL` points tests at a stand-in server. It is ignored in production.

Paging:

- `GET /products?afterId=&limit=1000` walks the whole catalogue. Pass the last `_id` until `hasMore` is false.
- `GET /bills?since=<ISO date>&afterId=&limit=500` returns bills changed since then, with the next `cursor`. Without `since` it returns the latest 200, which mobile app 1.0.0 relies on.

`POST /bills/sync` takes `{ bills: [...] }`, at most 100, and replies with `syncedIds` and `failed`. Each bill succeeds or fails alone.

`POST /customers/:id/udhaar-payment` accepts `paidAt`, so a payment taken offline keeps its own date, up to 90 days back.

## Edge cases handled

| Situation | What happens |
| --- | --- |
| Double tap on the final button | One bill |
| Upload succeeds but the reply is lost | The retry is recognised; stock and Udhaar move once |
| One bad bill in a batch | The others are saved; the bad one is reported |
| Two counters sell the same item together | Stock changes are applied inside MongoDB, so none is lost |
| Price edited while others are selling | Stock is not sent unless it was edited |
| More sold than the stock shows | The sale goes on with a warning; stock goes below zero and the next purchase fills it |
| Bill made and returned offline | Both reach the server |
| Payment for a customer added offline | Matched by mobile number |
| Sign-in to another shop with unsent bills | Asks first; cancelling keeps them |
| Cleared browser or reinstalled app | Bill numbers continue from the server |
| Cashier disabled, password changed or shop suspended | Takes effect on the next request; unsent work stays on the device |
| No UPI ID saved | No QR is shown (it used to show a made-up ID) |
| Billing between midnight and 5:30 am | Counted on the shop's local date |
| Udhaar bill saved by the old version without its khata entry | `npm run repair:udhaar` in `backend` lists them; add `-- --apply` to restore them |
| Loose items | Stock kept to 3 decimals (1 gram) |
| Customer pays the QR while the page is refreshed or the bill is closed | Found when **Take Payment** is opened again |
| Bill changed after its QR was paid | The cashier takes the rest in cash, or leaves the money for the owner's list |
| Paid in cash after the QR was shown | The QR is closed first, so the customer cannot pay twice |
| Long receipts | Print completely, across pages |

## Screen text and Hindi

Pages write English and wrap it in `tr('...')` from `frontend/src/utils/i18n.js`; the Hindi is in `utils/hi.js` under the same English text. Values go in as `tr('Only {0} left', n)`. Text without a Hindi line is shown in English. Call `useLang()` in a page so it redraws when the language changes.

In the mobile app, use `components/Text.js`, `components/TextInput.js` and `Alert` from `utils/dialogs.js`. They translate by themselves from `mobile/src/utils/hi.js`; `Only {0} left` there also matches "Only 5 left". Give `Text` the `raw` property for names.

## Tests

`backend/tests/api.test.js` covers sign-in, permissions, shop separation, sync retries, returns, Udhaar, salary, stock, cash, plans and admin actions against a real MongoDB. `backend/tests/razorpay.test.js` covers Razorpay against a stand-in server (`fakeRazorpay.mjs`). There are no automated tests for the web or mobile apps in the repository.

## Unused code

These are not used by the running apps and can be deleted once you agree: `frontend/src/features`, `frontend/src/store/store.js`, `PosPage.jsx`, `RegisterPage.jsx`, `mobile/src/context/AppContext.js`, `mobile/src/services/storage.js`, and the built files in `mobile/dist-web`.
