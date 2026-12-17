import { useEffect, useRef, useState } from 'react';
import { X, Camera, ScanBarcode, Keyboard } from 'lucide-react';

const DEMO_BARCODES = [
  { label: 'Tata Salt 1kg', code: '8904043901015' },
  { label: 'Maggi 70g', code: '8901058000112' },
  { label: 'Amul Milk 500ml', code: '8901262010016' },
  { label: 'Toor Dal Loose', code: '2000000000031' },
];

export default function ScannerModal({ onClose, onDetected }) {
  const videoRef = useRef(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');

  useEffect(() => {
    let stream = null;
    let timer = null;
    let active = true;

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Camera not available in this browser. Use barcode input below.');
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (!active) return;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }

        if ('BarcodeDetector' in window) {
          const detector = new window.BarcodeDetector({
            formats: ['ean_13', 'ean_8', 'code_128', 'qr_code', 'upc_a'],
          });
          timer = setInterval(async () => {
            if (!videoRef.current || videoRef.current.readyState < 2) return;
            try {
              const codes = await detector.detect(videoRef.current);
              if (codes.length > 0 && codes[0].rawValue) {
                onDetected(codes[0].rawValue);
              }
            } catch {
              // ignore frame errors
            }
          }, 350);
        }
      } catch {
        setCameraError('Camera permission denied or no webcam found. Use quick scan below.');
      }
    }

    startCamera();

    return () => {
      active = false;
      if (timer) clearInterval(timer);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [onDetected]);

  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    onDetected(manualCode.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5 text-teal-600" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Barcode / QR Scanner
            </h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Camera Preview */}
        <div className="relative overflow-hidden rounded-xl bg-slate-900 aspect-video flex items-center justify-center">
          {cameraError ? (
            <div className="p-4 text-center text-xs text-slate-300 space-y-2">
              <Camera className="h-8 w-8 mx-auto text-slate-500" />
              <p>{cameraError}</p>
            </div>
          ) : (
            <>
              <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
              <div className="pointer-events-none absolute inset-6 border-2 border-teal-400/80 rounded-lg">
                <div className="absolute inset-x-0 top-1/2 h-0.5 bg-rose-500/80 animate-pulse" />
              </div>
            </>
          )}
        </div>

        {/* Manual / USB Barcode Gun Input */}
        <form onSubmit={handleManualSubmit} className="mt-4 flex gap-2">
          <div className="relative flex-1">
            <Keyboard className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Type or scan barcode..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Find
          </button>
        </form>

        {/* Instant Demo Scans */}
        <div className="mt-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Quick Test Barcodes
          </p>
          <div className="flex flex-wrap gap-1.5">
            {DEMO_BARCODES.map((b) => (
              <button
                key={b.code}
                type="button"
                onClick={() => onDetected(b.code)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-teal-50 hover:border-teal-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
