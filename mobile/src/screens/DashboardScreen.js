import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import {
  AlertTriangle,
  Award,
  Banknote,
  BookOpen,
  CheckCircle2,
  Clock,
  CreditCard,
  LogOut,
  Package,
  Plus,
  ShoppingCart,
  Smartphone,
  Trash2,
  Wallet,
} from 'lucide-react-native';
import BillSheet from '../components/BillSheet';
import Sheet from '../components/Sheet';
import { Button, Chips, Field } from '../components/ui';
import { confirmLogout, useAppStore } from '../store/useAppStore';
import { counterOf, isOwnerUser, paymentsAtCounter, udhaarCustomerIds } from '../utils/access';
import {
  billProfit,
  cashInDrawer,
  indexProducts,
  isLiveBill,
  isUdhaarPayment,
  moneyReceived,
  paidOnBill,
  payModeLabel,
  periodStart,
} from '../utils/cash';
import { Alert } from '../utils/dialogs';
import {
  customerName,
  formatDateTime,
  formatDay,
  formatINR,
  localDay,
  round2,
  toNumber,
} from '../utils/formatters';
import { isLow } from '../utils/products';
import { useOneTap } from '../utils/useOneTap';
import { useRefresh } from '../utils/useRefresh';

const PERIODS = [
  { id: 'today', label: "Today's sales" },
  { id: 'week', label: 'Last 7 days' },
  { id: 'month', label: 'Last 30 days' },
];
const SALES_TITLE = {
  today: "Today's sales",
  week: 'Sales in the last 7 days',
  month: 'Sales in the last 30 days',
};
const WAYS = [
  { id: 'cash', label: 'Cash', icon: Banknote, color: '#059669' },
  { id: 'upi', label: 'UPI / Online', icon: Smartphone, color: '#4f46e5' },
  { id: 'card', label: 'Card', icon: CreditCard, color: '#0284c7' },
  { id: 'udhaar', label: 'Given on Udhaar', icon: BookOpen, color: '#b45309' },
];
const CASH_TYPES = [
  { id: 'out', label: 'Expense (-)' },
  { id: 'in', label: 'Cash put in (+)' },
  { id: 'opening', label: 'Opening cash' },
];
const LIST_LIMIT = 30;

const newest = (a, b) => new Date(b.createdAt) - new Date(a.createdAt);
const add = (list, pick) => round2(list.reduce((sum, x) => sum + Number(pick(x) || 0), 0));

/** Every bill and Udhaar payment that brought in money this way, newest first. */
function paymentsBy(way, bills, udhaarPayments, nameById) {
  const fromBills = bills
    .filter((b) => paidOnBill(b, way) > 0)
    .map((b) => ({ id: b.id, bill: b, name: customerName(b), amount: paidOnBill(b, way), createdAt: b.createdAt }));
  const fromUdhaar = udhaarPayments
    .filter((t) => String(t.mode || '').toLowerCase() === way)
    .map((t) => ({
      id: t.id,
      name: nameById.get(String(t.customerId)) || '',
      amount: Number(t.amount || 0),
      createdAt: t.createdAt,
    }));
  return [...fromBills, ...fromUdhaar].sort(newest);
}

function Row({ title, detail, amount, note, onPress }) {
  return (
    <TouchableOpacity style={styles.row} disabled={!onPress} onPress={onPress}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.small}>{detail}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={styles.rowAmount}>{amount}</Text>
        {note ? <Text style={styles.small}>{note}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

function Card({ title, action, onAction, children }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>{title}</Text>
        {action ? (
          <TouchableOpacity onPress={onAction} hitSlop={10}>
            <Text style={styles.link}>{action}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export default function DashboardScreen() {
  const navigation = useNavigation();
  const refresh = useRefresh();
  const shop = useAppStore((s) => s.shop);
  const user = useAppStore((s) => s.user);
  const bills = useAppStore((s) => s.bills);
  const products = useAppStore((s) => s.products);
  const customers = useAppStore((s) => s.customers);
  const udhaarTxns = useAppStore((s) => s.udhaarTxns);
  const cashEntries = useAppStore((s) => s.cashEntries);
  const pendingCount = useAppStore((s) => s.pendingCount);
  const addCashEntry = useAppStore((s) => s.addCashEntry);
  const deleteCashEntry = useAppStore((s) => s.deleteCashEntry);

  const isOwner = isOwnerUser(user);
  const myCounter = counterOf(user);
  const canProducts = isOwner || Boolean(user?.permissions?.canManageProducts);
  const canUdhaar = isOwner || user?.permissions?.canManageUdhaar !== false;

  const [period, setPeriod] = useState('today');
  const [openWay, setOpenWay] = useState(null);
  const [openBill, setOpenBill] = useState(null);
  const [cashOpen, setCashOpen] = useState(false);
  const [cashType, setCashType] = useState('out');
  const [cashAmount, setCashAmount] = useState('');
  const [cashNote, setCashNote] = useState('');

  // Split in two, so changing the period does not read every bill again for the rest
  const base = useMemo(() => {
    const myBills = bills.filter(isLiveBill); // for staff, the store holds only their counter's bills
    const myCustomers = isOwner ? null : udhaarCustomerIds(myCounter, customers, myBills, udhaarTxns);
    const nameById = new Map();
    for (const c of customers) {
      for (const id of [c.id, c._id].filter(Boolean).map(String)) nameById.set(id, c.name);
    }
    const payments = isOwner
      ? udhaarTxns.filter(isUdhaarPayment)
      : paymentsAtCounter(myCounter, udhaarTxns, myCustomers);
    const owing = customers.filter(
      (c) => Number(c.udhaarBalance || 0) > 0 && (isOwner || myCustomers.has(String(c.id)))
    );
    return {
      myBills,
      byWay: WAYS.map((w) => paymentsBy(w.id, myBills, payments, nameById)),
      drawer: cashInDrawer(moneyReceived(myBills, payments).cash, cashEntries),
      owing: owing.length,
      udhaarDue: add(owing, (c) => c.udhaarBalance),
      low: products.filter(isLow).sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0)),
      recent: [...myBills].sort(newest).slice(0, 5),
      productById: indexProducts(products),
    };
  }, [bills, products, customers, udhaarTxns, cashEntries, isOwner, myCounter]);

  const view = useMemo(() => {
    const from = periodStart(period);
    const list = base.myBills.filter((b) => localDay(b.createdAt) >= from);
    const items = new Map();
    for (const item of list.flatMap((b) => b.items || [])) {
      items.set(item.name, (items.get(item.name) || 0) + Number(item.lineTotal || 0));
    }
    return {
      billCount: list.length,
      sales: add(list, (b) => b.grandTotal),
      profit: Math.round(add(list, (b) => billProfit(b, base.productById))),
      topItems: [...items].sort((a, b) => b[1] - a[1]).slice(0, 5),
      ways: WAYS.map((w, i) => {
        const all = base.byWay[i];
        const inPeriod = all.filter((x) => localDay(x.createdAt) >= from);
        return {
          ...w,
          list: inPeriod,
          total: add(inPeriod, (x) => x.amount),
          billCount: inPeriod.filter((x) => x.bill).length,
          fromUdhaar: add(inPeriod.filter((x) => !x.bill), (x) => x.amount),
          last: inPeriod.length === 0 ? all[0] : null,
        };
      }),
    };
  }, [base, period]);

  const opened = view.ways.find((w) => w.id === openWay);
  const periodLabel = period === 'today' ? 'Today' : PERIODS.find((p) => p.id === period).label;

  function openCashForm() {
    setCashType('out');
    setCashAmount('');
    setCashNote('');
    setCashOpen(true);
  }

  const saveCash = useOneTap(async () => {
    const amount = round2(toNumber(cashAmount));
    if (!(amount > 0)) {
      Alert.alert('Enter the Amount', 'The amount must be more than 0.');
      return;
    }
    setCashOpen(false);
    try {
      await addCashEntry({ type: cashType, amount, note: cashNote });
    } catch (err) {
      Alert.alert('Not Saved', `Please try again. (${err.message})`);
    }
  });

  function confirmDeleteCash(entry) {
    Alert.alert('Delete Cash Entry?', `Remove this ${formatINR(entry.amount)} entry?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteCashEntry(entry) },
    ]);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl {...refresh} />}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>
              {shop?.name || 'SmartDukaan'}
            </Text>
            <Text style={styles.small}>
              {isOwner ? `${user?.name || 'Owner'} • Owner` : `${user?.name || 'Cashier'} • Counter ${myCounter}`}
            </Text>
          </View>
          <View style={styles.badge}>
            {pendingCount > 0 ? <Clock color="#b45309" size={13} /> : <CheckCircle2 color="#059669" size={13} />}
            <Text style={[styles.badgeText, { color: pendingCount > 0 ? '#b45309' : '#047857' }]}>
              {pendingCount > 0 ? `${pendingCount} to upload` : 'All uploaded'}
            </Text>
          </View>
          <TouchableOpacity onPress={confirmLogout} style={styles.logoutBtn} accessibilityLabel="Sign out">
            <LogOut color="#dc2626" size={18} />
          </TouchableOpacity>
        </View>

        <Chips options={PERIODS} value={period} onChange={setPeriod} scroll />

        <View style={styles.hero}>
          <Text style={styles.heroLabel}>{SALES_TITLE[period]}</Text>
          <Text style={styles.heroAmount}>{formatINR(view.sales)}</Text>
          <Text style={styles.heroLabel}>
            {view.billCount} bill(s){isOwner ? ` • Profit (estimate) ${formatINR(view.profit)}` : ''}
          </Text>
        </View>

        <View style={styles.quickRow}>
          <TouchableOpacity
            onPress={() => navigation.navigate('POS')}
            style={[styles.quickBtn, { backgroundColor: '#0d9488', borderColor: '#0d9488' }]}
          >
            <ShoppingCart color="#fff" size={16} />
            <Text style={[styles.quickText, { color: '#fff' }]}>Make a Bill</Text>
          </TouchableOpacity>
          {canProducts && (
            <TouchableOpacity onPress={() => navigation.navigate('Products')} style={styles.quickBtn}>
              <Package color="#0f766e" size={16} />
              <Text style={styles.quickText}>All Products</Text>
            </TouchableOpacity>
          )}
        </View>

        <Card title="How customers paid">
          <Text style={styles.small}>{periodLabel} • Tap a box to see its bills</Text>
          <View style={styles.grid}>
            {view.ways.map(({ icon: Icon, ...w }) => (
              <TouchableOpacity
                key={w.id}
                onPress={() => setOpenWay(openWay === w.id ? null : w.id)}
                style={[styles.wayBox, openWay === w.id && styles.wayBoxOn]}
              >
                <View style={styles.wayName}>
                  <Icon color={w.color} size={15} />
                  <Text style={styles.wayLabel}>{w.label}</Text>
                </View>
                <Text style={styles.wayTotal}>{formatINR(w.total)}</Text>
                <Text style={styles.small}>{w.billCount} bill(s)</Text>
                {w.fromUdhaar > 0 && (
                  <Text style={[styles.small, { color: '#047857', fontWeight: '700' }]}>
                    {formatINR(w.fromUdhaar)} is Udhaar collected
                  </Text>
                )}
                {w.last && (
                  <Text style={styles.small}>
                    Last: {formatINR(w.last.amount)} on {formatDay(w.last.createdAt)}
                  </Text>
                )}
              </TouchableOpacity>
            ))}
          </View>
          {opened && (
            <View style={styles.wayList}>
              <Text style={styles.rowTitle}>
                {opened.label} • {periodLabel}
              </Text>
              {opened.list.length === 0 && (
                <Text style={styles.small}>
                  Nothing in this period.{opened.last ? ' The last one is below.' : ''}
                </Text>
              )}
              {(opened.last ? [opened.last] : opened.list.slice(0, LIST_LIMIT)).map((x) => (
                <Row
                  key={x.id}
                  title={x.name || 'Walk-in customer'}
                  detail={`${x.bill ? x.bill.invoiceNumber : 'Udhaar collected'} • ${formatDateTime(x.createdAt)}`}
                  amount={formatINR(x.amount)}
                  onPress={x.bill && (() => setOpenBill(x.bill))}
                />
              ))}
              <TouchableOpacity
                style={{ paddingVertical: 8 }}
                onPress={() => navigation.navigate('Bills', { pay: opened.id })}
              >
                <Text style={styles.link}>See all in Bills →</Text>
              </TouchableOpacity>
            </View>
          )}
        </Card>

        {canUdhaar && (
          <TouchableOpacity style={[styles.card, styles.line]} onPress={() => navigation.navigate('Udhaar')}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Udhaar to collect</Text>
              <Text style={styles.small}>From {base.owing} customer(s) • Tap to see who</Text>
            </View>
            <Text style={[styles.wayTotal, { color: '#b45309' }]}>{formatINR(base.udhaarDue)}</Text>
          </TouchableOpacity>
        )}

        {isOwner && (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Wallet color="#0d9488" size={18} />
              <Text style={styles.cardTitle}>Cash in drawer</Text>
              <TouchableOpacity onPress={openCashForm} style={styles.cashBtn}>
                <Plus color="#fff" size={14} />
                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>Add Expense / Cash</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.drawer}>{formatINR(base.drawer.net)}</Text>
            <Text style={styles.small}>
              All cash received, plus {formatINR(base.drawer.cashIn)} put in, less {formatINR(base.drawer.cashOut)}{' '}
              spent
            </Text>
            {cashEntries.slice(0, 5).map((e) => (
              <View key={e._id} style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {e.note || CASH_TYPES.find((t) => t.id === e.type)?.label}
                  </Text>
                  <Text style={styles.small}>{formatDay(e.entryDate || e.createdAt)}</Text>
                </View>
                <Text style={[styles.rowAmount, { color: e.type === 'out' ? '#dc2626' : '#047857' }]}>
                  {e.type === 'out' ? '-' : '+'}
                  {formatINR(e.amount)}
                </Text>
                <TouchableOpacity onPress={() => confirmDeleteCash(e)} hitSlop={10} accessibilityLabel="Delete entry">
                  <Trash2 color="#64748b" size={16} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {base.recent.length > 0 && (
          <Card title="Latest bills" action="See all" onAction={() => navigation.navigate('Bills')}>
            {base.recent.map((b) => (
              <Row
                key={b.id}
                title={customerName(b) || 'Walk-in customer'}
                detail={`${b.invoiceNumber} • ${formatDateTime(b.createdAt)}`}
                amount={formatINR(b.grandTotal)}
                note={payModeLabel(b.payment?.mode)}
                onPress={() => setOpenBill(b)}
              />
            ))}
          </Card>
        )}

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <AlertTriangle color="#d97706" size={18} />
            <Text style={styles.cardTitle}>Stock to buy ({base.low.length})</Text>
          </View>
          {base.low.length === 0 && (
            <Text style={styles.small}>
              {products.length === 0 ? 'No products yet.' : 'Every product has enough stock.'}
            </Text>
          )}
          {base.low.slice(0, 8).map((p) => (
            <View key={p.id} style={styles.row}>
              <Text style={[styles.rowTitle, { flex: 1 }]} numberOfLines={1}>
                {p.emoji} {p.name}
              </Text>
              <Text style={styles.lowBadge}>
                {Number(p.stock || 0) <= 0 ? 'Finished' : `${p.stock} ${p.unit || ''} left`}
              </Text>
            </View>
          ))}
        </View>

        {view.topItems.length > 0 && (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Award color="#0d9488" size={18} />
              <Text style={styles.cardTitle}>Best sellers • {periodLabel}</Text>
            </View>
            {view.topItems.map(([name, amount], i) => (
              <View key={name} style={styles.row}>
                <Text style={[styles.rowTitle, { flex: 1 }]} numberOfLines={1}>
                  {i + 1}. {name}
                </Text>
                <Text style={styles.rowAmount}>{formatINR(amount)}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <Sheet
        visible={cashOpen}
        title="Add Expense or Cash"
        onClose={() => setCashOpen(false)}
        footer={<Button title="Save Entry" onPress={saveCash} />}
      >
        <Chips options={CASH_TYPES} value={cashType} onChange={setCashType} />
        <Field
          label="Amount (₹) *"
          value={cashAmount}
          onChangeText={setCashAmount}
          keyboardType="numeric"
          placeholder="Amount (₹) *"
        />
        <Field
          label="What for"
          value={cashNote}
          onChangeText={setCashNote}
          placeholder="e.g. Electricity, tea, supplier"
        />
      </Sheet>
      <BillSheet bill={openBill} onClose={() => setOpenBill(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  container: { padding: 14, gap: 12, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, color: '#64748b', marginTop: 1 },
  link: { fontSize: 13, fontWeight: '800', color: '#0f766e' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 20,
  },
  badgeText: { fontSize: 11, fontWeight: '700' },
  logoutBtn: { padding: 11, borderRadius: 12, backgroundColor: '#fef2f2' },
  hero: { backgroundColor: '#063b36', borderRadius: 20, padding: 18, gap: 2 },
  heroLabel: { fontSize: 13, fontWeight: '600', color: '#a7f3d0' },
  heroAmount: { fontSize: 30, fontWeight: '900', color: '#fff' },
  quickRow: { flexDirection: 'row', gap: 10 },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  quickText: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: '#0f172a' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  wayBox: {
    flexGrow: 1,
    flexBasis: '46%',
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#f1f5f9',
    padding: 11,
  },
  wayBoxOn: { borderColor: '#0d9488', backgroundColor: '#f0fdfa' },
  wayName: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  wayLabel: { flex: 1, fontSize: 12, fontWeight: '700', color: '#475569' },
  wayTotal: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  wayList: { gap: 6, borderTopWidth: 1, borderColor: '#e2e8f0', paddingTop: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f8fafc',
    padding: 11,
    borderRadius: 12,
  },
  rowTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  rowAmount: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  drawer: { fontSize: 24, fontWeight: '900', color: '#0f172a' },
  cashBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0d9488',
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 11,
  },
  lowBadge: {
    fontSize: 12,
    fontWeight: '800',
    color: '#92400e',
    backgroundColor: '#fef3c7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
});
