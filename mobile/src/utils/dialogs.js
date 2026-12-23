import { Alert as NativeAlert, Linking, Platform } from 'react-native';
import { t } from './i18n';

/** React Native's Alert, which does nothing in a browser, made to work there too. */
const AnyAlert =
  Platform.OS === 'web'
    ? {
        alert(title, message = '', buttons = []) {
          const text = [title, message].filter(Boolean).join('\n\n');
          if (buttons.length < 2) {
            window.alert(text);
            buttons[0]?.onPress?.();
            return;
          }
          const yes = buttons.find((b) => b.style !== 'cancel');
          const no = buttons.find((b) => b.style === 'cancel');
          (window.confirm(text) ? yes : no)?.onPress?.();
        },
      }
    : NativeAlert;

/** Alert in the chosen language. */
export const Alert = {
  alert: (title, message, buttons, options) =>
    AnyAlert.alert(t(title), t(message), buttons?.map((b) => ({ ...b, text: t(b.text) })), options),
};

/** Opens WhatsApp or a web link, and says so when the phone cannot. */
export async function openLink(url) {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Could Not Open', 'This phone could not open WhatsApp or a browser.');
  }
}
