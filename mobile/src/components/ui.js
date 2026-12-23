import React from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './Text';
import TextInput from './TextInput';

/** An input with its name above it, so it stays clear what the box is after typing. */
export function Field({ label, style, children, ...input }) {
  return (
    <View style={[{ gap: 5 }, style]}>
      <Text style={styles.label}>{label}</Text>
      {children || <TextInput style={styles.input} {...input} />}
    </View>
  );
}

/** Buttons of which one is chosen. `options` are { id, label }. */
export function Chips({ options, value, onChange, scroll = false }) {
  const chips = options.map((o) => (
    <TouchableOpacity
      key={String(o.id)}
      onPress={() => onChange(o.id)}
      accessibilityState={{ selected: value === o.id }}
      style={[styles.chip, value === o.id && styles.chipOn]}
    >
      <Text style={[styles.chipText, value === o.id && { color: '#fff' }]}>{o.label}</Text>
    </TouchableOpacity>
  ));
  if (!scroll) return <View style={styles.chipRow}>{chips}</View>;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ gap: 8 }}
    >
      {chips}
    </ScrollView>
  );
}

export function Button({ title, icon: Icon, color = '#0d9488', disabled, style, onPress }) {
  return (
    <TouchableOpacity
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, { backgroundColor: color }, disabled && { opacity: 0.5 }, style]}
    >
      {Icon ? <Icon color="#fff" size={18} /> : null}
      <Text style={styles.buttonText}>{title}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 12, fontWeight: '700', color: '#475569' },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  chipOn: { backgroundColor: '#0d9488', borderColor: '#0d9488' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '800', flexShrink: 1, textAlign: 'center' },
});
