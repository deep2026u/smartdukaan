/** GST rates in force since 22 September 2025. */
export const GST_RATES = [0, 5, 18, 40];

/** The current rates, plus `rate` itself when an older product still uses another one. */
export const gstOptions = (rate) =>
  GST_RATES.includes(Number(rate) || 0) ? GST_RATES : [...GST_RATES, Number(rate)].sort((a, b) => a - b);
