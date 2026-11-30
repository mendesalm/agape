import asyncio
from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.database import obter_sessao
from app.core.security import decodificar_token_acesso
from app.models.usuario import Usuario
from app.services.realtime_bus import realtime_bus

router = APIRouter(prefix="/realtime", tags=["Tempo Real (SSE)"])


@router.get("/stream")
async def stream_eventos(
    request: Request,
    token: Optional[str] = Query(None, description="JWT quando EventSource não envia header Authorization"),
    tenant_id: Optional[int] = Query(None),
    authorization: Optional[str] = Header(None),
    x_estabelecimento_id: Optional[str] = Header(None, alias="X-Estabelecimento-ID"),
    db: AsyncSession = Depends(obter_sessao),
):
    """
    Canal Server-Sent Events (SSE) para notificações em tempo real:
    - PAYMENT_UPDATE (confirmação Point Smart 2 / Pix Webhook)
    - COMANDA_UPDATE (lançamentos / fechamentos)
    - ESTOQUE_ALERTA
    """
    jwt_token = token
    if not jwt_token and authorization and authorization.lower().startswith("bearer "):
        jwt_token = authorization.split(" ", 1)[1].strip()
    if not jwt_token:
        raise HTTPException(status_code=401, detail="Token não informado para stream SSE.")

    payload = decodificar_token_acesso(jwt_token)
    user_id = payload.get("sub")
    res = await db.execute(select(Usuario).where(Usuario.id == int(user_id)))
    usuario = res.scalars().first()
    if not usuario or not usuario.ativo:
        raise HTTPException(status_code=401, detail="Usuário inválido ou inativo.")

    canal_tenant = tenant_id
    if canal_tenant is None and x_estabelecimento_id and x_estabelecimento_id.strip().isdigit():
        canal_tenant = int(x_estabelecimento_id.strip())
    if canal_tenant is None:
        canal_tenant = usuario.tenant_id or payload.get("tenant_id") or 1

    queue = realtime_bus.subscribe(int(canal_tenant))

    async def event_generator():
        try:
            yield f"event: CONNECTED\ndata: {{\"tenant_id\": {int(canal_tenant)}}}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=25.0)
                    yield f"event: {msg['event']}\ndata: {msg['data']}\n\n"
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            realtime_bus.unsubscribe(int(canal_tenant), queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
