import { Alert as NativeAlert, Linking, Platform } from 'react-native';

/** React Native's Alert, which does nothing in a browser, made to work there too. */
export const Alert =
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

/** Opens WhatsApp or a web link, and says so when the phone cannot. */
export async function openLink(url) {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Could Not Open', 'This phone could not open WhatsApp or a browser.');
  }
}
