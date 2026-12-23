import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { HI } from './hi';

const LANG_KEY = 'sd_mob_lang';

/** The language of the app: 'en' or 'hi'. Components that read it are redrawn when it changes. */
export const useLang = create(() => ({ lang: 'en' }));

export async function loadLang() {
  if ((await AsyncStorage.getItem(LANG_KEY).catch(() => null)) === 'hi') useLang.setState({ lang: 'hi' });
}

export function setLang(lang) {
  useLang.setState({ lang });
  AsyncStorage.setItem(LANG_KEY, lang).catch(() => {});
}

// "Only {0} left" also translates "Only 5 left". The longest text wins, being the most exact.
const PATTERNS = Object.keys(HI)
  .filter((key) => key.includes('{0}'))
  .sort((a, b) => b.length - a.length)
  .map((key) => ({
    hindi: HI[key],
    order: [...key.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1])),
    regex: new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '([\\s\\S]+?)')}$`),
  }));
const seen = new Map();

function toHindi(text) {
  const exact = HI[text];
  if (exact) return exact;
  for (const { hindi, order, regex } of PATTERNS) {
    const found = regex.exec(text);
    if (found) {
      const values = [];
      order.forEach((n, i) => {
        values[n] = HI[found[i + 1]] || found[i + 1];
      });
      return hindi.replace(/\{(\d)\}/g, (_, n) => values[n] ?? '');
    }
  }
  return text;
}

/** The text in the chosen language. Text without Hindi in hi.js stays in English. */
export function t(text, lang = useLang.getState().lang) {
  if (lang !== 'hi' || typeof text !== 'string' || !/[A-Za-z]/.test(text)) return text;
  const [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  let hindi = seen.get(words);
  if (hindi === undefined) {
    if (seen.size > 2000) seen.clear();
    hindi = toHindi(words);
    seen.set(words, hindi);
  }
  return before + hindi + after;
}

/** A product's or bill item's name in the chosen language. */
export const nameIn = (lang, item) => (lang === 'hi' && item?.nameHi) || item?.name || '';
