import React from 'react';
import { TextInput as NativeTextInput } from 'react-native';

/**
 * The input used on every screen. Its colours are fixed because the app is always light:
 * with the phone in dark mode, Android would otherwise draw near-white hints on our white boxes.
 */
export default function TextInput({ style, ...props }) {
  return (
    <NativeTextInput
      placeholderTextColor="#64748b"
      selectionColor="#0d9488"
      {...props}
      style={[{ color: '#0f172a' }, style]}
    />
  );
}
