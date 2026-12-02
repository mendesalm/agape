import asyncio
import os
import sys
import unittest

# Garante que backend/ esteja no sys.path e usa SQLite em memória para os testes
BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost:5432/test")
os.environ.setdefault("MOCK_PAYMENT", "true")

from app.services.realtime_bus import RealtimeBus
from app.services.payment_provider import MockPaymentProvider
from app.core.security import obter_hash_senha, verificar_senha, criar_token_acesso, decodificar_token_acesso
from app.core.datetime_utils import utc_now
from app.core.qr_utils import extrair_referencia_qr_cliente
from app.api.routers.comanda_router import ClienteCadastroAgapeRequest
from app.api.routers.checkout_router import IniciarPagamentoRequest
from app.api.routers.cartao_router import _normalizar_prefixo_lote, GerarLoteCartoesRequest
from pydantic import ValidationError


class TestCoreFlows(unittest.IsolatedAsyncioTestCase):
    async def test_realtime_bus_pub_sub_isolamento_tenant(self):
        bus = RealtimeBus()
        q1 = bus.subscribe(1)
        q2 = bus.subscribe(2)

        await bus.publish(1, "PAYMENT_UPDATE", {"intent_id": 10, "status": "APPROVED"})
        msg1 = await asyncio.wait_for(q1.get(), timeout=1.0)
        self.assertEqual(msg1["event"], "PAYMENT_UPDATE")
        self.assertIn("APPROVED", msg1["data"])
        self.assertTrue(q2.empty())

        bus.unsubscribe(1, q1)
        bus.unsubscribe(2, q2)

    async def test_mock_payment_provider_point_e_pix(self):
        prov = MockPaymentProvider()
        res_point = await prov.criar_cobranca_point(
            valor=42.5,
            device_id="POINT-DEV-1",
            external_reference="CMD:10",
            idempotency_key="idem-point-1",
            descricao="Comanda #10",
        )
        self.assertEqual(res_point.provider, "mock")
        self.assertEqual(res_point.status, "PENDING")
        self.assertTrue((res_point.external_id or "").startswith("MOCK-POINT-"))

        res_pix = await prov.criar_cobranca_pix(
            valor=19.9,
            external_reference="CMD:11",
            idempotency_key="idem-pix-1",
            descricao="Comanda #11",
            email_pagador="irmao@e-sigma.app",
        )
        self.assertEqual(res_pix.provider, "mock")
        self.assertIn("br.gov.bcb.pix", res_pix.qr_code_pix or "")

    async def test_security_hash_e_jwt_roundtrip(self):
        h = obter_hash_senha("SenhaForte@2026")
        self.assertTrue(verificar_senha("SenhaForte@2026", h))
        self.assertFalse(verificar_senha("SenhaErrada", h))

        token = criar_token_acesso({"sub": "3", "tenant_id": 1, "cargo": "SUPERADMIN"})
        payload = decodificar_token_acesso(token)
        self.assertEqual(payload["sub"], "3")
        self.assertEqual(payload["cargo"], "SUPERADMIN")

    async def test_schema_cliente_aceita_cim_ou_cpf_isolados(self):
        req_cim = ClienteCadastroAgapeRequest(
            nome="Irmão Teste",
            email="teste@e-sigma.app",
            cim="272875",
        )
        self.assertEqual(req_cim.cim, "272875")
        self.assertIsNone(req_cim.cpf)

        req_cpf = ClienteCadastroAgapeRequest(
            nome="Convidado Teste",
            email="convidado@e-sigma.app",
            cpf="12345678901",
            tipo_consumidor="CONVIDADO_NAO_MACOM",
        )
        self.assertEqual(req_cpf.cpf, "12345678901")
        self.assertIsNone(req_cpf.cim)

    async def test_utc_now_naive_e_iniciar_pagamento_schema(self):
        agora = utc_now()
        self.assertIsNone(agora.tzinfo)

        req_pag = IniciarPagamentoRequest(
            comanda_id=10,
            cliente_id=5,
            modo_pagamento="POINT_SMART_2",
            valor=55.0,
            idempotency_key="idem-test-123",
        )
        self.assertEqual(req_pag.modo_pagamento, "POINT_SMART_2")
        self.assertEqual(req_pag.valor, 55.0)

        with self.assertRaises(ValidationError):
            ClienteCadastroAgapeRequest(nome="A", email="x")

    async def test_extrair_referencia_qr_cliente_padrao_e_legado(self):
        self.assertEqual(extrair_referencia_qr_cliente("USR-14"), (14, None, "14"))
        self.assertEqual(extrair_referencia_qr_cliente("CMD-104"), (None, 104, "104"))
        self.assertEqual(extrair_referencia_qr_cliente("AGAPE:CLI:14:272875"), (14, None, "14"))
        self.assertEqual(extrair_referencia_qr_cliente("TAVERNA:CLI:7"), (7, None, "7"))
        self.assertEqual(extrair_referencia_qr_cliente("AGAPE:CLIENTE:123456"), (None, None, "123456"))

    async def test_gerador_lote_cartoes_prefixo_e_schema(self):
        self.assertEqual(_normalizar_prefixo_lote(" cmd: "), "CMD")
        self.assertEqual(_normalizar_prefixo_lote("crg-t1"), "CRG-T1")
        req = GerarLoteCartoesRequest(quantidade=200, prefixo="CMD")
        self.assertEqual(req.quantidade, 200)
        with self.assertRaises(ValidationError):
            GerarLoteCartoesRequest(quantidade=501, prefixo="CMD")


if __name__ == "__main__":
    unittest.main()
