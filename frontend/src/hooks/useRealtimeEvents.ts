import { useEffect, useRef } from 'react';
import { api } from '../services/api';

export interface RealtimeEventPayload {
  type: string;
  data: Record<string, any>;
}

interface UseRealtimeEventsOptions {
  enabled?: boolean;
  onEvent: (event: RealtimeEventPayload) => void;
  fallbackPollMs?: number;
  onFallbackPoll?: () => void;
}

/**
 * Conecta no canal Server-Sent Events (SSE) `/realtime/stream` do backend.
 * Inclui reconexão automática nativa do EventSource e polling de fallback opcional.
 */
export function useRealtimeEvents({
  enabled = true,
  onEvent,
  fallbackPollMs = 0,
  onFallbackPoll,
}: UseRealtimeEventsOptions) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const onPollRef = useRef(onFallbackPoll);
  onPollRef.current = onFallbackPoll;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const token =
      localStorage.getItem('@Barix:token') ||
      localStorage.getItem('token') ||
      localStorage.getItem('bipfy_token') ||
      '';
    if (!token) return;

    const baseUrl = (api.defaults.baseURL || '/api').replace(/\/$/, '');
    const tenantId = localStorage.getItem('@Barix:tenant_id') || localStorage.getItem('@Barix:ambito_tenant_id') || '';
    const params = new URLSearchParams({ token });
    if (tenantId) params.set('tenant_id', tenantId);

    const url = `${baseUrl}/realtime/stream?${params.toString()}`;
    const es = new EventSource(url);

    const handleMsg = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data);
        onEventRef.current({ type: parsed.type || ev.type, data: parsed.data || parsed });
      } catch {
        // Ignora keep-alive ou payload não JSON
      }
    };

    es.addEventListener('PAYMENT_UPDATE', handleMsg);
    es.addEventListener('COMANDA_UPDATE', handleMsg);
    es.addEventListener('ESTOQUE_ALERTA', handleMsg);

    let pollTimer: number | undefined;
    if (fallbackPollMs > 0 && onPollRef.current) {
      pollTimer = window.setInterval(() => {
        onPollRef.current?.();
      }, fallbackPollMs);
    }

    return () => {
      es.close();
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [enabled, fallbackPollMs]);
}
