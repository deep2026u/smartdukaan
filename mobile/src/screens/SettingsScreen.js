import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertTriangle, Check, Crown, ExternalLink, KeyRound, ReceiptText, Save, Store } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { mobileApi } from '../services/api';
import { MenuButton } from '../components/AppMenu';
import Text from '../components/Text';
import { Button, Chips, Field } from '../components/ui';
import ChangePassword from '../components/ChangePassword';
import RecoveryEmail from '../components/RecoveryEmail';
import { Alert, openLink } from '../utils/dialogs';
import { formatPlanDate, planState } from '../utils/plan';
import { gstOptions } from '../utils/products';
import { formatINR } from '../utils/formatters';

const WEB_SETTINGS = 'https://smartdukaan-beige.vercel.app/settings';
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const UPI_ID = /^[\w.-]+@[a-z][a-z0-9.-]*$/i;

const TABS = [
  { id: 'shop', label: 'Shop', icon: Store },
  { id: 'billing', label: 'GST & Bill', icon: ReceiptText },
  { id: 'password', label: 'Password', icon: KeyRound },
  { id: 'plan', label: 'My Plan', icon: Crown },
];

const PAYMENT_STATUS = { successful: 'Paid', failed: 'Not approved', refunded: 'Refunded' };

const priceLabel = (amount, cycle) => `${formatINR(amount)} ${cycle === 'annual' ? 'a year' : 'a month'}`;
const isPast = (iso) => new Date(iso).getTime() <= Date.now();

/** The saved settings, with the same defaults as the web app. */
const savedForm = (shop) => ({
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
  roundOffBills: shop?.roundOffBills !== false,
  paperSize: shop?.paperSize === '58mm' ? '58mm' : '80mm',
  showGstinOnReceipt: shop?.showGstinOnReceipt !== false,
  showMrpSavings: shop?.showMrpSavings !== false,
  receiptFooter: shop?.receiptFooter || '',
});

/** The changed settings ready to send, or a message about the first one that is wrong. */
function checkEdits(edits) {
  const changes = Object.fromEntries(
    Object.entries(edits).map(([key, v]) => [key, typeof v === 'string' ? v.trim() : v])
  );
  if (changes.name === '') return { problem: 'Shop name is required' };
  if (changes.phone !== undefined) {
    changes.phone = changes.phone.replace(/\D/g, '').slice(-10);
    if (changes.phone.length < 10) return { problem: 'Enter a valid 10-digit shop mobile number' };
  }
  if (changes.gstin) {
    changes.gstin = changes.gstin.toUpperCase();
    if (!GSTIN.test(changes.gstin)) return { problem: 'The GSTIN is not correct. It has 15 characters.' };
  }
  if (changes.upiId && !UPI_ID.test(changes.upiId)) {
    return { problem: 'Check the UPI ID. It looks like name@bank.' };
  }
  return { changes };
}

export default function SettingsScreen({ route, navigation }) {
  const shop = useAppStore((s) => s.shop);
  const updateShopProfile = useAppStore((s) => s.updateShopProfile);
  const [tab, setTab] = useState('shop');
  // Only what the owner changed is kept here, so a background refresh never wipes typed text
  const [edits, setEdits] = useState({});
  const [saving, setSaving] = useState(false);

  // The home reminder opens the password section directly
  const askedTab = route.params?.tab;
  useEffect(() => {
    if (!askedTab) return;
    setTab(askedTab);
    navigation.setParams({ tab: undefined });
  }, [askedTab, navigation]);

  const form = { ...savedForm(shop), ...edits };
  const set = (key) => (value) => setEdits((now) => ({ ...now, [key]: value }));

  async function save() {
    const { problem, changes } = checkEdits(edits);
    if (problem) {
      Alert.alert('Check the Details', problem);
      return;
    }
    setSaving(true);
    try {
      await updateShopProfile(changes);
      // Anything typed while saving is still unsaved
      setEdits((now) => Object.fromEntries(Object.entries(now).filter(([key, v]) => v !== edits[key])));
      Alert.alert('Saved', 'The new settings are used in the app and on the website.');
    } catch (err) {
      Alert.alert(
        'Not Saved',
        err.response
          ? err.response.data?.message || 'Not saved. Please try again.'
          : 'Not saved. This needs the internet.'
      );
    } finally {
      setSaving(false);
    }
  }

  const saveButton = (
    <Button
      title={saving ? 'Saving...' : 'Save'}
      icon={Save}
      disabled={saving || Object.keys(edits).length === 0}
      onPress={save}
    />
  );

  const toggle = (key, title, note) => (
    <View style={styles.switchRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.switchTitle}>{title}</Text>
        {note ? <Text style={styles.note}>{note}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={title}
        value={form[key]}
        onValueChange={set(key)}
        trackColor={{ true: '#0d9488', false: '#cbd5e1' }}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <MenuButton />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Shop Settings &amp; Plan</Text>
          <Text raw style={styles.note} numberOfLines={1}>
            {shop?.name || 'SmartDukaan'}
          </Text>
        </View>
      </View>

      <View style={styles.tabRow}>
        {TABS.map(({ id, label, icon: Icon }) => (
          <TouchableOpacity
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === id }}
            onPress={() => setTab(id)}
            style={[styles.tab, tab === id && styles.tabOn]}
          >
            <Icon color={tab === id ? '#fff' : '#475569'} size={15} />
            <Text style={[styles.tabText, tab === id && { color: '#fff' }]} numberOfLines={1}>
              {label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView key={tab} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {tab === 'shop' && (
            <>
              <View style={styles.card}>
                <Field label="Shop Name *" value={form.name} onChangeText={set('name')} />
                <Field
                  label="Shop mobile number"
                  value={form.phone}
                  onChangeText={set('phone')}
                  keyboardType="phone-pad"
                  maxLength={16}
                />
                <Field label="Shop Address" value={form.address} onChangeText={set('address')} multiline />
                <Field label="City or village" value={form.city} onChangeText={set('city')} />
                <Field
                  label="State"
                  value={form.stateName}
                  onChangeText={set('stateName')}
                  placeholder="e.g. Maharashtra, Delhi"
                />
                <Field
                  label="GSTIN (Optional)"
                  value={form.gstin}
                  onChangeText={set('gstin')}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={15}
                />
                <Field
                  label="UPI ID (to show the payment QR)"
                  value={form.upiId}
                  onChangeText={set('upiId')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  placeholder="name@bank"
                />
                {saveButton}
              </View>
              <View style={styles.card}>
                <Text style={styles.switchTitle}>More settings on the website</Text>
                <Text style={styles.note}>
                  Razorpay, printer help, what each cashier can do, and backup.
                </Text>
                <Button
                  title="Open the Website"
                  icon={ExternalLink}
                  color="#334155"
                  onPress={() => openLink(WEB_SETTINGS)}
                />
              </View>
            </>
          )}

          {tab === 'billing' && (
            <View style={styles.card}>
              {toggle('gstEnabled', 'Make bills with GST', 'Turn on only if your shop has a GST number')}
              {form.gstEnabled && (
                <>
                  <Field label="Your selling prices">
                    <Chips
                      value={form.gstMode}
                      onChange={set('gstMode')}
                      options={[
                        { id: 'inclusive', label: 'Already include GST' },
                        { id: 'exclusive', label: 'GST is added on top' },
                      ]}
                    />
                  </Field>
                  <Field label="Usual GST %">
                    <Chips
                      value={form.defaultGstPercent}
                      onChange={set('defaultGstPercent')}
                      options={gstOptions(form.defaultGstPercent).map((r) => ({ id: r, label: `${r}%` }))}
                    />
                  </Field>
                </>
              )}
              <Field label="Paper size of your printer">
                <Chips
                  value={form.paperSize}
                  onChange={set('paperSize')}
                  options={['80mm', '58mm'].map((id) => ({ id, label: id }))}
                />
              </Field>
              <Field
                label="Message at the end of the bill"
                value={form.receiptFooter}
                onChangeText={set('receiptFooter')}
              />
              {toggle('roundOffBills', 'Round the bill total to whole rupees')}
              {toggle('showGstinOnReceipt', 'Show GST details on the bill')}
              {toggle('showMrpSavings', 'Show how much the customer saved on MRP')}
              {saveButton}
            </View>
          )}

          {tab === 'password' && (
            <>
              <ChangePassword />
              <RecoveryEmail />
            </>
          )}

          {tab === 'plan' && <PlanTab shop={shop} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The shop's plan and the plans it can buy. Names and prices are the ones the super admin saved. */
function PlanTab({ shop }) {
  const refreshShop = useAppStore((s) => s.refreshShop);
  const [sub, setSub] = useState(null);
  const [failed, setFailed] = useState(false);
  const [cycle, setCycle] = useState('monthly');
  const [sending, setSending] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const { data } = await mobileApi.getSubscription();
      setSub(data);
      refreshShop().catch(() => {}); // the billing screen follows the same plan
    } catch {
      setFailed(true);
    }
  }, [refreshShop]);

  useEffect(() => {
    load();
  }, [load]);

  async function choose(plan, amount) {
    setSending(plan.id);
    try {
      await mobileApi.requestPlan({ planId: plan.id, billingCycle: cycle, amount });
      Alert.alert('Request sent', 'It starts when SmartDukaan confirms your payment.');
    } catch (err) {
      Alert.alert('Not Done', err.response?.data?.message || 'Request not sent. Please try again.');
    }
    await load();
    setSending('');
  }

  // Without internet the dates last sent by the server are still shown
  const { endsAt, stopsAt } = sub || shop?.planAccess || {};
  const over = ['expired', 'cancelled'].includes(sub?.subscriptionStatus) || (endsAt && isPast(endsAt));
  const state = planState(shop);
  const pending = sub?.pendingRequest;
  const priceOf = (p) => (cycle === 'annual' ? p.priceAnnual : p.priceMonthly);
  const sold = (sub?.plans || []).filter((p) => priceOf(p) > 0);

  return (
    <>
      <View style={styles.hero}>
        <Text style={styles.heroName}>{sub?.planName || 'My Plan'}</Text>
        {sub && (
          <Text style={styles.heroText}>
            {over ? 'Ended' : endsAt ? `${sub.daysLeft} days left` : 'Working'}
          </Text>
        )}
        {endsAt ? (
          <Text style={styles.heroText}>{`${isPast(endsAt) ? 'Ended' : 'Ends'} on ${formatPlanDate(endsAt)}`}</Text>
        ) : null}
        {over && stopsAt && !isPast(stopsAt) ? (
          <Text style={styles.heroText}>{`New bills stop on ${formatPlanDate(stopsAt)}`}</Text>
        ) : null}
      </View>

      {state && !pending ? (
        <View style={[styles.card, styles.warn, { flexDirection: 'row', alignItems: 'center' }]}>
          <AlertTriangle color="#92400e" size={18} />
          <Text style={[styles.warnText, { flex: 1 }]}>
            {state === 'ended'
              ? 'Your plan has ended. Choose a plan below to make new bills.'
              : 'Renew your plan below so that billing does not stop.'}
          </Text>
        </View>
      ) : null}

      {pending ? (
        <View style={[styles.card, styles.warn]}>
          <Text style={[styles.warnText, { fontWeight: '800' }]}>{`You asked for ${pending.planName}`}</Text>
          <Text style={styles.warnText}>{priceLabel(pending.amount, pending.billingCycle)}</Text>
          <Text style={styles.warnText}>It starts when SmartDukaan confirms your payment.</Text>
        </View>
      ) : null}

      {failed ? (
        <View style={styles.card}>
          <Text style={styles.note}>Could not load plans. Check your internet.</Text>
          <Button title="Try again" onPress={load} />
        </View>
      ) : null}
      {!sub && !failed ? <ActivityIndicator color="#0d9488" style={{ marginVertical: 16 }} /> : null}

      {sub?.plans?.length > 0 && (
        <>
          <Chips
            value={cycle}
            onChange={setCycle}
            options={[
              { id: 'monthly', label: 'Pay monthly' },
              { id: 'annual', label: 'Pay yearly' },
            ]}
          />
          {sold.length === 0 && <Text style={styles.note}>No plans for this choice.</Text>}
          {sold.map((plan) => {
            const amount = priceOf(plan);
            const requested =
              pending?.planCode === plan.id.toUpperCase() &&
              pending.billingCycle === cycle &&
              pending.amount === amount;
            const label = plan.id === sub.plan ? 'Renew' : 'Choose';
            return (
              <View key={plan.id} style={styles.card}>
                <View style={styles.planRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.planName}>{plan.name}</Text>
                    <Text style={styles.price}>{priceLabel(amount, cycle)}</Text>
                  </View>
                  <Button
                    title={sending === plan.id ? 'Sending…' : requested ? 'Requested' : label}
                    disabled={Boolean(sending) || requested}
                    onPress={() => choose(plan, amount)}
                    style={{ paddingVertical: 11 }}
                  />
                </View>
                {(plan.features || []).map((f) => (
                  <View key={f} style={styles.feature}>
                    <Check color="#0d9488" size={13} />
                    <Text style={[styles.note, { flex: 1 }]}>{f}</Text>
                  </View>
                ))}
              </View>
            );
          })}
        </>
      )}

      {sub?.payments?.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.planName}>Your payments</Text>
          {sub.payments.map((p) => (
            <View key={p._id} style={styles.payment}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchTitle}>{p.planName}</Text>
                <Text style={styles.note}>{priceLabel(p.amount, p.billingCycle)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.switchTitle, { color: p.status === 'successful' ? '#047857' : '#be123c' }]}>
                  {PAYMENT_STATUS[p.status] || p.status}
                </Text>
                <Text style={styles.note}>{formatPlanDate(p.refundedAt || p.paidAt || p.updatedAt)}</Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 16, backgroundColor: '#fff' },
  title: { fontSize: 19, fontWeight: '800', color: '#0f172a' },
  note: { fontSize: 12, color: '#64748b', marginTop: 1 },
  tabRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 12,
    paddingBottom: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 2,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
  },
  tabOn: { backgroundColor: '#0d9488' },
  tabText: { fontSize: 12, fontWeight: '700', color: '#475569', flexShrink: 1 },
  content: { padding: 14, paddingBottom: 36, gap: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 14,
    gap: 12,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  switchTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  hero: { backgroundColor: '#0f766e', borderRadius: 18, padding: 18, gap: 3 },
  heroName: { fontSize: 22, fontWeight: '800', color: '#fff' },
  heroText: { fontSize: 13, color: '#ccfbf1' },
  warn: { backgroundColor: '#fffbeb', borderColor: '#fcd34d', gap: 6 },
  warnText: { fontSize: 13, color: '#92400e' },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planName: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  price: { fontSize: 15, fontWeight: '800', color: '#0f766e', marginTop: 2 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
