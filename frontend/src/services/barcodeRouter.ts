export const PREFIXOS_COMANDA_ENUM = [
  { value: 'CMD', label: 'CMD — Comanda Genérica (Padrão)' },
  { value: 'USR', label: 'USR — Credencial de Usuário' },
] as const;

export type PrefixoComandaEnum = (typeof PREFIXOS_COMANDA_ENUM)[number]['value'];

export type BarcodeAction =
  | { kind: 'CLIENT_OR_COMANDA'; raw: string; code: string; trigrama?: string }
  | { kind: 'OPERATOR_ACTION'; role: 'OPR' | 'SPV'; raw: string; code: string; trigrama?: string }
  | { kind: 'PRE_ORDER'; raw: string; code: string; trigrama?: string }
  | { kind: 'PRODUCT'; raw: string; code: string; trigrama?: string }
  | { kind: 'ADMIN_ACTION'; raw: string; action: 'MENU' | 'ESTOQUE' | 'REIMPRIMIR' | 'UNKNOWN'; trigrama?: string }
  | { kind: 'UNKNOWN'; raw: string; code: string };

const TIPOS_ENCADEADOS = new Set(['CMD', 'USR', 'OPR', 'SPV', 'PRD', 'PED', 'ADM']);

/**
 * Roteador unificado de códigos de barras e QR Codes (USB HID ou Câmera).
 * Suporta o padrão encadeado multitenant `[TRIGRAMA]-[TIPO]-[NÚMERO/TOKEN]`
 * (ex.: `T33-CMD-0001`, `JPJ-OPR-A1B2C3D4`, `T33-SPV-A1B2C3D4`),
 * além dos prefixos diretos (`CMD-*`, `USR-*`, `OPR-*`, `SPV-*`, `PED-*`, `PRD-*`, `ADM-*`) e legados.
 */
export function parseBarcode(rawInput: string): BarcodeAction {
  const raw = (rawInput || '').trim();
  const upper = raw.toUpperCase();

  if (!raw) {
    return { kind: 'UNKNOWN', raw, code: '' };
  }

  // Extrai trigrama caso siga o padrão [TRIGRAMA]-[TIPO]-[RESTO]
  const partes = upper.split('-');
  let trigrama: string | undefined;
  let tipo = '';
  let restoUpper = '';
  let restoRaw = raw;

  if (partes.length >= 3 && partes[0].length >= 2 && partes[0].length <= 6 && TIPOS_ENCADEADOS.has(partes[1])) {
    trigrama = partes[0];
    tipo = partes[1];
    restoUpper = partes.slice(2).join('-');
    const idxSegundoHifen = raw.indexOf('-', raw.indexOf('-') + 1);
    restoRaw = idxSegundoHifen >= 0 ? raw.slice(idxSegundoHifen + 1).trim() : raw;
  } else if (partes.length >= 2 && TIPOS_ENCADEADOS.has(partes[0])) {
    tipo = partes[0];
    restoUpper = partes.slice(1).join('-');
    const idxHifen = raw.indexOf('-');
    restoRaw = idxHifen >= 0 ? raw.slice(idxHifen + 1).trim() : raw;
  }

  // 1. Ações administrativas (ADM-* ou [TRI]-ADM-*)
  if (tipo === 'ADM') {
    if (restoUpper.includes('MENU')) return { kind: 'ADMIN_ACTION', raw, action: 'MENU', trigrama };
    if (restoUpper.includes('ESTOQUE') || restoUpper.includes('INV')) {
      return { kind: 'ADMIN_ACTION', raw, action: 'ESTOQUE', trigrama };
    }
    if (restoUpper.includes('REIMP') || restoUpper.includes('PRINT')) {
      return { kind: 'ADMIN_ACTION', raw, action: 'REIMPRIMIR', trigrama };
    }
    return { kind: 'ADMIN_ACTION', raw, action: 'UNKNOWN', trigrama };
  }

  // 2. Crachá do Operador / Supervisor (OPR-*, SPV-* ou [TRI]-OPR-*, [TRI]-SPV-*)
  if (tipo === 'OPR' || tipo === 'SPV') {
    return {
      kind: 'OPERATOR_ACTION',
      role: tipo === 'SPV' ? 'SPV' : 'OPR',
      raw,
      code: raw,
      trigrama,
    };
  }

  // 3. Pré-Pedido Smartphone (PED-* ou [TRI]-PED-*)
  if (tipo === 'PED') {
    return { kind: 'PRE_ORDER', raw, code: upper, trigrama };
  }

  // 4. Cliente / Comanda (CMD-*, USR-*, [TRI]-CMD-*, [TRI]-USR-* ou legados)
  if (
    tipo === 'CMD' ||
    tipo === 'USR' ||
    upper.startsWith('AGAPE:') ||
    upper.startsWith('TAVERNA:') ||
    upper.startsWith('TAVERNA-') ||
    upper.startsWith('BIPFY:') ||
    upper.startsWith('BIPFY-') ||
    upper.startsWith('BARIX:') ||
    upper.startsWith('BARIX-')
  ) {
    return { kind: 'CLIENT_OR_COMANDA', raw, code: raw, trigrama };
  }

  // 5. Produto (PRD-*, [TRI]-PRD-* ou EAN-8 / EAN-13 / UPC numérico de 8 a 14 dígitos)
  if (tipo === 'PRD') {
    return { kind: 'PRODUCT', raw, code: restoRaw || raw, trigrama };
  }
  if (/^\d{8,14}$/.test(raw)) {
    return { kind: 'PRODUCT', raw, code: raw };
  }

  return { kind: 'UNKNOWN', raw, code: raw };
}
