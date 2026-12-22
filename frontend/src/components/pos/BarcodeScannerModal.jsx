import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { X, Camera, ScanBarcode, Keyboard, Zap } from 'lucide-react';
import { tr, useLang } from '../../utils/i18n';

export default function BarcodeScannerModal({ isOpen, onClose, onDetected, sampleProducts = [] }) {
  useLang();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const zxingControlsRef = useRef(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [hasDetector] = useState(() => typeof window !== 'undefined' && 'BarcodeDetector' in window);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    let rafId = null;

    async function startCamera() {
      setCameraError('');
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError(
            tr('The camera cannot be used here. Type the barcode number below.')
          );
          return;
        }

        if (hasDetector) {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
          });
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            await videoRef.current.play();
          }

          const detector = new window.BarcodeDetector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'code_128', 'qr_code'],
          });
          const scanLoop = async () => {
            if (!active || !videoRef.current) return;
            try {
              const barcodes = await detector.detect(videoRef.current);
              if (barcodes.length > 0 && barcodes[0].rawValue) {
                active = false;
                onDetected(barcodes[0].rawValue);
                onClose();
                return;
              }
            } catch {
              // ignore frame errors
            }
            rafId = requestAnimationFrame(scanLoop);
          };
          rafId = requestAnimationFrame(scanLoop);
        } else {
          // Universal JS fallback for laptop webcams, iOS Safari, Firefox, Windows Chrome/Edge
          const reader = new BrowserMultiFormatReader();
          if (!videoRef.current) return;
          const controls = await reader.decodeFromConstraints(
            { video: { facingMode: { ideal: 'environment' } } },
            videoRef.current,
            (result) => {
              if (!active) return;
              if (result?.getText?.()) {
                active = false;
                controls?.stop();
                onDetected(result.getText());
                onClose();
              }
            }
          );
          if (!active) {
            controls?.stop();
          } else {
            zxingControlsRef.current = controls;
          }
        }
      } catch {
        setCameraError(
          tr('The camera is blocked or missing. Allow it, or type the barcode number below.')
        );
      }
    }

    startCamera();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (zxingControlsRef.current) {
        try {
          zxingControlsRef.current.stop();
        } catch {
          // ignore
        }
        zxingControlsRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen, hasDetector, onDetected, onClose]);

  function handleManualSubmit(e) {
    e.preventDefault();
    if (!manualCode.trim()) return;
    onDetected(manualCode.trim());
    setManualCode('');
    onClose();
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60">
                  <ScanBarcode className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {tr('Scan Barcode')}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {tr('Hold the barcode still in front of the camera')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Camera Viewport */}
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-slate-900 mb-4 flex items-center justify-center">
              {cameraError ? (
                <div className="p-5 text-center text-slate-300 space-y-2">
                  <Camera className="h-9 w-9 mx-auto text-slate-500" />
                  <p className="text-xs leading-relaxed">{cameraError}</p>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="h-full w-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-36 w-56 rounded-2xl border-2 border-teal-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]">
                      <div className="h-0.5 w-full bg-teal-400/80 animate-pulse mt-16" />
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Manual Barcode Input */}
            <form onSubmit={handleManualSubmit} className="flex gap-2 mb-4">
              <div className="relative flex-1">
                <Keyboard className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder={tr('Or type the barcode number')}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-700"
              >
                {tr('Add')}
              </button>
            </form>

            {/* Quick Catalog Test Scan */}
            {sampleProducts.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1">
                  <Zap className="h-3.5 w-3.5 text-amber-500" />
                  {tr('Or choose a product')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {sampleProducts.slice(0, 4).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onDetected(p.barcode);
                        onClose();
                      }}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-teal-50 hover:border-teal-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {p.emoji} {p.name.split(' ').slice(0, 2).join(' ')}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
