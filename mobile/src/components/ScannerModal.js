import React, { useEffect, useRef } from 'react';
import { Linking, Modal, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { X } from 'lucide-react-native';

export const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'];

/** Asks for the camera, or opens the phone's settings once Android stops asking. */
export function CameraPermission({ permission, requestPermission }) {
  const blocked = permission && !permission.granted && !permission.canAskAgain;
  return (
    <View style={styles.permission}>
      <Text style={styles.permissionText}>
        {blocked
          ? 'The camera is turned off for SmartDukaan. Turn it on in the phone settings.'
          : 'Allow the camera to scan barcodes.'}
      </Text>
      <TouchableOpacity
        style={styles.button}
        onPress={() => (blocked ? Linking.openSettings() : requestPermission())}
      >
        <Text style={styles.buttonText}>{blocked ? 'Open Settings' : 'Allow Camera'}</Text>
      </TouchableOpacity>
    </View>
  );
}

/** Full-screen scanner. Calls onScan(code) once for each time it is opened. */
export default function ScannerModal({ visible, onClose, onScan }) {
  const [permission, requestPermission] = useCameraPermissions();
  const done = useRef(false); // the camera reports the same code many times a second

  useEffect(() => {
    done.current = false;
    if (visible && permission && !permission.granted && permission.canAskAgain) requestPermission();
    // Only when it opens: asking again after "Deny" would never stop
  }, [visible]);

  function handleScan({ data }) {
    const code = String(data || '').trim();
    if (!code || done.current) return;
    done.current = true;
    onClose();
    onScan(code);
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <Text style={styles.title}>Scan Product Barcode</Text>
          <TouchableOpacity onPress={onClose} accessibilityLabel="Close" hitSlop={10}>
            <X color="#fff" size={24} />
          </TouchableOpacity>
        </View>
        {permission?.granted ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
            onBarcodeScanned={handleScan}
          />
        ) : (
          <CameraPermission permission={permission} requestPermission={requestPermission} />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  title: { color: '#fff', fontSize: 16, fontWeight: '700' },
  permission: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 14 },
  permissionText: { color: '#fff', textAlign: 'center', fontSize: 14 },
  button: { backgroundColor: '#0d9488', borderRadius: 14, paddingVertical: 12, paddingHorizontal: 20 },
  buttonText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
