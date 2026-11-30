import asyncio
import json
import uuid
import urllib.request
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Dict, Optional

from sqlalchemy.future import select

from app.core.config import config
from app.core.database import SessionLocal
from app.core.logger import logger
from app.models.comanda import Comanda, StatusComanda
from app.models.pagamento import PagamentoIntencao
from app.services.realtime_bus import realtime_bus
from app.core.datetime_utils import utc_now


@dataclass
class PaymentIntentResult:
    provider: str
    status: str  # PENDING | APPROVED | REJECTED
    external_id: Optional[str] = None
    qr_code_pix: Optional[str] = None
    qr_code_base64: Optional[str] = None
    raw_payload: Optional[Dict[str, Any]] = None


class BasePaymentProvider(ABC):
    @abstractmethod
    async def criar_cobranca_point(
        self,
        valor: float,
        device_id: str,
        external_reference: str,
        idempotency_key: str,
        descricao: str,
    ) -> PaymentIntentResult:
        ...

    @abstractmethod
    async def criar_cobranca_pix(
        self,
        valor: float,
        external_reference: str,
        idempotency_key: str,
        descricao: str,
        email_pagador: str,
    ) -> PaymentIntentResult:
        ...


class MockPaymentProvider(BasePaymentProvider):
    """Adaptador mockado para desenvolvimento sem maquininha física / credenciais MP."""

    async def criar_cobranca_point(
        self,
        valor: float,
        device_id: str,
        external_reference: str,
        idempotency_key: str,
        descricao: str,
    ) -> PaymentIntentResult:
        ext_id = f"MOCK-POINT-{uuid.uuid4().hex[:10].upper()}"
        return PaymentIntentResult(
            provider="mock",
            status="PENDING",
            external_id=ext_id,
            raw_payload={"mock": True, "device_id": device_id, "valor": valor, "descricao": descricao},
        )

    async def criar_cobranca_pix(
        self,
        valor: float,
        external_reference: str,
        idempotency_key: str,
        descricao: str,
        email_pagador: str,
    ) -> PaymentIntentResult:
        ext_id = f"MOCK-PIX-{uuid.uuid4().hex[:10].upper()}"
        emv = (
            f"00020126580014br.gov.bcb.pix0136taverna-{external_reference}@e-sigma.app"
            f"520400005303986540{valor:.2f}5802BR5913TAVERNA BAR6008BRASILIA62070503***6304MOCK"
        )
        return PaymentIntentResult(
            provider="mock",
            status="PENDING",
            external_id=ext_id,
            qr_code_pix=emv,
            raw_payload={"mock": True, "valor": valor, "email": email_pagador},
        )


class MercadoPagoProvider(BasePaymentProvider):
    """Integração oficial Mercado Pago (Point Smart 2 API + Pix v1/payments)."""

    def __init__(self, access_token: str) -> None:
        self.access_token = access_token

    def _post(self, url: str, body: Dict[str, Any], idempotency_key: str) -> Dict[str, Any]:
        req = urllib.request.Request(
            url,
            data=json.dumps(body).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {self.access_token}",
                "Content-Type": "application/json",
                "X-Idempotency-Key": idempotency_key,
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            return json.loads(resp.read().decode("utf-8"))

    async def criar_cobranca_point(
        self,
        valor: float,
        device_id: str,
        external_reference: str,
        idempotency_key: str,
        descricao: str,
    ) -> PaymentIntentResult:
        url = f"https://api.mercadopago.com/point/integration-api/devices/{device_id}/payment-intents"
        body = {
            "amount": int(round(valor * 100)),
            "description": descricao[:60],
            "additional_info": {
                "external_reference": external_reference,
                "print_on_terminal": False,
            },
        }
        data = await asyncio.to_thread(self._post, url, body, idempotency_key)
        return PaymentIntentResult(
            provider="mercadopago_point",
            status="PENDING",
            external_id=str(data.get("id") or ""),
            raw_payload=data,
        )

    async def criar_cobranca_pix(
        self,
        valor: float,
        external_reference: str,
        idempotency_key: str,
        descricao: str,
        email_pagador: str,
    ) -> PaymentIntentResult:
        url = "https://api.mercadopago.com/v1/payments"
        body = {
            "transaction_amount": round(float(valor), 2),
            "description": descricao[:80],
            "payment_method_id": "pix",
            "external_reference": external_reference,
            "payer": {"email": email_pagador or "cliente@taverna.e-sigma.app"},
        }
        data = await asyncio.to_thread(self._post, url, body, idempotency_key)
        poi = (data.get("point_of_interaction") or {}).get("transaction_data") or {}
        return PaymentIntentResult(
            provider="mercadopago_pix",
            status="PENDING",
            external_id=str(data.get("id") or ""),
            qr_code_pix=poi.get("qr_code"),
            qr_code_base64=poi.get("qr_code_base64"),
            raw_payload=data,
        )


def get_payment_provider() -> BasePaymentProvider:
    if config.MOCK_PAYMENT or not config.MERCADOPAGO_ACCESS_TOKEN:
        return MockPaymentProvider()
    return MercadoPagoProvider(config.MERCADOPAGO_ACCESS_TOKEN)


async def confirmar_intencao_pagamento(
    intent_id: int,
    status_final: str = "APPROVED",
    external_id: Optional[str] = None,
) -> None:
    """Atualiza status da intenção, fecha comanda associada (se aberta) e notifica via SSE."""
    async with SessionLocal() as db:
        res = await db.execute(select(PagamentoIntencao).where(PagamentoIntencao.id == intent_id))
        intent = res.scalars().first()
        if not intent:
            return
        if intent.status == "APPROVED":
            return

        intent.status = status_final
        if external_id:
            intent.external_id = external_id
        intent.atualizado_em = utc_now()

        if status_final == "APPROVED" and intent.comanda_id:
            res_cmd = await db.execute(select(Comanda).where(Comanda.id == intent.comanda_id))
            comanda = res_cmd.scalars().first()
            if comanda and comanda.status == StatusComanda.ABERTA:
                comanda.status = StatusComanda.FECHADA
                comanda.forma_pagamento = intent.modo_pagamento.lower()
                comanda.valor_total = intent.valor
                comanda.data_fechamento = utc_now()

        await db.commit()

        await realtime_bus.publish(
            intent.tenant_id,
            "PAYMENT_UPDATE",
            {
                "intent_id": intent.id,
                "comanda_id": intent.comanda_id,
                "cliente_id": intent.cliente_id,
                "status": intent.status,
                "modo_pagamento": intent.modo_pagamento,
                "valor": intent.valor,
            },
        )
        if status_final == "APPROVED" and intent.comanda_id:
            await realtime_bus.publish(
                intent.tenant_id,
                "COMANDA_UPDATE",
                {"comanda_id": intent.comanda_id, "status": "FECHADA"},
            )


async def agendar_confirmacao_mock(intent_id: int, delay_seconds: float = 2.5) -> None:
    """Simula confirmação automática via Webhook no modo MOCK_PAYMENT=true."""
    try:
        await asyncio.sleep(delay_seconds)
        await confirmar_intencao_pagamento(intent_id, status_final="APPROVED")
    except Exception as exc:
        logger.warning(f"Falha ao simular confirmação mock do pagamento #{intent_id}: {exc}")
