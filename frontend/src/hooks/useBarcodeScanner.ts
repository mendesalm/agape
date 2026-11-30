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
  maxInterKeyMs = 55,
  minLength = 4,
  onScan,
}: UseBarcodeScannerOptions) {
  const bufferRef = useRef('');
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
        bufferRef.current = '';
        if (codigo.length >= minLength && delta <= maxInterKeyMs * 2) {
          if (isInput) e.preventDefault();
          const nowMs = Date.now();
          // Debounce contra leitura dupla acidental no mesmo segundo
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
          // Se o usuário está digitando devagar dentro de um input, não captura como scanner
          bufferRef.current = isInput ? '' : e.key;
        } else {
          bufferRef.current += e.key;
        }
        lastKeyTimeRef.current = now;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled, maxInterKeyMs, minLength]);
}
