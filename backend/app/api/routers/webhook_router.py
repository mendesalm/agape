from fastapi import APIRouter, Header, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from fastapi import Depends
from app.core.database import obter_sessao
from app.models.estabelecimento import Estabelecimento
from app.core.logger import logger

router = APIRouter(prefix="/webhooks", tags=["Webhooks e Pagamentos"])

# Simulando um segredo compartilhado com o gateway de pagamento para segurança
ASAAS_WEBHOOK_SECRET = "secret_sigma_2026_xpto"

@router.post("/asaas")
async def asaas_webhook(request: Request, db: AsyncSession = Depends(obter_sessao)):
    """
    Endpoint para receber eventos de pagamento do Gateway (ex: Asaas).
    Responsável por ligar e desligar o sistema para o bar de forma automatizada.
    """
    # 1. Validação de segurança (Verifica se foi o Banco quem chamou)
    token_recebido = request.headers.get("asaas-access-token")
    if token_recebido != ASAAS_WEBHOOK_SECRET:
        logger.warning("Tentativa de fraude no Webhook de pagamentos bloqueada.")
        raise HTTPException(status_code=401, detail="Token de webhook inválido.")

    # 2. Processa o Payload (Corpo do aviso)
    payload = await request.json()
    evento = payload.get("event")
    
    # O externalReference é o ID do nosso Estabelecimento que mandamos na geração do boleto
    tenant_id = payload.get("payment", {}).get("externalReference")
    
    if not tenant_id:
        return {"status": "ignorado", "motivo": "Sem externalReference"}

    resultado = await db.execute(select(Estabelecimento).where(Estabelecimento.id == int(tenant_id)))
    estabelecimento = resultado.scalars().first()
    if not estabelecimento:
        return {"status": "ignorado", "motivo": "Estabelecimento não encontrado"}

    # 3. Lógica Vital de Bloqueio/Desbloqueio (Herança Sigma 2.0)
    if evento == "PAYMENT_RECEIVED" or evento == "PAYMENT_CONFIRMED":
        estabelecimento.ativo = True
        await db.commit()
        logger.info(f"Pagamento recebido! Tenant ID {tenant_id} ATIVADO com sucesso.")
        return {"status": "sucesso", "acao": "ativado"}
        
    elif evento == "PAYMENT_OVERDUE" or evento == "PAYMENT_DELETED":
        estabelecimento.ativo = False
        await db.commit()
        logger.warning(f"Pagamento atrasado! Tenant ID {tenant_id} BLOQUEADO por inadimplência.")
        return {"status": "sucesso", "acao": "bloqueado"}

    return {"status": "recebido_sem_acao"}


@router.post("/mercadopago")
async def mercadopago_webhook(
    request: Request,
    x_signature: str | None = Header(default=None, alias="x-signature"),
    db: AsyncSession = Depends(obter_sessao),
):
    """
    Webhook oficial do Mercado Pago (Pix Dinâmico + Point Smart 2).
    Localiza PagamentoIntencao por external_id e dispara confirmação + SSE em tempo real.
    """
    from app.models.pagamento import PagamentoIntencao
    from app.services.payment_provider import confirmar_intencao_pagamento

    payload = await request.json()
    data_obj = payload.get("data") or {}
    ext_id = str(data_obj.get("id") or payload.get("id") or "").strip()
    action = str(payload.get("action") or payload.get("type") or "").lower()

    if not ext_id:
        return {"status": "ignorado", "motivo": "Sem data.id"}

    res = await db.execute(select(PagamentoIntencao).where(PagamentoIntencao.external_id == ext_id))
    intent = res.scalars().first()
    if not intent:
        return {"status": "ignorado", "motivo": "Intenção não encontrada", "external_id": ext_id}

    if "rejected" in action or "cancelled" in action:
        await confirmar_intencao_pagamento(intent.id, status_final="REJECTED", external_id=ext_id)
        return {"status": "rejeitado", "intent_id": intent.id}

    await confirmar_intencao_pagamento(intent.id, status_final="APPROVED", external_id=ext_id)
    return {"status": "aprovado", "intent_id": intent.id}
