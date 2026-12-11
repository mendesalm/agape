from typing import Any, Optional
from loguru import logger
from app.core.database import SessionLocal
from app.models.log_evento import LogEvento


async def registrar_evento_log(
    *,
    tenant_id: Optional[int],
    tipo_evento: str,
    mensagem: str,
    categoria: str = "OPERACIONAL",
    status: str = "SUCESSO",
    operador_id: Optional[int] = None,
    cliente_id: Optional[int] = None,
    comanda_id: Optional[int] = None,
    codigo_lido: Optional[str] = None,
    detalhes: Optional[dict[str, Any]] = None,
) -> None:
    """
    Grava um evento de auditoria em sessão isolada para garantir persistência
    mesmo quando a transação principal sofre rollback por erro ou regra de negócio.
    """
    try:
        async with SessionLocal() as log_db:
            evento = LogEvento(
                tenant_id=tenant_id,
                categoria=categoria,
                tipo_evento=tipo_evento,
                status=status,
                operador_id=operador_id,
                cliente_id=cliente_id,
                comanda_id=comanda_id,
                codigo_lido=codigo_lido[:120] if codigo_lido else None,
                mensagem=mensagem,
                detalhes=detalhes,
            )
            log_db.add(evento)
            await log_db.commit()
    except Exception as exc:
        logger.warning(f"Falha ao gravar LogEvento ({tipo_evento}): {exc}")
