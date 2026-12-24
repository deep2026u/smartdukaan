import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './Text';
import TextInput from './TextInput';
import { formatINR, toNumber } from '../utils/formatters';

/** Rupees off one line of the bill. Shows a small button until it is tapped. */
export default function ItemDiscount({ item, onChange }) {
  const [typed, setTyped] = useState(null); // null: closed

  function handleText(text) {
    setTyped(text);
    const n = toNumber(text);
    if (n >= 0) onChange(Math.min(n, item.grossTotal)); // never more than the item costs
  }

  if (typed === null) {
    return (
      <TouchableOpacity
        hitSlop={8}
        accessibilityLabel="Item discount"
        onPress={() => setTyped(item.itemDiscount > 0 ? String(item.itemDiscount) : '')}
        style={styles.button}
      >
        <Text style={[styles.text, item.itemDiscount > 0 && { color: '#047857' }]}>
          {item.itemDiscount > 0 ? `Discount: -${formatINR(item.itemDiscount)}` : '+ Discount'}
        </Text>
      </TouchableOpacity>
    );
  }
  return (
    <View style={styles.row}>
      <Text style={styles.text}>Discount (₹):</Text>
      <TextInput
        autoFocus
        value={typed}
        onChangeText={handleText}
        onBlur={() => setTyped(null)}
        keyboardType="numeric"
        placeholder="0"
        accessibilityLabel="Rupees off this item"
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: 'flex-start', paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  text: { fontSize: 12, fontWeight: '700', color: '#0f766e' },
  input: {
    width: 64,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 13,
    textAlign: 'right',
  },
});
