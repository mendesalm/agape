from datetime import datetime
from typing import Any, List, Optional
from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.database import obter_sessao
from app.api.dependencias import obter_usuario_logado
from app.models.usuario import Usuario
from app.models.log_evento import LogEvento
from app.services.audit_log_service import registrar_evento_log

router = APIRouter(prefix="/auditoria-eventos", tags=["Logs & Auditoria Técnica/Financeira"])


class RegistrarLogEventoRequest(BaseModel):
    categoria: str = Field(default="TECNICO", pattern="^(TECNICO|FINANCEIRO|OPERACIONAL)$")
    tipo_evento: str = Field(..., min_length=2, max_length=60)
    status: str = Field(default="SUCESSO", pattern="^(SUCESSO|FALHA|ALERTA)$")
    cliente_id: Optional[int] = None
    comanda_id: Optional[int] = None
    codigo_lido: Optional[str] = Field(None, max_length=120)
    mensagem: str = Field(..., min_length=2, max_length=1000)
    detalhes: Optional[dict[str, Any]] = None


class LogEventoResponse(BaseModel):
    id: int
    criado_em: datetime
    categoria: str
    tipo_evento: str
    status: str
    operador_id: Optional[int] = None
    cliente_id: Optional[int] = None
    comanda_id: Optional[int] = None
    codigo_lido: Optional[str] = None
    mensagem: str
    detalhes: Optional[dict[str, Any]] = None

    class Config:
        from_attributes = True


@router.post("", status_code=status.HTTP_201_CREATED)
async def criar_log_evento(
    dados: RegistrarLogEventoRequest,
    usuario: Usuario = Depends(obter_usuario_logado),
):
    """Registra eventos do Totem/Frontend (incluindo falhas técnicas de impressão ou leitura)."""
    await registrar_evento_log(
        tenant_id=usuario.tenant_id,
        categoria=dados.categoria,
        tipo_evento=dados.tipo_evento,
        status=dados.status,
        operador_id=usuario.id,
        cliente_id=dados.cliente_id,
        comanda_id=dados.comanda_id,
        codigo_lido=dados.codigo_lido,
        mensagem=dados.mensagem,
        detalhes=dados.detalhes,
    )
    return {"ok": True}


@router.get("", response_model=List[LogEventoResponse])
async def listar_logs_eventos(
    status_filtro: Optional[str] = Query(None, alias="status"),
    categoria: Optional[str] = Query(None),
    limit: int = Query(150, ge=1, le=500),
    db: AsyncSession = Depends(obter_sessao),
    usuario: Usuario = Depends(obter_usuario_logado),
):
    """Lista os logs de eventos técnicos, operacionais e financeiros para auditoria."""
    query = select(LogEvento).order_by(LogEvento.id.desc()).limit(limit)
    if usuario.tenant_id:
        query = query.where(LogEvento.tenant_id == usuario.tenant_id)
    if status_filtro:
        query = query.where(LogEvento.status == status_filtro.upper())
    if categoria:
        query = query.where(LogEvento.categoria == categoria.upper())
    res = await db.execute(query)
    return res.scalars().all()
