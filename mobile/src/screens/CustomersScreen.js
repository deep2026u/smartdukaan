import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  Modal,
  StyleSheet,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MessageCircle, Plus, X } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { formatINR } from '../utils/formatters';

export default function CustomersScreen() {
  const customers = useAppStore((s) => s.customers);
  const bills = useAppStore((s) => s.bills);
  const udhaarTxns = useAppStore((s) => s.udhaarTxns);
  const shop = useAppStore((s) => s.shop);
  const collectUdhaar = useAppStore((s) => s.collectUdhaar);
  const addCustomer = useAppStore((s) => s.addCustomer);
  const [filter, setFilter] = useState('udhaar'); // 'udhaar' | 'khata' | 'regular'
  const [search, setSearch] = useState('');
  const [payCustomer, setPayCustomer] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('cash');
  const [overpayAction, setOverpayAction] = useState('return_change');

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const { udhaarPhoneSet, udhaarCustIdSet, billCountByPhone } = useMemo(() => {
    const phoneSet = new Set();
    const idSet = new Set();
    const counts = new Map();
    for (const b of bills || []) {
      const p = String(b.customer?.phone || '').replace(/\D/g, '').slice(-10);
      if (p) counts.set(p, (counts.get(p) || 0) + 1);
      if (p && (b.payment?.mode === 'udhaar' || Number(b.payment?.udhaarAmount || 0) > 0)) {
        phoneSet.add(p);
      }
    }
    for (const tx of udhaarTxns || []) {
      if (tx.customerId) idSet.add(tx.customerId);
    }
    return { udhaarPhoneSet: phoneSet, udhaarCustIdSet: idSet, billCountByPhone: counts };
  }, [bills, udhaarTxns]);

  const counts = useMemo(() => {
    let pending = 0;
    let khata = 0;
    let regular = 0;
    for (const c of customers) {
      const p = String(c.phone || '').replace(/\D/g, '').slice(-10);
      const bal = Number(c.udhaarBalance || 0);
      if (bal > 0) pending += 1;
      if (bal !== 0 || udhaarPhoneSet.has(p) || udhaarCustIdSet.has(c.id) || udhaarCustIdSet.has(c._id)) {
        khata += 1;
      } else if ((billCountByPhone.get(p) || 0) >= 2) {
        regular += 1;
      }
    }
    return { pending, khata, regular };
  }, [customers, udhaarPhoneSet, udhaarCustIdSet, billCountByPhone]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      const p = String(c.phone || '').replace(/\D/g, '').slice(-10);
      const bal = Number(c.udhaarBalance || 0);
      const isKhata = bal !== 0 || udhaarPhoneSet.has(p) || udhaarCustIdSet.has(c.id) || udhaarCustIdSet.has(c._id);
      const isRegular = bal === 0 && !udhaarPhoneSet.has(p) && (billCountByPhone.get(p) || 0) >= 2;
      if (filter === 'udhaar' && bal <= 0) return false;
      if (filter === 'khata' && !isKhata) return false;
      if (filter === 'regular' && !isRegular) return false;
      if (!q) return true;
      return (c.name || '').toLowerCase().includes(q) || (c.phone || '').includes(q);
    });
  }, [customers, filter, search, udhaarPhoneSet, udhaarCustIdSet, billCountByPhone]);

  const totalDue = useMemo(
    () => customers.reduce((s, c) => s + Math.max(0, c.udhaarBalance || 0), 0),
    [customers]
  );

  function sendReminder(c) {
    const msg = `Namaste ${c.name}, friendly reminder from *${
      shop?.name || 'SmartDukaan'
    }* for your pending Udhaar of *${formatINR(c.udhaarBalance)}*. Thank you! 🙏`;
    Linking.openURL(`https://wa.me/91${c.phone}?text=${encodeURIComponent(msg)}`);
  }

  async function handleCollect() {
    if (!payCustomer || !payAmount) return;
    await collectUdhaar({
      customer: payCustomer,
      receivedAmount: Number(payAmount),
      mode: payMode,
      overpayAction,
    });
    setPayCustomer(null);
    setPayAmount('');
  }

  async function handleAddCustomer() {
    if (!newName.trim() || newPhone.replace(/\D/g, '').length < 10) return;
    await addCustomer({ name: newName, phone: newPhone });
    setNewName('');
    setNewPhone('');
    setAddOpen(false);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Udhaar Khata</Text>
          <Text style={styles.sub}>Receivable: {formatINR(totalDue)}</Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={() => setAddOpen(true)}>
          <Plus color="#fff" size={16} />
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Add</Text>
        </TouchableOpacity>
      </View>

      <View style={{ paddingHorizontal: 14, paddingBottom: 8 }}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search customer name or mobile..."
          placeholderTextColor="#94a3b8"
          style={{
            backgroundColor: '#fff',
            borderWidth: 1,
            borderColor: '#e2e8f0',
            borderRadius: 12,
            paddingHorizontal: 12,
            paddingVertical: 9,
            fontSize: 13,
            color: '#0f172a',
          }}
        />
      </View>

      <View style={[styles.tabs, { flexWrap: 'wrap' }]}>
        {[
          { id: 'udhaar', label: `Pending (${counts.pending})` },
          { id: 'khata', label: `Udhaar History (${counts.khata})` },
          { id: 'regular', label: `Regular (${counts.regular})` },
        ].map((t) => (
          <TouchableOpacity
            key={t.id}
            onPress={() => setFilter(t.id)}
            style={[styles.tab, filter === t.id && styles.tabActive]}
          >
            <Text style={[styles.tabText, filter === t.id && { color: '#fff' }]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: 14, gap: 10 }}
        renderItem={({ item }) => {
          const bal = Number(item.udhaarBalance || 0);
          return (
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.name}>{item.name}</Text>
                  <Text style={styles.phone}>+91 {item.phone}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 11, color: '#64748b' }}>
                    {bal > 0 ? 'Udhaar Due' : bal < 0 ? 'Advance (Jama)' : 'Settled'}
                  </Text>
                  <Text style={[styles.bal, { color: bal > 0 ? '#d97706' : '#059669' }]}>
                    {formatINR(Math.abs(bal))}
                  </Text>
                </View>
              </View>

              {bal > 0 && (
                <View style={styles.actions}>
                  <TouchableOpacity style={styles.waBtn} onPress={() => sendReminder(item)}>
                    <MessageCircle color="#15803d" size={15} />
                    <Text style={{ color: '#15803d', fontWeight: '700', fontSize: 12 }}>Remind</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.collectBtn}
                    onPress={() => {
                      setPayCustomer(item);
                      setPayAmount(String(bal));
                      setOverpayAction('return_change');
                    }}
                  >
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Collect ₹</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        }}
      />

      {/* Collect Payment Modal */}
      <Modal visible={Boolean(payCustomer)} transparent animationType="slide">
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Collect Udhaar</Text>
                <Text style={{ fontSize: 12, color: '#64748b' }}>
                  {payCustomer?.name} • Due: {formatINR(payCustomer?.udhaarBalance)}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPayCustomer(null)}>
                <X color="#64748b" size={22} />
              </TouchableOpacity>
            </View>

            <TextInput
              value={payAmount}
              onChangeText={setPayAmount}
              keyboardType="numeric"
              placeholder="Amount Received (₹)"
              style={styles.input}
            />

            {Number(payAmount) > Number(payCustomer?.udhaarBalance || 0) && (
              <View style={styles.overpayBox}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#92400e', marginBottom: 6 }}>
                  Extra Received:{' '}
                  {formatINR(Number(payAmount) - Number(payCustomer?.udhaarBalance || 0))}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {[
                    { id: 'return_change', label: 'Return Change' },
                    { id: 'keep_advance', label: 'Keep as Advance' },
                  ].map((opt) => (
                    <TouchableOpacity
                      key={opt.id}
                      onPress={() => setOverpayAction(opt.id)}
                      style={[
                        styles.optBtn,
                        overpayAction === opt.id && { backgroundColor: '#0d9488', borderColor: '#0d9488' },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: overpayAction === opt.id ? '#fff' : '#334155',
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              {['cash', 'upi'].map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setPayMode(m)}
                  style={[
                    styles.optBtn,
                    payMode === m && { backgroundColor: '#0f172a', borderColor: '#0f172a' },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: payMode === m ? '#fff' : '#334155',
                      textTransform: 'uppercase',
                    }}
                  >
                    {m}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity style={styles.primaryBtn} onPress={handleCollect}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>
                Record Payment (Jama)
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Add Customer Modal */}
      <Modal visible={addOpen} transparent animationType="slide">
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Customer</Text>
              <TouchableOpacity onPress={() => setAddOpen(false)}>
                <X color="#64748b" size={22} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="Customer Name *"
              style={styles.input}
            />
            <TextInput
              value={newPhone}
              onChangeText={setNewPhone}
              keyboardType="phone-pad"
              placeholder="10-digit Mobile *"
              style={styles.input}
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={handleAddCustomer}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>Save Customer</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, fontWeight: '700', color: '#d97706', marginTop: 2 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#0d9488', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, marginBottom: 4 },
  tab: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0' },
  tabActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  tabText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', gap: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  name: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  phone: { fontSize: 12, color: '#64748b', marginTop: 2 },
  bal: { fontSize: 18, fontWeight: '800' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, borderTopWidth: 1, borderColor: '#f1f5f9', paddingTop: 10 },
  waBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#dcfce7', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  collectBtn: { backgroundColor: '#0d9488', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  input: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontWeight: '700', marginBottom: 12 },
  overpayBox: { backgroundColor: '#fef3c7', borderRadius: 12, padding: 12, marginBottom: 12 },
  optBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff', alignItems: 'center' },
  primaryBtn: { backgroundColor: '#059669', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
});
