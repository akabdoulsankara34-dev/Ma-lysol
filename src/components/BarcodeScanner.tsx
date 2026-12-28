import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats, CameraDevice } from 'html5-qrcode';
import {
  Camera,
  Flashlight,
  FlashlightOff,
  Keyboard,
  RefreshCw,
  ScanBarcode,
  SwitchCamera,
  AlertTriangle,
  X,
} from 'lucide-react';
import { stripAimAndControlChars } from '../lib/usbBarcodeScanner';

interface BarcodeScannerProps {
  onScan: (decodedText: string) => void;
  onClose: () => void;
  title?: string;
  subtitle?: string;
}

const SUPPORTED_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.QR_CODE,
];

function getFriendlyCameraError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err || '');
  const lower = message.toLowerCase();

  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return "La caméra nécessite une connexion sécurisée (HTTPS). Saisissez le code manuellement ci-dessous.";
  }
  if (lower.includes('notallowederror') || lower.includes('permission') || lower.includes('denied')) {
    return "Accès à la caméra refusé. Autorisez la caméra dans les réglages du navigateur, puis réessayez.";
  }
  if (lower.includes('notfounderror') || lower.includes('no camera') || lower.includes('requested device not found')) {
    return "Aucune caméra détectée sur cet appareil. Utilisez une douchette USB ou la saisie manuelle.";
  }
  if (lower.includes('notreadableerror') || lower.includes('track start') || lower.includes('in use') || lower.includes('could not start')) {
    return "La caméra est déjà utilisée par une autre application. Fermez-la puis réessayez.";
  }
  if (lower.includes('overconstrained')) {
    return "Impossible d'ouvrir cette caméra avec ces paramètres. Essayez de changer de caméra.";
  }
  return "Impossible de démarrer la caméra. Vérifiez les autorisations ou saisissez le code manuellement.";
}

function findRearCameraIndex(devices: CameraDevice[]): number {
  return devices.findIndex((d) =>
    /back|rear|environment|arrière|arriere|main|principal/i.test(d.label)
  );
}

export const BarcodeScanner: React.FC<BarcodeScannerProps> = ({
  onScan,
  onClose,
  title = 'Scanner un Code-barres',
  subtitle = 'Placez le code-barres face à la caméra dans le cadre.',
}) => {
  const rawId = useId();
  const readerId = `barcode-reader-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isMountedRef = useRef(true);
  const isHandledRef = useRef(false);
  const isTransitioningRef = useRef(false);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [activeCameraIndex, setActiveCameraIndex] = useState<number>(0);
  const [status, setStatus] = useState<'initializing' | 'scanning' | 'error'>('initializing');
  const [error, setError] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [manualCode, setManualCode] = useState<string>('');
  const [retryToken, setRetryToken] = useState<number>(0);

  const safeStopScanner = useCallback(async (instance: Html5Qrcode | null) => {
    if (!instance) return;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
    } catch {
      // Ignore stop errors if stream was already released
    }
    try {
      instance.clear();
    } catch {
      // Ignore clear errors on unmounted container
    }
  }, []);

  const handleDecoded = useCallback(
    async (decodedText: string) => {
      if (isHandledRef.current) return;
      const clean = stripAimAndControlChars(decodedText).trim();
      if (!clean) return;

      isHandledRef.current = true;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(60);
        }
      } catch {
        // Ignore vibration failure
      }

      const instance = scannerRef.current;
      scannerRef.current = null;
      await safeStopScanner(instance);
      onScanRef.current(clean);
    },
    [safeStopScanner]
  );

  const handleClose = useCallback(async () => {
    isHandledRef.current = true;
    const instance = scannerRef.current;
    scannerRef.current = null;
    await safeStopScanner(instance);
    onClose();
  }, [onClose, safeStopScanner]);

  useEffect(() => {
    isMountedRef.current = true;
    isHandledRef.current = false;

    const startScanner = async () => {
      if (isTransitioningRef.current) return;
      isTransitioningRef.current = true;

      setStatus('initializing');
      setError('');
      setTorchSupported(false);
      setTorchOn(false);

      // Clean up any previous instance before starting a new one
      if (scannerRef.current) {
        await safeStopScanner(scannerRef.current);
        scannerRef.current = null;
      }

      if (!isMountedRef.current) {
        isTransitioningRef.current = false;
        return;
      }

      const container = document.getElementById(readerId);
      if (!container) {
        isTransitioningRef.current = false;
        return;
      }

      if (!isMountedRef.current) {
        isTransitioningRef.current = false;
        return;
      }

      const html5QrCode = new Html5Qrcode(readerId, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      scannerRef.current = html5QrCode;

      const scanConfig = {
        fps: 12,
        disableFlip: false,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const width = Math.max(160, Math.min(Math.floor(viewfinderWidth * 0.84), 320));
          const height = Math.max(96, Math.min(Math.floor(viewfinderHeight * 0.5), 180));
          return { width, height };
        },
        aspectRatio: 1.333,
      };

      const onSuccess = (decodedText: string) => {
        void handleDecoded(decodedText);
      };

      const onScanFailure = () => {
        // Normal frame-level miss when barcode is not yet readable
      };

      try {
        // Always prefer OS-level rear camera ({ facingMode: 'environment' }) by default.
        // Only pass a specific deviceId when the user explicitly switched cameras.
        const cameraTarget: string | MediaTrackConstraints = selectedCameraId
          ? selectedCameraId
          : { facingMode: 'environment' };

        await html5QrCode.start(
          cameraTarget,
          scanConfig,
          onSuccess,
          onScanFailure
        );

        if (!isMountedRef.current) {
          await safeStopScanner(html5QrCode);
          isTransitioningRef.current = false;
          return;
        }

        setStatus('scanning');

        // Refresh camera list with real labels now that permission is granted
        try {
          const unlockedDevices = await Html5Qrcode.getCameras();
          if (isMountedRef.current && unlockedDevices.length > 0) {
            setCameras(unlockedDevices);
            if (!selectedCameraId) {
              const rearIdx = findRearCameraIndex(unlockedDevices);
              if (rearIdx >= 0) {
                setActiveCameraIndex(rearIdx);
              }
            }
          }
        } catch {
          // Ignore
        }

        // Detect torch/flash capability if supported
        try {
          const caps = html5QrCode.getRunningTrackCameraCapabilities();
          if (isMountedRef.current && caps?.torchFeature?.().isSupported()) {
            setTorchSupported(true);
          }
        } catch {
          // Torch not supported on this device/browser
        }
      } catch (firstErr) {
        // Fallback: try front/default camera if environment constraint failed
        try {
          await html5QrCode.start(
            { facingMode: 'user' },
            scanConfig,
            onSuccess,
            onScanFailure
          );
          if (!isMountedRef.current) {
            await safeStopScanner(html5QrCode);
            isTransitioningRef.current = false;
            return;
          }
          setStatus('scanning');
          try {
            const unlockedDevices = await Html5Qrcode.getCameras();
            if (isMountedRef.current && unlockedDevices.length > 0) {
              setCameras(unlockedDevices);
            }
          } catch {
            // Ignore
          }
        } catch {
          if (isMountedRef.current) {
            setError(getFriendlyCameraError(firstErr));
            setStatus('error');
          }
          await safeStopScanner(html5QrCode);
          if (scannerRef.current === html5QrCode) {
            scannerRef.current = null;
          }
        }
      } finally {
        isTransitioningRef.current = false;
      }
    };

    void startScanner();

    return () => {
      isMountedRef.current = false;
      const instance = scannerRef.current;
      scannerRef.current = null;
      void safeStopScanner(instance);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCameraId, retryToken]);

  const handleToggleTorch = async () => {
    const instance = scannerRef.current;
    if (!instance || !torchSupported) return;
    try {
      const nextState = !torchOn;
      await instance.applyVideoConstraints({
        // @ts-expect-error torch constraint is supported on compatible mobile browsers
        advanced: [{ torch: nextState }],
      });
      setTorchOn(nextState);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleSwitchCamera = () => {
    if (cameras.length <= 1) return;
    const nextIdx = (activeCameraIndex + 1) % cameras.length;
    setActiveCameraIndex(nextIdx);
    setSelectedCameraId(cameras[nextIdx].id);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = stripAimAndControlChars(manualCode).trim();
    if (!clean) return;
    void handleDecoded(clean);
  };

  return (
    <div
      className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-slate-200">
        {/* Header */}
        <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-blue-600/30 text-blue-300 shrink-0">
              <ScanBarcode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm truncate">{title}</h3>
              <p className="text-[11px] text-slate-300 truncate">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClose()}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer shrink-0"
            aria-label="Fermer le scanner"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Camera Viewport */}
        <div className="p-4 space-y-3">
          <div className="relative w-full min-h-[240px] bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center border border-slate-200">
            <div id={readerId} className="w-full [&_video]:w-full [&_video]:object-cover [&_video]:rounded-xl" />

            {status === 'initializing' && (
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center text-white p-4 text-center space-y-2.5">
                <Camera className="h-8 w-8 text-blue-400 animate-pulse" />
                <p className="text-xs font-semibold">Activation de la caméra...</p>
                <p className="text-[11px] text-slate-400">
                  Acceptez la demande d'autorisation si votre navigateur l'affiche.
                </p>
              </div>
            )}

            {status === 'error' && (
              <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center text-white p-5 text-center space-y-3">
                <div className="p-2.5 rounded-full bg-amber-500/20 text-amber-400">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <p className="text-xs leading-relaxed text-slate-200 max-w-xs">{error}</p>
                <button
                  type="button"
                  onClick={() => setRetryToken((t) => t + 1)}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Réessayer la caméra</span>
                </button>
              </div>
            )}

          </div>

          {/* Visible Camera Controls Bar (Torch & Switch Camera) */}
          {status === 'scanning' && (cameras.length > 1 || torchSupported) && (
            <div className="flex items-center justify-center gap-2">
              {cameras.length > 1 && (
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition cursor-pointer"
                >
                  <SwitchCamera className="h-3.5 w-3.5" />
                  <span>Changer de caméra</span>
                </button>
              )}
              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void handleToggleTorch()}
                  className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    torchOn
                      ? 'bg-amber-400 text-slate-900'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                  }`}
                >
                  {torchOn ? <FlashlightOff className="h-3.5 w-3.5" /> : <Flashlight className="h-3.5 w-3.5" />}
                  <span>{torchOn ? 'Éteindre lampe' : 'Allumer lampe'}</span>
                </button>
              )}
            </div>
          )}

          {/* Supported Formats Hint */}
          {status === 'scanning' && (
            <p className="text-[11px] text-slate-500 text-center">
              Maintenez le téléphone stable à 10–20 cm du code-barres (EAN-13, EAN-8, UPC, Code 128, QR).
            </p>
          )}

          {/* Manual Fallback Input */}
          <form onSubmit={handleManualSubmit} className="pt-2 border-t border-slate-100 space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-600 flex items-center space-x-1.5">
              <Keyboard className="h-3.5 w-3.5 text-slate-400" />
              <span>Ou saisir le code-barres manuellement :</span>
            </label>
            <div className="flex items-center space-x-2">
              <input
                type="text"
                inputMode="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Ex: 6181100012345 ou W572"
                className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed shrink-0"
              >
                Valider
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
