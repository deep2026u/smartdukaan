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

/** Day and month only, such as 18 Dec. */
export const formatDay = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';

export function generateInvoiceNumber(prefix = 'C1', seq = 1) {
  const yr = new Date().getFullYear();
  const padded = String(seq).padStart(4, '0');
  return `SD-${prefix}-${yr}-${padded}`;
}

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
/** Stock is kept to 3 decimals because loose items are sold by the gram. */
export const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

/** Last 10 digits of a mobile number, or '' when there are fewer than 10. */
export function cleanPhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

/**
 * Calendar day (YYYY-MM-DD) as the shopkeeper sees it.
 * Cutting an ISO string instead gives the UTC day, which is still yesterday until 5:30 am in India.
 */
export function localDay(value) {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The customer's name, or '' for a walk-in sale (the server stores those as "Customer"). */
export function customerName(bill) {
  const { name = '', phone } = bill.customer || {};
  return !phone && /^(walk-in )?customer$/i.test(name.trim()) ? '' : name;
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
    customerName(bill) ? `Customer: ${customerName(bill)}` : null,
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

/** Splits CSV text into rows, honouring "quoted, values" and doubled quotes. */
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') endRow();
    else if (ch !== '\r') cell += ch;
  }
  endRow();
  return rows;
}

/** Reads products from CSV. Rows without a name or a selling price above 0 are left out. */
export function parseCsvProducts(csvText) {
  // Excel puts an invisible marker before the first header
  const [headers, ...lines] = parseCsvRows(String(csvText || '').replace(/^\uFEFF/, ''));
  if (!headers) return [];
  const amount = (value) => Math.max(0, Number(String(value || '').replace(/[₹,\s]/g, '')) || 0);

  const now = Date.now();
  return lines
    .map((cols, i) => {
      const obj = Object.fromEntries(headers.map((h, idx) => [h, cols[idx] ?? '']));
      const sellingPrice = amount(obj.sellingPrice);
      return {
        id: `imp-${now}-${i + 1}`,
        name: obj.name || '',
        nameHi: obj.nameHi || obj.name || '',
        sku: obj.sku || `SKU-${now}-${i + 1}`,
        barcode: obj.barcode || '',
        category: obj.category || 'staples',
        purchasePrice: amount(obj.purchasePrice),
        sellingPrice,
        mrp: amount(obj.mrp) || sellingPrice,
        gstPercent: amount(obj.gstPercent),
        hsnCode: obj.hsnCode || '',
        stock: amount(obj.stock),
        lowStockThreshold: 10,
        unit: obj.unit || 'packet',
        isLoose: /^(true|1|yes)$/i.test(obj.isLoose || ''),
        emoji: '📦',
      };
    })
    .filter((p) => p.name && p.sellingPrice > 0);
}
