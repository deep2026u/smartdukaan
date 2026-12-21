import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, StyleSheet, Linking, Alert, Platform, Share } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RefreshCw, MessageCircle, RotateCcw, Printer, Search, X } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { buildWhatsAppBillUrl, formatDateTime, formatINR } from '../utils/formatters';

const BILLS_PER_PAGE = 10;

export default function BillsScreen() {
  const bills = useAppStore((s) => s.bills);
  const products = useAppStore((s) => s.products);
  const cashEntries = useAppStore((s) => s.cashEntries);
  const shop = useAppStore((s) => s.shop);
  const syncPendingBills = useAppStore((s) => s.syncPendingBills);
  const returnBill = useAppStore((s) => s.returnBill);

  const [tab, setTab] = useState('bills'); // 'bills' | 'daily'
  const [reportMode, setReportMode] = useState('day'); // 'day' | 'month'
  const [selectedDate, setSelectedDate] = useState(null); // optional YYYY-MM-DD from tapping a day row
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pendingCount = bills.filter((b) => b.syncStatus === 'pending').length;

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return bills;
    return bills.filter((b) => {
      const inv = (b.invoiceNumber || '').toLowerCase();
      const cname = (b.customer?.name || '').toLowerCase();
      const cphone = (b.customer?.phone || '').toLowerCase();
      return inv.includes(q) || cname.includes(q) || cphone.includes(q);
    });
  }, [bills, search]);

  const totalPages = Math.max(1, Math.ceil(filteredBills.length / BILLS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const paginatedBills = useMemo(
    () => filteredBills.slice((safePage - 1) * BILLS_PER_PAGE, safePage * BILLS_PER_PAGE),
    [filteredBills, safePage]
  );

  const dailyHistory = useMemo(() => {
    const prodMap = new Map();
    for (const p of products) {
      if (p.id) prodMap.set(p.id, p);
      if (p._id) prodMap.set(p._id, p);
    }
    const dayMap = new Map();
    for (const b of bills) {
      if (b.status === 'returned' || b.status === 'cancelled') continue;
      const iso = (b.createdAt || '').slice(0, 10);
      if (!iso) continue;
      const entry = dayMap.get(iso) || { date: iso, bills: 0, sales: 0, profit: 0, expenses: 0 };
      entry.bills += 1;
      entry.sales += Number(b.grandTotal || 0);
      for (const item of b.items || []) {
        const prod = prodMap.get(item.productId);
        const unitCost =
          prod && Number(prod.purchasePrice) > 0
            ? Number(prod.purchasePrice)
            : Number(item.sellingPrice || 0) * 0.85;
        const qtyEq = item.isLoose ? Number(item.weightGrams || 0) / 1000 : Number(item.qty || 0);
        entry.profit += Number(item.lineTotal || 0) - unitCost * qtyEq;
      }
      dayMap.set(iso, entry);
    }
    for (const ce of cashEntries || []) {
      if (ce.type !== 'out') continue;
      const iso = (ce.entryDate || ce.createdAt || '').slice(0, 10);
      if (!iso) continue;
      const entry = dayMap.get(iso) || { date: iso, bills: 0, sales: 0, profit: 0, expenses: 0 };
      entry.expenses += Number(ce.amount || 0);
      dayMap.set(iso, entry);
    }
    return Array.from(dayMap.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((d) => ({
        ...d,
        sales: Math.round(d.sales),
        profit: Math.max(0, Math.round(d.profit)),
        expenses: Math.round(d.expenses),
        netProfit: Math.round(Math.max(0, d.profit) - d.expenses),
      }));
  }, [bills, products, cashEntries]);

  const periodReport = useMemo(() => {
    const prodMap = new Map();
    for (const p of products) {
      if (p.id) prodMap.set(p.id, p);
      if (p._id) prodMap.set(p._id, p);
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    const activeDayIso = selectedDate || todayIso;
    const monthIso = activeDayIso.slice(0, 7);
    const prefix = reportMode === 'day' ? activeDayIso : monthIso;

    let sales = 0;
    let profit = 0;
    let units = 0;
    let count = 0;
    for (const b of bills) {
      if (b.status === 'returned' || b.status === 'cancelled') continue;
      if ((b.createdAt || '').slice(0, prefix.length) !== prefix) continue;
      count += 1;
      sales += Number(b.grandTotal || 0);
      for (const item of b.items || []) {
        const prod = prodMap.get(item.productId);
        const unitCost =
          prod && Number(prod.purchasePrice) > 0
            ? Number(prod.purchasePrice)
            : Number(item.sellingPrice || 0) * 0.85;
        const qtyEq = item.isLoose ? Number(item.weightGrams || 0) / 1000 : Number(item.qty || 0);
        profit += Number(item.lineTotal || 0) - unitCost * qtyEq;
        units += item.isLoose ? 1 : Number(item.qty || 1);
      }
    }
    const expenses = (cashEntries || [])
      .filter((ce) => ce.type === 'out' && (ce.entryDate || ce.createdAt || '').slice(0, prefix.length) === prefix)
      .reduce((s, ce) => s + Number(ce.amount || 0), 0);
    const cleanProfit = Math.max(0, Math.round(profit));
    return {
      label:
        reportMode === 'day'
          ? selectedDate
            ? `Date (${activeDayIso})`
            : `Today (${activeDayIso})`
          : `Month (${monthIso})`,
      bills: count,
      units,
      sales: Math.round(sales),
      profit: cleanProfit,
      expenses: Math.round(expenses),
      netProfit: Math.round(cleanProfit - expenses),
    };
  }, [bills, products, cashEntries, reportMode, selectedDate]);

  function buildReportText() {
    return [
      `*${shop?.name || 'SmartDukaan Store'} — ${reportMode === 'day' ? 'Daily' : 'Monthly'} Report*`,
      `Period: ${periodReport.label}`,
      `Bills: ${periodReport.bills} | Products Sold: ${periodReport.units}`,
      `Total Sales: *${formatINR(periodReport.sales)}*`,
      `Est. Profit: *${formatINR(periodReport.profit)}*`,
      periodReport.expenses > 0 ? `Expenses: -${formatINR(periodReport.expenses)}` : null,
      `*Net Profit: ${formatINR(periodReport.netProfit)}*`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  function sendPeriodWhatsApp() {
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(buildReportText())}`);
  }

  async function handleExportReport() {
    const plainText = buildReportText().replace(/\*/g, '');
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const win = window.open('', '_blank', 'width=640,height=720');
      if (win) {
        win.document.write(`
          <html>
            <head>
              <title>${shop?.name || 'SmartDukaan'} Report - ${periodReport.label}</title>
              <style>
                body { font-family: Arial, sans-serif; padding: 28px; color: #0f172a; }
                h2 { margin: 0 0 6px; color: #063b36; }
                .sub { color: #64748b; font-size: 13px; margin-bottom: 18px; }
                table { width: 100%; border-collapse: collapse; margin-top: 12px; }
                td { padding: 10px 8px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
                td.val { text-align: right; font-weight: 700; }
                .net { color: #059669; font-size: 16px; }
              </style>
            </head>
            <body>
              <h2>${shop?.name || 'SmartDukaan Store'}</h2>
              <div class="sub">${reportMode === 'day' ? 'Daily' : 'Monthly'} Sales &amp; Profit Report • ${periodReport.label}</div>
              <table>
                <tr><td>Total Bills</td><td class="val">${periodReport.bills}</td></tr>
                <tr><td>Products Sold</td><td class="val">${periodReport.units}</td></tr>
                <tr><td>Total Sales</td><td class="val">${formatINR(periodReport.sales)}</td></tr>
                <tr><td>Estimated Profit</td><td class="val">${formatINR(periodReport.profit)}</td></tr>
                <tr><td>Expenses</td><td class="val">-${formatINR(periodReport.expenses)}</td></tr>
                <tr><td><strong>Net Profit</strong></td><td class="val net">${formatINR(periodReport.netProfit)}</td></tr>
              </table>
              <script>window.onload = function(){ window.print(); };</script>
            </body>
          </html>
        `);
        win.document.close();
        return;
      }
    }
    try {
      await Share.share({
        title: `${shop?.name || 'SmartDukaan'} Report (${periodReport.label})`,
        message: plainText,
      });
    } catch {
      Alert.alert('Share Cancelled', 'Could not open share sheet.');
    }
  }

  async function handleSync() {
    const synced = await syncPendingBills();
    Alert.alert('Sync Complete', synced > 0 ? `Synced ${synced} bill(s).` : 'All bills already synced.');
  }

  async function handleReturn(item) {
    Alert.alert(
      'Return Bill?',
      `Mark ${item.invoiceNumber} (${formatINR(item.grandTotal)}) as returned and restore stock?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Return Bill',
          style: 'destructive',
          onPress: async () => {
            await returnBill(item);
            Alert.alert('Returned', `Stock & sales updated for ${item.invoiceNumber}.`);
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Bills & Daily Profit</Text>
          <Text style={styles.sub}>{pendingCount} pending sync</Text>
        </View>
        <TouchableOpacity style={styles.syncBtn} onPress={handleSync}>
          <RefreshCw color="#fff" size={16} />
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Sync</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.tabRow}>
        <TouchableOpacity
          onPress={() => setTab('bills')}
          style={[styles.tabBtn, tab === 'bills' && styles.tabBtnActive]}
        >
          <Text style={[styles.tabText, tab === 'bills' && styles.tabTextActive]}>
            All Bills ({bills.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('daily')}
          style={[styles.tabBtn, tab === 'daily' && styles.tabBtnActive]}
        >
          <Text style={[styles.tabText, tab === 'daily' && styles.tabTextActive]}>
            Daily Sales & Profit ({dailyHistory.length})
          </Text>
        </TouchableOpacity>
      </View>

      {tab === 'bills' ? (
        <FlatList
          data={paginatedBills}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ padding: 14, gap: 10 }}
          ListHeaderComponent={
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                backgroundColor: '#fff',
                borderWidth: 1,
                borderColor: '#e2e8f0',
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 8,
              }}
            >
              <Search color="#94a3b8" size={16} />
              <TextInput
                value={search}
                onChangeText={(txt) => {
                  setSearch(txt);
                  setPage(1);
                }}
                placeholder="Search invoice #, customer, or mobile..."
                placeholderTextColor="#94a3b8"
                style={{ flex: 1, fontSize: 13, color: '#0f172a', paddingVertical: 2 }}
              />
              {search.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    setSearch('');
                    setPage(1);
                  }}
                >
                  <X color="#64748b" size={16} />
                </TouchableOpacity>
              )}
            </View>
          }
          ListFooterComponent={
            filteredBills.length > BILLS_PER_PAGE ? (
              <View style={styles.paginationBox}>
                <Text style={styles.pageMeta}>
                  Page {safePage} of {totalPages} • {filteredBills.length} bills
                </Text>
                <View style={styles.pageBtnRow}>
                  <TouchableOpacity
                    disabled={safePage <= 1}
                    onPress={() => setPage((p) => Math.max(1, p - 1))}
                    style={[styles.pageBtn, safePage <= 1 && styles.pageBtnDisabled]}
                  >
                    <Text style={styles.pageBtnText}>Prev</Text>
                  </TouchableOpacity>
                  {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                    .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                    .map((p) => (
                      <TouchableOpacity
                        key={p}
                        onPress={() => setPage(p)}
                        style={[styles.pageBtn, p === safePage && styles.pageBtnActive]}
                      >
                        <Text style={[styles.pageBtnText, p === safePage && { color: '#fff' }]}>
                          {p}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  <TouchableOpacity
                    disabled={safePage >= totalPages}
                    onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                    style={[styles.pageBtn, safePage >= totalPages && styles.pageBtnDisabled]}
                  >
                    <Text style={styles.pageBtnText}>Next</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null
          }
          ListEmptyComponent={
            <Text style={{ textAlign: 'center', color: '#94a3b8', paddingVertical: 30 }}>
              No matching bills found.
            </Text>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={styles.inv}>{item.invoiceNumber}</Text>
                  <Text
                    style={[
                      styles.badge,
                      {
                        backgroundColor: item.syncStatus === 'synced' ? '#dcfce7' : '#fef3c7',
                        color: item.syncStatus === 'synced' ? '#15803d' : '#b45309',
                      },
                    ]}
                  >
                    {item.syncStatus}
                  </Text>
                </View>
                <Text style={styles.meta}>
                  {item.customer?.name || 'Walk-in'} • {item.payment?.mode?.toUpperCase()} •{' '}
                  {formatDateTime(item.createdAt)}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={styles.total}>{formatINR(item.grandTotal)}</Text>
                {item.status !== 'returned' && item.status !== 'cancelled' ? (
                  <TouchableOpacity
                    style={{ backgroundColor: '#fee2e2', padding: 8, borderRadius: 10 }}
                    onPress={() => handleReturn(item)}
                  >
                    <RotateCcw color="#dc2626" size={15} />
                  </TouchableOpacity>
                ) : (
                  <Text style={{ fontSize: 10, fontWeight: '800', color: '#dc2626' }}>RETURNED</Text>
                )}
                <TouchableOpacity
                  style={styles.waBtn}
                  onPress={() => Linking.openURL(buildWhatsAppBillUrl(item, shop))}
                >
                  <MessageCircle color="#15803d" size={16} />
                </TouchableOpacity>
              </View>
            </View>
          )}
        />
      ) : (
        <FlatList
          data={dailyHistory}
          keyExtractor={(i) => i.date}
          contentContainerStyle={{ padding: 14, gap: 10 }}
          ListHeaderComponent={
            <View style={[styles.card, { flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[
                  { id: 'day', label: 'Whole Day (Today)' },
                  { id: 'month', label: '1 Month (This Month)' },
                ].map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => {
                      if (m.id === 'day') setSelectedDate(null);
                      setReportMode(m.id);
                    }}
                    style={[
                      styles.tabBtn,
                      { backgroundColor: reportMode === m.id ? '#0f172a' : '#f1f5f9' },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '800',
                        color: reportMode === m.id ? '#fff' : '#475569',
                      }}
                    >
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.meta}>
                {periodReport.label} • {periodReport.bills} bills • {periodReport.units} products sold
              </Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={styles.total}>Sales: {formatINR(periodReport.sales)}</Text>
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#059669' }}>
                  Net Profit: {formatINR(periodReport.netProfit)}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  onPress={sendPeriodWhatsApp}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    backgroundColor: '#16a34a',
                    paddingVertical: 10,
                    borderRadius: 12,
                  }}
                >
                  <MessageCircle color="#fff" size={16} />
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                    WhatsApp {reportMode === 'day' ? 'Day' : 'Month'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleExportReport}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    backgroundColor: '#0f172a',
                    paddingVertical: 10,
                    borderRadius: 12,
                  }}
                >
                  <Printer color="#fff" size={16} />
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                    {Platform.OS === 'web' ? 'PDF / Print' : 'PDF / Share'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          }
          ListEmptyComponent={
            <Text style={{ textAlign: 'center', color: '#94a3b8', paddingVertical: 30 }}>
              No daily sales recorded yet.
            </Text>
          }
          renderItem={({ item }) => {
            const isSelected = selectedDate === item.date && reportMode === 'day';
            return (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  setSelectedDate(item.date);
                  setReportMode('day');
                }}
                style={[
                  styles.card,
                  isSelected && { borderColor: '#0d9488', backgroundColor: '#f0fdfa' },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.inv}>{item.date}</Text>
                  <Text style={styles.meta}>
                    {item.bills} bill(s) • Est. Profit: {formatINR(item.profit)}
                    {item.expenses > 0 ? ` • Exp: -${formatINR(item.expenses)}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.total}>{formatINR(item.sales)}</Text>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: item.netProfit >= 0 ? '#059669' : '#dc2626' }}>
                    Net: {formatINR(item.netProfit)}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  syncBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#0d9488', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  tabRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 6 },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 11, backgroundColor: '#e2e8f0', alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#0d9488' },
  tabText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  tabTextActive: { color: '#fff' },
  card: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  inv: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  badge: { fontSize: 10, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, textTransform: 'uppercase' },
  meta: { fontSize: 11, color: '#64748b', marginTop: 4 },
  total: { fontSize: 16, fontWeight: '800', color: '#0d9488' },
  waBtn: { backgroundColor: '#dcfce7', padding: 8, borderRadius: 10 },
  paginationBox: { marginTop: 6, padding: 12, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', gap: 8 },
  pageMeta: { fontSize: 11, fontWeight: '700', color: '#64748b' },
  pageBtnRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  pageBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#f8fafc' },
  pageBtnActive: { backgroundColor: '#0d9488', borderColor: '#0d9488' },
  pageBtnDisabled: { opacity: 0.4 },
  pageBtnText: { fontSize: 12, fontWeight: '800', color: '#0f172a' },
});
