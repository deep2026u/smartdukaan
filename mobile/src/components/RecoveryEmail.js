import React, { useCallback, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { KeyRound } from 'lucide-react-native';
import { mobileApi } from '../services/api';
import { Alert } from '../utils/dialogs';
import Text from './Text';
import { Button, Field } from './ui';

/** What the server knows about this owner's password recovery; null until it answers. */
function useRecovery(enabled) {
  const [info, setInfo] = useState(null);
  useFocusEffect(
    useCallback(() => {
      if (enabled) mobileApi.recovery().then(({ data }) => setInfo(data)).catch(() => {});
    }, [enabled]),
  );
  return [info, setInfo];
}

/** Home screen reminder for an owner who could not reset a forgotten password. */
export function RecoveryReminder({ isOwner }) {
  const navigation = useNavigation();
  const [info] = useRecovery(isOwner);
  if (!info?.emailReady || info.email || info.smsReady) return null;
  return (
    <TouchableOpacity style={styles.reminder} onPress={() => navigation.navigate('Settings', { tab: 'password' })}>
      <KeyRound color="#92400e" size={18} />
      <Text style={styles.reminderText}>
        Add a recovery email, so you can get back in if you forget your password.
      </Text>
    </TouchableOpacity>
  );
}

/** Settings card: saves the email that receives password reset codes. Hidden until email is set up. */
export default function RecoveryEmail() {
  const [info, setInfo] = useRecovery(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);

  if (!info?.emailReady) return null;

  async function submit() {
    setBusy(true);
    try {
      if (!sentTo) {
        const { data } = await mobileApi.askRecoveryEmail({ email: email.trim(), password });
        setSentTo(data.sentTo.join(', '));
        setPassword('');
      } else {
        const { data } = await mobileApi.confirmRecoveryEmail({ otp });
        setInfo({ ...info, email: data.email });
        setSentTo('');
        setEmail('');
        setOtp('');
        Alert.alert('Saved', 'Recovery email saved');
      }
    } catch (err) {
      Alert.alert('Not Done', err.response?.data?.message || 'Not saved. This needs the internet.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Recovery email</Text>
      <Text style={styles.note}>
        {info.email
          ? `If you forget your password, a code goes to ${info.email}.`
          : 'If you forget your password, we send a code to this email.'}
      </Text>
      {sentTo ? (
        <>
          <Text style={styles.sent}>{`Code sent to ${sentTo}`}</Text>
          <Field
            label="6-Digit OTP *"
            value={otp}
            onChangeText={setOtp}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            maxLength={6}
          />
        </>
      ) : (
        <>
          <Field
            label={info.email ? 'New email' : 'Your email'}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="name@gmail.com"
          />
          <Field
            label="Your SmartDukaan password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
        </>
      )}
      <Button
        title={busy ? 'Please wait…' : sentTo ? 'Confirm' : 'Send code'}
        disabled={busy || (sentTo ? otp.length < 6 : !email.trim() || !password)}
        onPress={submit}
      />
      {sentTo ? (
        <TouchableOpacity onPress={() => setSentTo('')} hitSlop={8}>
          <Text style={styles.link}>Change email or send again</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 12 },
  title: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  note: { fontSize: 12, color: '#64748b' },
  sent: { fontSize: 12, fontWeight: '700', color: '#047857' },
  link: { fontSize: 12, fontWeight: '700', color: '#0d9488', textAlign: 'center' },
  reminder: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#fcd34d',
    backgroundColor: '#fffbeb',
  },
  reminderText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#92400e' },
});
