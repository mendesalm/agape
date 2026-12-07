import { useEffect, useRef } from 'react';
import { isDispositivoNativo } from '../utils/dispositivoNativo';

/**
 * Mantém a tela do dispositivo acesa usando a Screen Wake Lock API (navegador / PWA),
 * reativando automaticamente ao retornar para a aba ou na primeira interação do usuário.
 */
export function useWakeLock(ativo = true) {
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    if (!ativo || typeof window === 'undefined' || isDispositivoNativo) return;
    if (!('wakeLock' in navigator)) return;

    let cancelado = false;

    const solicitarWakeLock = async () => {
      if (cancelado || document.visibilityState !== 'visible') return;
      if (wakeLockRef.current && !wakeLockRef.current.released) return;

      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelado) {
          await sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
      } catch {
        // Alguns navegadores exigem interação prévia ou bateria não crítica; tentará no próximo evento
      }
    };

    const aoMudarVisibilidade = () => {
      if (document.visibilityState === 'visible') {
        solicitarWakeLock();
      }
    };

    const aoInteragir = () => {
      solicitarWakeLock();
    };

    solicitarWakeLock();
    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    window.addEventListener('pointerdown', aoInteragir, { passive: true });

    return () => {
      cancelado = true;
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      window.removeEventListener('pointerdown', aoInteragir);
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        wakeLockRef.current.release().catch(() => {});
      }
      wakeLockRef.current = null;
    };
  }, [ativo]);
}
