import { badRequest, round2, udhaarOnBill } from './validation.js';

/*
 * Sums on a bill. The web app (frontend/src/utils/billMath.js) and the mobile app
 * (mobile/src/utils/billMath.js) take returned items off a bill in the same way; change them together.
 */

const num = (n) => Number(n) || 0;
export const itemQuantity = (item) => (item.isLoose ? num(item.weightGrams) / 1000 : num(item.qty));

/** Takes `amount` off what was paid: Udhaar first, then cash, UPI and card. Changes `payment`. */
function takeBack(payment, bill, amount) {
  const paid = { udhaar: num(payment.udhaarAmount), cash: num(payment.cashAmount), upi: num(payment.upiAmount), card: num(payment.cardAmount) };
  // Old bills carry only the way of paying, with no amounts
  if (!paid.udhaar && !paid.cash && !paid.upi && !paid.card) {
    const mode = payment.mode in paid ? payment.mode : 'cash';
    paid[mode] = mode === 'udhaar' ? udhaarOnBill(bill) : num(bill.grandTotal);
  }
  const back = {};
  let left = amount;
  for (const way of ['udhaar', 'cash', 'upi', 'card']) {
    back[way] = round2(Math.min(paid[way], left));
    paid[way] = round2(paid[way] - back[way]);
    payment[`${way}Amount`] = paid[way];
    left = round2(left - back[way]);
  }
  const ways = ['cash', 'upi', 'card'].filter((way) => paid[way] > 0);
  if (paid.udhaar > 0) payment.mode = 'udhaar';
  else {
    payment.status = 'paid';
    if (ways.length === 1) [payment.mode] = ways;
    else if (ways.length > 1) payment.mode = 'split';
    else if (payment.mode === 'udhaar') payment.mode = 'cash';
  }
  payment.cashTendered = 0;
  payment.changeReturned = 0;
  return back;
}

/**
 * Works out a bill after some of its items come back. `lines` are { productId, sellingPrice, qty } or
 * { ..., weightGrams }. More than is left on the bill is ignored.
 * Returns null when nothing can come back, { all: true } when nothing would be left on the bill, or
 * { changes, items, refund, back }: the new bill fields, what came back, and how it is paid back.
 */
export function takeItemsOff(bill, lines) {
  const left = bill.items.map((item) => ({ ...item }));
  const came = [];
  for (const line of lines || []) {
    const item = left.find(
      (i) =>
        i.productId === line.productId &&
        Math.abs(num(i.sellingPrice) - num(line.sellingPrice)) < 0.005 &&
        itemQuantity(i) > 0
    );
    if (!item) continue;
    const field = item.isLoose ? 'weightGrams' : 'qty';
    const had = num(item[field]);
    const off = Math.min(had, Math.max(0, num(line[field])));
    if (!(off > 0)) continue;
    const share = (had - off) / had;
    const was = { lineTotal: num(item.lineTotal), itemDiscount: num(item.itemDiscount) };
    item[field] = round2(had - off);
    item.lineTotal = round2(was.lineTotal * share);
    item.itemDiscount = round2(was.itemDiscount * share);
    came.push({
      productId: item.productId,
      name: item.name,
      unit: item.unit,
      isLoose: Boolean(item.isLoose),
      isManual: Boolean(item.isManual),
      sellingPrice: num(item.sellingPrice),
      qty: item.isLoose ? 1 : off,
      weightGrams: item.isLoose ? off : 0,
      gross: num(item.sellingPrice) * (item.isLoose ? off / 1000 : off),
      discount: was.itemDiscount - item.itemDiscount,
      gst: ((was.lineTotal - item.lineTotal) * num(item.gstPercent)) / (100 + num(item.gstPercent)),
    });
  }
  if (came.length === 0) return null;
  const items = left.filter((i) => itemQuantity(i) > 0);
  if (items.length === 0) return { all: true };

  const add = (key) => came.reduce((sum, c) => sum + c[key], 0);
  const net = num(bill.subtotal) - num(bill.itemDiscountTotal);
  const keep = net > 0 ? 1 - num(bill.billDiscountAmount) / net : 1; // part left after the bill discount
  const exact = num(bill.grandTotal) - num(bill.roundOff);
  const isExclusive = num(bill.gstTotal) > 0 && Math.abs(exact - net * keep - num(bill.gstTotal)) < 0.05;

  const subtotal = round2(num(bill.subtotal) - add('gross'));
  const itemDiscountTotal = round2(num(bill.itemDiscountTotal) - add('discount'));
  const billDiscountAmount = round2((subtotal - itemDiscountTotal) * (1 - keep));
  const gstTotal = num(bill.gstTotal) > 0 ? Math.max(0, round2(num(bill.gstTotal) - add('gst') * keep)) : 0;
  const nextExact = Math.max(0, round2(subtotal - itemDiscountTotal - billDiscountAmount + (isExclusive ? gstTotal : 0)));
  const rounds = Number.isInteger(num(bill.grandTotal)); // a bill in whole rupees stays in whole rupees
  const grandTotal = Math.min(num(bill.grandTotal), rounds ? Math.round(nextExact) : nextExact);
  const refund = round2(num(bill.grandTotal) - grandTotal);

  const payment = { ...bill.payment };
  const back = takeBack(payment, bill, refund);
  return {
    changes: {
      items,
      subtotal,
      itemDiscountTotal,
      billDiscountAmount,
      gstTotal,
      grandTotal,
      roundOff: round2(grandTotal - nextExact),
      payment,
    },
    items: came.map(({ gross, discount, gst, ...item }) => item),
    refund,
    back,
  };
}

/** Refuses a bill whose own numbers do not add up, which no app of ours sends. */
export function checkBillSums(bill) {
  const slack = 1 + bill.items.length * 0.01;
  const differs = (a, b) => Math.abs(a - b) > slack;
  const gross = bill.items.reduce((sum, i) => sum + itemQuantity(i) * num(i.sellingPrice), 0);
  if (bill.items.some((i) => num(i.sellingPrice) < 0 || itemQuantity(i) < 0)) throw badRequest('Bill has a negative item');
  const net = bill.subtotal - bill.itemDiscountTotal - bill.billDiscountAmount + bill.roundOff;
  const adds = !differs(bill.grandTotal, net) || !differs(bill.grandTotal, net + bill.gstTotal);
  if (differs(gross, bill.subtotal) || !adds || Math.abs(bill.roundOff) > 1) {
    throw badRequest('The total of this bill does not match its items');
  }
  const p = bill.payment || {};
  const paid = num(p.cashAmount) + num(p.upiAmount) + num(p.cardAmount) + num(p.udhaarAmount);
  if (paid > 0 && bill.grandTotal - paid > slack) throw badRequest('The payment is less than the bill total');
}
