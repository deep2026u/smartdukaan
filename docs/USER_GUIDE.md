# SmartDukaan user guide

## Starting a shop

1. Open the web app, choose **New Shop**, and enter your name, shop name, mobile number and password.
2. Fill in the address, GSTIN (if you have one) and UPI ID. The UPI ID is what customers' payment QR codes pay into, so check it carefully.
3. Sign in and add products under **Products**, one at a time, from Excel or from a photo of a price list. Name, selling price and stock are enough; barcode, MRP and GST are under **More details**.

Use the **हिन्दी** button at the top to change the language (in the mobile app: **Menu**, or the sign-in page), and **Help** for short answers on any page.

If the platform requires approval, you can sign in once your shop is approved.

## Making a bill

1. Open **New Bill**. Tap products, search, or scan barcodes. Use **Quick Item** for something not in your list.
   - **Loose items:** enter the weight, or the money, such as sugar for ₹20.
   - Tap a quantity in the bill to type it. A USB scanner works without tapping the search box first.
   - If the stock shows less than you are selling, the app warns you but lets you sell. Correct the stock later.
   - A bill you have started is still there after closing or refreshing the app.
2. Tap **Take Payment** and choose how the customer paid. The name and mobile number are optional, except for Udhaar:
   - **Cash**: enter the amount received to see the change.
   - **UPI QR**: show the QR, then confirm once the money has actually arrived. The app cannot check your bank for you. If the owner has turned on Razorpay, the bill finishes by itself; see below.
   - **Card**: charge it on your card machine first. **Cash + UPI**: enter the cash part; the rest is paid by UPI.
   - In the mobile app, Card, Cash + UPI, item discounts and Hold need version 1.9.0 or newer.
   - **Udhaar**: adds the amount to the customer's khata. The name and a 10-digit mobile number are required. If the customer pays a part now, enter it under **Paying now**; only the rest goes on Udhaar.
3. Print the bill, or send it on WhatsApp. **Settings → Printer** (web app) shows which printer to buy, how to connect it, and prints a test bill. **Settings → Shop & UPI** shows how to set the payment QR.

Totals are rounded to whole rupees. You can turn this off in the settings.

**Hold** parks a bill so you can serve someone else. Continue it from **Held**, or **Held Bills** in the mobile app. Held bills stay on the device where they were made.

### Bills that finish by themselves after a UPI payment

This is optional. The owner turns it on in the web app; it then works in the web app and in mobile app versions made after 1.6.0. It needs the shop's own Razorpay account. Razorpay takes a fee from each payment, usually 2% + GST, and sends the money to your bank later.

1. Make an account at razorpay.com and finish the KYC with your PAN and bank account.
2. Ask Razorpay Support to turn on **QR Codes** for the account.
3. In Razorpay, open **Account & Settings → API Keys** and generate a Live key.
4. In the SmartDukaan web app, open **Settings → Shop & UPI**, enter the Key ID and Key Secret, and tap **Turn on**. Never send the secret to anyone.
5. Make a ₹1 bill, choose **UPI QR** and pay it. The bill should save itself and open the receipt.

- It also works for **Cash + UPI** and for a part paid by UPI on an Udhaar bill.
- Without internet, or if Razorpay does not answer, your own UPI QR and the confirm button are shown instead.
- Only the QR on the bill is confirmed. Money sent to your own UPI ID or QR stand is not.
- If money comes but no bill is made, it is listed in **Settings → Shop & UPI** (web app) for the owner.
- When goods come back, return the customer's money yourself: in cash, or as a refund on the Razorpay website.

## Without internet

Keep working. Bills, returns, Udhaar payments, products, stock changes and cash entries are saved on the device and uploaded by themselves later. The app shows how many are waiting.

- Do not clear browser data or uninstall the app while something is waiting.
- Signing out is safe: waiting items stay and upload when you sign in to the same shop again.
- Signing in to a **different** shop on that device asks before deleting waiting items.
- Open the app once with internet on each new device, so that it gets its own bill numbers.
- Registering, signing in, staff changes and shop settings need internet.

## Returns

Open **Bills**, find the bill, and return it. Stock goes back and any Udhaar on that bill is reversed. A return cannot be undone.

If only some items came back, choose **Return some items** (mobile: **Return Items**). The app shows how much to take off the Udhaar and how much to give back.

If the customer had already paid part of that Udhaar, their balance becomes an advance (shown as a minus) and is used on their next Udhaar bill.

## Udhaar

- **Collect** records a payment. If the customer gives more than they owe, choose to return the change or keep it as an advance.
- **Udhaar Collected Today** on the Bills page counts only payments recorded with Collect today, by the owner or any cashier. While online, the page refreshes itself about once a minute.
- The page opens on **All Udhaar**: everyone who has taken Udhaar, even if they have paid it all. Those who owe most come first. **To collect** shows only those who still owe.
- On a computer the customers are listed in a table: last Udhaar, total, paid, left and status. On phones and tablets each customer is a card with the same details.
- **See khata** shows every Udhaar bill and payment of that customer. Tap **View bill** to open a bill.
- Payments clear the oldest Udhaar first, so any amount left shows on the newest bills.
- The WhatsApp button opens a ready-made reminder for you to send.

## Staff

Under **Staff**, add cashiers with their own mobile number, password and counter. You choose what each may do:

| Permission | Allows |
| --- | --- |
| Bill | Making bills, and returning bills of their own counter |
| Manage products | Products, stock, suppliers |
| View reports | Dashboard, with their own counter's numbers |
| Manage Udhaar | Adding customers and collecting payments |

What a cashier sees:

- **Only their own counter.** Bills, sales, reports, customers and Udhaar totals of other counters and of the owner are hidden.
- **Never** profit, expenses, cash in drawer, purchase prices, salary, staff or shop settings. If staff add a product, open it later and fill in the purchase price yourself.
- A customer may pay Udhaar at any counter. A cashier finds a customer of another counter by searching their name or mobile, and then sees that customer's balance and payments.
- Two cashiers on the same counter see each other's bills. Give each their own counter to keep them apart.

Changes apply almost at once when the cashier is online. Changing a password, or disabling the account, signs them out everywhere.

## Staff salary

Owners have a **Staff Salary** page. It needs internet.

- **Web app:** tap **Menu** (three lines), then **Staff Salary**. The **Staff** page also has a button for it.
- **Mobile app 1.5.0 and later:** tap **Menu**, then **Staff Salary**, or **Salary & Attendance** on a cashier under **Staff**.

Choose a month to see what each cashier earned, was paid and is still owed.

1. Set the cashier's rate, per month or per day. A new rate applies from the chosen month onward; earlier months keep the old one.
2. Open **Attendance** and tap a day to mark it present, half day or absent. Days with a login or a bill count as present by themselves.
3. Use **Advance**, **Bonus** or **Cut money** as needed, then **Pay Salary**.

- **Monthly** staff get the full salary, less one day's pay for each day you mark absent (half for a half day). Unmarked days are not cut.
- **Daily** staff are paid for the days they worked.
- Salary and advances paid in cash are also entered as an expense in the cash book. Deleting the entry removes that expense.
- Each month stands alone: money still owed, or an advance larger than the salary, does not move to the next month.

## Cash and expenses

Owners can write down money spent, or cash put into the drawer, under **Cash & Expenses**. The page shows how much cash the shop should have.

## Reading the reports

- **Estimated profit** uses each product's purchase price. Where that is missing it assumes cost is 85% of the selling price, so fill in purchase prices for a real figure.
- Choose **Today's sales**, **Last 7 days** or **Last 30 days** at the top of the Dashboard. Sales, payments and profit follow that choice; cash in drawer, Udhaar and stock always show the position now.
- **How customers paid** shows Cash, UPI / Online, Card and Udhaar for the chosen period. Tap a box to see its bills. If there are none in that period, the box shows the date of the last one.
- Cash and UPI also count Udhaar collected, so together the boxes can be more than sales. Each box shows how much of it is Udhaar collected.
- To see every UPI bill, open **Bills** and choose **UPI / Online** in the payment list.
- Dashboard totals cover the bills on that device: about the last three months on a new device.
- **Cash in drawer** adds up everything so far. It does not reset each day.

## Changing your password

The owner opens **Settings → Password** in the web app, or **Shop Settings & Plan → Password** in the mobile app (version 1.11.0 or newer), and fills in **Change password**. The device you use stays signed in; all your other devices are signed out. Bills not yet uploaded stay on those devices and go up after you sign in there again.

Do this when someone else knows your password, when support gave you a temporary one, or when a phone is lost or sold.

## Forgotten password

- **Cashier**: the owner sets a new one under **Staff**.
- **Owner**: on the sign-in page tap **Forgot password?**, enter your mobile number, and type the 6-digit code you receive with a new password. The code works for 10 minutes. All your devices are then signed out.
   - The code goes to your **recovery email**. Save it once: **Settings → Password** in the web app, or **Shop Settings & Plan → Password** in the mobile app (version 1.11.0 or newer; in 1.10.0 it is under **Shop**). If SmartDukaan has SMS turned on, it also comes to your mobile.
   - No recovery email, or no code? Contact SmartDukaan support for a temporary password.

## Upgrading the plan

Open **Settings → Plan** in the web app, or **Shop Settings & Plan → My Plan** in the mobile app. It shows your plan, the day it ends, and the plans you can buy with today's monthly and yearly prices.

Choosing a plan sends a request for that price. It becomes active when SmartDukaan confirms your payment. If the price changes later, your open request keeps the price you chose.

- **Renewing the same plan** adds the new days to the days you have left.
- **Moving to another plan** keeps the value of the days left. For example, 30 days left on a ₹299 plan become about 15 days on a ₹599 plan, added to the period you paid for.

### When a trial or plan ends

The app warns you five days before. After the end you have 7 more days (SmartDukaan can change this). Then new bills and new staff stop until you renew. You can still see everything, take Udhaar payments, return bills and download a backup. Bills that could not upload stay on the device and go up after you renew.

A plan also limits staff, counters and products. At the limit you cannot add more until you choose a bigger plan. A free trial has no limits.

## Getting help from SmartDukaan

Tap **Help** at the top. Owners can read messages from SmartDukaan there, send a request and read the answer. A red number means something new.

## Platform admin

Sign in at `/super-admin/login`.

| Page | Use it to |
| --- | --- |
| Shops | View shops; **Approve** or **Reject** a new shop, suspend or reactivate one; give a plan by hand (no payment is recorded) |
| Users | Suspend a person (the shop owner cannot undo it), or use **Reset Password** to issue a temporary password |
| Subscriptions & Plans | Set plan names and monthly and yearly prices, add a plan, or stop selling one. Owners see changes the next time they open the Plan page |
| Payments | Mark an upgrade request **Payment Received** (this starts the plan) or reject it. **Refund** takes back the plan time that payment gave; send the money yourself |
| Support Tickets | Answer requests that owners send from **Help** |
| Announcements | Send a message to all shops, one plan, a place or chosen shops; remove it again |
| Platform Settings | Support phone and email, trial length, extra days after a plan ends, new registrations and approval |
| Audit logs | See what admins did |

Before resetting an owner's password, confirm you are really speaking to the owner, for example by calling the registered number.
