import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Switch,
  StyleSheet,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Store,
  ReceiptText,
  Crown,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Menu,
} from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { mobileApi } from '../services/api';
import { useOpenMenu } from '../components/AppMenu';
import { formatPlanDate, planState } from '../utils/plan';
import { formatINR } from '../utils/formatters';

const GST_RATES = [0, 5, 12, 18];

export default function SettingsScreen() {
  const shop = useAppStore((s) => s.shop);
  const updateShopProfile = useAppStore((s) => s.updateShopProfile);
  const refreshShop = useAppStore((s) => s.refreshShop);
  const openMenu = useOpenMenu();

  const [tab, setTab] = useState('shop'); // 'shop' | 'billing' | 'plan'
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState(() => ({
    name: shop?.name || '',
    phone: shop?.phone || '',
    address: shop?.address || '',
    city: shop?.city || '',
    stateName: shop?.stateName || '',
    gstin: shop?.gstin || '',
    upiId: shop?.upiId || '',
    gstEnabled: Boolean(shop?.gstEnabled),
    gstMode: shop?.gstMode === 'exclusive' ? 'exclusive' : 'inclusive',
    defaultGstPercent: Number(shop?.defaultGstPercent || 0),
    roundOffBills: Boolean(shop?.roundOffBills),
    paperSize: shop?.paperSize === '58mm' ? '58mm' : '80mm',
    showGstinOnReceipt: shop?.showGstinOnReceipt !== false,
    showMrpSavings: shop?.showMrpSavings !== false,
    receiptFooter: shop?.receiptFooter || '',
  }));

  const [sub, setSub] = useState(null);
  const [subLoading, setSubLoading] = useState(false);

  useEffect(() => {
    setForm({
      name: shop?.name || '',
      phone: shop?.phone || '',
      address: shop?.address || '',
      city: shop?.city || '',
      stateName: shop?.stateName || '',
      gstin: shop?.gstin || '',
      upiId: shop?.upiId || '',
      gstEnabled: Boolean(shop?.gstEnabled),
      gstMode: shop?.gstMode === 'exclusive' ? 'exclusive' : 'inclusive',
      defaultGstPercent: Number(shop?.defaultGstPercent || 0),
      roundOffBills: Boolean(shop?.roundOffBills),
      paperSize: shop?.paperSize === '58mm' ? '58mm' : '80mm',
      showGstinOnReceipt: shop?.showGstinOnReceipt !== false,
      showMrpSavings: shop?.showMrpSavings !== false,
      receiptFooter: shop?.receiptFooter || '',
    });
  }, [shop]);

  async function loadSubscription() {
    setSubLoading(true);
    try {
      const [, subRes] = await Promise.all([
        refreshShop().catch(() => null),
        mobileApi.getSubscription(),
      ]);
      setSub(subRes.data);
    } catch {
      // Keep local shop.planAccess fallback when offline
    } finally {
      setSubLoading(false);
    }
  }

  useEffect(() => {
    if (tab === 'plan') {
      loadSubscription();
    }
  }, [tab]);

  async function handleSave() {
    if (!form.name.trim()) {
      Alert.alert('Required', 'Shop name is required.');
      return;
    }
    const cleanPhone = String(form.phone || '').replace(/\D/g, '').slice(-10);
    if (cleanPhone.length < 10) {
      Alert.alert('Invalid Phone', 'Enter a valid 10-digit shop mobile number.');
      return;
    }
    const cleanGstin = String(form.gstin || '').trim().toUpperCase();
    if (
      cleanGstin &&
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)
    ) {
      Alert.alert('Invalid GSTIN', 'Enter a valid 15-character GSTIN or leave it blank.');
      return;
    }

    setSaving(true);
    try {
      await updateShopProfile({
        name: form.name.trim(),
        phone: cleanPhone,
        address: form.address.trim(),
        city: form.city.trim(),
        stateName: form.stateName.trim(),
        gstin: cleanGstin,
        upiId: form.upiId.trim(),
        gstEnabled: form.gstEnabled,
        gstMode: form.gstMode,
        defaultGstPercent: Number(form.defaultGstPercent || 0),
        roundOffBills: form.roundOffBills,
        paperSize: form.paperSize,
        showGstinOnReceipt: form.showGstinOnReceipt,
        showMrpSavings: form.showMrpSavings,
        receiptFooter: form.receiptFooter.trim(),
      });
      Alert.alert('Saved', 'Shop settings updated across mobile and web!');
    } catch (err) {
      Alert.alert(
        'Save Failed',
        err.response?.data?.message || 'Connect to the internet to update shop settings.'
      );
    } finally {
      setSaving(false);
    }
  }

  const state = planState(shop);
  const currentPlan = (sub?.plan || shop?.plan || 'trial').toUpperCase();
  const currentStatus = (sub?.subscriptionStatus || shop?.subscriptionStatus || 'active').toUpperCase();
  const daysLeft = sub?.daysLeft;
  const endsAt = sub?.subscriptionEndsAt || sub?.trialEndsAt || shop?.planAccess?.endsAt;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={openMenu} style={styles.menuBtn}>
          <Menu color="#fff" size={20} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Shop Settings &amp; Plan</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {shop?.name || 'SmartDukaan Store'}
          </Text>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabRow}>
        {[
          { id: 'shop', label: 'Shop Profile', icon: Store },
          { id: 'billing', label: 'GST & UPI', icon: ReceiptText },
          { id: 'plan', label: 'My Plan', icon: Crown },
        ].map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <TouchableOpacity
              key={id}
              onPress={() => setTab(id)}
              style={[styles.tabBtn, active && styles.tabBtnActive]}
            >
              <Icon color={active ? '#fff' : '#475569'} size={15} />
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.container}>
          {tab === 'shop' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Shop Details</Text>

              <Text style={styles.label}>Shop Name *</Text>
              <TextInput
                value={form.name}
                onChangeText={(v) => setForm({ ...form, name: v })}
                placeholder="e.g. Aditya Kirana Store"
                style={styles.input}
              />

              <Text style={styles.label}>Shop Mobile Number *</Text>
              <TextInput
                value={form.phone}
                onChangeText={(v) => setForm({ ...form, phone: v })}
                keyboardType="phone-pad"
                maxLength={10}
                placeholder="10-digit mobile number"
                style={styles.input}
              />

              <Text style={styles.label}>Address</Text>
              <TextInput
                value={form.address}
                onChangeText={(v) => setForm({ ...form, address: v })}
                placeholder="Street, market, landmark"
                multiline
                style={[styles.input, { minHeight: 62, textAlignVertical: 'top' }]}
              />

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>City</Text>
                  <TextInput
                    value={form.city}
                    onChangeText={(v) => setForm({ ...form, city: v })}
                    placeholder="City"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>State</Text>
                  <TextInput
                    value={form.stateName}
                    onChangeText={(v) => setForm({ ...form, stateName: v })}
                    placeholder="State"
                    style={styles.input}
                  />
                </View>
              </View>

              <Text style={styles.label}>GSTIN (Optional — 15 chars)</Text>
              <TextInput
                value={form.gstin}
                onChangeText={(v) => setForm({ ...form, gstin: v.toUpperCase() })}
                autoCapitalize="characters"
                maxLength={15}
                placeholder="22AAAAA0000A1Z5"
                style={styles.input}
              />

              <TouchableOpacity
                onPress={handleSave}
                disabled={saving}
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              >
                <Save color="#fff" size={16} />
                <Text style={styles.saveBtnText}>
                  {saving ? 'Saving...' : 'Save Shop Profile'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {tab === 'billing' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>UPI, GST &amp; Receipt Preferences</Text>

              <Text style={styles.label}>UPI ID (for POS QR payments)</Text>
              <TextInput
                value={form.upiId}
                onChangeText={(v) => setForm({ ...form, upiId: v })}
                autoCapitalize="none"
                placeholder="e.g. myshop@okaxis"
                style={styles.input}
              />

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Enable GST Billing</Text>
                  <Text style={styles.switchSub}>Show GST breakdown on bills</Text>
                </View>
                <Switch
                  value={form.gstEnabled}
                  onValueChange={(v) => setForm({ ...form, gstEnabled: v })}
                  trackColor={{ true: '#0D9F83', false: '#cbd5e1' }}
                />
              </View>

              <Text style={styles.label}>GST Calculation Mode</Text>
              <View style={styles.pillRow}>
                {[
                  { id: 'inclusive', label: 'Inclusive (in MRP)' },
                  { id: 'exclusive', label: 'Exclusive (+Tax)' },
                ].map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => setForm({ ...form, gstMode: m.id })}
                    style={[styles.pill, form.gstMode === m.id && styles.pillActive]}
                  >
                    <Text
                      style={[
                        styles.pillText,
                        form.gstMode === m.id && { color: '#fff' },
                      ]}
                    >
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Default GST %</Text>
              <View style={styles.pillRow}>
                {GST_RATES.map((rate) => (
                  <TouchableOpacity
                    key={rate}
                    onPress={() => setForm({ ...form, defaultGstPercent: rate })}
                    style={[
                      styles.pill,
                      form.defaultGstPercent === rate && styles.pillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.pillText,
                        form.defaultGstPercent === rate && { color: '#fff' },
                      ]}
                    >
                      {rate}%
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Thermal Paper Size</Text>
              <View style={styles.pillRow}>
                {['80mm', '58mm'].map((sz) => (
                  <TouchableOpacity
                    key={sz}
                    onPress={() => setForm({ ...form, paperSize: sz })}
                    style={[styles.pill, form.paperSize === sz && styles.pillActive]}
                  >
                    <Text
                      style={[
                        styles.pillText,
                        form.paperSize === sz && { color: '#fff' },
                      ]}
                    >
                      {sz}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Round Off Bills</Text>
                  <Text style={styles.switchSub}>Round grand total to nearest ₹1</Text>
                </View>
                <Switch
                  value={form.roundOffBills}
                  onValueChange={(v) => setForm({ ...form, roundOffBills: v })}
                  trackColor={{ true: '#0D9F83', false: '#cbd5e1' }}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Show GSTIN on Receipt</Text>
                  <Text style={styles.switchSub}>Print GSTIN when entered</Text>
                </View>
                <Switch
                  value={form.showGstinOnReceipt}
                  onValueChange={(v) => setForm({ ...form, showGstinOnReceipt: v })}
                  trackColor={{ true: '#0D9F83', false: '#cbd5e1' }}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Show MRP Savings</Text>
                  <Text style={styles.switchSub}>Highlight customer savings on bill</Text>
                </View>
                <Switch
                  value={form.showMrpSavings}
                  onValueChange={(v) => setForm({ ...form, showMrpSavings: v })}
                  trackColor={{ true: '#0D9F83', false: '#cbd5e1' }}
                />
              </View>

              <Text style={styles.label}>Receipt Footer Note</Text>
              <TextInput
                value={form.receiptFooter}
                onChangeText={(v) => setForm({ ...form, receiptFooter: v })}
                placeholder="e.g. Thank you! Visit again."
                style={styles.input}
              />

              <TouchableOpacity
                onPress={handleSave}
                disabled={saving}
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              >
                <Save color="#fff" size={16} />
                <Text style={styles.saveBtnText}>
                  {saving ? 'Saving...' : 'Save Billing Settings'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {tab === 'plan' && (
            <View style={{ gap: 12 }}>
              <View style={styles.planHero}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.planEyebrow}>CURRENT PLAN</Text>
                    <Text style={styles.planName}>{currentPlan}</Text>
                    <Text style={styles.planSub}>
                      Status: {currentStatus}
                      {typeof daysLeft === 'number' ? ` • ${daysLeft} day(s) left` : ''}
                    </Text>
                    {endsAt && (
                      <Text style={styles.planSub}>Valid until {formatPlanDate(endsAt)}</Text>
                    )}
                  </View>
                  <TouchableOpacity onPress={loadSubscription} style={styles.refreshBtn}>
                    <RefreshCw color="#fff" size={16} />
                  </TouchableOpacity>
                </View>

                {state === 'ended' || state === 'grace' || state === 'soon' ? (
                  <View style={styles.warnBanner}>
                    <AlertTriangle color="#fef3c7" size={15} />
                    <Text style={styles.warnText}>
                      {state === 'ended'
                        ? 'Your plan has ended. Contact SmartDukaan support to renew and resume billing.'
                        : 'Your plan is expiring soon. Renew to avoid billing interruption.'}
                    </Text>
                  </View>
                ) : null}
              </View>

              {subLoading && !sub && (
                <ActivityIndicator color="#0D9F83" style={{ marginVertical: 16 }} />
              )}

              {(sub?.plans || []).map((p) => {
                const isCurrent = String(p.id || '').toLowerCase() === currentPlan.toLowerCase();
                return (
                  <View
                    key={p.id}
                    style={[styles.card, isCurrent && { borderColor: '#0D9F83', borderWidth: 1.5 }]}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={styles.cardTitle}>{p.name}</Text>
                      {isCurrent && (
                        <View style={styles.currentBadge}>
                          <CheckCircle2 color="#065f46" size={12} />
                          <Text style={styles.currentBadgeText}>Active</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.priceText}>
                      {p.priceMonthly === 0 ? 'Free' : `${formatINR(p.priceMonthly)} / month`}
                    </Text>
                    <View style={{ gap: 4, marginTop: 4 }}>
                      {(p.features || []).map((f) => (
                        <Text key={f} style={styles.featureText}>
                          • {f}
                        </Text>
                      ))}
                    </View>
                  </View>
                );
              })}

              <View style={styles.infoNote}>
                <Text style={styles.infoNoteText}>
                  Plan upgrades and renewals are handled by SmartDukaan support or your account admin. All shop settings above save directly inside the app.
                </Text>
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F9FA' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#064E43',
  },
  menuBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#fff' },
  headerSub: { fontSize: 12, color: '#a7f3d0', marginTop: 1 },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
  },
  tabBtnActive: { backgroundColor: '#0D9F83' },
  tabText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  tabTextActive: { color: '#fff' },
  container: { padding: 14, paddingBottom: 36, gap: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 16,
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#172B3A' },
  label: { fontSize: 12, fontWeight: '700', color: '#475569', marginTop: 2 },
  input: {
    backgroundColor: '#F7F9FA',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#172B3A',
  },
  row2: { flexDirection: 'row', gap: 10 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 10,
  },
  switchTitle: { fontSize: 13, fontWeight: '700', color: '#172B3A' },
  switchSub: { fontSize: 11, color: '#64748b', marginTop: 1 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  pillActive: { backgroundColor: '#064E43', borderColor: '#064E43' },
  pillText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#064E43',
    paddingVertical: 13,
    borderRadius: 14,
    marginTop: 6,
  },
  saveBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  planHero: {
    backgroundColor: '#064E43',
    borderRadius: 18,
    padding: 18,
    gap: 10,
  },
  planEyebrow: { fontSize: 10, fontWeight: '800', color: '#a7f3d0', letterSpacing: 1 },
  planName: { fontSize: 24, fontWeight: '800', color: '#fff', marginTop: 2 },
  planSub: { fontSize: 12, color: '#d1fae5', marginTop: 2 },
  refreshBtn: {
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(245,158,11,0.22)',
    padding: 10,
    borderRadius: 12,
  },
  warnText: { flex: 1, fontSize: 11, fontWeight: '700', color: '#fef3c7' },
  currentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#d1fae5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  currentBadgeText: { fontSize: 11, fontWeight: '800', color: '#065f46' },
  priceText: { fontSize: 18, fontWeight: '800', color: '#0D9F83' },
  featureText: { fontSize: 12, color: '#475569' },
  infoNote: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 14,
    padding: 12,
  },
  infoNoteText: { fontSize: 12, color: '#065f46', lineHeight: 17 },
});
