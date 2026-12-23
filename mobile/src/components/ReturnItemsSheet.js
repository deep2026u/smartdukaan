import React, { useMemo, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Minus, Plus, RotateCcw } from 'lucide-react-native';
import Sheet from './Sheet';
import Text from './Text';
import TextInput from './TextInput';
import { Button } from './ui';
import { refundOf, takeItemsOff } from '../utils/billMath';
import { formatINR, quantityText, toNumber } from '../utils/formatters';

const WAYS = { udhaar: 'Take off Udhaar', cash: 'Give back in cash', upi: 'Give back by UPI', card: 'Give back on card' };

/** Chooses which items of a bill come back, and shows the money to give back before saving. */
export default function ReturnItemsSheet({ bill, onClose, onConfirm }) {
  const [amounts, setAmounts] = useState({}); // text by position: pieces, or grams for loose items
  const [saving, setSaving] = useState(false);
  const lines = useMemo(
    () =>
      bill.items
        .map((item, i) => ({
          productId: item.productId,
          sellingPrice: item.sellingPrice,
          [item.isLoose ? 'weightGrams' : 'qty']: toNumber(amounts[i]) || 0,
        }))
        .filter((l) => (l.qty || l.weightGrams) > 0),
    [bill, amounts]
  );
  const result = takeItemsOff(bill, lines);
  const refund = result?.all ? bill.grandTotal : result?.refund || 0;
  const back = result?.all ? refundOf(bill) : result?.back || {};
  const set = (i, value, max) => setAmounts((a) => ({ ...a, [i]: String(Math.min(max, Math.max(0, value))) }));

  async function confirm() {
    if (saving) return;
    setSaving(true);
    try {
      await onConfirm(lines);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      visible
      title="Which items came back?"
      subtitle={bill.invoiceNumber}
      onClose={onClose}
      footer={
        <View style={{ gap: 8 }}>
          <View style={styles.row}>
            <Text style={styles.total}>To give back</Text>
            <Text style={styles.total}>{formatINR(refund)}</Text>
          </View>
          {Object.keys(WAYS)
            .filter((way) => back[way] > 0)
            .map((way) => (
              <View key={way} style={styles.row}>
                <Text style={styles.small}>{WAYS[way]}</Text>
                <Text style={styles.small}>{formatINR(back[way])}</Text>
              </View>
            ))}
          <Button title="Return these items" icon={RotateCcw} color="#dc2626" disabled={!result || saving} onPress={confirm} />
        </View>
      }
    >
      {bill.items.map((item, i) => {
        const max = Number(item.isLoose ? item.weightGrams : item.qty);
        const now = toNumber(amounts[i]) || 0;
        const step = item.isLoose ? Math.min(max, 250) : 1;
        return (
          <View key={i} style={[styles.row, styles.item]}>
            <View style={{ flex: 1 }}>
              <Text raw style={styles.name}>{item.name}</Text>
              <Text raw style={styles.small}>{quantityText(item)} • {formatINR(item.lineTotal)}</Text>
            </View>
            <TouchableOpacity hitSlop={8} accessibilityLabel="Less" onPress={() => set(i, now - step, max)}>
              <Minus color="#334155" size={18} />
            </TouchableOpacity>
            <TextInput
              value={amounts[i] ?? '0'}
              onChangeText={(text) => (toNumber(text) > max ? set(i, max, max) : setAmounts((a) => ({ ...a, [i]: text })))}
              keyboardType="numeric"
              selectTextOnFocus
              style={styles.box}
            />
            {item.isLoose && <Text raw style={styles.small}>g</Text>}
            <TouchableOpacity hitSlop={8} accessibilityLabel="More" onPress={() => set(i, now + step, max)}>
              <Plus color="#0d9488" size={18} />
            </TouchableOpacity>
          </View>
        );
      })}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  item: { backgroundColor: '#f8fafc', borderRadius: 14, padding: 12 },
  name: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  small: { fontSize: 12, color: '#475569' },
  total: { fontSize: 17, fontWeight: '800', color: '#0f766e' },
  box: { width: 66, textAlign: 'center', fontSize: 15, fontWeight: '800', paddingVertical: 6, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10 },
});
