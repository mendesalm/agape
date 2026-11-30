import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseBarcode } from './barcodeRouter.ts';

describe('barcodeRouter.parseBarcode', () => {
  it('identifica prefixos CMD-* e USR-* como cliente/comanda', () => {
    assert.deepEqual(parseBarcode('CMD-104'), {
      kind: 'CLIENT_OR_COMANDA',
      raw: 'CMD-104',
      code: 'CMD-104',
    });
    assert.deepEqual(parseBarcode('usr-99'), {
      kind: 'CLIENT_OR_COMANDA',
      raw: 'usr-99',
      code: 'usr-99',
    });
  });

  it('mantém retrocompatibilidade com QR Codes legados AGAPE:CLI:* e TAVERNA:CLI:*', () => {
    const leg = parseBarcode('AGAPE:CLI:14:272875');
    assert.equal(leg.kind, 'CLIENT_OR_COMANDA');
    const tav = parseBarcode('TAVERNA:CLI:7');
    assert.equal(tav.kind, 'CLIENT_OR_COMANDA');
  });

  it('identifica PRD-* e códigos EAN-8/EAN-13 numéricos como produto', () => {
    assert.deepEqual(parseBarcode('PRD-402'), {
      kind: 'PRODUCT',
      raw: 'PRD-402',
      code: '402',
    });
    assert.deepEqual(parseBarcode('7891000100103'), {
      kind: 'PRODUCT',
      raw: '7891000100103',
      code: '7891000100103',
    });
  });

  it('identifica ações administrativas ADM-*', () => {
    assert.deepEqual(parseBarcode('ADM-ESTOQUE'), {
      kind: 'ADMIN_ACTION',
      raw: 'ADM-ESTOQUE',
      action: 'ESTOQUE',
    });
    assert.deepEqual(parseBarcode('ADM-MENU'), {
      kind: 'ADMIN_ACTION',
      raw: 'ADM-MENU',
      action: 'MENU',
    });
  });

  it('retorna UNKNOWN para entradas vazias ou códigos curtos desconhecidos', () => {
    assert.equal(parseBarcode('').kind, 'UNKNOWN');
    assert.equal(parseBarcode('12345').kind, 'UNKNOWN');
  });
});
