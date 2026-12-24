import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { changePassword } from '../../services/api';
import { showToast } from '../../store/uiSlice';
import { tr, useLang } from '../../utils/i18n';

const BLANK = { current: '', next: '', again: '' };
const BOXES = [
  ['current', 'Current password', 'current-password'],
  ['next', 'New password (6 letters or more)', 'new-password'],
  ['again', 'New password again', 'new-password'],
];

/** Settings card: the owner changes the password. This device stays signed in, the others do not. */
export default function ChangePassword() {
  useLang();
  const dispatch = useDispatch();
  const [form, setForm] = useState(BLANK);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const say = (message, type) => dispatch(showToast({ message: tr(message), type }));

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (form.next.length < 6) return say('Password must be at least 6 characters', 'error');
    if (form.next !== form.again) return say('The two new passwords are not the same', 'error');
    setBusy(true);
    try {
      await changePassword({ currentPassword: form.current, newPassword: form.next });
      setForm(BLANK);
      setShow(false);
      say('Password changed. Your other devices are signed out.', 'success');
    } catch (err) {
      say(err.response?.data?.message || 'Not saved. This needs the internet.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Lock className="h-4 w-4 text-teal-600" />
          {tr('Change password')}
        </h2>
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? tr('Hide password') : tr('Show password')}
          className="rounded-lg p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {BOXES.map(([key, label, autoComplete]) => (
        <input
          key={key}
          type={show ? 'text' : 'password'}
          aria-label={tr(label)}
          placeholder={tr(label)}
          autoComplete={autoComplete}
          required
          value={form[key]}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
        />
      ))}
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-60"
      >
        {busy ? tr('Please wait...') : tr('Save new password')}
      </button>
    </form>
  );
}
