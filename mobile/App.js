import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAppStore } from './src/store/useAppStore';
import AppNavigator from './src/navigation/AppNavigator';

export default function App() {
  const init = useAppStore((s) => s.init);

  useEffect(() => {
    init();
    const { refreshInBackground } = useAppStore.getState();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshInBackground();
    });
    const timer = setInterval(() => refreshInBackground({ onlyIfPending: true }), 60000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [init]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <AppNavigator />
    </SafeAreaProvider>
  );
}
