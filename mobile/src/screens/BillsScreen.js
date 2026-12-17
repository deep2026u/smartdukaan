import React from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, Linking, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RefreshCw, MessageCircle } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { buildWhatsAppBillUrl, formatDateTime, formatINR } from '../utils/formatters';

export default function BillsScreen() {
  const bills = useAppStore((s) => s.bills);
  const shop = useAppStore((s) => s.shop);
  const syncPendingBills = useAppStore((s) => s.syncPendingBills);
  const pendingCount = bills.filter((b) => b.syncStatus === 'pending').length;

  async function handleSync() {
    const synced = await syncPendingBills();
    Alert.alert('Sync Complete', synced > 0 ? `Synced ${synced} bill(s).` : 'All bills already synced.');
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Bills & Offline Sync</Text>
          <Text style={styles.sub}>{pendingCount} pending sync</Text>
        </View>
        <TouchableOpacity style={styles.syncBtn} onPress={handleSync}>
          <RefreshCw color="#fff" size={16} />
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Sync</Text>
        </TouchableOpacity>
      </View>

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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  syncBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#0d9488', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  card: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  inv: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  badge: { fontSize: 10, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, textTransform: 'uppercase' },
  meta: { fontSize: 11, color: '#64748b', marginTop: 4 },
  total: { fontSize: 16, fontWeight: '800', color: '#0d9488' },
  waBtn: { backgroundColor: '#dcfce7', padding: 8, borderRadius: 10 },
});
