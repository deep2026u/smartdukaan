import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Share,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Text from '../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MenuButton } from '../components/AppMenu';
import { MessageCircle, RefreshCw, Search, Share2, X } from 'lucide-react-native';
import BillSheet from '../components/BillSheet';
import TextInput from '../components/TextInput';
import { Button, Chips } from '../components/ui';
import { useAppStore } from '../store/useAppStore';
import { counterOf, isOwnerUser } from '../utils/access';
import { billProfit, indexProducts } from '../utils/billMath';
import { isLiveBill, paidOnBill, payModeLabel } from '../utils/cash';
import { Alert, openLink } from '../utils/dialogs';
import { customerName, formatDateTime, formatINR, localDay, toNumber } from '../utils/formatters';
import { useRefresh } from '../utils/useRefresh';

const PAY_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'cash', label: 'Cash' },
  { id: 'upi', label: 'UPI / Online' },
  { id: 'card', label: 'Card' },
  { id: 'udhaar', label: 'Udhaar' },
];

const showDay = (iso) =>
  new Date(`${iso}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const showMonth = (iso) =>
  new Date(`${iso.slice(0, 7)}-01T00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

/** Sales, profit and expenses for each day, newest first. */
function buildDays(bills, products, cashEntries) {
  const productById = indexProducts(products);
  const days = new Map();
  const dayOf = (iso) => {
    if (!days.has(iso)) days.set(iso, { date: iso, bills: 0, units: 0, sales: 0, profit: 0, expenses: 0 });
    return days.get(iso);
  };
  for (const b of bills) {
    const iso = localDay(b.createdAt);
    if (!iso || !isLiveBill(b)) continue;
    const day = dayOf(iso);
    day.bills += 1;
    day.sales += Number(b.grandTotal || 0);
    day.profit += billProfit(b, productById);
    for (const item of b.items || []) day.units += item.isLoose ? 1 : Number(item.qty || 1);
  }
  for (const e of cashEntries) {
    const iso = e.entryDate?.slice(0, 10) || localDay(e.createdAt);
    if (e.type === 'out' && iso) dayOf(iso).expenses += Number(e.amount || 0);
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export default function BillsScreen({ route, navigation }) {
  const bills = useAppStore((s) => s.bills);
  const products = useAppStore((s) => s.products);
  const cashEntries = useAppStore((s) => s.cashEntries);
  const shop = useAppStore((s) => s.shop);
  const user = useAppStore((s) => s.user);
  const pendingCount = useAppStore((s) => s.pendingCount);
  const syncPendingBills = useAppStore((s) => s.syncPendingBills);
  const refresh = useRefresh();
  const isOwner = isOwnerUser(user); // staff see their own counter's sales, without profit or expenses

  const [tab, setTab] = useState('bills'); // 'bills' | 'daily'
  const [pay, setPay] = useState('all');
  const [search, setSearch] = useState('');
  const [openBill, setOpenBill] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [reportMode, setReportMode] = useState('day'); // 'day' | 'month'
  const [selectedDate, setSelectedDate] = useState(null);

  // The Home screen opens this list for one way of paying
  const askedPay = route.params?.pay;
  useEffect(() => {
    if (!askedPay) return;
    setPay(askedPay);
    setSearch('');
    setTab('bills');
    navigation.setParams({ pay: undefined });
  }, [askedPay, navigation]);

  const shownBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    const amount = q ? toNumber(q) : NaN;
    return bills.filter((b) => {
      if (pay !== 'all' && !(paidOnBill(b, pay) > 0)) return false;
      if (!q) return true;
      return (
        [b.invoiceNumber, b.customer?.name, b.customer?.phone].some((text) =>
          String(text || '').toLowerCase().includes(q)
        ) || Number(b.grandTotal) === amount
      );
    });
  }, [bills, pay, search]);

  const days = useMemo(
    () => (tab === 'daily' ? buildDays(bills, products, cashEntries) : []),
    [tab, bills, products, cashEntries]
  );

  const report = useMemo(() => {
    const day = selectedDate || localDay();
    const prefix = reportMode === 'day' ? day : day.slice(0, 7);
    const total = { bills: 0, units: 0, sales: 0, profit: 0, expenses: 0 };
    for (const d of days) {
      if (!d.date.startsWith(prefix)) continue;
      for (const key of Object.keys(total)) total[key] += d[key];
    }
    const label = reportMode === 'day' ? showDay(day) : showMonth(day);
    return { ...total, label: day === localDay() && reportMode === 'day' ? `Today, ${label}` : label };
  }, [days, reportMode, selectedDate]);

  const reportText = [
    `*${shop?.name || 'SmartDukaan Store'} — ${reportMode === 'day' ? 'Daily' : 'Monthly'} Report*`,
    report.label,
    ...(isOwner ? [] : [`Counter: ${counterOf(user)}`]),
    `Bills: ${report.bills} | Products sold: ${report.units}`,
    `Sales: *${formatINR(Math.round(report.sales))}*`,
    ...(isOwner
      ? [
          `Profit (estimate): ${formatINR(Math.round(report.profit))}`,
          `Expenses: ${formatINR(Math.round(report.expenses))}`,
          `*Profit after expenses: ${formatINR(Math.round(report.profit - report.expenses))}*`,
        ]
      : []),
  ].join('\n');

  async function shareReport() {
    try {
      await Share.share({ message: reportText.replace(/\*/g, '') });
    } catch {
      Alert.alert('Could Not Share', 'Please use the WhatsApp button.');
    }
  }

  async function handleSync() {
    if (syncing) return;
    setSyncing(true);
    try {
      const { sent, problem } = await syncPendingBills();
      if (problem) Alert.alert('Some Items Were Not Accepted', problem);
      else Alert.alert('Done', sent > 0 ? `Uploaded ${sent} item(s).` : 'Everything is up to date.');
    } catch (err) {
      Alert.alert(
        'Could Not Upload',
        err.response?.data?.message || 'No internet. Your bills are safe on this phone and upload by themselves later.'
      );
    } finally {
      setSyncing(false);
    }
  }

  function renderBill({ item: b }) {
    const uploaded = b.syncStatus === 'synced';
    return (
      <TouchableOpacity style={styles.card} onPress={() => setOpenBill(b)}>
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{customerName(b) || 'Walk-in customer'}</Text>
          <Text style={styles.small}>
            {b.invoiceNumber} • {formatDateTime(b.createdAt)}
          </Text>
          {!uploaded && (
            <Text style={[styles.small, { color: '#b45309', fontWeight: '700' }]}>
              {b.syncError ? `Not uploaded: ${b.syncError}` : 'Not uploaded yet'}
            </Text>
          )}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 3 }}>
          <Text style={styles.amount}>{formatINR(b.grandTotal)}</Text>
          {isLiveBill(b) ? (
            <Text style={styles.badge}>{payModeLabel(b.payment?.mode)}</Text>
          ) : (
            <Text style={[styles.badge, styles.badgeReturned]}>Returned</Text>
          )}
          {isLiveBill(b) && b.returns?.length > 0 && <Text style={[styles.badge, styles.badgeReturned]}>Items returned</Text>}
          {isOwner && b.priceAlert ? <Text style={[styles.badge, styles.badgeReturned]}>Below your price</Text> : null}
        </View>
      </TouchableOpacity>
    );
  }

  function renderDay({ item: d }) {
    const net = Math.round(d.profit - d.expenses);
    return (
      <TouchableOpacity
        style={[styles.card, selectedDate === d.date && reportMode === 'day' && styles.cardOn]}
        onPress={() => {
          setSelectedDate(d.date);
          setReportMode('day');
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{showDay(d.date)}</Text>
          <Text style={styles.small}>
            {d.bills} bill(s)
            {d.expenses > 0 ? ` • Expenses ${formatINR(Math.round(d.expenses))}` : ''}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.amount}>{formatINR(Math.round(d.sales))}</Text>
          {isOwner && (
            <Text style={[styles.small, { fontWeight: '700', color: net >= 0 ? '#047857' : '#dc2626' }]}>
              Profit {formatINR(net)}
            </Text>
          )}
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <MenuButton />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{isOwner ? 'Bills' : `Bills • Counter ${counterOf(user)}`}</Text>
          <Text style={styles.small}>
            {pendingCount > 0 ? `${pendingCount} item(s) not uploaded yet` : 'Everything is uploaded'}
          </Text>
        </View>
        <TouchableOpacity style={styles.syncBtn} onPress={handleSync} disabled={syncing}>
          {syncing ? <ActivityIndicator color="#fff" size="small" /> : <RefreshCw color="#fff" size={16} />}
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Upload Now</Text>
        </TouchableOpacity>
      </View>

      <View style={{ paddingHorizontal: 14, gap: 8 }}>
        <Chips
          value={tab}
          onChange={setTab}
          options={[
            { id: 'bills', label: `All bills (${bills.length})` },
            { id: 'daily', label: isOwner ? 'Daily sales & profit' : 'Daily sales' },
          ]}
        />
        {tab === 'bills' && (
          <>
            <View style={styles.searchBox}>
              <Search color="#64748b" size={16} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search bill number, customer, mobile or amount"
                style={{ flex: 1, fontSize: 14, paddingVertical: 9 }}
              />
              {search.length > 0 && (
                <TouchableOpacity onPress={() => setSearch('')} hitSlop={10} accessibilityLabel="Clear search">
                  <X color="#64748b" size={16} />
                </TouchableOpacity>
              )}
            </View>
            <Chips scroll options={PAY_FILTERS} value={pay} onChange={setPay} />
          </>
        )}
      </View>

      {tab === 'bills' ? (
        <FlatList
          key="bills"
          data={shownBills}
          keyExtractor={(b) => b.id}
          renderItem={renderBill}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl {...refresh} />}
          contentContainerStyle={{ padding: 14, gap: 10 }}
          ListEmptyComponent={
            <Text style={styles.empty}>{bills.length === 0 ? 'No bills yet.' : 'No matching bills found.'}</Text>
          }
        />
      ) : (
        <FlatList
          key="daily"
          data={days}
          keyExtractor={(d) => d.date}
          renderItem={renderDay}
          refreshControl={<RefreshControl {...refresh} />}
          contentContainerStyle={{ padding: 14, gap: 10 }}
          ListHeaderComponent={
            <View style={styles.report}>
              <Chips
                value={reportMode}
                onChange={(mode) => {
                  setSelectedDate(null);
                  setReportMode(mode);
                }}
                options={[
                  { id: 'day', label: 'One day' },
                  { id: 'month', label: 'This month' },
                ]}
              />
              <Text style={styles.name}>{report.label}</Text>
              {[
                ['Bills', report.bills],
                ['Sales', formatINR(Math.round(report.sales))],
                ...(isOwner
                  ? [
                      ['Profit (estimate)', formatINR(Math.round(report.profit))],
                      ['Expenses', formatINR(Math.round(report.expenses))],
                      ['Profit after expenses', formatINR(Math.round(report.profit - report.expenses))],
                    ]
                  : []),
              ].map(([label, value]) => (
                <View key={label} style={styles.reportLine}>
                  <Text style={{ fontSize: 14, color: '#475569' }}>{label}</Text>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#0f172a' }}>{value}</Text>
                </View>
              ))}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  title="WhatsApp"
                  icon={MessageCircle}
                  color="#15803d"
                  style={{ flex: 1, paddingVertical: 11 }}
                  onPress={() => openLink(`https://wa.me/?text=${encodeURIComponent(reportText)}`)}
                />
                <Button
                  title="Share"
                  icon={Share2}
                  color="#0f172a"
                  style={{ flex: 1, paddingVertical: 11 }}
                  onPress={shareReport}
                />
              </View>
            </View>
          }
          ListEmptyComponent={<Text style={styles.empty}>No sales yet.</Text>}
        />
      )}

      <BillSheet bill={openBill} onClose={() => setOpenBill(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, color: '#64748b', marginTop: 2 },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0d9488',
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardOn: { borderColor: '#0d9488', backgroundColor: '#f0fdfa' },
  name: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  amount: { fontSize: 16, fontWeight: '800', color: '#0f766e' },
  badge: {
    fontSize: 11,
    fontWeight: '800',
    color: '#334155',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  badgeReturned: { color: '#b91c1c', backgroundColor: '#fee2e2' },
  report: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 14,
    gap: 8,
  },
  reportLine: { flexDirection: 'row', justifyContent: 'space-between' },
  empty: { textAlign: 'center', color: '#64748b', paddingVertical: 30 },
});
