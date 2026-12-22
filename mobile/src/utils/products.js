const GST_RATES = [0, 5, 18, 40]; // in force since 22 September 2025

/** The current rates, plus `rate` itself when an older product still uses another one. */
export const gstOptions = (rate = 0) =>
  GST_RATES.includes(Number(rate) || 0) ? GST_RATES : [...GST_RATES, Number(rate)].sort((a, b) => a - b);

export const isLow = (p) => Number(p.stock || 0) <= Number(p.lowStockThreshold ?? 10);

/** Cameras read a 12-digit UPC code with or without a 0 in front, so both are tried. */
export function barcodeVariants(code) {
  const clean = String(code || '').trim();
  if (/^0\d{12}$/.test(clean)) return [clean, clean.slice(1)];
  if (/^\d{12}$/.test(clean)) return [clean, `0${clean}`];
  return [clean];
}
