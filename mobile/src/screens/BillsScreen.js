import React, { useMemo, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, Linking, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RefreshCw, MessageCircle } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { buildWhatsAppBillUrl, formatDateTime, formatINR } from '../utils/formatters';

export default function BillsScreen() {
  const bills = useAppStore((s) => s.bills);
  const products = useAppStore((s) => s.products);
  const cashEntries = useAppStore((s) => s.cashEntries);
  const shop = useAppStore((s) => s.shop);
  const syncPendingBills = useAppStore((s) => s.syncPendingBills);

  const [tab, setTab] = useState('bills'); // 'bills' | 'daily'
  const pendingCount = bills.filter((b) => b.syncStatus === 'pending').length;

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

  async function handleSync() {
    const synced = await syncPendingBills();
    Alert.alert('Sync Complete', synced > 0 ? `Synced ${synced} bill(s).` : 'All bills already synced.');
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
          data={bills}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ padding: 14, gap: 10 }}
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
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={styles.total}>{formatINR(item.grandTotal)}</Text>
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
          ListEmptyComponent={
            <Text style={{ textAlign: 'center', color: '#94a3b8', paddingVertical: 30 }}>
              No daily sales recorded yet.
            </Text>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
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
            </View>
          )}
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
});
