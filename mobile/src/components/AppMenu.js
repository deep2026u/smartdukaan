import React, { createContext, useContext } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExternalLink, Languages, LogOut, Menu, X } from 'lucide-react-native';

import { setLang, useLang } from '../utils/i18n';

const MenuContext = createContext(() => {});
/** Gives every screen below it the function that opens the menu. */
export const MenuProvider = MenuContext.Provider;

/** The three-line button at the top left of every screen. */
export function MenuButton() {
  const openMenu = useContext(MenuContext);
  return (
    <TouchableOpacity onPress={openMenu} style={styles.menuBtn} accessibilityRole="button" accessibilityLabel="Open menu">
      <Menu color="#0f172a" size={22} />
    </TouchableOpacity>
  );
}

/** The panel that lists all pages. `groups` are { title, items: [{ name, label, hint, icon, onPress, external }] }. */
export default function AppMenu({ visible, title, subtitle, groups, current, onClose, onSignOut }) {
  const { top, bottom } = useSafeAreaInsets();
  const lang = useLang((s) => s.lang);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.wrap}>
        <View style={[styles.panel, { paddingTop: top + 14, paddingBottom: bottom + 10 }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title} numberOfLines={1}>{title}</Text>
              <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close menu" hitSlop={10} style={styles.close}>
              <X color="#fff" size={22} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.list}>
            {groups.map((group) => (
              <View key={group.title} style={{ gap: 2 }}>
                <Text style={styles.groupTitle}>{group.title}</Text>
                {group.items.map(({ name, label, hint, icon: Icon, onPress, external }) => {
                  const isHere = name === current;
                  return (
                    <TouchableOpacity
                      key={name}
                      onPress={onPress}
                      accessibilityRole="menuitem"
                      accessibilityLabel={label}
                      style={[styles.item, isHere && styles.itemOn]}
                    >
                      <Icon color={isHere ? '#fff' : '#6ee7b7'} size={20} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemText}>{label}</Text>
                        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
                      </View>
                      {external ? <ExternalLink color="#6ee7b7" size={15} /> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </ScrollView>

          <TouchableOpacity
            onPress={() => setLang(lang === 'hi' ? 'en' : 'hi')}
            style={styles.signOut}
            accessibilityRole="button"
            accessibilityLabel="Change language"
          >
            <Languages color="#6ee7b7" size={20} />
            <Text raw style={styles.itemText}>{lang === 'hi' ? 'English' : 'हिन्दी'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onSignOut} style={styles.signOut} accessibilityRole="button" accessibilityLabel="Sign out">
            <LogOut color="#fecaca" size={20} />
            <Text style={[styles.itemText, { color: '#fecaca' }]}>Sign Out</Text>
          </TouchableOpacity>
        </View>
        <Pressable style={styles.outside} onPress={onClose} accessibilityLabel="Close menu" />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  menuBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  wrap: { flex: 1, flexDirection: 'row', backgroundColor: 'rgba(15,23,42,0.6)' },
  outside: { flex: 1 },
  panel: { width: '82%', maxWidth: 330, backgroundColor: '#064e43' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  title: { fontSize: 17, fontWeight: '800', color: '#fff' },
  subtitle: { fontSize: 12, color: '#a7f3d0', marginTop: 2 },
  close: { padding: 4 },
  list: { paddingHorizontal: 12, paddingVertical: 14, gap: 16 },
  groupTitle: { fontSize: 11, fontWeight: '800', color: '#a7f3d0', textTransform: 'uppercase', paddingHorizontal: 12, paddingBottom: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 46, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  itemOn: { backgroundColor: '#0d9488' },
  itemText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  hint: { fontSize: 11, color: '#a7f3d0', marginTop: 1 },
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 48,
    paddingHorizontal: 24,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
  },
});
