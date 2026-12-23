import React, { useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MenuButton } from '../components/AppMenu';
import { History, IndianRupee, MessageCircle, Plus } from 'lucide-react-native';
import BillSheet from '../components/BillSheet';
import Sheet from '../components/Sheet';
import TextInput from '../components/TextInput';
import { Button, Chips, Field } from '../components/ui';
import { useAppStore } from '../store/useAppStore';
import { counterOf, isOwnerUser, udhaarCustomerIds } from '../utils/access';
import { payModeLabel } from '../utils/cash';
import { Alert, openLink } from '../utils/dialogs';
import {
  cleanPhone,
  formatDateTime,
  formatDay,
  formatINR,
  quantityText,
  round2,
  toNumber,
} from '../utils/formatters';
import { buildKhata } from '../utils/udhaar';
import { useOneTap } from '../utils/useOneTap';
import { useRefresh } from '../utils/useRefresh';

const EMPTY_KHATA = { taken: 0, paid: 0, given: [], entries: [] };
const PAY_MODES = [
  { id: 'cash', label: 'Cash' },
  { id: 'upi', label: 'UPI' },
];
const EXTRA_CHOICES = [
  { id: 'return_change', label: 'Give change back' },
  { id: 'keep_advance', label: 'Keep as advance' },
];
const balanceOf = (c) => Number(c?.udhaarBalance || 0);
const itemsText = (bill) => (bill?.items || []).map((i) => `${i.name} (${quantityText(i)})`).join(', ');

function entryTitle(entry) {
  if (entry.kind === 'returned') return 'Bill returned';
  if (entry.kind === 'paid') return `Paid by ${payModeLabel(entry.mode)}`;
  if (entry.bill) return `Bill ${entry.bill.invoiceNumber}`;
  return entry.mode === 'opening' ? 'Old balance' : entry.note || 'Udhaar given';
}

/** Whether Udhaar given is cleared: "Paid", "₹50 left" or "Returned". */
function LeftBadge({ entry }) {
  const open = entry.left > 0;
  return (
    <Text style={[styles.badge, open ? styles.badgeOpen : styles.badgePaid]}>
      {entry.returned ? 'Returned' : open ? `${formatINR(entry.left)} left` : 'Paid'}
    </Text>
  );
}

function Totals({ account, balance }) {
  return (
    <View style={styles.totals}>
      {[
        ['Total Udhaar', account.taken, '#0f172a'],
        ['Paid', account.paid, '#047857'],
        ['Left', Math.max(0, balance), '#b45309'],
      ].map(([label, value, color]) => (
        <View key={label} style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.small}>{label}</Text>
          <Text style={[styles.totalValue, { color }]}>{formatINR(value)}</Text>
        </View>
      ))}
    </View>
  );
}

export default function CustomersScreen() {
  const customers = useAppStore((s) => s.customers);
  const bills = useAppStore((s) => s.bills);
  const udhaarTxns = useAppStore((s) => s.udhaarTxns);
  const shop = useAppStore((s) => s.shop);
  const user = useAppStore((s) => s.user);
  const isOwner = isOwnerUser(user);
  const myCounter = counterOf(user);
  const collectUdhaar = useAppStore((s) => s.collectUdhaar);
  const addCustomer = useAppStore((s) => s.addCustomer);
  const refresh = useRefresh();

  const [filter, setFilter] = useState('udhaar'); // 'udhaar' | 'due' | 'all'
  const [search, setSearch] = useState('');
  const [khataPhone, setKhataPhone] = useState(null);
  const [openBill, setOpenBill] = useState(null);
  const [payCustomer, setPayCustomer] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('cash');
  const [overpayAction, setOverpayAction] = useState('return_change');
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const khata = useMemo(() => buildKhata(customers, bills, udhaarTxns), [customers, bills, udhaarTxns]);

  const lists = useMemo(() => {
    const all = [...customers].sort(
      (a, b) => balanceOf(b) - balanceOf(a) || String(a.name || '').localeCompare(String(b.name || ''))
    );
    const listsOf = (list) => ({
      udhaar: list.filter((c) => balanceOf(c) !== 0 || khata.get(c.id)?.entries.length > 0),
      due: list.filter((c) => balanceOf(c) > 0),
      all: list,
    });
    if (isOwner) return { ...listsOf(all), everyone: listsOf(all) };
    // Staff see the customers of their own counter
    const ids = udhaarCustomerIds(myCounter, customers, bills, udhaarTxns);
    const phones = new Set(bills.map((b) => cleanPhone(b.customer?.phone)));
    const mine = all.filter((c) => ids.has(String(c.id)) || phones.has(cleanPhone(c.phone)));
    return { ...listsOf(mine), everyone: listsOf(all) };
  }, [customers, bills, udhaarTxns, khata, isOwner, myCounter]);
  const totalDue = useMemo(() => round2(lists.due.reduce((sum, c) => sum + balanceOf(c), 0)), [lists]);

  const q = search.trim().toLowerCase();
  // Udhaar can be paid at any counter, so searching looks through every customer
  const shown = q
    ? lists.everyone[filter].filter((c) => String(c.name || '').toLowerCase().includes(q) || String(c.phone || '').includes(q))
    : lists[filter];

  // Found again by phone, because a new customer's id changes when it is uploaded
  const khataCustomer = khataPhone ? customers.find((c) => c.phone === khataPhone) : null;
  const account = khata.get(khataCustomer?.id) || EMPTY_KHATA;

  const received = toNumber(payAmount);
  const extra = round2(received - balanceOf(payCustomer));

  function sendReminder(c) {
    const text = `Namaste ${c.name}, friendly reminder from *${shop?.name || 'SmartDukaan'}* for your pending Udhaar of *${formatINR(balanceOf(c))}*. Thank you! 🙏`;
    openLink(`https://wa.me/91${cleanPhone(c.phone)}?text=${encodeURIComponent(text)}`);
  }

  function openCollect(c) {
    setKhataPhone(null);
    setPayAmount(String(balanceOf(c)));
    setPayMode('cash');
    setOverpayAction('return_change');
    setPayCustomer(c);
  }

  const handleCollect = useOneTap(async () => {
    if (!(received > 0)) {
      Alert.alert('Enter the Amount', 'The amount must be more than 0.');
      return;
    }
    const customer = payCustomer;
    setPayCustomer(null);
    try {
      const { recordedAmt } = await collectUdhaar({ customer, receivedAmount: received, mode: payMode, overpayAction });
      Alert.alert('Payment Saved', `${formatINR(recordedAmt)} received from ${customer.name}.`);
    } catch (err) {
      Alert.alert('Payment Not Saved', err.message);
    }
  });

  const handleAddCustomer = useOneTap(async () => {
    if (!newName.trim() || !cleanPhone(newPhone)) {
      Alert.alert('Check Details', 'Enter a name and a 10-digit mobile number.');
      return;
    }
    try {
      await addCustomer({ name: newName, phone: newPhone });
    } catch (err) {
      Alert.alert('Customer Not Added', err.message);
      return;
    }
    setNewName('');
    setNewPhone('');
    setAddOpen(false);
    setSearch(isOwner ? '' : cleanPhone(newPhone));
    setFilter('all'); // a new customer has no Udhaar yet, so only this list shows them
  });

  function renderCustomer({ item: c }) {
    const balance = balanceOf(c);
    const own = khata.get(c.id) || EMPTY_KHATA;
    return (
      <View style={styles.card}>
        <View style={styles.between}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{c.name}</Text>
            <Text style={styles.small}>{c.phone}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.small}>
              {balance > 0 ? 'To collect' : balance < 0 ? 'Advance (Jama)' : own.taken > 0 ? 'Paid in full' : 'No Udhaar'}
            </Text>
            {balance !== 0 && (
              <Text style={[styles.balance, { color: balance > 0 ? '#b45309' : '#047857' }]}>
                {formatINR(Math.abs(balance))}
              </Text>
            )}
          </View>
        </View>

        {own.entries.length > 0 && <Totals account={own} balance={balance} />}

        {own.given.slice(0, 2).map((entry) => (
          <TouchableOpacity
            key={entry.id}
            style={styles.given}
            disabled={!entry.bill}
            onPress={() => setOpenBill(entry.bill)}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.givenTitle}>
                {formatDay(entry.createdAt)} • {formatINR(entry.amount)}
              </Text>
              <Text style={styles.small} numberOfLines={2}>
                {itemsText(entry.bill) || entryTitle(entry)}
              </Text>
            </View>
            <LeftBadge entry={entry} />
          </TouchableOpacity>
        ))}

        <View style={styles.actions}>
          {own.entries.length > 0 && (
            <TouchableOpacity style={styles.plainBtn} onPress={() => setKhataPhone(c.phone)}>
              <History color="#334155" size={15} />
              <Text style={styles.plainText}>See khata</Text>
            </TouchableOpacity>
          )}
          {balance > 0 && (
            <>
              <TouchableOpacity style={styles.waBtn} onPress={() => sendReminder(c)}>
                <MessageCircle color="#15803d" size={15} />
                <Text style={[styles.plainText, { color: '#15803d' }]}>Remind</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.collectBtn} onPress={() => openCollect(c)}>
                <Text style={[styles.plainText, { color: '#fff' }]}>Collect ₹</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <MenuButton />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Udhaar Khata</Text>
          <Text style={styles.due}>To collect: {formatINR(totalDue)}</Text>
          {!isOwner && (
            <Text style={styles.small}>
              Customers of counter {myCounter}. To collect from anyone else, search their name or mobile.
            </Text>
          )}
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={() => setAddOpen(true)}>
          <Plus color="#fff" size={16} />
          <Text style={[styles.plainText, { color: '#fff' }]}>Add Customer</Text>
        </TouchableOpacity>
      </View>

      <View style={{ paddingHorizontal: 14, gap: 8 }}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search customer name or mobile..."
          style={styles.search}
        />
        <Chips
          scroll
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'udhaar', label: `All Udhaar (${lists.udhaar.length})` },
            { id: 'due', label: `To collect (${lists.due.length})` },
            { id: 'all', label: `All customers (${lists.all.length})` },
          ]}
        />
      </View>

      <FlatList
        data={shown}
        keyExtractor={(c) => c.id}
        renderItem={renderCustomer}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl {...refresh} />}
        contentContainerStyle={{ padding: 14, gap: 10 }}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {q
              ? 'No customer matches your search.'
              : filter === 'all'
                ? 'No customers yet.'
                : filter === 'due'
                  ? 'Nobody owes you money.'
                  : 'Nobody has taken Udhaar yet. Choose Udhaar when you make a bill.'}
          </Text>
        }
      />

      <Sheet
        visible={Boolean(khataCustomer)}
        title={khataCustomer?.name}
        subtitle={khataCustomer?.phone}
        onClose={() => setKhataPhone(null)}
        footer={
          balanceOf(khataCustomer) > 0 ? (
            <Button
              title={`Collect ${formatINR(balanceOf(khataCustomer))}`}
              icon={IndianRupee}
              onPress={() => openCollect(khataCustomer)}
            />
          ) : null
        }
      >
        <Totals account={account} balance={balanceOf(khataCustomer)} />
        {account.entries.map((entry) => {
          const given = entry.kind === 'given';
          // Notes the app writes itself only repeat the title
          const ownNote = !given && !/^(Udhaar received \(|Bill )/.test(entry.note) ? entry.note : '';
          return (
            <TouchableOpacity
              key={entry.id}
              style={styles.given}
              disabled={!entry.bill}
              onPress={() => setOpenBill(entry.bill)}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.givenTitle}>{entryTitle(entry)}</Text>
                <Text style={styles.small}>{formatDateTime(entry.createdAt)}</Text>
                {entry.bill ? <Text style={styles.small}>{itemsText(entry.bill)}</Text> : null}
                {ownNote ? <Text style={styles.small}>{ownNote}</Text> : null}
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={[styles.givenTitle, { color: given ? '#b45309' : '#047857' }]}>
                  {given ? '+' : '-'}
                  {formatINR(entry.amount)}
                </Text>
                {given && <LeftBadge entry={entry} />}
              </View>
            </TouchableOpacity>
          );
        })}
      </Sheet>

      <Sheet
        visible={Boolean(payCustomer)}
        title="Collect Udhaar"
        subtitle={`${payCustomer?.name} • To collect: ${formatINR(balanceOf(payCustomer))}`}
        onClose={() => setPayCustomer(null)}
        footer={<Button title="Save Payment" color="#047857" onPress={handleCollect} />}
      >
        <Field
          label="Amount received (₹)"
          value={payAmount}
          onChangeText={setPayAmount}
          keyboardType="numeric"
          selectTextOnFocus
          placeholder="Amount Received (₹)"
        />
        {extra > 0 && (
          <View style={styles.extra}>
            <Text style={styles.givenTitle}>{formatINR(extra)} more than the Udhaar</Text>
            <Chips options={EXTRA_CHOICES} value={overpayAction} onChange={setOverpayAction} />
          </View>
        )}
        <Field label="Paid by">
          <Chips options={PAY_MODES} value={payMode} onChange={setPayMode} />
        </Field>
      </Sheet>

      <Sheet
        visible={addOpen}
        title="Add Customer"
        onClose={() => setAddOpen(false)}
        footer={<Button title="Save Customer" onPress={handleAddCustomer} />}
      >
        <Field label="Customer name *" value={newName} onChangeText={setNewName} placeholder="Customer Name *" />
        <Field
          label="Mobile number *"
          value={newPhone}
          onChangeText={setNewPhone}
          keyboardType="phone-pad"
          placeholder="10-digit Mobile *"
        />
      </Sheet>

      <BillSheet bill={openBill} onClose={() => setOpenBill(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  due: { fontSize: 13, fontWeight: '800', color: '#b45309', marginTop: 2 },
  small: { fontSize: 12, color: '#64748b', marginTop: 1 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0d9488',
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 12,
  },
  search: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  card: {
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10,
  },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  name: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  balance: { fontSize: 18, fontWeight: '800' },
  totals: { flexDirection: 'row', backgroundColor: '#f8fafc', borderRadius: 12, paddingVertical: 9 },
  totalValue: { fontSize: 14, fontWeight: '800' },
  given: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 10,
  },
  givenTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  badge: { fontSize: 11, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7, overflow: 'hidden' },
  badgeOpen: { backgroundColor: '#fef3c7', color: '#92400e' },
  badgePaid: { backgroundColor: '#d1fae5', color: '#047857' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  plainBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
  },
  plainText: { fontSize: 12, fontWeight: '800', color: '#334155' },
  waBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#dcfce7',
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
  },
  collectBtn: { backgroundColor: '#0d9488', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 },
  extra: { backgroundColor: '#fef3c7', borderRadius: 12, padding: 12, gap: 8 },
  empty: { textAlign: 'center', color: '#64748b', paddingVertical: 30, lineHeight: 20 },
});
