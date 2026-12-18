/**
 * Looks up product metadata for an unknown barcode using Open Food Facts
 * when online. Returns null cleanly if offline or not found.
 */
export async function lookupExternalBarcode(barcode) {
  const clean = String(barcode || '').trim();
  if (!clean || !navigator.onLine) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(clean)}.json?fields=product_name,brands,quantity,categories_tags,image_front_small_url,image_front_url,image_url`,
      { signal: controller.signal }
    );
    clearTimeout(timer);

    if (!res.ok) return null;
    const data = await res.json();
    if (data.status !== 1 || !data.product) return null;

    const p = data.product;
    const brand = p.brands ? p.brands.split(',')[0].trim() : '';
    const rawName = p.product_name?.trim() || '';
    const qty = p.quantity?.trim() || '';
    const fullName = [brand && !rawName.toLowerCase().includes(brand.toLowerCase()) ? brand : '', rawName, qty]
      .filter(Boolean)
      .join(' ')
      .trim();

    if (!fullName) return null;

    const cats = (p.categories_tags || []).join(' ').toLowerCase();
    let category = 'staples';
    if (cats.includes('dairy') || cats.includes('milk') || cats.includes('bread')) category = 'dairy';
    else if (cats.includes('snack') || cats.includes('biscuit') || cats.includes('tea') || cats.includes('beverage')) category = 'snacks';
    else if (cats.includes('oil') || cats.includes('spice') || cats.includes('sauce')) category = 'oil_masala';
    else if (cats.includes('soap') || cats.includes('clean') || cats.includes('care')) category = 'home_care';

    return {
      name: fullName,
      category,
      barcode: clean,
      unit: 'packet',
      imageUrl: p.image_front_small_url || p.image_front_url || p.image_url || '',
    };
  } catch {
    return null;
  }
}
