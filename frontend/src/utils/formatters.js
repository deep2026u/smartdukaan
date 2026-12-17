export function formatINR(amount) {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function generateInvoiceNumber(prefix = 'C1', seq = 1) {
  const yr = new Date().getFullYear();
  const padded = String(seq).padStart(4, '0');
  return `SD-${prefix}-${yr}-${padded}`;
}

export function buildWhatsAppBillUrl(bill, shop) {
  const digits = String(bill.customer?.phone || '').replace(/\D/g, '');
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const lines = [
    `*${shop?.name || 'SmartDukaan Store'}*`,
    shop?.address ? `${shop.address}` : null,
    shop?.gstin ? `GSTIN: ${shop.gstin}` : null,
    `--------------------------------`,
    `Bill No: *${bill.invoiceNumber}*`,
    `Date: ${formatDateTime(bill.createdAt)}`,
    bill.customer?.name ? `Customer: ${bill.customer.name}` : null,
    last10 ? `Mobile: ${last10}` : null,
    `--------------------------------`,
    ...bill.items.map((item) => {
      const qtyLabel = item.isLoose
        ? `${item.weightGrams >= 1000 ? `${(item.weightGrams / 1000).toFixed(2)}kg` : `${item.weightGrams}g`}`
        : `${item.qty} ${item.unit}`;
      return `• ${item.name} (${qtyLabel}) — *${formatINR(item.lineTotal)}*`;
    }),
    `--------------------------------`,
    bill.billDiscountAmount > 0 ? `Discount: -${formatINR(bill.billDiscountAmount)}` : null,
    bill.gstTotal > 0 ? `GST: ${formatINR(bill.gstTotal)}` : null,
    `*Grand Total: ${formatINR(bill.grandTotal)}*`,
    `Payment: ${bill.payment.mode.toUpperCase()} (${bill.payment.status.toUpperCase()})`,
    `Thank you for shopping with us! 🙏`,
  ]
    .filter(Boolean)
    .join('\n');

  const target = last10.length === 10 ? `91${last10}` : '';
  return `https://wa.me/${target}?text=${encodeURIComponent(lines)}`;
}

export const SAMPLE_CSV_TEMPLATE = `name,nameHi,sku,barcode,category,purchasePrice,sellingPrice,mrp,gstPercent,hsnCode,stock,unit,isLoose
Tata Sampann Besan 500g,टाटा बेसन 500g,BES-101,8904043902227,staples,55,65,70,5,1106,30,packet,false
Chana Dal Loose,चना दाल खुला,LSE-102,2000000002221,loose,72,88,95,0,0713,50,kg,true
Good Day Cashew 200g,गुड डे बिस्कुट 200g,SNK-103,8901063010123,snacks,32,38,40,18,1905,45,packet,false`;

export function parseCsvProducts(csvText) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (!cols[0]) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    rows.push({
      id: `imp-${Date.now()}-${i}`,
      name: obj.name || 'Unnamed Product',
      nameHi: obj.nameHi || obj.name || '',
      sku: obj.sku || `SKU-${Date.now()}-${i}`,
      barcode: obj.barcode || `${Math.floor(8900000000000 + Math.random() * 999999999)}`,
      category: obj.category || 'staples',
      purchasePrice: Number(obj.purchasePrice) || 0,
      sellingPrice: Number(obj.sellingPrice) || 0,
      mrp: Number(obj.mrp) || Number(obj.sellingPrice) || 0,
      gstPercent: Number(obj.gstPercent) || 0,
      hsnCode: obj.hsnCode || '',
      stock: Number(obj.stock) || 0,
      lowStockThreshold: 10,
      unit: obj.unit || 'packet',
      isLoose: obj.isLoose === 'true' || obj.isLoose === '1',
      emoji: '📦',
    });
  }
  return rows;
}
