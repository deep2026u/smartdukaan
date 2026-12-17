export function formatINR(amount) {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function generateInvoiceNumber(prefix = 'C1', seq = 1) {
  const yr = new Date().getFullYear();
  return `SD-${prefix}-${yr}-${String(seq).padStart(4, '0')}`;
}

export function buildWhatsAppBillUrl(bill, shop) {
  const digits = String(bill.customer?.phone || '').replace(/\D/g, '');
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const lines = [
    `*${shop?.name || 'SmartDukaan Store'}*`,
    shop?.address ? shop.address : null,
    shop?.gstin ? `GSTIN: ${shop.gstin}` : null,
    `--------------------------------`,
    `Bill No: *${bill.invoiceNumber}*`,
    `Date: ${formatDateTime(bill.createdAt)}`,
    bill.customer?.name ? `Customer: ${bill.customer.name}` : null,
    last10 ? `Mobile: ${last10}` : null,
    `--------------------------------`,
    ...(bill.items || []).map((item) => {
      const qtyLabel = item.isLoose
        ? item.weightGrams >= 1000
          ? `${(item.weightGrams / 1000).toFixed(2)}kg`
          : `${item.weightGrams}g`
        : `${item.qty} ${item.unit}`;
      return `• ${item.name} (${qtyLabel}) — *${formatINR(item.lineTotal)}*`;
    }),
    `--------------------------------`,
    bill.gstTotal > 0 ? `GST: ${formatINR(bill.gstTotal)}` : null,
    `*Grand Total: ${formatINR(bill.grandTotal)}*`,
    `Payment: ${String(bill.payment?.mode || 'cash').toUpperCase()}`,
    `Thank you for shopping! 🙏`,
  ]
    .filter(Boolean)
    .join('\n');

  const target = last10.length === 10 ? `91${last10}` : '';
  return `https://wa.me/${target}?text=${encodeURIComponent(lines)}`;
}
