import { round2 } from './formatters';

/*
 * Sums on a bill: what returned items take off it, and its profit. The backend (backend/src/utils/billMath.js)
 * and both apps do this in the same way; change them together.
 */

const num = (n) => Number(n) || 0;
export const itemQuantity = (item) => (item.isLoose ? num(item.weightGrams) / 1000 : num(item.qty));

/** Udhaar given on a bill, for both full and part Udhaar. */
export function udhaarOnBill(bill) {
  const credit = num(bill.payment?.udhaarAmount);
  return bill.payment?.mode === 'udhaar' ? credit || num(bill.grandTotal) : credit;
}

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

/**
 * Profit on one item: what it sold for less what the shop paid, both without GST, because GST collected
 * goes to the government. Purchase prices are taken to include GST, as on a supplier's bill.
 * The bill keeps the purchase price of its own day; older bills use today's. Unknown means 85% of the price.
 */
export function itemProfit(bill, item, productById) {
  const hasGst = num(bill.gstTotal) > 0;
  const withoutGst = (amount) => (hasGst ? (amount * 100) / (100 + num(item.gstPercent)) : amount);
  const known = num(item.costPrice) || num(productById.get(item.productId)?.purchasePrice);
  const guess = num(item.sellingPrice) * 0.85;
  const cost = known || (bill.gstMode === 'exclusive' && hasGst ? guess * (1 + num(item.gstPercent) / 100) : guess);
  return withoutGst(num(item.lineTotal)) - withoutGst(cost) * itemQuantity(item);
}

export const hasKnownCost = (item, productById) =>
  Boolean(num(item.costPrice) || num(productById.get(item.productId)?.purchasePrice));

export function billProfit(bill, productById) {
  const items = (bill.items || []).reduce((sum, item) => sum + itemProfit(bill, item, productById), 0);
  const lines = (bill.items || []).reduce((sum, item) => sum + num(item.lineTotal), 0);
  // The bill discount and round-off, again without the GST in them
  return items + (num(bill.grandTotal) - num(bill.gstTotal)) - (lines - lineGst(bill));
}

/** GST inside the item totals, before any bill discount. */
function lineGst(bill) {
  if (!(num(bill.gstTotal) > 0)) return 0;
  return (bill.items || []).reduce(
    (sum, i) => sum + (num(i.lineTotal) * num(i.gstPercent)) / (100 + num(i.gstPercent)),
    0
  );
}

/** Works out a bill's totals. `cart` has items, billDiscountType ('flat' or 'percent') and billDiscountValue. */
export function computeCartTotals(cart, shop) {
  const gstMode = shop?.gstMode === 'exclusive' ? 'exclusive' : 'inclusive';
  const isExclusive = gstMode === 'exclusive';
  let subtotal = 0;
  let itemDiscountTotal = 0;
  let gstTotal = 0;

  const items = cart.items.map((item) => {
    const gstPercent = shop?.gstEnabled ? num(item.gstPercent) : 0; // no GST at all while it is turned off
    const gross = round2(itemQuantity(item) * num(item.sellingPrice));
    const itemDiscount = Math.min(gross, num(item.itemDiscount));
    const net = gross - itemDiscount;
    const gstAmount = isExclusive ? (net * gstPercent) / 100 : (net * gstPercent) / (100 + gstPercent);
    subtotal += gross;
    itemDiscountTotal += itemDiscount;
    gstTotal += gstAmount;
    return {
      ...item,
      gstPercent,
      itemDiscount,
      grossTotal: gross,
      lineTotal: round2(net + (isExclusive ? gstAmount : 0)),
      gstAmount: round2(gstAmount),
    };
  });

  const net = Math.max(0, subtotal - itemDiscountTotal);
  const discount = num(cart.billDiscountValue);
  const billDiscountAmount = round2(
    cart.billDiscountType === 'percent' ? (net * Math.min(100, discount)) / 100 : Math.min(net, discount)
  );
  // GST is due on what the customer actually pays, so a bill discount lowers it in proportion
  if (net > 0) gstTotal *= 1 - billDiscountAmount / net;
  gstTotal = round2(gstTotal);
  const exact = round2(net - billDiscountAmount + (isExclusive ? gstTotal : 0));
  const whole = exact > 0 ? Math.max(1, Math.round(exact)) : 0;
  const grandTotal = shop?.roundOffBills === false ? exact : whole;

  return {
    items,
    subtotal: round2(subtotal),
    itemDiscountTotal: round2(itemDiscountTotal),
    billDiscountAmount,
    gstTotal,
    gstMode,
    roundOff: round2(grandTotal - exact),
    grandTotal,
  };
}

/** Grams that a customer gets for an amount, such as sugar for ₹20. Kept finer than a gram so the price is exact. */
export const gramsForAmount = (amount, pricePerKg) =>
  num(pricePerKg) > 0 ? round2((num(amount) / num(pricePerKg)) * 1000) : 0;

/** Products by both of their ids, since a bill may carry either. */
export const indexProducts = (products) =>
  new Map(products.flatMap((p) => [p.id, p._id].filter(Boolean).map((id) => [id, p])));

/** How a whole bill is paid back: the Udhaar comes off, and the rest goes back the way it came. */
export function refundOf(bill) {
  const p = bill.payment || {};
  const back = { udhaar: round2(udhaarOnBill(bill)), cash: num(p.cashAmount), upi: num(p.upiAmount), card: num(p.cardAmount) };
  if (!back.udhaar && !back.cash && !back.upi && !back.card) back[p.mode in back ? p.mode : 'cash'] = num(bill.grandTotal);
  return back;
}
