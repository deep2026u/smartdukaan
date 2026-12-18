import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  X,
  Plus,
  Trash2,
  ScanBarcode,
  Layers,
  FileSpreadsheet,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Sparkles,
} from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { formatINR } from '../utils/formatters';

const GST_OPTIONS = [0, 5, 12, 18];

function createEmptyRow(seed = Date.now()) {
  return {
    key: `row-${seed}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    nameHi: '',
    barcode: '',
    sellingPrice: '',
    purchasePrice: '',
    mrp: '',
    stock: '20',
    gstPercent: 0,
    hsnCode: '',
    isLoose: false,
    showMore: false,
  };
}

function parseCsvRows(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const firstCols = splitLine(lines[0]).map((c) => c.toLowerCase());
  const isCsv = lines.some((l) => l.includes(','));
  const hasHeader = isCsv && (firstCols.includes('name') || firstCols.includes('sellingprice'));
  const headers = hasHeader
    ? splitLine(lines[0]).map((h) => h.trim())
    : ['name', 'sellingPrice', 'stock', 'barcode'];
  const startIdx = hasHeader ? 1 : 0;

  const parsed = [];
  for (let i = startIdx; i < lines.length; i += 1) {
    if (!isCsv) {
      // Plain bill/price-list line format: e.g. "1. Tata Salt 1kg 50 28"
      const line = lines[i];
      const barcodeMatch = line.match(/\b\d{8,14}\b/);
      const barcode = barcodeMatch ? barcodeMatch[0] : '';
      const cleaned = (barcode ? line.replace(barcode, ' ') : line).replace(/^\d{1,3}[.)\-:]\s+/, '').trim();
      const nums = [...cleaned.matchAll(/(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)/gi)]
        .map((m) => Number(m[1]))
        .filter((n) => n > 0 && n < 100000);
      const name = cleaned
        .replace(/(?:₹|rs\.?)\s*\d+(?:\.\d{1,2})?/gi, ' ')
        .replace(/\s+\d+(?:\.\d{1,2})?(?:\s+\d+(?:\.\d{1,2})?)*\s*$/, '')
        .trim();
      if (!name || nums.length === 0) continue;
      const sellingPrice = nums[nums.length - 1];
      const stock = nums.length >= 2 && nums[nums.length - 2] <= 500 ? nums[nums.length - 2] : 20;
      const isLoose = /\b(loose|dal|atta|rice|sugar|chawal|besan)\b/i.test(name);
      parsed.push({
        name,
        nameHi: '',
        sku: '',
        barcode,
        category: isLoose ? 'loose' : 'staples',
        purchasePrice: Math.round(sellingPrice * 0.85),
        sellingPrice,
        mrp: sellingPrice,
        gstPercent: 0,
        hsnCode: '',
        stock,
        lowStockThreshold: 10,
        unit: isLoose ? 'kg' : 'packet',
        isLoose,
        emoji: isLoose ? '⚖️' : '📦',
      });
      continue;
    }

    const cols = splitLine(lines[i]);
    if (!cols.length || !cols[0]) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] !== undefined ? cols[idx] : '';
    });
    const name = String(obj.name || '').trim();
    const sellingPrice = Number(obj.sellingPrice || obj.price || 0);
    if (!name || !sellingPrice) continue;
    const isLoose =
      String(obj.isLoose || '').toLowerCase() === 'true' ||
      String(obj.unit || '').toLowerCase() === 'kg';
    parsed.push({
      name,
      nameHi: obj.nameHi || '',
      sku: obj.sku || '',
      barcode: obj.barcode || '',
      category: obj.category || (isLoose ? 'loose' : 'staples'),
      purchasePrice: obj.purchasePrice !== '' ? Number(obj.purchasePrice) : Math.round(sellingPrice * 0.85),
      sellingPrice,
      mrp: obj.mrp !== '' ? Number(obj.mrp) : sellingPrice,
      gstPercent: Number(obj.gstPercent || 0),
      hsnCode: obj.hsnCode || '',
      stock: Number(obj.stock || 0),
      lowStockThreshold: Number(obj.lowStockThreshold || 10),
      unit: obj.unit || (isLoose ? 'kg' : 'packet'),
      isLoose,
      emoji: obj.emoji || (isLoose ? '⚖️' : '📦'),
    });
  }
  return parsed;
}

export default function BulkAddModal({ visible, onClose }) {
  const { width } = useWindowDimensions();
  const isWide = width >= 640;

  const existingProducts = useAppStore((s) => s.products);
  const bulkSaveProducts = useAppStore((s) => s.bulkSaveProducts);
  const [permission, requestPermission] = useCameraPermissions();

  const [mode, setMode] = useState('cards'); // 'scan' | 'cards' | 'csv'
  const [saving, setSaving] = useState(false);

  // Mode 1: Multi-Card Batch
  const [rows, setRows] = useState([createEmptyRow(1), createEmptyRow(2)]);
  const [scanTargetKey, setScanTargetKey] = useState(null);

  // Mode 2: Scan & Queue
  const [scanQueue, setScanQueue] = useState([]);
  const [scanPaused, setScanPaused] = useState(false);
  const [scanDraft, setScanDraft] = useState(createEmptyRow(99));

  // Mode 3: CSV Paste
  const [csvText, setCsvText] = useState('');

  const validCardRows = useMemo(
    () => rows.filter((r) => r.name.trim() && Number(r.sellingPrice) > 0),
    [rows]
  );

  const parsedCsvRows = useMemo(() => parseCsvRows(csvText), [csvText]);

  function updateRow(key, patch) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function removeRow(key) {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  }

  function addBlankRow() {
    setRows((prev) => [...prev, createEmptyRow(Date.now() + prev.length)]);
  }

  async function ensureCameraAccess(nextAction) {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Camera Permission', 'Allow camera access to scan product barcodes.');
        return;
      }
    }
    nextAction();
  }

  function handleBarcodeDetected({ data }) {
    const code = String(data || '').trim();
    if (!code) return;

    if (scanTargetKey) {
      updateRow(scanTargetKey, { barcode: code });
      setScanTargetKey(null);
      return;
    }

    if (scanPaused) return;
    setScanPaused(true);

    const existing = existingProducts.find((p) => p.barcode === code);
    const inQueue = scanQueue.find((q) => q.barcode === code);
    if (existing) {
      Alert.alert(
        'Already in Catalog',
        `${existing.name} (${formatINR(existing.sellingPrice)}) already uses barcode ${code}.`,
        [{ text: 'Scan Next', onPress: () => setScanPaused(false) }]
      );
      return;
    }
    if (inQueue) {
      Alert.alert(
        'Already in Queue',
        `${inQueue.name} is already in your current batch.`,
        [{ text: 'Scan Next', onPress: () => setScanPaused(false) }]
      );
      return;
    }

    setScanDraft({ ...createEmptyRow(), barcode: code });
  }

  function addScanDraftToQueue() {
    if (!scanDraft.name.trim() || Number(scanDraft.sellingPrice) <= 0) {
      Alert.alert('Missing Details', 'Enter Product Name and Selling Price.');
      return;
    }
    setScanQueue((prev) => [
      { ...scanDraft, key: `q-${Date.now()}-${prev.length}` },
      ...prev,
    ]);
    setScanDraft(createEmptyRow());
    setScanPaused(false);
  }

  function removeQueueItem(key) {
    setScanQueue((prev) => prev.filter((item) => item.key !== key));
  }

  async function handleSaveBatch() {
    let payload = [];
    if (mode === 'cards') {
      payload = validCardRows.map((r) => ({
        name: r.name.trim(),
        nameHi: r.nameHi.trim(),
        barcode: r.barcode.trim(),
        sellingPrice: Number(r.sellingPrice),
        purchasePrice: r.purchasePrice !== '' ? Number(r.purchasePrice) : undefined,
        mrp: r.mrp !== '' ? Number(r.mrp) : undefined,
        gstPercent: Number(r.gstPercent || 0),
        hsnCode: r.hsnCode.trim(),
        stock: Number(r.stock || 0),
        isLoose: r.isLoose,
        unit: r.isLoose ? 'kg' : 'packet',
      }));
    } else if (mode === 'scan') {
      payload = scanQueue.map((r) => ({
        name: r.name.trim(),
        nameHi: r.nameHi.trim(),
        barcode: r.barcode.trim(),
        sellingPrice: Number(r.sellingPrice),
        purchasePrice: r.purchasePrice !== '' ? Number(r.purchasePrice) : undefined,
        mrp: r.mrp !== '' ? Number(r.mrp) : undefined,
        gstPercent: Number(r.gstPercent || 0),
        hsnCode: r.hsnCode.trim(),
        stock: Number(r.stock || 0),
        isLoose: r.isLoose,
        unit: r.isLoose ? 'kg' : 'packet',
      }));
    } else {
      payload = parsedCsvRows;
    }

    if (payload.length === 0) {
      Alert.alert('Nothing to Save', 'Add at least one valid product with Name and Price.');
      return;
    }

    setSaving(true);
    try {
      const res = await bulkSaveProducts(payload);
      Alert.alert(
        'Batch Saved',
        `${res.savedCount} product(s) saved${
          res.syncedToCloud ? ' & synced to Cloud!' : ' locally (offline). Sync when online.'
        }`
      );
      if (mode === 'cards') setRows([createEmptyRow(1), createEmptyRow(2)]);
      if (mode === 'scan') {
        setScanQueue([]);
        setScanDraft(createEmptyRow());
        setScanPaused(false);
      }
      if (mode === 'csv') setCsvText('');
      onClose();
    } catch (err) {
      Alert.alert('Save Error', err?.message || 'Could not save products.');
    } finally {
      setSaving(false);
    }
  }

  const readyCount =
    mode === 'cards'
      ? validCardRows.length
      : mode === 'scan'
      ? scanQueue.length
      : parsedCsvRows.length;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.headerTitle}>Bulk Add Products</Text>
            <Text style={styles.headerSub}>Mobile-first batch entry • Syncs to Cloud & SQLite</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X color="#475569" size={20} />
          </TouchableOpacity>
        </View>

        {/* Segmented Mode Tabs */}
        <View style={styles.tabRow}>
          <TouchableOpacity
            onPress={() => setMode('cards')}
            style={[styles.tabBtn, mode === 'cards' && styles.tabBtnActive]}
          >
            <Layers color={mode === 'cards' ? '#fff' : '#475569'} size={15} />
            <Text style={[styles.tabText, mode === 'cards' && styles.tabTextActive]}>
              Multi-Card ({validCardRows.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => ensureCameraAccess(() => setMode('scan'))}
            style={[styles.tabBtn, mode === 'scan' && styles.tabBtnActive]}
          >
            <ScanBarcode color={mode === 'scan' ? '#fff' : '#475569'} size={15} />
            <Text style={[styles.tabText, mode === 'scan' && styles.tabTextActive]}>
              Scan & Queue ({scanQueue.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setMode('csv')}
            style={[styles.tabBtn, mode === 'csv' && styles.tabBtnActive]}
          >
            <FileSpreadsheet color={mode === 'csv' ? '#fff' : '#475569'} size={15} />
            <Text style={[styles.tabText, mode === 'csv' && styles.tabTextActive]}>
              CSV Paste ({parsedCsvRows.length})
            </Text>
          </TouchableOpacity>
        </View>

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* MODE 1: MULTI-CARD STACK */}
          {mode === 'cards' && (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={[
                styles.scrollContent,
                isWide && styles.wideGrid,
              ]}
            >
              {rows.map((row, idx) => (
                <View key={row.key} style={[styles.card, isWide && styles.wideCard]}>
                  <View style={styles.cardTop}>
                    <Text style={styles.cardBadge}>Item #{idx + 1}</Text>
                    {rows.length > 1 && (
                      <TouchableOpacity onPress={() => removeRow(row.key)} style={styles.iconBtn}>
                        <Trash2 color="#ef4444" size={16} />
                      </TouchableOpacity>
                    )}
                  </View>

                  <TextInput
                    value={row.name}
                    onChangeText={(v) => updateRow(row.key, { name: v })}
                    placeholder="Product Name * (e.g. Toor Dal)"
                    style={styles.input}
                  />

                  <View style={styles.row2}>
                    <TextInput
                      value={row.sellingPrice}
                      onChangeText={(v) => updateRow(row.key, { sellingPrice: v })}
                      keyboardType="numeric"
                      placeholder="Selling ₹ *"
                      style={[styles.input, { flex: 1 }]}
                    />
                    <TextInput
                      value={row.stock}
                      onChangeText={(v) => updateRow(row.key, { stock: v })}
                      keyboardType="numeric"
                      placeholder="Stock"
                      style={[styles.input, { flex: 1 }]}
                    />
                  </View>

                  <View style={styles.row2}>
                    <View style={styles.barcodeWrap}>
                      <TextInput
                        value={row.barcode}
                        onChangeText={(v) => updateRow(row.key, { barcode: v })}
                        placeholder="Barcode (optional)"
                        style={styles.barcodeInput}
                      />
                      <TouchableOpacity
                        onPress={() => ensureCameraAccess(() => setScanTargetKey(row.key))}
                        style={styles.scanMiniBtn}
                      >
                        <ScanBarcode color="#0d9488" size={18} />
                      </TouchableOpacity>
                    </View>

                    <TouchableOpacity
                      onPress={() => updateRow(row.key, { isLoose: !row.isLoose })}
                      style={[styles.loosePill, row.isLoose && styles.loosePillActive]}
                    >
                      <Text
                        style={[
                          styles.loosePillText,
                          row.isLoose && styles.loosePillTextActive,
                        ]}
                      >
                        {row.isLoose ? '⚖️ Loose (kg)' : '📦 Packed'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Collapsible Advanced Tax / MRP / Purchase Fields */}
                  <TouchableOpacity
                    onPress={() => updateRow(row.key, { showMore: !row.showMore })}
                    style={styles.moreToggle}
                  >
                    <Text style={styles.moreToggleText}>
                      {row.showMore ? 'Hide Tax & MRP Details' : 'More: MRP, Purchase ₹, GST %, HSN'}
                    </Text>
                    {row.showMore ? (
                      <ChevronUp color="#0f766e" size={16} />
                    ) : (
                      <ChevronDown color="#0f766e" size={16} />
                    )}
                  </TouchableOpacity>

                  {row.showMore && (
                    <View style={styles.moreBox}>
                      <View style={styles.row2}>
                        <TextInput
                          value={row.purchasePrice}
                          onChangeText={(v) => updateRow(row.key, { purchasePrice: v })}
                          keyboardType="numeric"
                          placeholder="Purchase ₹"
                          style={[styles.input, { flex: 1 }]}
                        />
                        <TextInput
                          value={row.mrp}
                          onChangeText={(v) => updateRow(row.key, { mrp: v })}
                          keyboardType="numeric"
                          placeholder="MRP ₹"
                          style={[styles.input, { flex: 1 }]}
                        />
                      </View>
                      <View style={styles.row2}>
                        <TextInput
                          value={row.hsnCode}
                          onChangeText={(v) => updateRow(row.key, { hsnCode: v })}
                          placeholder="HSN Code"
                          style={[styles.input, { flex: 1 }]}
                        />
                        <TextInput
                          value={row.nameHi}
                          onChangeText={(v) => updateRow(row.key, { nameHi: v })}
                          placeholder="Hindi Name"
                          style={[styles.input, { flex: 1 }]}
                        />
                      </View>
                      <View style={styles.gstRow}>
                        <Text style={styles.gstLabel}>GST %:</Text>
                        {GST_OPTIONS.map((g) => (
                          <TouchableOpacity
                            key={g}
                            onPress={() => updateRow(row.key, { gstPercent: g })}
                            style={[
                              styles.gstChip,
                              row.gstPercent === g && styles.gstChipActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.gstChipText,
                                row.gstPercent === g && styles.gstChipTextActive,
                              ]}
                            >
                              {g}%
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  )}
                </View>
              ))}

              <TouchableOpacity onPress={addBlankRow} style={styles.addAnotherBtn}>
                <Plus color="#0d9488" size={18} />
                <Text style={styles.addAnotherText}>Add Another Item</Text>
              </TouchableOpacity>
            </ScrollView>
          )}

          {/* MODE 2: CONTINUOUS SCAN & QUEUE */}
          {mode === 'scan' && (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scrollContent}>
              <View style={styles.cameraBox}>
                {permission?.granted ? (
                  <CameraView
                    style={styles.cameraView}
                    facing="back"
                    barcodeScannerSettings={{
                      barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'qr'],
                    }}
                    onBarcodeScanned={scanPaused ? undefined : handleBarcodeDetected}
                  />
                ) : (
                  <View style={styles.cameraFallback}>
                    <Text style={{ color: '#fff', fontWeight: '700' }}>
                      Camera permission needed for continuous scanning
                    </Text>
                    <TouchableOpacity
                      onPress={() => ensureCameraAccess(() => {})}
                      style={styles.grantBtn}
                    >
                      <Text style={{ color: '#fff', fontWeight: '700' }}>Allow Camera</Text>
                    </TouchableOpacity>
                  </View>
                )}
                <View style={styles.scanOverlayBadge}>
                  <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>
                    {scanPaused ? 'Barcode Captured — Fill Details Below' : 'Point Camera at Barcode'}
                  </Text>
                </View>
              </View>

              {/* Quick Draft Card */}
              <View style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.cardBadge}>
                    {scanDraft.barcode ? `Scanned: ${scanDraft.barcode}` : 'Or Type Barcode Manually'}
                  </Text>
                  {scanPaused && (
                    <TouchableOpacity
                      onPress={() => {
                        setScanDraft(createEmptyRow());
                        setScanPaused(false);
                      }}
                    >
                      <Text style={{ color: '#0d9488', fontWeight: '700', fontSize: 12 }}>
                        Rescan
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                <TextInput
                  value={scanDraft.barcode}
                  onChangeText={(v) => setScanDraft((d) => ({ ...d, barcode: v }))}
                  placeholder="Barcode"
                  style={styles.input}
                />
                <TextInput
                  value={scanDraft.name}
                  onChangeText={(v) => setScanDraft((d) => ({ ...d, name: v }))}
                  placeholder="Product Name *"
                  style={styles.input}
                />
                <View style={styles.row2}>
                  <TextInput
                    value={scanDraft.sellingPrice}
                    onChangeText={(v) => setScanDraft((d) => ({ ...d, sellingPrice: v }))}
                    keyboardType="numeric"
                    placeholder="Selling ₹ *"
                    style={[styles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={scanDraft.stock}
                    onChangeText={(v) => setScanDraft((d) => ({ ...d, stock: v }))}
                    keyboardType="numeric"
                    placeholder="Stock"
                    style={[styles.input, { flex: 1 }]}
                  />
                </View>

                <TouchableOpacity onPress={addScanDraftToQueue} style={styles.queueBtn}>
                  <Plus color="#fff" size={16} />
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                    Add to Batch & Scan Next
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Queued Items */}
              {scanQueue.length > 0 && (
                <View style={{ gap: 8 }}>
                  <Text style={styles.sectionLabel}>Queued Products ({scanQueue.length})</Text>
                  {scanQueue.map((q) => (
                    <View key={q.key} style={styles.queueItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.queueName}>{q.name}</Text>
                        <Text style={styles.queueMeta}>
                          {q.barcode || 'No barcode'} • Stock: {q.stock}
                        </Text>
                      </View>
                      <Text style={styles.queuePrice}>{formatINR(q.sellingPrice)}</Text>
                      <TouchableOpacity onPress={() => removeQueueItem(q.key)} style={styles.iconBtn}>
                        <Trash2 color="#ef4444" size={16} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          )}

          {/* MODE 3: CSV PASTE */}
          {mode === 'csv' && (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scrollContent}>
              <View style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.cardBadge}>Paste CSV from WhatsApp / Excel</Text>
                  <TouchableOpacity
                    onPress={() =>
                      setCsvText(
                        'name,sellingPrice,stock,barcode,gstPercent,isLoose\nTata Salt 1kg,28,50,8901058851395,0,false\nToor Dal Loose,145,40,890000100002,0,true'
                      )
                    }
                    style={styles.sampleBtn}
                  >
                    <Sparkles color="#0f766e" size={13} />
                    <Text style={{ color: '#0f766e', fontWeight: '700', fontSize: 12 }}>
                      Load Example
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.csvHint}>
                  Supports full schema headers (name, sellingPrice, stock, barcode, gstPercent, mrp,
                  purchasePrice, hsnCode, isLoose) or simple 4-column format.
                </Text>
                <TextInput
                  value={csvText}
                  onChangeText={setCsvText}
                  multiline
                  numberOfLines={7}
                  textAlignVertical="top"
                  placeholder="name,sellingPrice,stock,barcode&#10;Tata Salt 1kg,28,50,8901058851395"
                  style={styles.csvInput}
                />
                {parsedCsvRows.length > 0 && (
                  <View style={styles.csvPreview}>
                    <CheckCircle2 color="#059669" size={16} />
                    <Text style={{ color: '#065f46', fontWeight: '700', fontSize: 13 }}>
                      {parsedCsvRows.length} valid product(s) parsed & ready to import
                    </Text>
                  </View>
                )}
              </View>
            </ScrollView>
          )}
        </KeyboardAvoidingView>

        {/* Sticky Footer */}
        <View style={styles.footer}>
          <View>
            <Text style={styles.footerCount}>{readyCount} Ready</Text>
            <Text style={styles.footerSub}>Saves offline + Cloud MongoDB</Text>
          </View>
          <TouchableOpacity
            disabled={saving || readyCount === 0}
            onPress={handleSaveBatch}
            style={[
              styles.saveAllBtn,
              (saving || readyCount === 0) && { opacity: 0.5 },
            ]}
          >
            {saving ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.saveAllText}>Save All ({readyCount})</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Inline Barcode Scanner Modal for Multi-Card Row */}
        <Modal visible={Boolean(scanTargetKey)} animationType="fade">
          <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
            <View style={styles.rowScannerHeader}>
              <Text style={{ color: '#fff', fontSize: 16, fontWeight: '800' }}>
                Scan Product Barcode
              </Text>
              <TouchableOpacity onPress={() => setScanTargetKey(null)} style={styles.closeBtn}>
                <X color="#0f172a" size={20} />
              </TouchableOpacity>
            </View>
            {permission?.granted && (
              <CameraView
                style={{ flex: 1 }}
                facing="back"
                barcodeScannerSettings={{
                  barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'qr'],
                }}
                onBarcodeScanned={handleBarcodeDetected}
              />
            )}
          </SafeAreaView>
        </Modal>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  headerSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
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
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 11,
    backgroundColor: '#f1f5f9',
  },
  tabBtnActive: { backgroundColor: '#0d9488' },
  tabText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  tabTextActive: { color: '#fff' },
  scrollContent: { padding: 14, gap: 12, paddingBottom: 28 },
  wideGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10,
  },
  wideCard: { width: '48.8%' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardBadge: { fontSize: 12, fontWeight: '800', color: '#0f766e' },
  iconBtn: { padding: 4 },
  input: {
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#0f172a',
  },
  row2: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  barcodeWrap: {
    flex: 1.3,
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    paddingLeft: 12,
    paddingRight: 6,
  },
  barcodeInput: { flex: 1, fontSize: 13, color: '#0f172a' },
  scanMiniBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#ccfbf1',
  },
  loosePill: {
    flex: 1,
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loosePillActive: { borderColor: '#0d9488', backgroundColor: '#f0fdfa' },
  loosePillText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  loosePillTextActive: { color: '#0f766e' },
  moreToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  moreToggleText: { fontSize: 12, fontWeight: '700', color: '#0f766e' },
  moreBox: {
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  gstRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  gstLabel: { fontSize: 12, fontWeight: '700', color: '#475569', marginRight: 4 },
  gstChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  gstChipActive: { backgroundColor: '#0d9488' },
  gstChipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  gstChipTextActive: { color: '#fff' },
  addAnotherBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#0d9488',
    backgroundColor: '#f0fdfa',
  },
  addAnotherText: { fontSize: 14, fontWeight: '800', color: '#0f766e' },
  cameraBox: {
    height: 190,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    position: 'relative',
  },
  cameraView: { flex: 1 },
  cameraFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 16 },
  grantBtn: { backgroundColor: '#0d9488', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  scanOverlayBadge: {
    position: 'absolute',
    bottom: 10,
    alignSelf: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
  },
  queueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#0d9488',
  },
  sectionLabel: { fontSize: 13, fontWeight: '800', color: '#334155', marginTop: 4 },
  queueItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  queueName: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  queueMeta: { fontSize: 11, color: '#64748b', marginTop: 2 },
  queuePrice: { fontSize: 14, fontWeight: '800', color: '#0f766e' },
  sampleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f0fdfa',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  csvHint: { fontSize: 11, color: '#64748b', lineHeight: 16 },
  csvInput: {
    minHeight: 150,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    padding: 12,
    fontSize: 12,
    color: '#0f172a',
  },
  csvPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ecfdf5',
    padding: 10,
    borderRadius: 10,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  footerCount: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  footerSub: { fontSize: 11, color: '#64748b' },
  saveAllBtn: {
    backgroundColor: '#0d9488',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
    minWidth: 140,
    alignItems: 'center',
  },
  saveAllText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  rowScannerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#0f172a',
  },
});
