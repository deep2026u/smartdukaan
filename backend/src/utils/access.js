/** What a cashier may see: their own counter's sales, and never what the shop paid for its goods. */

export const isOwner = (user) => user?.role === 'owner';

export const counterOf = (user) =>
  isOwner(user) ? 'OWNER' : String(user?.assignedCounter || 'C1').trim().toUpperCase();

/** Limits a query on records with a counterCode to the cashier's own counter. */
export const counterFilter = (user) => (isOwner(user) ? {} : { counterCode: counterOf(user) });

/** The counter a new record belongs to. An owner's device may upload what a cashier made on it. */
export const counterForNew = (user, sent) =>
  isOwner(user) ? String(sent || 'OWNER').trim().toUpperCase() : counterOf(user);

/** A product or stock entry without its purchase price, unless an owner asks. */
export function hideCost(user, doc) {
  if (!doc || isOwner(user)) return doc;
  const { purchasePrice, unitCost, ...rest } = doc.toObject ? doc.toObject() : doc;
  return rest;
}
