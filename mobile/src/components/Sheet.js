import React from 'react';
import { KeyboardAvoidingView, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';

/**
 * A window that slides up from the bottom, used for every form.
 * It stays above the keyboard and the phone's navigation bar, scrolls when it is long,
 * and closes with the Back button. `footer` stays in view below the scrolling part.
 */
export default function Sheet({ visible, title, subtitle, onClose, footer, children }) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* Android no longer shrinks the window for the keyboard, so "padding" is needed there too */}
      <KeyboardAvoidingView behavior="padding" style={[styles.backdrop, { paddingTop: top + 24 }]}>
        <View style={[styles.card, { paddingBottom: 16 + bottom }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{title}</Text>
              {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            </View>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close" hitSlop={10}>
              <X color="#64748b" size={24} />
            </TouchableOpacity>
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  card: {
    flexShrink: 1,
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 20,
    paddingHorizontal: 20,
    gap: 12,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  subtitle: { fontSize: 13, color: '#64748b', marginTop: 2 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 12, paddingBottom: 4 },
});
