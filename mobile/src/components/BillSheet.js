import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MessageCircle, RotateCcw } from 'lucide-react-native';
import Sheet from './Sheet';
import { Button } from './ui';
import { useAppStore } from '../store/useAppStore';
import { isLiveBill, paidOnBill, payModeLabel } from '../utils/cash';
import { Alert, openLink } from '../utils/dialogs';
import {
  buildWhatsAppBillUrl,
  customerName,
  formatDateTime,
  formatINR,
  quantityText,
} from '../utils/formatters';

const WAYS = { cash: 'Cash', upi: 'UPI', card: 'Card', udhaar: 'Udhaar' };

function Line({ label, value, strong, color = '#0f172a' }) {
  return (
    <View style={styles.line}>
      <Text style={[styles.lineLabel, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.lineValue, strong && styles.strong, { color }]}>{value}</Text>
    </View>
  );
}

/** Everything about one bill, with sharing and returning. Shows nothing without a bill. */
export default function BillSheet({ bill: opened, onClose }) {
  const shop = useAppStore((s) => s.shop);
  const user = useAppStore((s) => s.user);
  const returnBill = useAppStore((s) => s.returnBill);
  // The stored copy changes when the bill is uploaded or returned while this is open
  const stored = useAppStore((s) =>
    opened ? s.bills.find((b) => b.clientTxnId === opened.clientTxnId) : undefined
  );
  if (!opened) return null;

  const bill = stored || opened;
  const live = isLiveBill(bill);
  const canReturn = (user?.role || 'owner') === 'owner' || user?.permissions?.canBill !== false;
  const paid = Object.keys(WAYS).filter((way) => paidOnBill(bill, way) > 0);
  const change = Number(bill.payment?.changeReturned || 0);

  function confirmReturn() {
    Alert.alert(
      'Return This Bill?',
      `${bill.invoiceNumber} (${formatINR(bill.grandTotal)}) will be marked returned and its products go back into stock. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Return Bill',
          style: 'destructive',
          onPress: async () => {
            try {
              await returnBill(bill);
              onClose();
            } catch (err) {
              Alert.alert('Bill Not Returned', `Nothing was changed. Please try again. (${err.message})`);
            }
          },
        },
      ]
    );
  }

  return (
    <Sheet
      visible
      title={`Bill ${bill.invoiceNumber}`}
      subtitle={formatDateTime(bill.createdAt)}
      onClose={onClose}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {live && canReturn && (
            <Button title="Return" icon={RotateCcw} color="#dc2626" onPress={confirmReturn} />
          )}
          <Button
            title="Send on WhatsApp"
            icon={MessageCircle}
            color="#15803d"
            style={{ flex: 1 }}
            onPress={() => openLink(buildWhatsAppBillUrl(bill, shop))}
          />
        </View>
      }
    >
      {!live && <Text style={styles.returned}>This bill was {bill.status}.</Text>}
      {bill.syncError && bill.syncStatus !== 'synced' ? (
        <Text style={styles.problem}>Not uploaded: {bill.syncError}</Text>
      ) : null}
      <Text style={styles.customer}>
        {customerName(bill) || 'Walk-in customer'}
        {bill.customer?.phone ? ` • ${bill.customer.phone}` : ''}
      </Text>
      <View style={styles.box}>
        {(bill.items || []).map((item, i) => (
          <View key={item.lineId || i} style={styles.line}>
            <View style={{ flex: 1 }}>
              <Text style={styles.item}>{item.name}</Text>
              <Text style={styles.qty}>
                {quantityText(item)} × {formatINR(item.sellingPrice)}
                {item.isLoose ? '/kg' : ''}
              </Text>
            </View>
            <Text style={styles.lineValue}>{formatINR(item.lineTotal)}</Text>
          </View>
        ))}
      </View>
      {bill.billDiscountAmount > 0 && <Line label="Discount" value={`-${formatINR(bill.billDiscountAmount)}`} />}
      {bill.gstTotal > 0 && <Line label="GST" value={formatINR(bill.gstTotal)} />}
      <Line strong label="Total" value={formatINR(bill.grandTotal)} />
      {paid.map((way) => (
        <Line
          key={way}
          label={way === 'udhaar' ? 'Given on Udhaar' : `Paid by ${WAYS[way]}`}
          value={formatINR(paidOnBill(bill, way))}
          color={way === 'udhaar' ? '#b45309' : '#047857'}
        />
      ))}
      {paid.length === 0 && <Line label="Paid by" value={payModeLabel(bill.payment?.mode)} />}
      {change > 0 && <Line label="Change given back" value={formatINR(change)} />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  customer: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  box: { backgroundColor: '#f8fafc', borderRadius: 14, padding: 12, gap: 10 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  lineLabel: { fontSize: 14, color: '#475569' },
  lineValue: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  strong: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  item: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  qty: { fontSize: 12, color: '#64748b', marginTop: 1 },
  returned: { color: '#b91c1c', backgroundColor: '#fee2e2', borderRadius: 10, padding: 10, fontWeight: '700' },
  problem: { color: '#92400e', backgroundColor: '#fef3c7', borderRadius: 10, padding: 10, fontWeight: '700' },
});
