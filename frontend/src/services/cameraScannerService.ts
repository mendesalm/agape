import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { getRuntimeConfig } from '../config/runtimeProfile';

export interface ScannerOptions {
  continuous?: boolean;
  vibrateOnScan?: boolean;
}

/**
 * Feedback háptico padronizado ao bipar código (câmera ou USB HID).
 */
export async function emitirFeedbackBip(vibrate = true): Promise<void> {
  if (!vibrate) return;
  try {
    if (Capacitor.isNativePlatform()) {
      await Haptics.impact({ style: ImpactStyle.Medium });
    } else if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(45);
    }
  } catch {
    // Ignora se dispositivo não suportar vibração
  }
}

export function deveUsarScannerNativoMlKit(): boolean {
  const cfg = getRuntimeConfig();
  return Capacitor.isNativePlatform() && !cfg.mockCameraScanner;
}
