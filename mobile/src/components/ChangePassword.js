import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';
import { changePassword } from '../services/api';
import { Alert } from '../utils/dialogs';
import Text from './Text';
import { Button, Field } from './ui';

const BLANK = { current: '', next: '', again: '' };
const BOXES = [
  ['current', 'Current password'],
  ['next', 'New password (6 letters or more)'],
  ['again', 'New password again'],
];

/** Settings card: the owner changes the password. This phone stays signed in, other devices do not. */
export default function ChangePassword() {
  const [form, setForm] = useState(BLANK);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    if (form.next.length < 6) {
      Alert.alert('Check the Details', 'Password must be at least 6 characters');
      return;
    }
    if (form.next !== form.again) {
      Alert.alert('Check the Details', 'The two new passwords are not the same');
      return;
    }
    setBusy(true);
    try {
      await changePassword({ currentPassword: form.current, newPassword: form.next });
      setForm(BLANK);
      setShow(false);
      Alert.alert('Saved', 'Password changed. Your other devices are signed out.');
    } catch (err) {
      Alert.alert('Not Done', err.response?.data?.message || 'Not saved. This needs the internet.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Change password</Text>
        <TouchableOpacity
          onPress={() => setShow((v) => !v)}
          hitSlop={10}
          accessibilityLabel={show ? 'Hide password' : 'Show password'}
        >
          {show ? <EyeOff color="#64748b" size={18} /> : <Eye color="#64748b" size={18} />}
        </TouchableOpacity>
      </View>
      {BOXES.map(([key, label]) => (
        <Field
          key={key}
          label={label}
          value={form[key]}
          onChangeText={(v) => setForm((now) => ({ ...now, [key]: v }))}
          secureTextEntry={!show}
          autoCapitalize="none"
          autoCorrect={false}
        />
      ))}
      <Button
        title={busy ? 'Please wait…' : 'Save new password'}
        disabled={busy || !form.current || !form.next || !form.again}
        onPress={submit}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
});
