import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Play, Trash2 } from 'lucide-react-native';
import Sheet from './Sheet';
import Text from './Text';
import { Button } from './ui';
import { formatDateTime, formatINR } from '../utils/formatters';

/** Bills kept aside on this phone, to continue or delete. */
export default function HeldBillsSheet({ visible, bills, onClose, onResume, onDelete }) {
  return (
    <Sheet visible={visible} title={`Held Bills (${bills.length})`} subtitle="Continue a bill you paused" onClose={onClose}>
      {bills.length === 0 && <Text style={styles.small}>No held bills right now.</Text>}
      {bills.map((bill) => (
        <View key={bill.id} style={styles.card}>
          <View style={{ flex: 1 }}>
            <Text raw={Boolean(bill.custName)} style={styles.name}>{bill.custName || 'Walk-in customer'}</Text>
            <Text style={styles.small}>{`${bill.cart.length} items • ${formatINR(bill.total)}`}</Text>
            <Text raw style={styles.small}>{formatDateTime(bill.at)}</Text>
          </View>
          <TouchableOpacity hitSlop={10} accessibilityLabel="Delete held bill" onPress={() => onDelete(bill)}>
            <Trash2 color="#ef4444" size={20} />
          </TouchableOpacity>
          <Button title="Continue" icon={Play} onPress={() => onResume(bill)} style={{ paddingVertical: 10 }} />
        </View>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  name: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, color: '#64748b', marginTop: 2 },
});
