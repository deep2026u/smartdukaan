import React from 'react';
import { Text as NativeText } from 'react-native';
import { t, useLang } from '../utils/i18n';

/** Text in the chosen language. Use `raw` for names and other text that people typed themselves. */
export default function Text({ children, raw = false, ...props }) {
  const lang = useLang((s) => s.lang);
  if (raw || lang === 'en') return <NativeText {...props}>{children}</NativeText>;
  const parts = React.Children.toArray(children);
  const plain = parts.every((p) => typeof p === 'string' || typeof p === 'number');
  // "3 item(s) in bill" arrives in pieces, but is one sentence
  return (
    <NativeText {...props}>
      {plain ? t(parts.join(''), lang) : parts.map((p) => (typeof p === 'string' ? t(p, lang) : p))}
    </NativeText>
  );
}
