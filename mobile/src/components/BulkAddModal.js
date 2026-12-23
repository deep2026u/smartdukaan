import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Text from './Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Plus, ScanBarcode, Trash2, X } from 'lucide-react-native';
import ScannerModal, { BARCODE_TYPES, CameraPermission } from './ScannerModal';
import TextInput from './TextInput';
import { Button, Chips, Field } from './ui';
import { useAppStore } from '../store/useAppStore';
import { isOwnerUser } from '../utils/access';
import { Alert } from '../utils/dialogs';
import { formatINR, toNumber } from '../utils/formatters';
import { barcodeVariants, gstOptions } from '../utils/products';
import { parseProductList } from '../utils/productList';

const EXAMPLE = [
  'name,price,stock,barcode,purchase price,loose',
  'Tata Salt 1kg,28,50,8901058851395,24,no',
  'Toor Dal,145,40,,120,yes',
].join('\n');
const PREVIEW_LIMIT = 30;

let rowNumber = 0;
const newRow = (values) => ({
  key: `row-${(rowNumber += 1)}`,
  name: '',
  barcode: '',
  sellingPrice: '',
  purchasePrice: '',
  mrp: '',
  stock: '',
  gstPercent: 0,
  isLoose: false,
  showMore: false,
  ...values,
});

const isStarted = (r) => Boolean(r.name.trim() || r.sellingPrice.trim() || r.barcode.trim());
const isReady = (r) =>
  Boolean(r.name.trim()) &&
  toNumber(r.sellingPrice) > 0 &&
  [r.sellingPrice, r.purchasePrice, r.mrp, r.stock].every((v) => toNumber(v) >= 0 && Number.isFinite(toNumber(v)));

const toProduct = (r) => ({
  name: r.name.trim(),
  barcode: r.barcode.trim(),
  sellingPrice: r.sellingPrice,
  purchasePrice: r.purchasePrice,
  mrp: r.mrp,
  stock: r.stock,
  gstPercent: r.gstPercent,
  isLoose: r.isLoose,
  unit: r.isLoose ? 'kg' : 'packet',
});

/** The boxes for one product, used for typed and for scanned products. */
function ProductBoxes({ row, onChange, onScan }) {
  const isOwner = isOwnerUser(useAppStore((s) => s.user));
  return (
    <>
      <TextInput
        value={row.name}
        onChangeText={(name) => onChange({ name })}
        placeholder="Product Name * (e.g. Toor Dal)"
        style={styles.input}
      />
      <View style={styles.two}>
        <Field
          style={{ flex: 1 }}
          label={row.isLoose ? 'Price per kg (₹) *' : 'Selling price (₹) *'}
          value={row.sellingPrice}
          onChangeText={(sellingPrice) => onChange({ sellingPrice })}
          keyboardType="numeric"
          placeholder="Selling ₹ *"
        />
        <Field
          style={{ flex: 1 }}
          label={row.isLoose ? 'Stock now (kg)' : 'Stock now'}
          value={row.stock}
          onChangeText={(stock) => onChange({ stock })}
          keyboardType="numeric"
          placeholder="0"
        />
      </View>
      <Chips
        options={[
          { id: false, label: 'Packed' },
          { id: true, label: 'Loose (kg)' },
        ]}
        value={row.isLoose}
        onChange={(isLoose) => onChange({ isLoose })}
      />
      <View style={styles.two}>
        <TextInput
          value={row.barcode}
          onChangeText={(barcode) => onChange({ barcode })}
          placeholder="Barcode (optional)"
          style={[styles.input, { flex: 1, minWidth: 0 }]}
        />
        {onScan && (
          <TouchableOpacity onPress={onScan} style={styles.scanBtn} accessibilityLabel="Scan barcode">
            <ScanBarcode color="#0f766e" size={20} />
          </TouchableOpacity>
        )}
      </View>
      <TouchableOpacity onPress={() => onChange({ showMore: !row.showMore })} style={{ paddingVertical: 6 }}>
        <Text style={styles.link}>{row.showMore ? 'Hide details' : isOwner ? 'More: purchase price, MRP, GST' : 'More: MRP, GST'}</Text>
      </TouchableOpacity>
      {row.showMore && (
        <>
          <View style={styles.two}>
            {isOwner && (
              <Field
                style={{ flex: 1 }}
                label="Purchase price (₹)"
                value={row.purchasePrice}
                onChangeText={(purchasePrice) => onChange({ purchasePrice })}
                keyboardType="numeric"
                placeholder="Optional"
              />
            )}
            <Field
              style={{ flex: 1 }}
              label="MRP (₹)"
              value={row.mrp}
              onChangeText={(mrp) => onChange({ mrp })}
              keyboardType="numeric"
              placeholder="Optional"
            />
          </View>
          <Field label="GST">
            <Chips
              options={gstOptions().map((g) => ({ id: g, label: `${g}%` }))}
              value={row.gstPercent}
              onChange={(gstPercent) => onChange({ gstPercent })}
            />
          </Field>
        </>
      )}
    </>
  );
}

export default function BulkAddModal({ visible, onClose }) {
  const existing = useAppStore((s) => s.products);
  const bulkSaveProducts = useAppStore((s) => s.bulkSaveProducts);
  const [permission, requestPermission] = useCameraPermissions();

  const [mode, setMode] = useState('type'); // 'type' | 'scan' | 'paste'
  const [saving, setSaving] = useState(false);
  const savingNow = useRef(false);

  const [rows, setRows] = useState(() => [newRow(), newRow()]);
  const [scanRowKey, setScanRowKey] = useState(null);

  const [draft, setDraft] = useState(() => newRow());
  const [scanned, setScanned] = useState([]);
  const [paused, setPaused] = useState(false);
  const pausedNow = useRef(false); // the camera reports the same code many times a second

  const [text, setText] = useState('');
  const parsed = useMemo(() => parseProductList(text), [text]);

  const readyRows = rows.filter(isReady);
  const ready = { type: readyRows, scan: scanned, paste: parsed.products }[mode];

  const updateRow = (key, values) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...values } : r)));
  const findExisting = (p) =>
    existing.find(
      (x) =>
        (p.barcode && x.barcode && barcodeVariants(p.barcode).includes(x.barcode)) ||
        String(x.name || '').trim().toLowerCase() === p.name.trim().toLowerCase()
    );

  function pauseCamera(on) {
    pausedNow.current = on;
    setPaused(on);
  }

  function handleCamera({ data }) {
    const code = String(data || '').trim();
    if (!code || pausedNow.current) return;
    pauseCamera(true);
    const known = [...scanned, ...existing].find((p) => p.barcode && barcodeVariants(code).includes(p.barcode));
    if (known) {
      Alert.alert('Already Added', `${known.name} (${formatINR(toNumber(known.sellingPrice))}) has this barcode.`, [
        { text: 'Scan Next', onPress: () => pauseCamera(false) },
      ]);
      return;
    }
    setDraft((d) => ({ ...d, barcode: code }));
  }

  function addDraft() {
    if (!isReady(draft)) {
      Alert.alert('Check Details', 'Enter the product name and a selling price more than 0.');
      return;
    }
    // By key, so two quick taps add it once
    setScanned((list) => [draft, ...list.filter((p) => p.key !== draft.key)]);
    setDraft(newRow());
    pauseCamera(false);
  }

  async function saveProducts(products) {
    if (savingNow.current) return;
    savingNow.current = true;
    setSaving(true);
    try {
      const { savedCount, syncedToCloud } = await bulkSaveProducts(products);
      const unfinished = mode === 'type' ? rows.filter((r) => isStarted(r) && !isReady(r)) : [];
      if (mode === 'type') setRows(unfinished.length ? unfinished : [newRow(), newRow()]);
      if (mode === 'scan') setScanned([]);
      if (mode === 'paste') setText('');
      if (!unfinished.length) onClose();
      Alert.alert(
        'Products Saved',
        [
          `${savedCount} product(s) saved${syncedToCloud ? '.' : ' on this phone. They upload when there is internet.'}`,
          unfinished.length ? `${unfinished.length} still need a name or a correct price.` : '',
        ]
          .filter(Boolean)
          .join(' ')
      );
    } catch (err) {
      Alert.alert('Products Not Saved', `Please try again. (${err.message})`);
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  }

  function handleSave() {
    if (mode === 'scan' && isStarted(draft)) {
      Alert.alert('One Product Is Not Added', 'Tap "Add and Scan Next" for the product you are entering, or clear it.');
      return;
    }
    const products = mode === 'paste' ? ready : ready.map(toProduct);
    const fresh = products.filter((p) => !findExisting(p));
    const repeated = products.length - fresh.length;
    if (repeated === 0) {
      saveProducts(products);
      return;
    }
    Alert.alert(
      'Some Are Already in Your Products',
      `${repeated} of ${products.length} have the same name or barcode as a product you already have. ${
        fresh.length ? `Only the other ${fresh.length} will be saved.` : 'There is nothing new to save.'
      }`,
      fresh.length
        ? [
            { text: 'Go Back', style: 'cancel' },
            { text: `Save ${fresh.length}`, onPress: () => saveProducts(fresh) },
          ]
        : [{ text: 'OK' }]
    );
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Add Many Products</Text>
              <Text style={styles.small}>Type them, scan them, or paste a list</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <X color="#475569" size={24} />
            </TouchableOpacity>
          </View>
          <View style={styles.tabs}>
            <Chips
              value={mode}
              onChange={setMode}
              options={[
                { id: 'type', label: `Type (${readyRows.length})` },
                { id: 'scan', label: `Scan (${scanned.length})` },
                { id: 'paste', label: `Paste list (${parsed.products.length})` },
              ]}
            />
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {mode === 'type' && (
              <>
                {rows.map((row, i) => (
                  <View key={row.key} style={styles.card}>
                    <View style={styles.cardTop}>
                      <Text style={styles.cardTitle}>Product {i + 1}</Text>
                      {rows.length > 1 && (
                        <TouchableOpacity
                          onPress={() => setRows((list) => list.filter((r) => r.key !== row.key))}
                          hitSlop={10}
                          accessibilityLabel={`Remove product ${i + 1}`}
                        >
                          <Trash2 color="#dc2626" size={18} />
                        </TouchableOpacity>
                      )}
                    </View>
                    <ProductBoxes
                      row={row}
                      onChange={(values) => updateRow(row.key, values)}
                      onScan={() => setScanRowKey(row.key)}
                    />
                  </View>
                ))}
                <TouchableOpacity onPress={() => setRows((list) => [...list, newRow()])} style={styles.another}>
                  <Plus color="#0f766e" size={18} />
                  <Text style={styles.link}>Add Another Product</Text>
                </TouchableOpacity>
              </>
            )}

            {mode === 'scan' && (
              <>
                <View style={styles.camera}>
                  {permission?.granted ? (
                    // Only while in use: a camera left running drains the battery
                    visible && (
                      <CameraView
                        style={{ flex: 1 }}
                        facing="back"
                        barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
                        onBarcodeScanned={paused ? undefined : handleCamera}
                      />
                    )
                  ) : (
                    <CameraPermission permission={permission} requestPermission={requestPermission} />
                  )}
                </View>
                <View style={styles.card}>
                  <View style={styles.cardTop}>
                    <Text style={styles.cardTitle}>
                      {paused ? 'Scanned. Fill in the details.' : 'Point the camera at a barcode'}
                    </Text>
                    {(paused || isStarted(draft)) && (
                      <TouchableOpacity
                        hitSlop={10}
                        onPress={() => {
                          setDraft(newRow());
                          pauseCamera(false);
                        }}
                      >
                        <Text style={styles.link}>Clear</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <ProductBoxes row={draft} onChange={(values) => setDraft((d) => ({ ...d, ...values }))} />
                  <Button title="Add and Scan Next" icon={Plus} onPress={addDraft} />
                </View>
                {scanned.map((p) => (
                  <View key={p.key} style={styles.line}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{p.name}</Text>
                      <Text style={styles.small}>
                        {p.barcode || 'No barcode'} • Stock {p.stock || 0}
                      </Text>
                    </View>
                    <Text style={styles.cardTitle}>{formatINR(toNumber(p.sellingPrice))}</Text>
                    <TouchableOpacity
                      onPress={() => setScanned((list) => list.filter((x) => x.key !== p.key))}
                      hitSlop={10}
                      accessibilityLabel={`Remove ${p.name}`}
                    >
                      <Trash2 color="#dc2626" size={18} />
                    </TouchableOpacity>
                  </View>
                ))}
              </>
            )}

            {mode === 'paste' && (
              <View style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.cardTitle}>Paste your list</Text>
                  <TouchableOpacity onPress={() => setText(EXAMPLE)} hitSlop={10}>
                    <Text style={styles.link}>Load Example</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.small}>
                  Copy rows from Excel or a WhatsApp message. One product on each line: name, price, stock, barcode.
                </Text>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  multiline
                  textAlignVertical="top"
                  placeholder={'Tata Salt 1kg, 28, 50\nMaggi, 14, 100'}
                  style={[styles.input, { minHeight: 140 }]}
                />
                {parsed.skipped > 0 && (
                  <Text style={styles.warning}>
                    {parsed.skipped} line(s) will be left out: no name, no price, or a number that cannot be read.
                  </Text>
                )}
                {parsed.products.slice(0, PREVIEW_LIMIT).map((p, i) => (
                  <View key={i} style={styles.previewLine}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{p.name}</Text>
                      <Text style={styles.small}>
                        Stock {p.stock} {p.unit}
                        {p.barcode ? ` • ${p.barcode}` : ''}
                      </Text>
                    </View>
                    <Text style={styles.cardTitle}>
                      {formatINR(p.sellingPrice)}
                      {p.isLoose ? '/kg' : ''}
                    </Text>
                  </View>
                ))}
                {parsed.products.length > PREVIEW_LIMIT && (
                  <Text style={styles.small}>and {parsed.products.length - PREVIEW_LIMIT} more</Text>
                )}
              </View>
            )}
          </ScrollView>

          <View style={styles.footer}>
            {saving ? (
              <ActivityIndicator color="#0d9488" style={{ padding: 13 }} />
            ) : (
              <Button title={`Save All (${ready.length})`} disabled={ready.length === 0} onPress={handleSave} />
            )}
          </View>
        </KeyboardAvoidingView>

        <ScannerModal
          visible={Boolean(scanRowKey)}
          onClose={() => setScanRowKey(null)}
          onScan={(barcode) => updateRow(scanRowKey, { barcode })}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, backgroundColor: '#fff' },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, color: '#64748b', marginTop: 2, lineHeight: 17 },
  link: { fontSize: 13, fontWeight: '800', color: '#0f766e' },
  tabs: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  two: { flexDirection: 'row', gap: 10 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  scanBtn: { justifyContent: 'center', paddingHorizontal: 14, borderRadius: 12, backgroundColor: '#ccfbf1' },
  another: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#0d9488',
  },
  camera: { height: 200, borderRadius: 16, overflow: 'hidden', backgroundColor: '#0f172a' },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  previewLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderColor: '#f1f5f9',
    paddingTop: 8,
  },
  warning: { fontSize: 13, color: '#92400e', backgroundColor: '#fef3c7', borderRadius: 10, padding: 10 },
  footer: { padding: 12, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e2e8f0' },
});
