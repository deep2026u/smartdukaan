import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import Text from '../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { CalendarDays, ChevronLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react-native';
import { MenuButton } from '../components/AppMenu';
import Sheet from '../components/Sheet';
import { Button, Chips, Field } from '../components/ui';
import { mobileApi } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { Alert } from '../utils/dialogs';
import { formatDay, formatINR, localDay, round2, toNumber } from '../utils/formatters';

const ACTIONS = [
  { type: 'payment', label: 'Pay Salary' },
  { type: 'advance', label: 'Advance' },
  { type: 'bonus', label: 'Bonus' },
  { type: 'deduction', label: 'Cut Money' },
];
const ENTRY_LABEL = { payment: 'Salary paid', advance: 'Advance', bonus: 'Bonus', deduction: 'Money cut' };
const MODE_LABEL = { cash: 'Cash', upi: 'UPI', bank: 'Bank' };
const RATE_TYPES = [
  { id: 'monthly', label: 'Per month' },
  { id: 'daily', label: 'Per day worked' },
];
const MODES = [
  { id: 'cash', label: 'Cash from drawer' },
  { id: 'upi', label: 'UPI' },
  { id: 'bank', label: 'Bank transfer' },
];
const NEXT_MARK = { auto: 'present', present: 'half', half: 'absent', absent: 'auto' };
const DAY_COLOR = {
  present: { backgroundColor: '#d1fae5', color: '#065f46', mark: 'P' },
  half: { backgroundColor: '#fef3c7', color: '#92400e', mark: '½' },
  absent: { backgroundColor: '#ffe4e6', color: '#be123c', mark: 'A' },
};
const NO_RECORD = { backgroundColor: '#f1f5f9', color: '#64748b', mark: '–' };
const GREEN = '#047857';
const RED = '#be123c';
const AMBER = '#b45309';

const thisMonth = () => localDay().slice(0, 7);
function shiftMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  return localDay(new Date(y, m - 1 + by, 1)).slice(0, 7);
}
const monthName = (month) =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const newEntryId = () => `sal-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

function Line({ label, value, strong, color }) {
  return (
    <View style={[styles.line, strong && styles.lineStrong]}>
      <Text style={[styles.lineLabel, strong && styles.strongText]}>{label}</Text>
      <Text style={[styles.lineValue, strong && styles.strongText, color && { color }]}>{value}</Text>
    </View>
  );
}

/** How the month's salary adds up, from the agreed amount to what is still owed. */
function Breakdown({ row }) {
  const { rate, staff } = row;
  const isDaily = rate?.type === 'daily';
  return (
    <View style={{ gap: 6 }}>
      {rate && (
        <Line
          label={
            isDaily
              ? `${row.present} days${row.half ? ` + ${row.half} half` : ''} × ${formatINR(row.perDay)}`
              : 'Monthly salary'
          }
          value={formatINR(row.base)}
        />
      )}
      {rate && row.absentCut > 0 && (
        <Line
          label={`Absent ${row.absent}${row.half ? `, half days ${row.half}` : ''} (${formatINR(row.perDay)}/day)`}
          value={`-${formatINR(row.absentCut)}`}
          color={RED}
        />
      )}
      {row.bonus > 0 && <Line label="Bonus" value={`+${formatINR(row.bonus)}`} color={GREEN} />}
      {row.deduction > 0 && <Line label="Money cut" value={`-${formatINR(row.deduction)}`} color={RED} />}
      {!staff.removed && <Line label="Salary for the month" value={formatINR(row.net)} strong />}
      {row.advance > 0 && <Line label="Advance given" value={`-${formatINR(row.advance)}`} />}
      {row.paid > 0 && <Line label="Paid" value={`-${formatINR(row.paid)}`} />}
      {!staff.removed && (
        <Line
          label={row.due < 0 ? 'Paid extra' : 'Still to pay'}
          value={formatINR(Math.abs(row.due))}
          color={row.due > 0 ? AMBER : GREEN}
          strong
        />
      )}
    </View>
  );
}

function Attendance({ row, month, today, onMark }) {
  const [y, m] = month.split('-').map(Number);
  const total = new Date(y, m, 0).getDate();
  return (
    <View style={styles.section}>
      <Text style={styles.small}>
        Days with a login or a bill show as present. Tap a day to change it: present, half day, absent, automatic.
        Days you set yourself have a border.
      </Text>
      <View style={styles.days}>
        {Array.from({ length: total }, (_, i) => {
          const day = `${month}-${String(i + 1).padStart(2, '0')}`;
          const status = row.days[day];
          const isMarked = row.markedDays.includes(day);
          const look = DAY_COLOR[status] || NO_RECORD;
          const isFuture = day > today;
          return (
            <View key={day} style={styles.dayCell}>
              <TouchableOpacity
                disabled={isFuture}
                onPress={() => onMark(day, NEXT_MARK[isMarked ? status : 'auto'])}
                accessibilityLabel={`${day}: ${status || 'no record'}`}
                style={[
                  styles.day,
                  { backgroundColor: look.backgroundColor, borderColor: isMarked ? '#475569' : 'transparent' },
                  isFuture && { opacity: 0.35 },
                ]}
              >
                <Text style={[styles.dayText, { color: look.color }]} maxFontSizeMultiplier={1.2}>{i + 1}</Text>
                <Text style={[styles.dayMark, { color: look.color }]} maxFontSizeMultiplier={1.2}>{look.mark}</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export default function SalaryScreen() {
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const refreshInBackground = useAppStore((s) => s.refreshInBackground);
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [openId, setOpenId] = useState('');
  const [form, setForm] = useState(null); // { kind: 'rate' | 'entry', row, type, amount, ... }
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const shownMonth = useRef(month);

  const load = useCallback(async () => {
    const wanted = shownMonth.current;
    try {
      const res = await mobileApi.salaryMonth(wanted);
      if (wanted !== shownMonth.current) return; // the owner moved to another month meanwhile
      setData(res.data);
      setError('');
    } catch (err) {
      if (wanted !== shownMonth.current) return;
      setError(err.response?.data?.message || 'Salary needs the internet. Pull down to try again.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  function goTo(nextMonth) {
    shownMonth.current = nextMonth;
    setMonth(nextMonth);
    setError('');
    load();
  }

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  /** Runs one change at a time, then shows the recalculated month. */
  async function save(change, touchesCash = false) {
    if (busy.current) return false;
    busy.current = true;
    setSaving(true);
    let problem = '';
    try {
      await change();
    } catch (err) {
      problem = err.response?.data?.message || 'Check your internet and try again.';
    }
    await load();
    busy.current = false;
    setSaving(false);
    if (problem) Alert.alert('Not Saved', problem);
    else if (touchesCash) refreshInBackground(); // the cash in drawer on Home changes too
    return !problem;
  }

  const openRate = (row) =>
    setForm({
      kind: 'rate',
      row,
      type: row.rate?.type || 'monthly',
      amount: row.rate ? String(row.rate.amount) : '',
    });

  const openEntry = (row, type) =>
    setForm({
      kind: 'entry',
      row,
      type,
      amount: type === 'payment' && row.due > 0 ? String(row.due) : '',
      mode: 'cash',
      note: '',
      clientTxnId: newEntryId(), // the same id is used if the owner taps Save again
    });

  async function handleSubmit() {
    const { kind, row, type, mode, note, clientTxnId } = form;
    const amount = round2(toNumber(form.amount));
    if (!(amount > 0)) {
      Alert.alert('Check Amount', 'Enter an amount greater than 0.');
      return;
    }
    const isMoney = type === 'payment' || type === 'advance';
    const saved = await (kind === 'rate'
      ? save(() => mobileApi.setSalary(row.staff._id, { type, amount, month }))
      : save(
          () =>
            mobileApi.addSalaryEntry(row.staff._id, {
              month, type, amount, note: note.trim(), clientTxnId, ...(isMoney ? { mode } : {}),
            }),
          isMoney && mode === 'cash'
        ));
    if (saved) setForm(null);
  }

  function handleRemove(row, entry) {
    const isCash = entry.mode === 'cash';
    Alert.alert(
      'Delete Entry?',
      `${ENTRY_LABEL[entry.type]} of ${formatINR(entry.amount)} for ${row.staff.name}.${isCash ? ' The cash entry is removed too.' : ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => save(() => mobileApi.deleteSalaryEntry(entry._id), isCash),
        },
      ]
    );
  }

  function renderPerson(row) {
    const { staff, rate } = row;
    return (
      <View key={staff._id} style={[styles.card, width >= 700 && styles.cardHalf]}>
        <View style={styles.cardTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{staff.name}</Text>
            <Text style={styles.small}>
              {staff.removed
                ? 'This person was removed. Only payments are shown.'
                : `Counter ${staff.assignedCounter || 'C1'} • ${row.billCount} bill(s) • ${formatINR(row.salesTotal)} sales${staff.isActive ? '' : ' • Stopped'}`}
            </Text>
          </View>
          {!staff.removed && (
            <TouchableOpacity
              onPress={() => openRate(row)}
              style={[styles.rateBtn, !rate && styles.rateBtnNew]}
              accessibilityLabel={`Set salary of ${staff.name}`}
            >
              <Pencil color={rate ? '#0f766e' : '#fff'} size={14} />
              <Text style={[styles.rateText, !rate && { color: '#fff' }]}>
                {rate ? `${formatINR(rate.amount)}/${rate.type === 'daily' ? 'day' : 'month'}` : 'Set Salary'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <Breakdown row={row} />

        {!staff.removed && (
          <View style={styles.actions}>
            {ACTIONS.map(({ type, label }) => {
              const isPay = type === 'payment';
              const disabled = isPay && row.due <= 0;
              return (
                <TouchableOpacity
                  key={type}
                  disabled={disabled}
                  onPress={() => openEntry(row, type)}
                  style={[styles.action, isPay && { backgroundColor: '#0d9488' }, disabled && { opacity: 0.4 }]}
                >
                  <Text style={[styles.actionText, isPay && { color: '#fff' }]}>{label}</Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              onPress={() => setOpenId(openId === staff._id ? '' : staff._id)}
              accessibilityState={{ expanded: openId === staff._id }}
              style={styles.action}
            >
              <CalendarDays color="#334155" size={15} />
              <Text style={styles.actionText}>Attendance</Text>
            </TouchableOpacity>
          </View>
        )}

        {openId === staff._id && (
          <Attendance
            row={row}
            month={month}
            today={data.today}
            onMark={(day, status) => save(() => mobileApi.markAttendance(staff._id, { day, status }))}
          />
        )}

        {row.entries.length > 0 && (
          <View style={styles.section}>
            {row.entries.map((entry) => (
              <View key={entry._id} style={styles.entry}>
                <Text style={[styles.lineLabel, { flex: 1 }]}>
                  <Text style={{ fontWeight: '800' }}>{ENTRY_LABEL[entry.type]}</Text>
                  {entry.mode ? ` (${MODE_LABEL[entry.mode] || entry.mode})` : ''} • {formatDay(`${entry.entryDate}T00:00:00`)}
                  {entry.note ? ` • ${entry.note}` : ''}
                </Text>
                <Text style={styles.lineValue}>{formatINR(entry.amount)}</Text>
                <TouchableOpacity
                  onPress={() => handleRemove(row, entry)}
                  hitSlop={8}
                  style={{ padding: 6 }}
                  accessibilityLabel={`Delete ${ENTRY_LABEL[entry.type]} ${formatINR(entry.amount)}`}
                >
                  <Trash2 color="#94a3b8" size={17} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  }

  const isReady = data?.month === month;
  const isRate = form?.kind === 'rate';
  const isMoneyForm = form?.type === 'payment' || form?.type === 'advance';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <MenuButton />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Staff Salary</Text>
          <Text style={styles.small}>Earned, paid and still to pay</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.monthRow}>
          <TouchableOpacity onPress={() => goTo(shiftMonth(month, -1))} style={styles.arrow} accessibilityLabel="Previous month">
            <ChevronLeft color="#0f172a" size={22} />
          </TouchableOpacity>
          <Text style={styles.month}>{monthName(month)}</Text>
          <TouchableOpacity onPress={() => goTo(shiftMonth(month, 1))} style={styles.arrow} accessibilityLabel="Next month">
            <ChevronRight color="#0f172a" size={22} />
          </TouchableOpacity>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!isReady && !error && <ActivityIndicator color="#0d9488" style={{ marginTop: 40 }} />}

        {isReady && (
          <>
            <View style={styles.totals}>
              {[
                ['Total salary', data.totals.net, '#0f172a'],
                ['Paid', data.totals.paid, GREEN],
                ['Still to pay', data.totals.due, data.totals.due > 0 ? AMBER : GREEN],
              ].map(([label, value, color]) => (
                <View key={label} style={styles.total}>
                  <Text style={styles.small}>{label}</Text>
                  <Text style={[styles.totalValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
                    {formatINR(value)}
                  </Text>
                </View>
              ))}
            </View>

            {data.rows.length === 0 && (
              <View style={[styles.card, { alignItems: 'center' }]}>
                <Text style={[styles.small, { textAlign: 'center' }]}>No cashiers for this month. Add them under Staff.</Text>
                <Button title="Open Staff" onPress={() => navigation.navigate('Staff')} />
              </View>
            )}
            <View style={styles.people}>{data.rows.map(renderPerson)}</View>
          </>
        )}
      </ScrollView>

      <Sheet
        visible={Boolean(form)}
        title={form ? `${isRate ? 'Set Salary' : ENTRY_LABEL[form.type]}: ${form.row.staff.name}` : ''}
        subtitle={monthName(month)}
        onClose={() => setForm(null)}
        footer={<Button title={saving ? 'Saving...' : 'Save'} disabled={saving} onPress={handleSubmit} />}
      >
        {form && (
          <>
            {isRate && (
              <Field label="Salary type">
                <Chips options={RATE_TYPES} value={form.type} onChange={(type) => setForm((f) => ({ ...f, type }))} />
              </Field>
            )}
            <Field
              label={isRate ? `Salary ${form.type === 'daily' ? 'per day' : 'per month'} (₹)` : 'Amount (₹)'}
              value={form.amount}
              onChangeText={(amount) => setForm((f) => ({ ...f, amount }))}
              keyboardType="decimal-pad"
              placeholder="0"
            />
            {isRate && (
              <Text style={styles.small}>
                {form.type === 'monthly' ? 'Money is cut for days marked absent. ' : ''}
                Applies from {monthName(month)} onwards. Earlier months do not change.
              </Text>
            )}
            {isMoneyForm && (
              <Field label="Paid by">
                <Chips options={MODES} value={form.mode} onChange={(mode) => setForm((f) => ({ ...f, mode }))} />
              </Field>
            )}
            {isMoneyForm && form.mode === 'cash' && (
              <Text style={styles.small}>This amount is also taken out of the cash in drawer.</Text>
            )}
            {!isRate && (
              <Field
                label="Note (optional)"
                value={form.note}
                onChangeText={(note) => setForm((f) => ({ ...f, note }))}
                maxLength={200}
              />
            )}
          </>
        )}
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, lineHeight: 17, color: '#64748b' },
  container: { paddingHorizontal: 14, paddingBottom: 24, gap: 12 },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  arrow: { padding: 10, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0' },
  month: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', color: '#0f172a' },
  error: { padding: 12, borderRadius: 12, backgroundColor: '#fff1f2', color: RED, fontSize: 13, fontWeight: '700' },
  totals: { flexDirection: 'row', gap: 8 },
  total: { flex: 1, padding: 11, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', gap: 2 },
  totalValue: { fontSize: 17, fontWeight: '800' },
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' },
  card: { width: '100%', backgroundColor: '#fff', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', gap: 12 },
  cardHalf: { width: '48.5%' },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  rateBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 10, borderRadius: 11, backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#99f6e4' },
  rateBtnNew: { backgroundColor: '#0d9488', borderColor: '#0d9488' },
  rateText: { fontSize: 13, fontWeight: '800', color: '#0f766e' },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  lineStrong: { borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 6 },
  lineLabel: { flexShrink: 1, fontSize: 13, color: '#475569' },
  lineValue: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  strongText: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, paddingVertical: 11, borderRadius: 11, backgroundColor: '#f1f5f9' },
  actionText: { fontSize: 13, fontWeight: '800', color: '#334155' },
  section: { borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingTop: 10, gap: 8 },
  days: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -2 },
  dayCell: { width: `${100 / 7}%`, padding: 2 },
  day: { borderWidth: 2, borderRadius: 9, paddingVertical: 6, alignItems: 'center' },
  dayText: { fontSize: 13, fontWeight: '800' },
  dayMark: { fontSize: 11, fontWeight: '700' },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
