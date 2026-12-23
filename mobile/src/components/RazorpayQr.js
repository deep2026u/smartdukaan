import React, { useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import { CheckCircle2, QrCode } from 'lucide-react-native';
import Text from './Text';
import { Button } from './ui';
import { openLink } from '../utils/dialogs';
import { formatINR, round2 } from '../utils/formatters';

export const sameAmount = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

/** The QR for one amount. The bill finishes by itself when it is paid. */
export function RazorpayQr({ amount, view, problem, busy, buttonText, onShow }) {
  const [badImage, setBadImage] = useState('');
  const mine = view && sameAmount(view.amount, amount) ? view : null;

  if (mine?.status === 'paid') return <Text style={styles.paid}>✓ {formatINR(amount)} received</Text>;

  if (mine?.status === 'open') {
    return (
      <View style={styles.box}>
        {mine.test && <Text style={styles.test}>TEST: no real money will come</Text>}
        {badImage === mine.imageUrl ? (
          <Button title="Open the QR" icon={QrCode} onPress={() => openLink(mine.imageUrl)} />
        ) : (
          <Image
            source={{ uri: mine.imageUrl }}
            accessibilityLabel="Payment QR"
            resizeMode="contain"
            onError={() => setBadImage(mine.imageUrl)}
            style={styles.image}
          />
        )}
        <Text raw style={styles.amount}>{formatINR(amount)}</Text>
        <View style={styles.row}>
          <ActivityIndicator color="#0d9488" />
          <Text style={styles.waiting}>Waiting for the payment. The bill will finish by itself.</Text>
        </View>
        {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      </View>
    );
  }

  const expired = mine?.status === 'closed';
  return (
    <View style={styles.box}>
      {expired && <Text style={styles.small}>This QR has expired.</Text>}
      {busy || !(expired || buttonText) ? (
        <View style={[styles.row, { paddingVertical: 24 }]}>
          <ActivityIndicator color="#0d9488" />
          <Text style={styles.small}>Making the QR...</Text>
        </View>
      ) : (
        <Button title={expired ? 'Make a new QR' : buttonText} icon={QrCode} onPress={onShow} />
      )}
    </View>
  );
}

/** Money came for this bill, but the bill has changed since the QR was made. */
export function PaidOtherAmount({ paid, total, disabled, onUse, onDismiss }) {
  const rest = round2(total - paid);
  return (
    <View style={styles.other}>
      <Text style={styles.otherTitle}>{formatINR(paid)} has already come by UPI for this bill.</Text>
      <Text style={styles.otherText}>
        {rest >= 0
          ? `The bill is now ${formatINR(total)}.`
          : `The bill is now ${formatINR(total)}. Add the items back, or return the money from the Razorpay website.`}
      </Text>
      {rest >= 0 && (
        <Button
          title={rest === 0 ? 'Use it for this bill' : `${formatINR(rest)} more taken in cash. Finish Bill`}
          icon={CheckCircle2}
          disabled={disabled}
          onPress={() => onUse(rest)}
        />
      )}
      <Button title="It is not for this bill" color="#92400e" disabled={disabled} onPress={onDismiss} />
      <Text style={styles.otherText}>
        Money without a bill is listed for the owner in the web app, under Settings, Shop & UPI.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: 8, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  image: { width: 250, height: 420, maxWidth: '100%' },
  amount: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  waiting: { fontSize: 13, fontWeight: '700', color: '#0f766e', flexShrink: 1 },
  small: { fontSize: 13, color: '#475569' },
  problem: { fontSize: 12, fontWeight: '700', color: '#be123c', textAlign: 'center' },
  paid: { fontSize: 16, fontWeight: '800', color: '#047857', paddingVertical: 12 },
  test: {
    fontSize: 12,
    fontWeight: '800',
    color: '#fff',
    backgroundColor: '#e11d48',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
  },
  other: {
    gap: 10,
    padding: 14,
    marginBottom: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#f59e0b',
    backgroundColor: '#fffbeb',
  },
  otherTitle: { fontSize: 15, fontWeight: '800', color: '#78350f' },
  otherText: { fontSize: 12, color: '#78350f' },
});
