# Going live

## Before deploying

- [ ] **Back up the production database.**
- [ ] Set a strong `JWT_SECRET` on the backend host. **Without it the new API will not run.** Changing an existing secret signs everyone out once; unsent bills are kept only by the new web and mobile versions.
      `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- [ ] Set `MONGO_URI`, and `CORS_ORIGIN` to the exact web address, for example `https://app.example.com`.
- [ ] Set `VITE_API_URL` and `VITE_SUPPORT_WHATSAPP` for the web build.
- [ ] So that owners can reset their own password, add these to the **backend** project in Vercel (Settings → Environment Variables), then redeploy. Never put them in the code:
      - **Email:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. For Gmail: `smtp.gmail.com`, `587`, your address, a Google **App password** (needs 2-step verification), and your address again.
      - **SMS (optional):** `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `MSG91_SENDER_ID`. India needs a DLT-approved sender and template; write the code in the template as `##OTP##`.
- [ ] Use Node 20.19 or newer on the host.
- [ ] Ask shops to sync all pending bills **before** they update. The old apps delete unsent bills at sign-in.

## Deploy, in this order

1. **Backend.** Then open `/api/health` and sign in to check.
2. **Super admin:** run `npm run seed:admin` against the production database, once.
3. **Missing Udhaar:** run `npm run repair:udhaar` in `backend`. It only lists Udhaar bills that never reached the customer's khata. Check the list, then run `npm run repair:udhaar -- --apply` to add them.
4. **Web app.**
5. **Mobile app:** `eas build --profile preview` for an APK, or `--profile production` for the Play Store. The version is now 1.11.0. It prints bills, which needs a new build; an update over the air is not enough. The Play Store also needs a higher `versionCode` for each upload.

The new backend still accepts mobile app 1.0.0. Mobile app 1.3.0 also works with the old backend: bills, returns, Udhaar, stock, products and staff were tested. The new web app does not, so keep this order.

**Shops registered for GST must turn GST on** in the web app's settings after this update. While it is off, bills carry no GST at all. The dashboard reminds an owner who has a GSTIN but has GST off.

## Try it for real

On the live system, with a test shop:

- [ ] Register, set up, add a product, make a bill, and print it **on the real receipt printer**
- [ ] Scan the UPI QR with a phone and check the payee name
- [ ] If a shop uses Razorpay: enter its Live keys in Settings → Shop & UPI, pay a ₹1 bill by UPI QR, and check that the bill saves itself and the money shows in Razorpay
- [ ] Turn off the internet, make a bill, reload the page, reconnect, and check it uploads
- [ ] Return a bill, then only one item of another bill; check stock and Udhaar
- [ ] Print a bill from the phone
- [ ] Sign in as a cashier and check that they see only their own counter, and no profit
- [ ] Install the APK on a real phone; try the camera scanner and an offline bill
- [ ] Reset an owner's password from Super Admin
- [ ] Save a recovery email in Settings, sign out, and reset the password with **Forgot password?**
- [ ] In Super Admin → Platform Settings, enter the support phone and email and turn on showing them to shops
- [ ] Run one shop for a few days before inviting others

## Known limits

**Decide before selling widely**

| Limit | Effect |
| --- | --- |
| Reset codes need your own email or SMS account | Until `SMTP_*` or `MSG91_*` is filled in, owners cannot reset their own password; support must do it. With email only, an owner must first save a recovery email in Settings |
| No payment gateway for plans | Plan payments to SmartDukaan are collected and approved by hand. Razorpay is only for a shop's own customers |
| Razorpay tested only against a stand-in | Try real keys with a ₹1 bill before a shop relies on it. Mobile app 1.6.0 and older still need the confirm button |
| Products saved with 12% or 28% GST | These rates ended on 22 September 2025. The app keeps them until you edit the product; ask your accountant for the right rate |

**Good to know**

- Selling more than the stock shows is allowed, and stock then goes below zero until it is corrected.
- Receipts are not a complete GST tax invoice for every case, such as inter-state sales. Have an accountant check them.
- Announcements and support requests are in the web app only, not in the mobile app.
- Mobile app 1.3.0 and older do not say in advance that a plan has ended. The server still refuses the bills, and they stay on the phone until the shop renews.
- Sign-in rate limits are kept in memory, so on Vercel each instance counts separately.
- Vercel does not support the live-update socket. The apps do not need it.
- In the mobile app, the owner can change shop details, the UPI ID, GST and bill settings, and choose a plan (from 1.9.0). Razorpay, cashier permissions and backup are in the web app only. In 1.8.0 the Shop Settings & Plan page does not open; install 1.9.0.
- A device that has never been online with the new version has no device number yet. Until it gets one, it uses the older bill numbers, which two offline computers on one counter could repeat.

## Look after it

- Turn on automatic database backups, and practise restoring one.
- Watch the host's logs for errors, and have an uptime checker call `/api/health`.

## Troubleshooting

| Problem | Likely cause |
| --- | --- |
| Every API call fails right after deploying | `JWT_SECRET` or `MONGO_URI` missing; see the host's logs |
| Web app says it cannot connect, but `/api/health` works | `CORS_ORIGIN` does not match the web address, or a wrong `VITE_API_URL` at build time |
| Bills stay pending | Press **Sync** and read the message. Usually offline, signed out, or billing turned off for that cashier |
| "Too many attempts" | Wait 15 minutes (one hour for registrations) |
| Web app still looks old after an update | Close all its tabs and open it again |
