import { toNumber } from './formatters';

// Column names people use, compared without spaces, signs and capitals
const COLUMNS = {
  name: ['name', 'productname', 'product', 'item', 'itemname'],
  nameHi: ['namehi', 'hindiname'],
  sellingPrice: ['sellingprice', 'price', 'rate', 'sellprice', 'saleprice', 'selling', 'sp'],
  purchasePrice: ['purchaseprice', 'purchase', 'cost', 'costprice', 'buyprice', 'buyingprice', 'cp'],
  mrp: ['mrp'],
  stock: ['stock', 'qty', 'quantity', 'stockqty', 'openingstock'],
  barcode: ['barcode', 'code', 'ean'],
  gstPercent: ['gst', 'gstpercent', 'gstrate', 'tax'],
  hsnCode: ['hsn', 'hsncode'],
  sku: ['sku'],
  category: ['category'],
  unit: ['unit'],
  isLoose: ['isloose', 'loose'],
  lowStockThreshold: ['lowstockthreshold', 'lowstock', 'minstock'],
  emoji: ['emoji'],
};
const PLAIN_COLUMNS = ['name', 'sellingPrice', 'stock', 'barcode'];

function columnOf(title) {
  const clean = title.toLowerCase().replace(/[^a-z]/g, '');
  return Object.keys(COLUMNS).find((key) => COLUMNS[key].includes(clean));
}

function splitLine(line, separator) {
  const cells = [''];
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === separator && !quoted) cells.push('');
    else cells[cells.length - 1] += ch;
  }
  return cells.map((c) => c.trim());
}

/** A line of a hand-written list: "Tata Salt 1kg 28", or with stock before the price: "Tata Salt 1kg 50 28". */
function readPlainLine(line) {
  const barcode = line.match(/\b\d{8,14}\b/)?.[0] || '';
  let name = line
    .replace(barcode, ' ')
    .replace(/^\s*\d{1,3}[.)]\s+/, '')
    .trim();
  const numbers = [];
  while (numbers.length < 2) {
    const last = name.match(/[\s\-–:=|]+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:\/-)?$/i);
    if (!last) break;
    numbers.push(last[1]);
    name = name.slice(0, last.index).trim();
  }
  return { name, sellingPrice: numbers[0], stock: numbers[1], barcode, isLoose: /\b(loose|khula)\b/i.test(name) ? 'yes' : '' };
}

/**
 * Reads products from pasted text: cells copied from Excel, comma-separated text, or a plain list.
 * Returns the products, and how many lines had no usable name and price.
 */
export function parseProductList(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  const separator = lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(',')) ? ',' : null;
  let columns = PLAIN_COLUMNS;
  if (separator && lines.length) {
    const titles = splitLine(lines[0], separator).map(columnOf);
    if (titles.includes('name') || titles.includes('sellingPrice')) {
      columns = titles;
      lines.shift();
    }
  }

  const products = [];
  let skipped = 0;
  for (const line of lines) {
    let row = {};
    if (separator) splitLine(line, separator).forEach((cell, i) => columns[i] && (row[columns[i]] = cell));
    else row = readPlainLine(line);

    const amounts = {};
    for (const key of ['sellingPrice', 'purchasePrice', 'mrp', 'stock', 'gstPercent']) amounts[key] = toNumber(row[key]);
    if (!row.name || !(amounts.sellingPrice > 0) || Object.values(amounts).some((n) => !(n >= 0 && Number.isFinite(n)))) {
      skipped += 1;
      continue;
    }
    const isLoose = /^(true|yes|y|1|loose)$/i.test(row.isLoose || '') || /^kgs?$/i.test(row.unit || '');
    products.push({
      ...row,
      ...amounts,
      // Excel shortens long codes to 8.9E+12, which is no longer the barcode
      barcode: /e\+/i.test(row.barcode || '') ? '' : row.barcode || '',
      isLoose,
      unit: isLoose ? 'kg' : row.unit || 'packet',
    });
  }
  return { products, skipped };
}
