import React, { useState } from 'react';
import { View, TouchableOpacity, StyleSheet, KeyboardAvoidingView, ScrollView } from 'react-native';
import Text from '../components/Text';
import TextInput from '../components/TextInput';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Store, ArrowRight, Eye, EyeOff } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { mobileApi } from '../services/api';
import { Alert } from '../utils/dialogs';
import { setLang, useLang } from '../utils/i18n';

/** Asks before another shop's unsynced bills are deleted. Resolves to true to go ahead. */
function confirmDiscard(count, shopName) {
  const title = `${count} item(s) not uploaded`;
  const message = `This phone has bills or changes from "${shopName}" that were never uploaded. Sign in to that shop first to save them. Continuing DELETES them.`;
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Keep them', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Delete and continue', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });
}

export default function LoginScreen() {
  const lang = useLang((s) => s.lang);
  const login = useAppStore((s) => s.login);
  const register = useAppStore((s) => s.register);

  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [ownerName, setOwnerName] = useState('');
  const [shopName, setShopName] = useState('');
  const [gstin, setGstin] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [resetSent, setResetSent] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function sendCode() {
    const { data } = await mobileApi.forgotPassword({ phone });
    const to = (data.sentTo || []).join(', ');
    setResetSent(true);
    setSentTo(to);
    Alert.alert('OTP Sent', data.devOtp ? `Your OTP is ${data.devOtp}` : to ? `Code sent to ${to}` : 'Enter the 6-digit OTP.');
  }

  function showProblem(err) {
    const message = err.response?.data?.message;
    if (message) Alert.alert('Please Check', message);
    else if (err.isAxiosError) Alert.alert('No Internet', 'Connect to the internet and try again.');
    else Alert.alert('Something Went Wrong', err.message);
  }

  async function sendAgain() {
    if (loading) return;
    setLoading(true);
    await sendCode().catch(showProblem);
    setLoading(false);
  }

  async function handleSubmit() {
    if (loading) return;
    setLoading(true);
    try {
      if (mode === 'forgot') {
        if (!resetSent) {
          if (!/^\d{10}$/.test(phone.trim())) {
            Alert.alert('Mobile Number Needed', 'Enter your 10-digit mobile number.');
            return;
          }
          await sendCode();
        } else {
          await mobileApi.resetPassword({ phone, otp, newPassword });
          setResetSent(false);
          setOtp('');
          setNewPassword('');
          setPassword('');
          setMode('login');
          Alert.alert('Success', 'Password updated! Please sign in.');
        }
        return;
      }

      if (mode === 'register') {
        if (!ownerName.trim() || !shopName.trim() || !/^\d{10}$/.test(phone.trim()) || password.length < 6) {
          Alert.alert(
            'Please Check',
            'Enter your name, the shop name, a 10-digit mobile number and a password of at least 6 characters.',
          );
          return;
        }
        const result = await register({ ownerName, shopName, phone, gstin, password });
        setPassword('');
        setMode('login');
        Alert.alert(
          'Registered',
          result?.pendingApproval
            ? result.message
            : 'Shop registered! Please sign in with your mobile & password.',
        );
        return;
      }

      if (!phone.trim() || !password) {
        Alert.alert('Please Check', 'Enter your mobile number and password.');
        return;
      }
      await login({ phone, password, confirmDiscard });
    } catch (err) {
      showProblem(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.brandRow}>
            <View style={styles.logoBox}>
              <Store color="#ffffff" size={28} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.brandTitle}>SmartDukaan</Text>
              <Text style={styles.brandSub}>Billing, stock and Udhaar for your shop</Text>
            </View>
            <TouchableOpacity onPress={() => setLang(lang === 'hi' ? 'en' : 'hi')} hitSlop={10} accessibilityLabel="Change language">
              <Text raw style={{ color: '#0d9488', fontWeight: '800' }}>{lang === 'hi' ? 'English' : 'हिन्दी'}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.card}>
            {mode !== 'forgot' && (
              <View style={styles.tabRow}>
                {[
                  { id: 'login', label: 'Login' },
                  { id: 'register', label: 'Register Shop' },
                ].map((t) => (
                  <TouchableOpacity
                    key={t.id}
                    onPress={() => setMode(t.id)}
                    style={[styles.tabBtn, mode === t.id && styles.tabBtnActive]}
                  >
                    <Text style={[styles.tabText, mode === t.id && styles.tabTextActive]}>{t.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {mode === 'register' && (
              <>
                <Text style={styles.label}>Owner Name *</Text>
                <TextInput
                  value={ownerName}
                  onChangeText={setOwnerName}
                  placeholder="e.g. Rajesh Gupta"
                  style={styles.input}
                />
                <Text style={styles.label}>Shop Name *</Text>
                <TextInput
                  value={shopName}
                  onChangeText={setShopName}
                  placeholder="e.g. Shri Ganesh Kirana"
                  style={styles.input}
                />
                <Text style={styles.label}>GSTIN (Optional)</Text>
                <TextInput
                  value={gstin}
                  onChangeText={(v) => setGstin(v.toUpperCase())}
                  maxLength={15}
                  placeholder="22AAAAA0000A1Z5"
                  style={styles.input}
                />
              </>
            )}

            <Text style={styles.label}>Mobile Number *</Text>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={10}
              editable={!(mode === 'forgot' && resetSent)}
              placeholder="10-digit mobile"
              style={styles.input}
            />

            {mode === 'forgot' ? (
              resetSent && (
                <>
                  {sentTo ? (
                    <Text style={styles.sentText}>{`Code sent to ${sentTo}. Look in the spam folder too.`}</Text>
                  ) : null}
                  <Text style={styles.label}>6-Digit OTP *</Text>
                  <TextInput
                    value={otp}
                    onChangeText={setOtp}
                    keyboardType="number-pad"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="123456"
                    style={styles.input}
                  />
                  <Text style={styles.label}>New Password *</Text>
                  <TextInput
                    value={newPassword}
                    onChangeText={setNewPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry={!showPassword}
                    placeholder="Min 6 characters"
                    style={styles.input}
                  />
                </>
              )
            ) : (
              <>
                <View style={styles.rowBetween}>
                  <Text style={styles.label}>Password / PIN *</Text>
                  {mode === 'login' && (
                    <TouchableOpacity onPress={() => setMode('forgot')}>
                      <Text style={styles.forgotText}>Forgot?</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <View style={styles.passWrap}>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry={!showPassword}
                    placeholder="••••••"
                    style={styles.passInput}
                  />
                  <TouchableOpacity onPress={() => setShowPassword((v) => !v)} style={{ padding: 8 }}>
                    {showPassword ? <EyeOff color="#64748b" size={18} /> : <Eye color="#64748b" size={18} />}
                  </TouchableOpacity>
                </View>
              </>
            )}

            <TouchableOpacity
              style={[styles.primaryBtn, loading && { opacity: 0.6 }]}
              activeOpacity={0.85}
              disabled={loading}
              onPress={handleSubmit}
            >
              <Text style={styles.primaryBtnText}>
                {loading
                  ? 'Please wait…'
                  : mode === 'forgot'
                    ? resetSent
                      ? 'Verify OTP & Reset'
                      : 'Send Reset OTP'
                    : mode === 'register'
                      ? 'Register Shop'
                      : 'Sign In'}
              </Text>
              <ArrowRight color="#ffffff" size={18} />
            </TouchableOpacity>

            {mode === 'forgot' && resetSent && (
              <TouchableOpacity onPress={sendAgain} disabled={loading} style={{ marginTop: 14, alignItems: 'center' }}>
                <Text style={styles.forgotText}>Send a new code</Text>
              </TouchableOpacity>
            )}

            {mode === 'forgot' && (
              <TouchableOpacity
                onPress={() => {
                  setResetSent(false);
                  setOtp('');
                  setMode('login');
                }}
                style={{ marginTop: 14, alignItems: 'center' }}
              >
                <Text style={styles.forgotText}>Back to Login</Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  container: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
  logoBox: {
    width: 50,
    height: 50,
    borderRadius: 16,
    backgroundColor: '#063b36',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: { fontSize: 22, fontWeight: '800', color: '#0f172a' },
  brandSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 3,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#fff' },
  tabText: { fontSize: 13, fontWeight: '700', color: '#64748b' },
  tabTextActive: { color: '#0f172a' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sentText: { fontSize: 12, fontWeight: '600', color: '#047857', marginBottom: 12 },
  forgotText: { fontSize: 12, fontWeight: '700', color: '#0d9488' },
  label: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 6 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0f172a',
    marginBottom: 12,
  },
  passWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    paddingLeft: 14,
    paddingRight: 6,
    marginBottom: 14,
  },
  passInput: { flex: 1, paddingVertical: 11, fontSize: 14, color: '#0f172a' },
  primaryBtn: {
    backgroundColor: '#0d9488',
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  primaryBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
});
