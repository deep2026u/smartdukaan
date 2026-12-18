import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  Modal,
  Image,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Search, Plus, X, Layers } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { formatINR } from '../utils/formatters';
import BulkAddModal from '../components/BulkAddModal';

export default function ProductsScreen() {
  const products = useAppStore((s) => s.products);
  const saveProduct = useAppStore((s) => s.saveProduct);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('20');
  const [isLoose, setIsLoose] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) => p.name.toLowerCase().includes(q) || p.barcode?.includes(q)
    );
  }, [products, search]);

  async function handleSave() {
    if (!name.trim() || !price) return;
    await saveProduct({
      id: `prod-${Date.now()}`,
      name: name.trim(),
      sku: `SKU-${Date.now().toString().slice(-4)}`,
      barcode: barcode.trim() || `${Math.floor(8900000000000 + Math.random() * 999999999)}`,
      category: isLoose ? 'loose' : 'staples',
      purchasePrice: Math.round(Number(price) * 0.85),
      sellingPrice: Number(price),
      mrp: Number(price),
      gstPercent: 0,
      stock: Number(stock) || 0,
      lowStockThreshold: 10,
      unit: isLoose ? 'kg' : 'packet',
      isLoose,
      emoji: isLoose ? '⚖️' : '📦',
      imageUrl: imageUrl.trim(),
    });
    setName('');
    setBarcode('');
    setImageUrl('');
    setPrice('');
    setModalOpen(false);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Products ({products.length})</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity style={styles.bulkBtn} onPress={() => setBulkOpen(true)}>
            <Layers color="#0f766e" size={16} />
            <Text style={styles.bulkBtnText}>Bulk Add</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.addBtn} onPress={() => setModalOpen(true)}>
            <Plus color="#fff" size={16} />
            <Text style={styles.addBtnText}>Add</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.searchBox}>
        <Search color="#94a3b8" size={18} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search product or barcode..."
          style={{ flex: 1, fontSize: 14 }}
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: 14, gap: 10 }}
        renderItem={({ item }) => (
          <View style={styles.card}>
            {item.imageUrl ? (
              <Image
                source={{ uri: item.imageUrl }}
                style={{ width: 42, height: 42, borderRadius: 10, marginRight: 10, backgroundColor: '#f1f5f9' }}
              />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={styles.prodName}>
                {!item.imageUrl ? `${item.emoji} ` : ''}{item.name}
              </Text>
              <Text style={styles.prodMeta}>
                {item.sku} • {item.barcode}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.price}>
                {formatINR(item.sellingPrice)}
                {item.isLoose ? '/kg' : ''}
              </Text>
              <Text style={styles.stock}>
                {item.stock} {item.unit}
              </Text>
            </View>
          </View>
        )}
      />

      <Modal visible={modalOpen} transparent animationType="slide">
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add New Product</Text>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <X color="#64748b" size={22} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Product Name *"
              style={styles.input}
            />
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
            <TextInput
              value={price}
              onChangeText={setPrice}
              keyboardType="numeric"
              placeholder="Selling Price (₹) *"
              style={styles.input}
            />
            <TextInput
              value={stock}
              onChangeText={setStock}
              keyboardType="numeric"
              placeholder="Opening Stock"
              style={styles.input}
            />
            <TouchableOpacity
              onPress={() => setIsLoose((v) => !v)}
              style={[styles.toggleBtn, isLoose && styles.toggleActive]}
            >
              <Text style={{ fontWeight: '700', color: isLoose ? '#0f766e' : '#475569' }}>
                {isLoose ? '✓ Loose Weight Item (per kg)' : 'Packed Item (tap to switch to Loose)'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleSave}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>Save Product</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <BulkAddModal visible={bulkOpen} onClose={() => setBulkOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  bulkBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#99f6e4', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  bulkBtnText: { color: '#0f766e', fontWeight: '700', fontSize: 13 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#0d9488', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  addBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', marginHorizontal: 14, paddingHorizontal: 12, height: 44, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  card: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  prodName: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  prodMeta: { fontSize: 11, color: '#94a3b8', marginTop: 2 },
  price: { fontSize: 15, fontWeight: '800', color: '#0d9488' },
  stock: { fontSize: 11, fontWeight: '600', color: '#64748b', marginTop: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  input: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginBottom: 12 },
  toggleBtn: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc', marginBottom: 14 },
  toggleActive: { borderColor: '#0d9488', backgroundColor: '#f0fdfa' },
  primaryBtn: { backgroundColor: '#0d9488', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
});
