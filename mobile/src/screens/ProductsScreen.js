import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ScrollView,
  Modal,
  Image,
  Alert,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Search, Plus, X, Layers, Edit3, Trash2, AlertTriangle } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { formatINR } from '../utils/formatters';
import BulkAddModal from '../components/BulkAddModal';

const GST_RATES = [0, 5, 12, 18];

export default function ProductsScreen() {
  const products = useAppStore((s) => s.products);
  const saveProduct = useAppStore((s) => s.saveProduct);
  const deleteProduct = useAppStore((s) => s.deleteProduct);

  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  const [editingProd, setEditingProd] = useState(null);
  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [price, setPrice] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [gstPercent, setGstPercent] = useState(0);
  const [stock, setStock] = useState('20');
  const [isLoose, setIsLoose] = useState(false);

  const lowCount = useMemo(
    () => products.filter((p) => Number(p.stock || 0) <= Number(p.lowStockThreshold || 10)).length,
    [products]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (lowOnly && Number(p.stock || 0) > Number(p.lowStockThreshold || 10)) return false;
      if (!q) return true;
      return (
        p.name?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q)
      );
    });
  }, [products, search, lowOnly]);

  function openAddModal() {
    setEditingProd(null);
    setName('');
    setBarcode('');
    setImageUrl('');
    setPrice('');
    setPurchasePrice('');
    setMrp('');
    setGstPercent(0);
    setStock('20');
    setIsLoose(false);
    setModalOpen(true);
  }

  function openEditModal(item) {
    setEditingProd(item);
    setName(item.name || '');
    setBarcode(item.barcode || '');
    setImageUrl(item.imageUrl || '');
    setPrice(String(item.sellingPrice ?? ''));
    setPurchasePrice(item.purchasePrice ? String(item.purchasePrice) : '');
    setMrp(item.mrp ? String(item.mrp) : '');
    setGstPercent(Number(item.gstPercent || 0));
    setStock(String(item.stock ?? 0));
    setIsLoose(Boolean(item.isLoose));
    setModalOpen(true);
  }

  function confirmDelete(item) {
    Alert.alert('Delete Product?', `Remove "${item.name}" from your catalog?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteProduct(item),
      },
    ]);
  }

  async function handleSave() {
    const sellNum = Number(price);
    if (!name.trim() || !sellNum || sellNum <= 0) {
      Alert.alert('Required', 'Enter Product Name and valid Selling Price.');
      return;
    }

    await saveProduct({
      ...(editingProd || {}),
      id: editingProd?.id || `prod-${Date.now()}`,
      name: name.trim(),
      nameHi: editingProd?.nameHi || name.trim(),
      sku: editingProd?.sku || `SKU-${Date.now().toString().slice(-4)}`,
      barcode:
        barcode.trim() ||
        editingProd?.barcode ||
        `${Math.floor(8900000000000 + Math.random() * 999999999)}`,
      category: editingProd?.category || (isLoose ? 'loose' : 'staples'),
      purchasePrice:
        purchasePrice !== '' ? Number(purchasePrice) : Math.round(sellNum * 0.85),
      sellingPrice: sellNum,
      mrp: mrp !== '' ? Number(mrp) : sellNum,
      gstPercent: Number(gstPercent || 0),
      stock: Number(stock) || 0,
      lowStockThreshold: editingProd?.lowStockThreshold ?? 10,
      unit: isLoose ? 'kg' : editingProd?.unit && editingProd.unit !== 'kg' ? editingProd.unit : 'packet',
      isLoose,
      emoji: isLoose ? '⚖️' : '📦',
      imageUrl: imageUrl.trim(),
    });
    setModalOpen(false);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Products ({products.length})</Text>
          <Text style={styles.sub}>Tap edit or delete to manage catalog</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity style={styles.bulkBtn} onPress={() => setBulkOpen(true)}>
            <Layers color="#0f766e" size={16} />
            <Text style={styles.bulkBtnText}>Bulk</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.addBtn} onPress={openAddModal}>
            <Plus color="#fff" size={16} />
            <Text style={styles.addBtnText}>Add</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.filterRow}>
        <View style={styles.searchBox}>
          <Search color="#94a3b8" size={18} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, SKU or barcode..."
            style={{ flex: 1, fontSize: 14 }}
          />
        </View>
        <TouchableOpacity
          onPress={() => setLowOnly((v) => !v)}
          style={[styles.lowFilterBtn, lowOnly && styles.lowFilterBtnActive]}
        >
          <AlertTriangle color={lowOnly ? '#fff' : '#d97706'} size={15} />
          <Text style={[styles.lowFilterText, lowOnly && { color: '#fff' }]}>
            Low ({lowCount})
          </Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: 14, gap: 10 }}
        ListEmptyComponent={
          <Text style={styles.empty}>No products match your search.</Text>
        }
        renderItem={({ item }) => {
          const isLow = Number(item.stock || 0) <= Number(item.lowStockThreshold || 10);
          return (
            <View style={styles.card}>
              {item.imageUrl ? (
                <Image
                  source={{ uri: item.imageUrl }}
                  style={{ width: 44, height: 44, borderRadius: 12, marginRight: 10, backgroundColor: '#f1f5f9' }}
                />
              ) : (
                <View style={styles.emojiBox}>
                  <Text style={{ fontSize: 20 }}>{item.emoji || '📦'}</Text>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.prodName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.prodMeta} numberOfLines={1}>
                  {item.sku} • {item.barcode}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <Text style={styles.price}>
                    {formatINR(item.sellingPrice)}
                    {item.isLoose ? '/kg' : ''}
                  </Text>
                  <Text
                    style={[
                      styles.stockBadge,
                      isLow ? styles.stockLow : styles.stockOk,
                    ]}
                  >
                    {item.stock} {item.unit}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 6, marginLeft: 6 }}>
                <TouchableOpacity onPress={() => openEditModal(item)} style={styles.editIconBtn}>
                  <Edit3 color="#0d9488" size={16} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => confirmDelete(item)} style={styles.delIconBtn}>
                  <Trash2 color="#ef4444" size={16} />
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />

      <Modal visible={modalOpen} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.backdrop}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingProd ? 'Edit Product' : 'Add New Product'}
              </Text>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <X color="#64748b" size={22} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Product Name *"
                style={styles.input}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput
                  value={price}
                  onChangeText={setPrice}
                  keyboardType="numeric"
                  placeholder="Selling ₹ *"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={stock}
                  onChangeText={setStock}
                  keyboardType="numeric"
                  placeholder="Stock Qty"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput
                  value={purchasePrice}
                  onChangeText={setPurchasePrice}
                  keyboardType="numeric"
                  placeholder="Purchase ₹ (opt.)"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={mrp}
                  onChangeText={setMrp}
                  keyboardType="numeric"
                  placeholder="MRP ₹ (opt.)"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <TextInput
                value={barcode}
                onChangeText={setBarcode}
                placeholder="Barcode (optional)"
                style={styles.input}
              />
              <TextInput
                value={imageUrl}
                onChangeText={setImageUrl}
                placeholder="Image URL (optional)"
                style={styles.input}
              />

              <View style={styles.gstRow}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#475569' }}>GST %:</Text>
                {GST_RATES.map((g) => (
                  <TouchableOpacity
                    key={g}
                    onPress={() => setGstPercent(g)}
                    style={[styles.gstChip, gstPercent === g && styles.gstChipActive]}
                  >
                    <Text style={[styles.gstText, gstPercent === g && { color: '#fff' }]}>
                      {g}%
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity
                onPress={() => setIsLoose((v) => !v)}
                style={[styles.toggleBtn, isLoose && styles.toggleActive]}
              >
                <Text style={{ fontWeight: '700', color: isLoose ? '#0f766e' : '#475569' }}>
                  {isLoose ? '✓ Loose Weight Item (per kg)' : 'Packed Item (tap to switch to Loose)'}
                </Text>
              </TouchableOpacity>
            </ScrollView>

            <TouchableOpacity style={styles.primaryBtn} onPress={handleSave}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>
                {editingProd ? 'Update Product' : 'Save Product'}
              </Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <BulkAddModal visible={bulkOpen} onClose={() => setBulkOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  bulkBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#99f6e4', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  bulkBtnText: { color: '#0f766e', fontWeight: '700', fontSize: 13 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#0d9488', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  addBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', paddingHorizontal: 12, height: 44, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  lowFilterBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, paddingHorizontal: 12, borderRadius: 14, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a' },
  lowFilterBtnActive: { backgroundColor: '#d97706', borderColor: '#d97706' },
  lowFilterText: { fontSize: 12, fontWeight: '800', color: '#b45309' },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 12, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  emojiBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  prodName: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  prodMeta: { fontSize: 11, color: '#94a3b8', marginTop: 1 },
  price: { fontSize: 14, fontWeight: '800', color: '#0d9488' },
  stockBadge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  stockOk: { backgroundColor: '#f1f5f9', color: '#475569' },
  stockLow: { backgroundColor: '#fef3c7', color: '#b45309' },
  editIconBtn: { padding: 8, borderRadius: 10, backgroundColor: '#f0fdfa' },
  delIconBtn: { padding: 8, borderRadius: 10, backgroundColor: '#fef2f2' },
  empty: { textAlign: 'center', color: '#94a3b8', paddingVertical: 30 },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  input: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginBottom: 10 },
  gstRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  gstChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: '#f1f5f9' },
  gstChipActive: { backgroundColor: '#0d9488' },
  gstText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  toggleBtn: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc', marginBottom: 14 },
  toggleActive: { borderColor: '#0d9488', backgroundColor: '#f0fdfa' },
  primaryBtn: { backgroundColor: '#0d9488', borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
});
