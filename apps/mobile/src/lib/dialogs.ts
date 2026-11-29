import { Alert, Platform } from 'react-native';

/**
 * Cross-platform dialogs. React Native Web's Alert.alert is a no-op, so the PWA uses the
 * browser's native (accessible, keyboard-friendly) confirm/alert dialogs instead.
 */
export function confirmAction(opts: { title: string; message: string; confirm: string; cancel: string; destructive?: boolean }): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${opts.title}\n\n${opts.message}`));
  return new Promise((resolve) =>
    Alert.alert(opts.title, opts.message, [
      { text: opts.cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: opts.confirm, style: opts.destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]),
  );
}

export function showInfo(title: string, message: string): void {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}
