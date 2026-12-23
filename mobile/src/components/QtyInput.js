import React, { useState } from 'react';
import TextInput from './TextInput';
import { toNumber } from '../utils/formatters';

/** Pieces, or grams for loose items, typed straight into the bill. An empty or wrong entry changes nothing. */
export default function QtyInput({ item, onChange }) {
  const value = item.isLoose ? item.weightGrams : item.qty;
  const [typed, setTyped] = useState(null); // null: not typing, show the bill's own number

  function handleText(text) {
    setTyped(text);
    const n = toNumber(text);
    if (n > 0 && Number.isFinite(n) && n < 1000000 && (item.isLoose || Number.isInteger(n))) onChange(n);
  }

  return (
    <TextInput
      value={typed ?? String(value)}
      onChangeText={handleText}
      onBlur={() => setTyped(null)}
      keyboardType="numeric"
      selectTextOnFocus
      accessibilityLabel={item.isLoose ? 'Grams' : 'Quantity'}
      style={{ width: item.isLoose ? 68 : 44, textAlign: 'center', fontWeight: '800', fontSize: 14, paddingVertical: 2, paddingHorizontal: 4 }}
    />
  );
}
