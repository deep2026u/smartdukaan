import React from 'react';
import { TextInput as NativeTextInput } from 'react-native';
import { t, useLang } from '../utils/i18n';

/**
 * The input used on every screen. Its colours are fixed because the app is always light:
 * with the phone in dark mode, Android would otherwise draw near-white hints on our white boxes.
 */
export default function TextInput({ style, placeholder, ...props }) {
  const lang = useLang((s) => s.lang);
  return (
    <NativeTextInput
      placeholderTextColor="#64748b"
      selectionColor="#0d9488"
      {...props}
      placeholder={t(placeholder, lang)}
      style={[{ color: '#0f172a' }, style]}
    />
  );
}
