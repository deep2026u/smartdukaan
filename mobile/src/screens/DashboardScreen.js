import React, { useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LogOut, AlertTriangle, Wallet } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { formatINR } from '../utils/formatters';

export default function DashboardScreen() {
  const shop = useAppStore((s) => s.shop);
  const user = useAppStore((s) => s.user);
  const bills = useAppStore((s) => s.bills);
  const products = useAppStore((s) => s.products);
  const customers = useAppStore((s) => s.customers);
  const udhaarTxns = useAppStore((s) => s.udhaarTxns);
  const logout = useAppStore((s) => s.logout);

  const stats = useMemo(() => {
    const active = bills.filter((b) => b.status !== 'returned');
    const totalSales = active.reduce((s, b) => s + (b.grandTotal || 0), 0);
    const udhaarCash = udhaarTxns
      .filter((t) => t.type === 'payment' && t.mode === 'cash')
      .reduce((s, t) => s + (t.amount || 0), 0);
    const udhaarUpi = udhaarTxns
      .filter((t) => t.type === 'payment' && t.mode === 'upi')
      .reduce((s, t) => s + (t.amount || 0), 0);
    const cashTotal = active.reduce((s, b) => s + (b.payment?.cashAmount || 0), 0) + udhaarCash;
    const upiTotal = active.reduce((s, b) => s + (b.payment?.upiAmount || 0), 0) + udhaarUpi;
    const pendingUdhaar = customers.reduce((s, c) => s + Math.max(0, c.udhaarBalance || 0), 0);
    const lowStock = products.filter((p) => p.stock <= (p.lowStockThreshold || 10));
    return { totalSales, billCount: active.length, cashTotal, upiTotal, pendingUdhaar, lowStock };
  }, [bills, products, customers, udhaarTxns]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{shop?.name || 'SmartDukaan'}</Text>
            <Text style={styles.sub}>
              {user?.name} • Counter {shop?.counterPrefix || 'C1'}
            </Text>
          </View>
          <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
            <LogOut color="#ef4444" size={18} />
          </TouchableOpacity>
        </View>

        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Total Sales</Text>
            <Text style={styles.kpiValue}>{formatINR(stats.totalSales)}</Text>
            <Text style={styles.kpiSub}>{stats.billCount} bill(s)</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Pending Udhaar</Text>
            <Text style={[styles.kpiValue, { color: '#d97706' }]}>
              {formatINR(stats.pendingUdhaar)}
            </Text>
            <Text style={styles.kpiSub}>{customers.length} customers</Text>
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Wallet color="#0d9488" size={18} />
            <Text style={styles.cardTitle}>Day-End Collections</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.rowLabel}>Cash in Drawer</Text>
            <Text style={styles.rowVal}>{formatINR(stats.cashTotal)}</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.rowLabel}>UPI Collections</Text>
            <Text style={[styles.rowVal, { color: '#0d9488' }]}>{formatINR(stats.upiTotal)}</Text>
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <AlertTriangle color="#f59e0b" size={18} />
            <Text style={styles.cardTitle}>Low-Stock Alerts ({stats.lowStock.length})</Text>
          </View>
          {stats.lowStock.length === 0 ? (
            <Text style={styles.empty}>All products are well stocked!</Text>
          ) : (
            stats.lowStock.map((p) => (
              <View key={p.id} style={styles.lowRow}>
                <Text style={{ fontWeight: '700', color: '#0f172a' }}>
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  container: { padding: 16, gap: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  logoutBtn: { padding: 10, borderRadius: 12, backgroundColor: '#fef2f2' },
  kpiGrid: { flexDirection: 'row', gap: 12 },
  kpiCard: { flex: 1, backgroundColor: '#fff', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  kpiLabel: { fontSize: 12, fontWeight: '600', color: '#64748b' },
  kpiValue: { fontSize: 22, fontWeight: '800', color: '#0f172a', marginTop: 4 },
  kpiSub: { fontSize: 11, color: '#94a3b8', marginTop: 2 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: '#e2e8f0', gap: 10 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#f8fafc', padding: 12, borderRadius: 12 },
  rowLabel: { fontSize: 13, fontWeight: '600', color: '#475569' },
  rowVal: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  lowRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#fff1f2', padding: 10, borderRadius: 12 },
  lowBadge: { fontSize: 12, fontWeight: '800', color: '#be123c' },
  empty: { fontSize: 12, color: '#94a3b8' },
});
