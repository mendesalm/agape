from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, JSON, Text
from sqlalchemy.dialects.postgresql import JSONB
from app.core.database import Base
from app.core.datetime_utils import utc_now


class LogEvento(Base):
    """
    Trilha de auditoria imutável de eventos técnicos, operacionais e financeiros
    (incluindo tentativas falhas) no Totem, Smartphone e Backend.
    """
    __tablename__ = "agape_logs_eventos"

    id = Column(Integer, primary_key=True, index=True)
    tenant_id = Column(Integer, ForeignKey("agape_estabelecimentos.id"), nullable=True, index=True)
    criado_em = Column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)

    categoria = Column(String(20), nullable=False, default="OPERACIONAL", index=True)  # TECNICO | FINANCEIRO | OPERACIONAL
    tipo_evento = Column(String(60), nullable=False, index=True)
    status = Column(String(20), nullable=False, default="SUCESSO", index=True)  # SUCESSO | FALHA | ALERTA

    operador_id = Column(Integer, ForeignKey("agape_usuarios.id"), nullable=True, index=True)
    cliente_id = Column(Integer, ForeignKey("agape_clientes.id"), nullable=True, index=True)
    comanda_id = Column(Integer, ForeignKey("agape_comandas.id"), nullable=True, index=True)

    codigo_lido = Column(String(120), nullable=True)
    mensagem = Column(Text, nullable=False)
    detalhes = Column(JSON().with_variant(JSONB, "postgresql"), nullable=True)
