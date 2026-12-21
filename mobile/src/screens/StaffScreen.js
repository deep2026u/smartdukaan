import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  Modal,
  ScrollView,
  StyleSheet,
  Alert,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Users,
  Plus,
  X,
  Edit3,
  Trash2,
  UserCheck,
  UserX,
  MessageCircle,
  RefreshCw,
} from 'lucide-react-native';
import { mobileApi } from '../services/api';
import { useAppStore } from '../store/useAppStore';

const COUNTER_OPTIONS = ['C1', 'C2', 'C3', 'C4', 'C5'];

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
      Alert.alert('Staff Load Failed', err.response?.data?.message || 'Connect online to manage cashiers.');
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
      permissions: {
        canBill: member.permissions?.canBill ?? true,
        canManageProducts: Boolean(member.permissions?.canManageProducts),
        canViewReports: Boolean(member.permissions?.canViewReports),
        canManageUdhaar: member.permissions?.canManageUdhaar ?? true,
      },
    });
    setModalOpen(true);
  }

  async function handleSave() {
    const cleanPhone = String(form.phone || '').replace(/\D/g, '').slice(-10);
    if (!form.name.trim()) {
      Alert.alert('Required', 'Enter cashier full name.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        if (editing.role !== 'owner' && cleanPhone.length < 10) {
          Alert.alert('Required', 'Enter a valid 10-digit login mobile number.');
          setSaving(false);
          return;
        }
        await mobileApi.updateStaff(editing._id, {
          name: form.name.trim(),
          ...(editing.role !== 'owner' ? { phone: cleanPhone } : {}),
          assignedCounter: form.assignedCounter,
          permissions: form.permissions,
          ...(form.password.length >= 4 ? { password: form.password } : {}),
        });
        setModalOpen(false);
        await loadStaff();
        Alert.alert('Updated', `${form.name.trim()} updated.`);
      } else {
        if (cleanPhone.length < 10 || form.password.length < 4) {
          Alert.alert('Validation', 'Enter 10-digit mobile number and 4+ char PIN/password.');
          setSaving(false);
          return;
        }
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
      Alert.alert('Error', err.response?.data?.message || 'Could not save cashier.');
    } finally {
      setSaving(false);
    }
  }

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
    const nextPerms = {
      canBill: member.permissions?.canBill ?? true,
      canManageProducts: Boolean(member.permissions?.canManageProducts),
      canViewReports: Boolean(member.permissions?.canViewReports),
      canManageUdhaar: member.permissions?.canManageUdhaar ?? true,
      [key]: !member.permissions?.[key],
    };
    try {
      await mobileApi.updateStaff(member._id, { permissions: nextPerms });
      await loadStaff();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to update permission.');
    }
  }

  function handleDelete(member) {
    Alert.alert('Remove Cashier', `Delete ${member.name} (${member.phone})?`, [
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
      `Open SmartDukaan App/Web -> Login directly with these details (no registration needed).`,
    ].join('\n');
    Linking.openURL(`https://wa.me/91${creds.phone}?text=${encodeURIComponent(msg)}`);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Cashiers &amp; Staff</Text>
          <Text style={styles.sub}>Create logins bound only to {shop?.name || 'your shop'}</Text>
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
                    {[
                      { key: 'canBill', label: 'POS Billing' },
                      { key: 'canManageProducts', label: 'Stock/Products' },
                      { key: 'canManageUdhaar', label: 'Udhaar' },
                      { key: 'canViewReports', label: 'Dashboard' },
                    ].map((p) => {
                      const on = Boolean(item.permissions?.[p.key]);
                      return (
                        <TouchableOpacity
                          key={p.key}
                          onPress={() => handleTogglePerm(item, p.key)}
                          style={[styles.permChip, on && styles.permChipOn]}
                        >
                          <Text style={[styles.permText, on && styles.permTextOn]}>
                            {p.label}: {on ? 'ON' : 'OFF'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          }}
        />
      )}

      <Modal visible={modalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Users color="#0d9488" size={18} />
                <Text style={styles.modalTitle}>
                  {editing ? `Edit ${editing.name}` : 'Add Cashier Login'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <X color="#64748b" size={20} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={{ gap: 10 }}>
              <TextInput
                value={form.name}
                onChangeText={(v) => setForm({ ...form, name: v })}
                placeholder="Cashier Full Name *"
                style={styles.input}
              />
              {(!editing || editing.role !== 'owner') && (
                <TextInput
                  value={form.phone}
                  onChangeText={(v) => setForm({ ...form, phone: v })}
                  keyboardType="phone-pad"
                  maxLength={10}
                  placeholder="10-digit Login Mobile Number *"
                  style={styles.input}
                />
              )}
              <TextInput
                value={form.password}
                onChangeText={(v) => setForm({ ...form, password: v })}
                secureTextEntry
                placeholder={editing ? 'New PIN/Password (optional)' : 'Login PIN / Password (min 4 chars) *'}
                style={styles.input}
              />

              <Text style={styles.label}>Assign Billing Counter</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {COUNTER_OPTIONS.map((c) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => setForm({ ...form, assignedCounter: c })}
                    style={[styles.counterPill, form.assignedCounter === c && styles.counterPillActive]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '800',
                        color: form.assignedCounter === c ? '#fff' : '#334155',
                      }}
                    >
                      {c}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Permissions</Text>
              <View style={{ gap: 6 }}>
                {[
                  { key: 'canBill', label: 'POS Billing & Receipts' },
                  { key: 'canManageUdhaar', label: 'Udhaar Khata Collection' },
                  { key: 'canManageProducts', label: 'Add / Edit Products & Stock' },
                  { key: 'canViewReports', label: 'View Sales Dashboard' },
                ].map((p) => {
                  const on = Boolean(form.permissions[p.key]);
                  return (
                    <TouchableOpacity
                      key={p.key}
                      onPress={() =>
                        setForm({
                          ...form,
                          permissions: { ...form.permissions, [p.key]: !on },
                        })
                      }
                      style={[styles.checkRow, on && { borderColor: '#0d9488', backgroundColor: '#f0fdfa' }]}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#0f172a' }}>{p.label}</Text>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: on ? '#0d9488' : '#94a3b8' }}>
                        {on ? 'ON' : 'OFF'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                onPress={handleSave}
                disabled={saving}
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              >
                <Text style={styles.saveBtnText}>
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Cashier Login'}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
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
  smallBtn: { padding: 8, borderRadius: 10, backgroundColor: '#f1f5f9' },
  permWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  permChip: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  permChipOn: { borderColor: '#6ee7b7', backgroundColor: '#ecfdf5' },
  permText: { fontSize: 10, fontWeight: '700', color: '#64748b' },
  permTextOn: { color: '#047857' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, maxHeight: '88%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  input: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 13, color: '#0f172a' },
  label: { fontSize: 12, fontWeight: '700', color: '#475569', marginTop: 4 },
  counterPill: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10, backgroundColor: '#f1f5f9' },
  counterPillActive: { backgroundColor: '#0d9488' },
  checkRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  saveBtn: { backgroundColor: '#0d9488', borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 6 },
  saveBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
