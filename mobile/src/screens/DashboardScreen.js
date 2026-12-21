import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Modal,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import {
  LogOut,
  AlertTriangle,
  Wallet,
  ShoppingCart,
  Package,
  BookOpen,
  TrendingUp,
  Award,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { formatINR } from '../utils/formatters';

export default function DashboardScreen() {
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const isWide = width >= 640;

  const shop = useAppStore((s) => s.shop);
  const user = useAppStore((s) => s.user);
  const isOwner = (user?.role || 'owner') === 'owner';
  const myCounter = String(user?.assignedCounter || shop?.counterPrefix || 'C1').toUpperCase();
  const bills = useAppStore((s) => s.bills);
  const products = useAppStore((s) => s.products);
  const customers = useAppStore((s) => s.customers);
  const udhaarTxns = useAppStore((s) => s.udhaarTxns);
  const cashEntries = useAppStore((s) => s.cashEntries);
  const addCashEntry = useAppStore((s) => s.addCashEntry);
  const deleteCashEntry = useAppStore((s) => s.deleteCashEntry);
  const logout = useAppStore((s) => s.logout);

  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [cashType, setCashType] = useState('out');
  const [cashAmount, setCashAmount] = useState('');
  const [cashNote, setCashNote] = useState('');

  const stats = useMemo(() => {
    const active = bills.filter((b) => {
      if (b.status === 'returned' || b.status === 'cancelled') return false;
      if (!isOwner) {
        const code = b.counterCode || b.invoiceNumber?.split('-')[1] || 'C1';
        return code === myCounter;
      }
      return true;
    });
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayBills = active.filter((b) => (b.createdAt || '').slice(0, 10) === todayStr);

    const todaySales = todayBills.reduce((s, b) => s + Number(b.grandTotal || 0), 0);
    const totalSales = active.reduce((s, b) => s + Number(b.grandTotal || 0), 0);
    const pendingSync = bills.filter((b) => b.syncStatus === 'pending').length;

    const udhaarCash = udhaarTxns
      .filter((t) => t.type === 'payment' && t.mode === 'cash')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const udhaarUpi = udhaarTxns
      .filter((t) => t.type === 'payment' && t.mode === 'upi')
      .reduce((s, t) => s + Number(t.amount || 0), 0);

    const cashTotal =
      active.reduce((s, b) => s + Number(b.payment?.cashAmount || 0), 0) + udhaarCash;
    const upiTotal =
      active.reduce((s, b) => s + Number(b.payment?.upiAmount || 0), 0) + udhaarUpi;
    const udhaarTotal = active.reduce((s, b) => s + Number(b.payment?.udhaarAmount || 0), 0);
    const pendingUdhaar = customers.reduce((s, c) => s + Math.max(0, Number(c.udhaarBalance || 0)), 0);

    const prodMap = new Map();
    for (const p of products) {
      if (p.id) prodMap.set(p.id, p);
      if (p._id) prodMap.set(p._id, p);
    }
    let estProfit = 0;
    const itemStats = new Map();
    for (const b of active) {
      for (const item of b.items || []) {
        const prod = prodMap.get(item.productId);
        const unitCost =
          prod && Number(prod.purchasePrice) > 0
            ? Number(prod.purchasePrice)
            : Number(item.sellingPrice || 0) * 0.85;
        const qtyEq = item.isLoose ? Number(item.weightGrams || 0) / 1000 : Number(item.qty || 0);
        estProfit += Number(item.lineTotal || 0) - unitCost * qtyEq;

        const prev = itemStats.get(item.name) || { name: item.name, revenue: 0, count: 0 };
        prev.revenue += Number(item.lineTotal || 0);
        prev.count += item.isLoose ? 1 : Number(item.qty || 1);
        itemStats.set(item.name, prev);
      }
    }

    const topItems = Array.from(itemStats.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 4);
    const lowStock = products.filter((p) => Number(p.stock || 0) <= Number(p.lowStockThreshold || 10));

    const dayMap = new Map();
    for (const b of active) {
      const iso = (b.createdAt || '').slice(0, 10);
      if (!iso) continue;
      const entry = dayMap.get(iso) || { date: iso, bills: 0, sales: 0, profit: 0 };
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
    const dailyHistory = Array.from(dayMap.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 10)
      .map((d) => ({
        ...d,
        sales: Math.round(d.sales),
        profit: Math.max(0, Math.round(d.profit)),
      }));

    return {
      todaySales,
      todayCount: todayBills.length,
      totalSales,
      billCount: active.length,
      estProfit: Math.max(0, Math.round(estProfit)),
      cashTotal,
      upiTotal,
      udhaarTotal,
      pendingUdhaar,
      pendingSync,
      topItems,
      lowStock,
      dailyHistory,
    };
  }, [bills, products, customers, udhaarTxns]);

  const cashInTotal = isOwner
    ? (cashEntries || [])
        .filter((e) => e.type === 'in' || e.type === 'opening')
        .reduce((s, e) => s + Number(e.amount || 0), 0)
    : 0;
  const cashOutTotal = isOwner
    ? (cashEntries || [])
        .filter((e) => e.type === 'out')
        .reduce((s, e) => s + Number(e.amount || 0), 0)
    : 0;
  const netDrawerCash = Math.round((stats.cashTotal + cashInTotal - cashOutTotal) * 100) / 100;

  const payTotal = Math.max(0, netDrawerCash) + stats.upiTotal + stats.udhaarTotal || 1;
  const cashPct = Math.round((Math.max(0, netDrawerCash) / payTotal) * 100);
  const upiPct = Math.round((stats.upiTotal / payTotal) * 100);

  async function handleSaveCash() {
    const num = Number(cashAmount);
    if (!num || num <= 0) return;
    await addCashEntry({ type: cashType, amount: num, note: cashNote });
    setCashAmount('');
    setCashNote('');
    setCashModalOpen(false);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        {/* Top Store Header */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{shop?.name || 'SmartDukaan'}</Text>
            <Text style={styles.sub}>
              {isOwner
                ? `${user?.name || 'Owner'} • Owner`
                : `${user?.name || 'Cashier'} • Counter ${myCounter}`}
            </Text>
          </View>
          <View style={styles.offlineBadge}>
            {stats.pendingSync > 0 ? (
              <>
                <Clock color="#d97706" size={13} />
                <Text style={styles.offlineBadgeWarn}>{stats.pendingSync} Pending</Text>
              </>
            ) : (
              <>
                <CheckCircle2 color="#059669" size={13} />
                <Text style={styles.offlineBadgeOk}>Offline Ready</Text>
              </>
            )}
          </View>
          <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
            <LogOut color="#ef4444" size={18} />
          </TouchableOpacity>
        </View>

        {/* Executive Dark-Emerald Hero Summary */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.heroEyebrow}>
                {isOwner ? 'TOTAL SALES' : "TODAY'S SALES"}
              </Text>
              <Text style={styles.heroAmount}>
                {formatINR(isOwner ? stats.totalSales : stats.todaySales)}
              </Text>
              <Text style={styles.heroSub}>
                {isOwner
                  ? `Today: ${formatINR(stats.todaySales)} (${stats.todayCount} bills)`
                  : `${stats.todayCount} bill(s) today • All-time: ${formatINR(stats.totalSales)}`}
              </Text>
            </View>
            <View style={styles.heroIconBox}>
              <TrendingUp color="#34d399" size={24} />
            </View>
          </View>

          <View style={styles.heroStatsRow}>
            {isOwner ? (
              <View style={styles.heroMiniStat}>
                <Text style={styles.heroMiniLabel}>Est. Profit</Text>
                <Text style={styles.heroMiniVal}>{formatINR(stats.estProfit)}</Text>
              </View>
            ) : (
              <View style={styles.heroMiniStat}>
                <Text style={styles.heroMiniLabel}>Cash Sales</Text>
                <Text style={styles.heroMiniVal}>{formatINR(stats.cashTotal)}</Text>
              </View>
            )}
            <View style={styles.heroMiniStat}>
              <Text style={styles.heroMiniLabel}>Total Bills</Text>
              <Text style={styles.heroMiniVal}>{stats.billCount}</Text>
            </View>
            {isOwner ? (
              <View style={styles.heroMiniStat}>
                <Text style={styles.heroMiniLabel}>Udhaar Due</Text>
                <Text style={[styles.heroMiniVal, { color: '#fbbf24' }]}>
                  {formatINR(stats.pendingUdhaar)}
                </Text>
              </View>
            ) : (
              <View style={styles.heroMiniStat}>
                <Text style={styles.heroMiniLabel}>UPI Sales</Text>
                <Text style={[styles.heroMiniVal, { color: '#5eead4' }]}>
                  {formatINR(stats.upiTotal)}
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Quick Actions */}
        <View style={styles.quickRow}>
          <TouchableOpacity
            onPress={() => navigation.navigate('POS')}
            style={[styles.quickBtn, { backgroundColor: '#0d9488' }]}
          >
            <ShoppingCart color="#fff" size={16} />
            <Text style={styles.quickBtnTextLight}>New Bill</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => navigation.navigate('Products')}
            style={styles.quickBtn}
          >
            <Package color="#0f766e" size={16} />
            <Text style={styles.quickBtnText}>Products</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => navigation.navigate('Udhaar')}
            style={styles.quickBtn}
          >
            <BookOpen color="#b45309" size={16} />
            <Text style={styles.quickBtnText}>Udhaar</Text>
          </TouchableOpacity>
        </View>

        {/* Day-End Cash Drawer & Shop Expenses (Owner Only) */}
        {isOwner && (
        <View style={styles.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={styles.cardHeader}>
              <Wallet color="#0d9488" size={18} />
              <Text style={styles.cardTitle}>Cash Drawer & Expenses</Text>
            </View>
            <TouchableOpacity
              onPress={() => setCashModalOpen(true)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: '#0d9488',
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 10,
              }}
            >
              <Plus color="#fff" size={14} />
              <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Cash / Expense</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.rowBetween}>
            <Text style={styles.rowLabel}>+ Cash In / Opening Float</Text>
            <Text style={[styles.rowVal, { color: '#059669' }]}>{formatINR(cashInTotal)}</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.rowLabel}>- Shop Expenses (Out)</Text>
            <Text style={[styles.rowVal, { color: '#dc2626' }]}>{formatINR(cashOutTotal)}</Text>
          </View>
          <View style={[styles.rowBetween, { backgroundColor: '#063b36' }]}>
            <Text style={[styles.rowLabel, { color: '#a7f3d0', fontWeight: '800' }]}>
              Net Physical Cash in Drawer
            </Text>
            <Text style={[styles.rowVal, { color: '#fff' }]}>{formatINR(netDrawerCash)}</Text>
          </View>

          {(cashEntries || []).slice(0, 5).map((ce) => (
            <View key={ce._id} style={styles.lowRow}>
              <Text style={{ fontWeight: '700', color: '#0f172a', flex: 1 }} numberOfLines={1}>
                {ce.note || (ce.type === 'out' ? 'Shop Expense' : ce.type === 'opening' ? 'Opening Float' : 'Cash In')}
              </Text>
              <Text style={{ fontWeight: '800', color: ce.type === 'out' ? '#dc2626' : '#059669' }}>
                {ce.type === 'out' ? '-' : '+'}
                {formatINR(ce.amount)}
              </Text>
              <TouchableOpacity onPress={() => deleteCashEntry(ce._id)} style={{ padding: 4 }}>
                <Trash2 color="#94a3b8" size={14} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
        )}

        {/* Responsive 2-column grid on wide/tablet screens */}
        <View style={isWide ? styles.wideRow : styles.stackCol}>
          {/* Day-End Collections */}
          <View style={[styles.card, isWide && { flex: 1 }]}>
            <View style={styles.cardHeader}>
              <Wallet color="#0d9488" size={18} />
              <Text style={styles.cardTitle}>Payment Mode Split</Text>
            </View>

            <View style={styles.progressBar}>
              <View style={[styles.progressSeg, { flex: Math.max(1, cashPct), backgroundColor: '#10b981' }]} />
              <View style={[styles.progressSeg, { flex: Math.max(0, upiPct), backgroundColor: '#0d9488' }]} />
              <View
                style={[
                  styles.progressSeg,
                  { flex: Math.max(0, 100 - cashPct - upiPct), backgroundColor: '#f59e0b' },
                ]}
              />
            </View>

            <View style={styles.rowBetween}>
              <Text style={styles.rowLabel}>{isOwner ? 'Cash in Drawer' : 'Cash Collected'}</Text>
              <Text style={styles.rowVal}>{formatINR(netDrawerCash)}</Text>
            </View>
            <View style={styles.rowBetween}>
              <Text style={styles.rowLabel}>UPI Collections</Text>
              <Text style={[styles.rowVal, { color: '#0d9488' }]}>{formatINR(stats.upiTotal)}</Text>
            </View>
            <View style={styles.rowBetween}>
              <Text style={styles.rowLabel}>Udhaar Credit Bills</Text>
              <Text style={[styles.rowVal, { color: '#d97706' }]}>{formatINR(stats.udhaarTotal)}</Text>
            </View>
          </View>

          {/* Day-by-Day Sales (Owner Only) */}
          {isOwner && stats.dailyHistory.length > 0 && (
            <View style={[styles.card, isWide && { flex: 1 }]}>
              <View style={[styles.cardHeader, { justifyContent: 'space-between' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TrendingUp color="#0d9488" size={18} />
                  <Text style={styles.cardTitle}>Day-by-Day Sales</Text>
                </View>
                <TouchableOpacity onPress={() => navigation.navigate('Bills')}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#0d9488' }}>
                    Full History →
                  </Text>
                </TouchableOpacity>
              </View>
              {stats.dailyHistory.slice(0, 7).map((d) => (
                <View key={d.date} style={styles.lowRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700', color: '#0f172a', fontSize: 12 }}>
                      {d.date}
                    </Text>
                    <Text style={{ fontSize: 10, color: '#64748b' }}>
                      {d.bills} bill(s) • Profit: {formatINR(d.profit)}
                    </Text>
                  </View>
                  <Text style={{ fontWeight: '800', color: '#0d9488', fontSize: 13 }}>
                    {formatINR(d.sales)}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {/* Top Selling Items */}
          <View style={[styles.card, isWide && { flex: 1 }]}>
            <View style={styles.cardHeader}>
              <Award color="#0d9488" size={18} />
              <Text style={styles.cardTitle}>Top-Selling Items</Text>
            </View>
            {stats.topItems.length === 0 ? (
              <Text style={styles.empty}>Create bills in POS to see top items.</Text>
            ) : (
              stats.topItems.map((item, idx) => (
                <View key={item.name} style={styles.lowRow}>
                  <Text style={{ fontWeight: '700', color: '#0f172a', flex: 1 }} numberOfLines={1}>
                    {idx + 1}. {item.name}
                  </Text>
                  <Text style={{ fontWeight: '800', color: '#0d9488' }}>
                    {formatINR(item.revenue)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>

        {/* Low-Stock Alerts */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <AlertTriangle color="#f59e0b" size={18} />
            <Text style={styles.cardTitle}>Low-Stock Alerts ({stats.lowStock.length})</Text>
          </View>
          {stats.lowStock.length === 0 ? (
            <Text style={styles.empty}>All products are well stocked!</Text>
          ) : (
            stats.lowStock.slice(0, 8).map((p) => (
              <View key={p.id} style={styles.lowRow}>
                <Text style={{ fontWeight: '700', color: '#0f172a', flex: 1 }} numberOfLines={1}>
                  {p.emoji} {p.name}
                </Text>
                <Text style={styles.lowBadge}>
                  {p.stock} {p.unit}
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      <Modal visible={cashModalOpen} transparent animationType="slide">
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: '#0f172a' }}>
                Record Cash In / Expense
              </Text>
              <TouchableOpacity onPress={() => setCashModalOpen(false)}>
                <X color="#64748b" size={22} />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[
                { id: 'out', label: 'Expense (-)' },
                { id: 'in', label: 'Cash In (+)' },
                { id: 'opening', label: 'Opening Float' },
              ].map((opt) => (
                <TouchableOpacity
                  key={opt.id}
                  onPress={() => setCashType(opt.id)}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 11,
                    alignItems: 'center',
                    backgroundColor: cashType === opt.id ? '#0d9488' : '#f1f5f9',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: cashType === opt.id ? '#fff' : '#475569' }}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              value={cashAmount}
              onChangeText={setCashAmount}
              keyboardType="numeric"
              placeholder="Amount (₹) *"
              style={{
                borderWidth: 1,
                borderColor: '#e2e8f0',
                backgroundColor: '#f8fafc',
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontSize: 15,
              }}
            />
            <TextInput
              value={cashNote}
              onChangeText={setCashNote}
              placeholder="Note (e.g. Electricity, Tea, Supplier)"
              style={{
                borderWidth: 1,
                borderColor: '#e2e8f0',
                backgroundColor: '#f8fafc',
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontSize: 14,
              }}
            />
            <TouchableOpacity
              onPress={handleSaveCash}
              style={{
                backgroundColor: '#0d9488',
                borderRadius: 14,
                paddingVertical: 14,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>Save Entry</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  container: { padding: 16, gap: 14, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  offlineBadgeOk: { fontSize: 11, fontWeight: '700', color: '#059669' },
  offlineBadgeWarn: { fontSize: 11, fontWeight: '700', color: '#d97706' },
  logoutBtn: { padding: 10, borderRadius: 12, backgroundColor: '#fef2f2' },
  heroCard: {
    backgroundColor: '#063b36',
    borderRadius: 22,
    padding: 18,
    gap: 14,
  },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  heroEyebrow: { fontSize: 11, fontWeight: '800', color: '#6ee7b7', letterSpacing: 0.8 },
  heroAmount: { fontSize: 30, fontWeight: '900', color: '#fff', marginTop: 2 },
  heroSub: { fontSize: 12, color: '#a7f3d0', marginTop: 4 },
  heroIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroStatsRow: { flexDirection: 'row', gap: 10 },
  heroMiniStat: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 14,
    padding: 10,
  },
  heroMiniLabel: { fontSize: 10, fontWeight: '600', color: '#a7f3d0' },
  heroMiniVal: { fontSize: 15, fontWeight: '800', color: '#fff', marginTop: 2 },
  quickRow: { flexDirection: 'row', gap: 10 },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  quickBtnTextLight: { fontSize: 13, fontWeight: '800', color: '#fff' },
  quickBtnText: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  wideRow: { flexDirection: 'row', gap: 14 },
  stackCol: { gap: 14 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  progressBar: { flexDirection: 'row', height: 8, borderRadius: 6, overflow: 'hidden', gap: 2 },
  progressSeg: { height: '100%' },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    padding: 12,
    borderRadius: 12,
  },
  rowLabel: { fontSize: 13, fontWeight: '600', color: '#475569' },
  rowVal: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  lowRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f8fafc',
    padding: 11,
    borderRadius: 12,
  },
  lowBadge: {
    fontSize: 12,
    fontWeight: '800',
    color: '#b45309',
    backgroundColor: '#fef3c7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  empty: { fontSize: 13, color: '#94a3b8' },
});
