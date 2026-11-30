from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, JSON, Text
from sqlalchemy.dialects.postgresql import JSONB
from app.core.database import Base
from app.core.datetime_utils import utc_now


class PagamentoIntencao(Base):
    """Intenção de pagamento idempotente (Point Smart 2, Pix Dinâmico, Carteira, Tap/Link)."""
    __tablename__ = "agape_pagamentos_intencoes"

    id = Column(Integer, primary_key=True, index=True)
    tenant_id = Column(Integer, ForeignKey("agape_estabelecimentos.id"), nullable=False, index=True)
    comanda_id = Column(Integer, ForeignKey("agape_comandas.id"), nullable=True, index=True)
    cliente_id = Column(Integer, ForeignKey("agape_clientes.id"), nullable=True, index=True)

    idempotency_key = Column(String(64), unique=True, nullable=False, index=True)
    provider = Column(String(30), nullable=False)        # 'mercadopago_point', 'mercadopago_pix', 'carteira', 'mock'
    modo_pagamento = Column(String(30), nullable=False)  # 'POINT_SMART_2', 'PIX_DINAMICO', 'CARTEIRA', 'DINHEIRO', 'TAP_LINK'
    valor = Column(Float, nullable=False)
    status = Column(String(20), nullable=False, default="PENDING", index=True)  # PENDING, APPROVED, REJECTED, CANCELLED

    external_id = Column(String(100), nullable=True, index=True)
    device_id = Column(String(80), nullable=True)
    qr_code_pix = Column(Text, nullable=True)
    qr_code_base64 = Column(Text, nullable=True)
    payload_retorno = Column(JSON().with_variant(JSONB, "postgresql"), nullable=True)

    criado_em = Column(DateTime, default=utc_now, nullable=False)
    atualizado_em = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)
