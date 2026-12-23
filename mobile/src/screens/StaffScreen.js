import React, { useEffect, useState } from 'react';
import {
  View,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import Text from '../components/Text';
import Sheet from '../components/Sheet';
import { Button, Chips, Field } from '../components/ui';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MenuButton } from '../components/AppMenu';
import {
  Plus,
  X,
  Edit3,
  Trash2,
  UserCheck,
  UserX,
  MessageCircle,
  RefreshCw,
  IndianRupee,
} from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import { mobileApi } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { Alert, openLink } from '../utils/dialogs';
import { useOneTap } from '../utils/useOneTap';

/** What a cashier may do. Billing and Udhaar are on unless the owner turned them off. */
function readPermissions(member) {
  const p = member.permissions || {};
  return {
    canBill: p.canBill ?? true,
    canManageProducts: Boolean(p.canManageProducts),
    canViewReports: Boolean(p.canViewReports),
    canManageUdhaar: p.canManageUdhaar ?? true,
  };
}

const PERMISSIONS = [
  { key: 'canBill', short: 'Billing', label: 'Make and return bills' },
  { key: 'canManageUdhaar', short: 'Udhaar', label: 'Collect Udhaar' },
  { key: 'canManageProducts', short: 'Products', label: 'Change products and stock' },
  { key: 'canViewReports', short: 'Reports', label: 'See sales reports' },
];

const COUNTERS = ['C1', 'C2', 'C3', 'C4', 'C5'].map((id) => ({ id, label: id }));

const EMPTY_FORM = {
  name: '',
  phone: '',
  password: '',
  assignedCounter: 'C1',
  permissions: {
    canBill: true,
    canManageProducts: false,
    canViewReports: false,
    canManageUdhaar: true,
  },
};

export default function StaffScreen() {
  const navigation = useNavigation();
  const shop = useAppStore((s) => s.shop);
  const currentUser = useAppStore((s) => s.user);

  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [createdCreds, setCreatedCreds] = useState(null);

  async function loadStaff() {
    setLoading(true);
    try {
      const { data } = await mobileApi.listStaff();
      setStaff(data?.staff || []);
    } catch (err) {
      Alert.alert('Could Not Load Staff', err.response?.data?.message || 'This page needs internet.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStaff();
  }, []);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  }

  function openEdit(member) {
    setEditing(member);
    setForm({
      name: member.name || '',
      phone: member.phone || '',
      password: '',
      assignedCounter: member.assignedCounter || 'C1',
      permissions: readPermissions(member),
    });
    setModalOpen(true);
  }

  const handleSave = useOneTap(async () => {
    const cleanPhone = String(form.phone || '').replace(/\D/g, '').slice(-10);
    if (!form.name.trim()) {
      Alert.alert('Required', 'Enter cashier full name.');
      return;
    }

    if (cleanPhone.length < 10) {
      Alert.alert('Check Mobile Number', 'Enter a 10-digit mobile number.');
      return;
    }
    if (form.password.length < 4 && !(editing && form.password === '')) {
      Alert.alert('Password Too Short', 'The password or PIN needs at least 4 characters.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await mobileApi.updateStaff(editing._id, {
          name: form.name.trim(),
          phone: cleanPhone,
          assignedCounter: form.assignedCounter,
          permissions: form.permissions,
          ...(form.password ? { password: form.password } : {}),
        });
        setModalOpen(false);
        await loadStaff();
        Alert.alert('Updated', `${form.name.trim()} updated.`);
      } else {
        await mobileApi.createStaff({
          name: form.name.trim(),
          phone: cleanPhone,
          password: form.password,
          assignedCounter: form.assignedCounter,
          permissions: form.permissions,
        });
        setCreatedCreds({
          name: form.name.trim(),
          phone: cleanPhone,
          password: form.password,
          counter: form.assignedCounter,
        });
        setModalOpen(false);
        setForm(EMPTY_FORM);
        await loadStaff();
      }
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Could not save. This page needs internet.');
    } finally {
      setSaving(false);
    }
  });

  async function handleToggleActive(member) {
    if (String(member._id) === String(currentUser?.id)) return;
    try {
      await mobileApi.updateStaff(member._id, { isActive: !member.isActive });
      await loadStaff();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to update status.');
    }
  }

  async function handleTogglePerm(member, key) {
    const now = readPermissions(member);
    const nextPerms = { ...now, [key]: !now[key] };
    try {
      await mobileApi.updateStaff(member._id, { permissions: nextPerms });
      await loadStaff();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to update permission.');
    }
  }

  function handleDelete(member) {
    Alert.alert('Remove Cashier?', `${member.name} (${member.phone}) will not be able to sign in. Their old bills stay.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await mobileApi.deleteStaff(member._id);
            await loadStaff();
          } catch (err) {
            Alert.alert('Error', err.response?.data?.message || 'Could not delete cashier.');
          }
        },
      },
    ]);
  }

  function shareCredsWhatsApp(creds) {
    const msg = [
      `*${shop?.name || 'SmartDukaan'} — Cashier Login*`,
      `Name: ${creds.name}`,
      `Counter: ${creds.counter}`,
      `Mobile: *${creds.phone}*`,
      `Password: *${creds.password}*`,
      'Open the SmartDukaan app and sign in with these details.',
    ].join('\n');
    openLink(`https://wa.me/91${creds.phone}?text=${encodeURIComponent(msg)}`);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <MenuButton />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Cashiers &amp; Staff</Text>
          <Text style={styles.sub}>People who can sign in to {shop?.name || 'your shop'}</Text>
        </View>
        <TouchableOpacity onPress={loadStaff} style={styles.iconBtn}>
          <RefreshCw color="#0f172a" size={16} />
        </TouchableOpacity>
        <TouchableOpacity onPress={openCreate} style={styles.addBtn}>
          <Plus color="#fff" size={16} />
          <Text style={styles.addBtnText}>Add</Text>
        </TouchableOpacity>
      </View>

      {createdCreds && (
        <View style={styles.credsBanner}>
          <View style={{ flex: 1 }}>
            <Text style={styles.credsTitle}>
              Cashier Ready: {createdCreds.name} ({createdCreds.counter})
            </Text>
            <Text style={styles.credsText}>
              Mobile: {createdCreds.phone} • Password: {createdCreds.password}
            </Text>
          </View>
          <TouchableOpacity onPress={() => shareCredsWhatsApp(createdCreds)} style={styles.waBtn}>
            <MessageCircle color="#fff" size={14} />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>Send</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setCreatedCreds(null)} style={{ padding: 4 }}>
            <X color="#065f46" size={16} />
          </TouchableOpacity>
        </View>
      )}

      {loading && staff.length === 0 ? (
        <ActivityIndicator color="#0d9488" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={staff}
          keyExtractor={(item) => item._id}
          contentContainerStyle={{ padding: 14, gap: 10 }}
          ListEmptyComponent={
            <Text style={{ textAlign: 'center', color: '#94a3b8', marginTop: 40 }}>
              No cashiers added yet. Tap + Add to create a cashier login.
            </Text>
          }
          renderItem={({ item }) => {
            const isCashier = item.role !== 'owner';
            return (
              <View style={[styles.card, !item.isActive && { opacity: 0.6 }]}>
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={styles.name}>{item.name}</Text>
                      <Text style={styles.rolePill}>
                        {isCashier ? `COUNTER ${item.assignedCounter || 'C1'}` : 'OWNER'}
                      </Text>
                      {!item.isActive && <Text style={styles.disabledPill}>DISABLED</Text>}
                    </View>
                    <Text style={styles.phone}>Login Mobile: {item.phone}</Text>
                  </View>
                  {isCashier && (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity onPress={() => openEdit(item)} style={styles.smallBtn}>
                        <Edit3 color="#0f172a" size={14} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleToggleActive(item)} style={styles.smallBtn}>
                        {item.isActive ? (
                          <UserX color="#d97706" size={14} />
                        ) : (
                          <UserCheck color="#059669" size={14} />
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleDelete(item)} style={styles.smallBtn}>
                        <Trash2 color="#dc2626" size={14} />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {isCashier && (
                  <View style={styles.permWrap}>
                    {PERMISSIONS.map((p) => {
                      const on = readPermissions(item)[p.key];
                      return (
                        <TouchableOpacity
                          key={p.key}
                          onPress={() => handleTogglePerm(item, p.key)}
                          style={[styles.permChip, on && styles.permChipOn]}
                        >
                          <Text style={[styles.permText, on && styles.permTextOn]}>
                            {p.short}: {on ? 'ON' : 'OFF'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
                {isCashier && (
                  <TouchableOpacity
                    onPress={() => navigation.navigate('Salary')}
                    style={styles.salaryBtn}
                    accessibilityLabel={`Salary of ${item.name}`}
                  >
                    <IndianRupee color="#0f766e" size={15} />
                    <Text style={styles.salaryText}>Salary &amp; Attendance</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          }}
        />
      )}

      <Sheet
        visible={modalOpen}
        title={editing ? `Edit ${editing.name}` : 'Add Cashier Login'}
        onClose={() => setModalOpen(false)}
        footer={
          <Button
            title={saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Cashier Login'}
            disabled={saving}
            onPress={handleSave}
          />
        }
      >
        <Field
          label="Name *"
          value={form.name}
          onChangeText={(name) => setForm((f) => ({ ...f, name }))}
          placeholder="Cashier Full Name *"
        />
        <Field
          label="Mobile number for signing in *"
          value={form.phone}
          onChangeText={(phone) => setForm((f) => ({ ...f, phone }))}
          keyboardType="phone-pad"
          maxLength={10}
          placeholder="10-digit Login Mobile Number *"
        />
        <Field
          label={editing ? 'New password or PIN' : 'Password or PIN *'}
          value={form.password}
          onChangeText={(password) => setForm((f) => ({ ...f, password }))}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={editing ? 'Leave empty to keep the old one' : 'At least 4 characters'}
        />
        <Field label="Billing counter">
          <Chips
            options={COUNTERS}
            value={form.assignedCounter}
            onChange={(assignedCounter) => setForm((f) => ({ ...f, assignedCounter }))}
          />
        </Field>
        <Field label="What they can do (tap to change)">
          {PERMISSIONS.map((p) => {
            const on = Boolean(form.permissions[p.key]);
            return (
              <TouchableOpacity
                key={p.key}
                onPress={() => setForm((f) => ({ ...f, permissions: { ...f.permissions, [p.key]: !on } }))}
                style={[styles.checkRow, on && { borderColor: '#0d9488', backgroundColor: '#f0fdfa' }]}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#0f172a' }}>{p.label}</Text>
                <Text style={{ fontSize: 13, fontWeight: '800', color: on ? '#0f766e' : '#64748b' }}>
                  {on ? 'ON' : 'OFF'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </Field>
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  title: { fontSize: 19, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  iconBtn: { padding: 9, borderRadius: 11, backgroundColor: '#f1f5f9' },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#0d9488', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 12 },
  addBtnText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  credsBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 14, marginBottom: 0, padding: 12, borderRadius: 14, backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#6ee7b7' },
  credsTitle: { fontSize: 12, fontWeight: '800', color: '#065f46' },
  credsText: { fontSize: 11, fontWeight: '700', color: '#047857', marginTop: 2 },
  waBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#16a34a', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10 },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', gap: 10 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  rolePill: { fontSize: 10, fontWeight: '800', color: '#0f766e', backgroundColor: '#ccfbf1', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  disabledPill: { fontSize: 10, fontWeight: '800', color: '#b91c1c', backgroundColor: '#fee2e2', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  phone: { fontSize: 12, color: '#64748b', marginTop: 3 },
  salaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 11, backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#99f6e4' },
  salaryText: { fontSize: 13, fontWeight: '800', color: '#0f766e' },
  smallBtn: { padding: 11, borderRadius: 10, backgroundColor: '#f1f5f9' },
  permWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  permChip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  permChipOn: { borderColor: '#6ee7b7', backgroundColor: '#ecfdf5' },
  permText: { fontSize: 11, fontWeight: '700', color: '#64748b' },
  permTextOn: { color: '#047857' },
  checkRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
});
