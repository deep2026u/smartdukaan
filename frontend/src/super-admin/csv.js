/** A cell starting with = + - or @ would run as a formula in Excel, and shop names are typed by strangers. */
const cell = (value) => {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Loads every page of a list, not only the one on screen. */
export async function loadAll(fetchPage) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const { data } = await fetchPage({ page, limit: 100 });
    items.push(...(data.items || []));
    if (page >= data.pages) return items;
  }
}

export function downloadCsv(name, headers, rows) {
  const csv = [headers, ...rows].map((r) => r.map(cell).join(',')).join('\n');
  // The mark at the start makes Excel read Hindi names correctly
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export const errorText = (err, fallback) => err.response?.data?.message || fallback;
