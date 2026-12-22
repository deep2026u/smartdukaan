/**
 * Finds Udhaar bills that never reached the customer's khata. Versions before 22 Dec 2026
 * saved the bill first and the Udhaar after it, so an interruption in between lost the Udhaar.
 *
 *   npm run repair:udhaar               lists them, changes nothing
 *   npm run repair:udhaar -- --apply    adds the missing Udhaar to each customer's balance
 *
 * Safe to run again: a repaired bill is recognised and skipped.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { findMissingUdhaar, restoreUdhaar } from '../utils/udhaarRepair.js';

const apply = process.argv.includes('--apply');

mongoose.set('autoIndex', false); // listing must not write anything, not even indexes
mongoose.set('autoCreate', false);

try {
  await connectDB();
  const missing = await findMissingUdhaar();
  for (const { bill, credit } of missing) {
    const day = new Date(bill.clientCreatedAt || bill.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    console.log(`${bill.businessId}  ${bill.invoiceNumber}  ${bill.customer.name}  ₹${credit}  ${day}`);
    if (apply) console.log((await restoreUdhaar(bill)) ? '   added to khata' : '   already there');
  }
  console.log(`${missing.length} bill(s) missing from khata.`);
  if (missing.length && !apply) console.log('Nothing changed. Run again with --apply to add them.');
} catch (err) {
  console.error('Repair failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
