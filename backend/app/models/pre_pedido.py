from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, JSON
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from app.core.database import Base
from app.core.datetime_utils import utc_now


class PrePedido(Base):
    """
    Pré-pedido gerado no smartphone do cliente (QR Code PED-*).
    Pode ser criado como PENDENTE (para lançar na comanda no balcão)
    ou PAGO (pagamento antecipado no smartphone para retirada expressa).
    """
    __tablename__ = "agape_pre_pedidos"

    id = Column(Integer, primary_key=True, index=True)
    tenant_id = Column(Integer, ForeignKey("agape_estabelecimentos.id"), nullable=False, index=True)
    cliente_id = Column(Integer, ForeignKey("agape_clientes.id"), nullable=False, index=True)
    codigo_qr = Column(String(40), unique=True, index=True, nullable=False)

    itens = Column(JSON().with_variant(JSONB, "postgresql"), nullable=False, default=list)
    total = Column(Float, nullable=False, default=0.0)
    status = Column(String(20), nullable=False, default="PENDENTE", index=True)  # PENDENTE, PAGO, CONFIRMADO, EXPIRADO, CANCELADO
    forma_pagamento = Column(String(30), nullable=True)  # pix, carteira

    operador_id = Column(Integer, ForeignKey("agape_usuarios.id"), nullable=True)
    comanda_id = Column(Integer, ForeignKey("agape_comandas.id"), nullable=True)

    criado_em = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    expira_em = Column(DateTime(timezone=True), nullable=False)
    confirmado_em = Column(DateTime(timezone=True), nullable=True)

    cliente = relationship("Cliente")
    operador = relationship("Usuario")
