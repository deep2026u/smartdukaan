import React, { useMemo, useState } from 'react';
import { FlatList, Image, RefreshControl, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MenuButton } from '../components/AppMenu';
import { AlertTriangle, Edit3, Layers, Plus, ScanBarcode, Search, Trash2 } from 'lucide-react-native';
import BulkAddModal from '../components/BulkAddModal';
import ScannerModal from '../components/ScannerModal';
import Sheet from '../components/Sheet';
import TextInput from '../components/TextInput';
import { Button, Chips, Field } from '../components/ui';
import { useAppStore } from '../store/useAppStore';
import { isOwnerUser } from '../utils/access';
import { PRODUCT_CATEGORIES } from '../utils/demoData';
import { Alert } from '../utils/dialogs';
import { formatINR, toNumber } from '../utils/formatters';
import { barcodeVariants, gstOptions, isLow } from '../utils/products';
import { useOneTap } from '../utils/useOneTap';
import { useRefresh } from '../utils/useRefresh';

const CATEGORIES = PRODUCT_CATEGORIES.filter((c) => c.id !== 'all');
const EMPTY_FORM = {
  name: '',
  sellingPrice: '',
  stock: '',
  purchasePrice: '',
  mrp: '',
  lowStockThreshold: '10',
  barcode: '',
  imageUrl: '',
  category: '',
  gstPercent: 0,
  isLoose: false,
};

export default function ProductsScreen() {
  const isOwner = isOwnerUser(useAppStore((s) => s.user));
  const products = useAppStore((s) => s.products);
  const saveProduct = useAppStore((s) => s.saveProduct);
  const deleteProduct = useAppStore((s) => s.deleteProduct);
  const refresh = useRefresh();

  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [scanFor, setScanFor] = useState(null); // null | 'form' | 'search'
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const patch = (values) => setForm((f) => ({ ...f, ...values }));

  const lowCount = useMemo(() => products.filter(isLow).length, [products]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (lowOnly && !isLow(p)) return false;
      return !q || [p.name, p.nameHi, p.sku, p.barcode].some((text) => String(text || '').toLowerCase().includes(q));
    });
  }, [products, search, lowOnly]);

  function openForm(product) {
    setEditing(product || null);
    setForm(
      product
        ? {
            name: product.name || '',
            sellingPrice: String(product.sellingPrice ?? ''),
            stock: String(product.stock ?? 0),
            purchasePrice: product.purchasePrice ? String(product.purchasePrice) : '',
            mrp: product.mrp ? String(product.mrp) : '',
            lowStockThreshold: String(product.lowStockThreshold ?? 10),
            barcode: product.barcode || '',
            imageUrl: product.imageUrl || '',
            category: product.category || '',
            gstPercent: Number(product.gstPercent || 0),
            isLoose: Boolean(product.isLoose),
          }
        : EMPTY_FORM
    );
    setFormOpen(true);
  }

  function confirmDelete(product) {
    Alert.alert('Delete Product?', `"${product.name}" will be removed from your products. Old bills stay as they are.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteProduct(product) },
    ]);
  }

  async function save(product) {
    try {
      await saveProduct(product);
      setFormOpen(false);
    } catch (err) {
      Alert.alert('Product Not Saved', `Please try again. (${err.message})`);
    }
  }

  const handleSave = useOneTap(async () => {
    const amounts = {
      sellingPrice: toNumber(form.sellingPrice),
      stock: toNumber(form.stock),
      purchasePrice: toNumber(form.purchasePrice),
      mrp: toNumber(form.mrp),
      lowStockThreshold: toNumber(form.lowStockThreshold),
    };
    if (!form.name.trim()) return Alert.alert('Product Name Needed', 'Enter the name of the product.');
    if (!(amounts.sellingPrice > 0)) return Alert.alert('Selling Price Needed', 'Enter a price more than 0.');
    if (form.stock.trim() === '') return Alert.alert('Stock Needed', 'Enter how much you have now. Enter 0 if none.');
    // Stock may be below zero after selling goods that were not entered yet
    if (Object.entries(amounts).some(([key, n]) => !Number.isFinite(n) || (n < 0 && key !== 'stock'))) {
      return Alert.alert('Check the Numbers', 'Prices and stock must be numbers, 0 or more.');
    }

    // The latest copy: bills may have sold some while this form was open
    const current = editing ? products.find((p) => p.id === editing.id) || editing : null;
    const stockUntouched = current && form.stock === String(editing.stock ?? 0);
    const typeChanged = !current || Boolean(current.isLoose) !== form.isLoose;
    const id = current?.id || `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const product = {
      ...(current || {}),
      id,
      name: form.name.trim(),
      nameHi: current?.nameHi || '',
      sku: current?.sku || `SKU-${String(Date.now()).slice(-8)}`,
      barcode: form.barcode.trim(),
      category: form.category || (form.isLoose ? 'loose' : 'staples'),
      ...amounts,
      stock: stockUntouched ? Number(current.stock || 0) : amounts.stock,
      mrp: amounts.mrp || amounts.sellingPrice,
      gstPercent: form.gstPercent,
      unit: typeChanged ? (form.isLoose ? 'kg' : 'packet') : current.unit,
      isLoose: form.isLoose,
      emoji: typeChanged ? (form.isLoose ? '⚖️' : '📦') : current.emoji,
      imageUrl: form.imageUrl.trim(),
    };

    const codes = product.barcode ? barcodeVariants(product.barcode) : [];
    const twin = products.find((p) => p.id !== id && p.barcode && codes.includes(p.barcode));
    if (!twin) return save(product);
    return Alert.alert(
      'Barcode Already Used',
      `"${twin.name}" has the same barcode, so scanning it may add the wrong product to a bill.`,
      [
        { text: 'Go Back', style: 'cancel' },
        { text: 'Save Anyway', onPress: () => save(product) },
      ]
    );
  });

  function handleScan(code) {
    if (scanFor === 'form') patch({ barcode: code });
    else setSearch(products.find((p) => barcodeVariants(code).includes(p.barcode))?.barcode || code);
  }

  function renderProduct({ item: p }) {
    return (
      <TouchableOpacity style={styles.card} onPress={() => openForm(p)}>
        {p.imageUrl ? (
          <Image source={{ uri: p.imageUrl }} style={styles.picture} />
        ) : (
          <View style={styles.picture}>
            <Text style={{ fontSize: 20 }}>{p.emoji || '📦'}</Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={2}>
            {p.name}
          </Text>
          {p.barcode || p.sku ? (
            <Text style={styles.small} numberOfLines={1}>
              {p.barcode || p.sku}
            </Text>
          ) : null}
          <View style={styles.priceRow}>
            <Text style={styles.price}>
              {formatINR(p.sellingPrice)}
              {p.isLoose ? '/kg' : ''}
            </Text>
            <Text style={[styles.stock, isLow(p) && styles.stockLow]}>
              {p.stock ?? 0} {p.unit}
            </Text>
          </View>
        </View>
        <Edit3 color="#0d9488" size={18} />
        <TouchableOpacity
          onPress={() => confirmDelete(p)}
          style={styles.deleteBtn}
          accessibilityLabel={`Delete ${p.name}`}
        >
          <Trash2 color="#dc2626" size={17} />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  }

  const scanner = (
    <ScannerModal visible={Boolean(scanFor)} onClose={() => setScanFor(null)} onScan={handleScan} />
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <MenuButton />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Products ({products.length})</Text>
          <Text style={styles.small}>Tap a product to change it</Text>
        </View>
        <TouchableOpacity style={styles.bulkBtn} onPress={() => setBulkOpen(true)}>
          <Layers color="#0f766e" size={16} />
          <Text style={styles.bulkText}>Add Many</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.addBtn} onPress={() => openForm(null)}>
          <Plus color="#fff" size={16} />
          <Text style={styles.addText}>Add</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.filterRow}>
        <View style={styles.searchBox}>
          <Search color="#64748b" size={18} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name or barcode..."
            style={{ flex: 1, minWidth: 0, fontSize: 14 }}
          />
          <TouchableOpacity onPress={() => setScanFor('search')} hitSlop={8} accessibilityLabel="Scan to search">
            <ScanBarcode color="#0d9488" size={20} />
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          onPress={() => setLowOnly((v) => !v)}
          style={[styles.lowBtn, lowOnly && { backgroundColor: '#b45309', borderColor: '#b45309' }]}
        >
          <AlertTriangle color={lowOnly ? '#fff' : '#b45309'} size={15} />
          <Text style={[styles.lowText, lowOnly && { color: '#fff' }]}>Low ({lowCount})</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={shown}
        keyExtractor={(p) => p.id}
        renderItem={renderProduct}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl {...refresh} />}
        contentContainerStyle={{ padding: 14, gap: 10 }}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {products.length === 0
              ? 'No products yet. Tap Add to enter your first one.'
              : lowOnly && !search
                ? 'Every product has enough stock.'
                : 'No products match your search.'}
          </Text>
        }
      />

      <Sheet
        visible={formOpen}
        title={editing ? 'Edit Product' : 'Add New Product'}
        onClose={() => setFormOpen(false)}
        footer={<Button title={editing ? 'Save Changes' : 'Save Product'} onPress={handleSave} />}
      >
        <Field
          label="Product name *"
          value={form.name}
          onChangeText={(name) => patch({ name })}
          placeholder="Product Name *"
        />
        <Field label="How it is sold">
          <Chips
            options={[
              { id: false, label: 'Packed (by piece)' },
              { id: true, label: 'Loose (by kg)' },
            ]}
            value={form.isLoose}
            onChange={(isLoose) => patch({ isLoose })}
          />
        </Field>
        <View style={styles.two}>
          <Field
            style={{ flex: 1 }}
            label={form.isLoose ? 'Selling price per kg (₹) *' : 'Selling price (₹) *'}
            value={form.sellingPrice}
            onChangeText={(sellingPrice) => patch({ sellingPrice })}
            keyboardType="numeric"
            placeholder="Selling ₹ *"
          />
          <Field
            style={{ flex: 1 }}
            label={form.isLoose ? 'Stock now (kg) *' : 'Stock now *'}
            value={form.stock}
            onChangeText={(stock) => patch({ stock })}
            keyboardType="numeric"
            placeholder="Stock Qty"
          />
        </View>
        <View style={styles.two}>
          {isOwner && (
            <Field
              style={{ flex: 1 }}
              label="Purchase price (₹)"
              value={form.purchasePrice}
              onChangeText={(purchasePrice) => patch({ purchasePrice })}
              keyboardType="numeric"
              placeholder="With GST, for correct profit"
            />
          )}
          <Field
            style={{ flex: 1 }}
            label="MRP (₹)"
            value={form.mrp}
            onChangeText={(mrp) => patch({ mrp })}
            keyboardType="numeric"
            placeholder="Optional"
          />
        </View>
        <Field label="Barcode">
          <View style={styles.two}>
            <TextInput
              value={form.barcode}
              onChangeText={(barcode) => patch({ barcode })}
              placeholder="Barcode (optional)"
              style={styles.input}
            />
            <TouchableOpacity style={styles.scanBtn} onPress={() => setScanFor('form')}>
              <ScanBarcode color="#fff" size={18} />
              <Text style={styles.addText}>Scan</Text>
            </TouchableOpacity>
          </View>
        </Field>
        <Field label="Category">
          <Chips scroll options={CATEGORIES} value={form.category} onChange={(category) => patch({ category })} />
        </Field>
        <Field label="GST">
          <Chips
            options={gstOptions(editing?.gstPercent).map((g) => ({ id: g, label: `${g}%` }))}
            value={form.gstPercent}
            onChange={(gstPercent) => patch({ gstPercent })}
          />
        </Field>
        <Field
          label="Warn me when stock falls to"
          value={form.lowStockThreshold}
          onChangeText={(lowStockThreshold) => patch({ lowStockThreshold })}
          keyboardType="numeric"
          placeholder="10"
        />
        <Field
          label="Picture link"
          value={form.imageUrl}
          onChangeText={(imageUrl) => patch({ imageUrl })}
          autoCapitalize="none"
          placeholder="Optional"
        />
        {/* Inside the form, so that it opens on top of it */}
        {formOpen && scanner}
      </Sheet>
      {!formOpen && scanner}

      <BulkAddModal visible={bulkOpen} onClose={() => setBulkOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14 },
  title: { fontSize: 19, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, color: '#64748b', marginTop: 1 },
  bulkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#f0fdfa',
    borderWidth: 1,
    borderColor: '#99f6e4',
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 12,
  },
  bulkText: { color: '#0f766e', fontWeight: '800', fontSize: 13 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0d9488',
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 12,
  },
  addText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  lowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 46,
    paddingHorizontal: 11,
    borderRadius: 14,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  lowText: { fontSize: 12, fontWeight: '800', color: '#b45309' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  picture: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  price: { fontSize: 15, fontWeight: '800', color: '#0f766e' },
  stock: {
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#f1f5f9',
    color: '#475569',
  },
  stockLow: { backgroundColor: '#fef3c7', color: '#92400e' },
  deleteBtn: { padding: 10, borderRadius: 10, backgroundColor: '#fef2f2' },
  empty: { textAlign: 'center', color: '#64748b', paddingVertical: 30 },
  two: { flexDirection: 'row', gap: 10 },
  input: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#0d9488',
    borderRadius: 12,
    paddingHorizontal: 14,
  },
});
