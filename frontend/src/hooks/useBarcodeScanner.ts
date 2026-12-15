import { useEffect, useRef } from 'react';
import { parseBarcode, type BarcodeAction } from '../services/barcodeRouter';

interface UseBarcodeScannerOptions {
  enabled?: boolean;
  maxInterKeyMs?: number;
  minLength?: number;
  onScan: (action: BarcodeAction) => void;
}

/**
 * Hook global para leitor de código de barras USB HID (ex: Tomate MDK-104).
 * Diferencia leituras de scanner (< 50ms entre teclas terminadas em Enter)
 * de digitação humana comum em campos de texto.
 */
export function useBarcodeScanner({
  enabled = true,
  maxInterKeyMs = 140,
  minLength = 4,
  onScan,
}: UseBarcodeScannerOptions) {
  const bufferRef = useRef('');
  const fastCountRef = useRef(0);
  const lastKeyTimeRef = useRef(0);
  const lastDispatchedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const now = performance.now();
      const delta = now - lastKeyTimeRef.current;

      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Enter') {
        const codigo = bufferRef.current.trim();
        const fastCount = fastCountRef.current;
        bufferRef.current = '';
        fastCountRef.current = 0;

        // Exige sequência rápida contínua quando o foco está em um input para não bloquear digitação humana
        const isScannerBurst =
          codigo.length >= minLength &&
          delta <= maxInterKeyMs * 2 &&
          (!isInput || fastCount >= minLength - 1);

        if (isScannerBurst) {
          if (isInput) {
            e.preventDefault();
            // Limpa o texto que o leitor acabou de injetar no input focado
            if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
              const nativeSetter = Object.getOwnPropertyDescriptor(
                Object.getPrototypeOf(target),
                'value'
              )?.set;
              nativeSetter?.call(target, '');
              target.dispatchEvent(new Event('input', { bubbles: true }));
            }
          }
          const nowMs = Date.now();
          if (
            lastDispatchedRef.current.code === codigo &&
            nowMs - lastDispatchedRef.current.at < 700
          ) {
            return;
          }
          lastDispatchedRef.current = { code: codigo, at: nowMs };
          onScanRef.current(parseBarcode(codigo));
        }
        return;
      }

      if (e.key.length === 1) {
        if (delta > maxInterKeyMs) {
          bufferRef.current = e.key;
          fastCountRef.current = 0;
        } else {
          bufferRef.current += e.key;
          fastCountRef.current += 1;
        }
        lastKeyTimeRef.current = now;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled, maxInterKeyMs, minLength]);
}
