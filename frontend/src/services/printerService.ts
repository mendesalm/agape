import { Capacitor, registerPlugin } from '@capacitor/core';
import { getRuntimeConfig } from '../config/runtimeProfile';

export interface ReceiptItem {
  nome: string;
  quantidade: number;
  valorUnitario: number;
  subtotal: number;
}

export interface ReceiptPayload {
  lojaNome: string;
  comandaId: number;
  clienteNome: string;
  retiranteNome?: string;
  itens: ReceiptItem[];
  total: number;
  formaPagamento: string;
  dataHora: string;
}

interface ThermalPrinterPlugin {
  printReceiptUsb(options: { payload: ReceiptPayload; codepage?: 'CP860' | 'CP850' }): Promise<{ ok: boolean; bytesSent: number }>;
  printReceiptTcp(options: { host: string; port?: number; payload: ReceiptPayload }): Promise<{ ok: boolean }>;
  getUsbPrinterStatus(): Promise<{ connected: boolean; deviceName?: string; hasPermission: boolean }>;
}

const ThermalPrinter = registerPlugin<ThermalPrinterPlugin>('ThermalPrinter');

/**
 * Envia comprovante para impressora térmica Coibeu 8360 via USB OTG (KIOSK_TABLET)
 * ou TCP/IP 9100 (opcional no STANDALONE_MOBILE). Em navegador/dev usa modo mock.
 */
export async function imprimirCupomSilencioso(
  payload: ReceiptPayload,
  tcpHost?: string | null
): Promise<{ printedSilently: boolean; mocked?: boolean }> {
  const cfg = getRuntimeConfig();

  if (!Capacitor.isNativePlatform() || cfg.mockPrinter) {
    console.info('[MOCK_PRINTER] Cupom térmico ESC/POS:', payload);
    return { printedSilently: false, mocked: true };
  }

  try {
    if (cfg.profile === 'KIOSK_TABLET') {
      const res = await ThermalPrinter.printReceiptUsb({ payload, codepage: 'CP850' });
      return { printedSilently: Boolean(res?.ok) };
    }
    if (tcpHost) {
      const res = await ThermalPrinter.printReceiptTcp({ host: tcpHost, port: 9100, payload });
      return { printedSilently: Boolean(res?.ok) };
    }
  } catch (err) {
    console.warn('Falha na impressão silenciosa nativa:', err);
  }
  return { printedSilently: false };
}
