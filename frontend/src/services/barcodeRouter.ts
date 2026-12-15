export const PREFIXOS_COMANDA_ENUM = [
  { value: 'CMD', label: 'CMD — Comanda Genérica (Padrão)' },
  { value: 'TAVERNA', label: 'TAVERNA — Cartão Taverna 33' },
  { value: 'USR', label: 'USR — Credencial de Usuário' },
  { value: 'BARIX', label: 'BARIX — Cartão Barix' },
  { value: 'BIPFY', label: 'BIPFY — Cartão BipFy' },
] as const;

export type PrefixoComandaEnum = (typeof PREFIXOS_COMANDA_ENUM)[number]['value'];

export type BarcodeAction =
  | { kind: 'CLIENT_OR_COMANDA'; raw: string; code: string }
  | { kind: 'OPERATOR_ACTION'; raw: string; code: string }
  | { kind: 'PRE_ORDER'; raw: string; code: string }
  | { kind: 'PRODUCT'; raw: string; code: string }
  | { kind: 'ADMIN_ACTION'; raw: string; action: 'MENU' | 'ESTOQUE' | 'REIMPRIMIR' | 'UNKNOWN' }
  | { kind: 'UNKNOWN'; raw: string; code: string };

/**
 * Roteador unificado de códigos de barras e QR Codes (USB HID ou Câmera).
 * Mantém retrocompatibilidade com QR Codes legados (AGAPE:CLI:*, TAVERNA:CLI:*, BIPFY:*)
 * e suporta o padrão oficial alfanumérico (CMD-*, USR-*, PRD-*, ADM-*, EAN-8/13/UPC).
 */
export function parseBarcode(rawInput: string): BarcodeAction {
  const raw = (rawInput || '').trim();
  const upper = raw.toUpperCase();

  if (!raw) {
    return { kind: 'UNKNOWN', raw, code: '' };
  }

  // 1. Ações administrativas (ADM-*)
  if (upper.startsWith('ADM-')) {
    const sufixo = upper.slice(4);
    if (sufixo.includes('MENU')) return { kind: 'ADMIN_ACTION', raw, action: 'MENU' };
    if (sufixo.includes('ESTOQUE') || sufixo.includes('INV')) {
      return { kind: 'ADMIN_ACTION', raw, action: 'ESTOQUE' };
    }
    if (sufixo.includes('REIMP') || sufixo.includes('PRINT')) {
      return { kind: 'ADMIN_ACTION', raw, action: 'REIMPRIMIR' };
    }
    return { kind: 'ADMIN_ACTION', raw, action: 'UNKNOWN' };
  }

  // 2. Crachá do Operador (OPR-*) e Pré-Pedido Smartphone (PED-*)
  if (upper.startsWith('OPR-')) {
    return { kind: 'OPERATOR_ACTION', raw, code: raw };
  }
  if (upper.startsWith('PED-')) {
    return { kind: 'PRE_ORDER', raw, code: upper };
  }

  // 3. Cliente / Comanda (CMD-*, USR-* ou legados AGAPE:CLI:*, TAVERNA:CLI:*, BIPFY:*)
  if (
    upper.startsWith('CMD-') ||
    upper.startsWith('USR-') ||
    upper.startsWith('AGAPE:') ||
    upper.startsWith('TAVERNA:') ||
    upper.startsWith('TAVERNA-') ||
    upper.startsWith('BIPFY:') ||
    upper.startsWith('BIPFY-') ||
    upper.startsWith('BARIX:') ||
    upper.startsWith('BARIX-')
  ) {
    return { kind: 'CLIENT_OR_COMANDA', raw, code: raw };
  }

  // 3. Produto (PRD-* ou EAN-8 / EAN-13 / UPC numérico de 8 a 14 dígitos)
  if (upper.startsWith('PRD-')) {
    return { kind: 'PRODUCT', raw, code: raw.slice(4).trim() || raw };
  }
  if (/^\d{8,14}$/.test(raw)) {
    return { kind: 'PRODUCT', raw, code: raw };
  }

  return { kind: 'UNKNOWN', raw, code: raw };
}
