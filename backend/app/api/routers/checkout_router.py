from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from pydantic import BaseModel
from typing import Optional
import uuid

from app.core.database import obter_sessao
from app.api.dependencias import obter_usuario_logado
from app.models.usuario import Usuario
from app.models.produto import Produto
from app.models.comanda import Comanda, ItemComanda, StatusComanda, StatusPreparoItem
from app.models.cliente import TipoTransacaoCarteira, Cliente, CarteiraCliente
from app.models.estabelecimento import Estabelecimento, ModoOperacao
from app.models.movimentacao_estoque import MovimentacaoEstoque, TipoMovimentacao
from app.models.pagamento import PagamentoIntencao
from app.services.carteira_service import CarteiraService
from app.services.payment_provider import (
    agendar_confirmacao_mock,
    confirmar_intencao_pagamento,
    get_payment_provider,
)
from app.services.realtime_bus import realtime_bus
from datetime import datetime
from app.core.datetime_utils import utc_now

router = APIRouter(prefix="/checkout", tags=["Self-Checkout / Honesty Market"])

class SelfCheckoutPayload(BaseModel):
    produto_id: Optional[int] = None
    codigo: Optional[str] = None # Suporta bipagem direta do Código de Barras EAN ou Tag QR Code
    quantidade: int = 1

@router.post("/honesty-market")
async def self_checkout(
    payload: SelfCheckoutPayload,
    usuario_atual: Usuario = Depends(obter_usuario_logado),
    db: AsyncSession = Depends(obter_sessao)
):
    """
    Rota B2B2C: O Cliente final usa seu celular, scaneia o código de barras da geladeira
    e debita do seu saldo (ou gera saldo devedor), sacando a cerveja sem intervenção do garçom.
    """
    # 1. Verifica se a Loja Maçônica / Bar autoriza este modo de operação
    resultado_est = await db.execute(select(Estabelecimento).where(Estabelecimento.id == usuario_atual.tenant_id))
    estabelecimento = resultado_est.scalars().first()
    
    if estabelecimento.modo_operacao == ModoOperacao.RESTRITO:
        raise HTTPException(status_code=403, detail="Esta unidade não autoriza compras diretas pelo celular.")

    # 2. Resgata o Produto por ID ou por Código de Barras / QR Code
    from app.repositories.produto_repository import ProdutoRepository
    repo_produto = ProdutoRepository(db, estabelecimento.id)
    
    if payload.codigo:
        produto = await repo_produto.buscar_por_codigo(payload.codigo)
    elif payload.produto_id:
        produto = await repo_produto.buscar_por_id(payload.produto_id)
    else:
        raise HTTPException(status_code=400, detail="Informe produto_id ou codigo.")

    if not produto:
        raise HTTPException(status_code=404, detail="Produto não encontrado no bar.")

    valor_total = produto.preco_venda * payload.quantidade

    # 3. Identifica o Cliente Logado e sua Carteira (usando o email como CPF para este protótipo de auth)
    # Na arquitetura real de App, o usuario_atual seria um Cliente, não um Gerente.
    # Mas para nosso protótipo, vamos simular que o "email" do login bate com o "cpf" ou criar carteira genérica.
    resultado_cli = await db.execute(select(Cliente).where(Cliente.cpf == usuario_atual.email))
    cliente = resultado_cli.scalars().first()
    
    if not cliente:
        # Auto-cadastro silencioso (apenas protótipo)
        cliente = Cliente(cpf=usuario_atual.email, nome=usuario_atual.nome)
        db.add(cliente)
        await db.commit()
        await db.refresh(cliente)

    resultado_cart = await db.execute(select(CarteiraCliente).where(
        CarteiraCliente.cliente_id == cliente.id,
        CarteiraCliente.tenant_id == estabelecimento.id
    ))
    carteira = resultado_cart.scalars().first()
    
    if not carteira:
        carteira = CarteiraCliente(cliente_id=cliente.id, tenant_id=estabelecimento.id, saldo=0.0)
        db.add(carteira)
        await db.commit()
        await db.refresh(carteira)

    # 4. Debita o Saldo (Fiado é permitido se o carteira_service aceitar)
    carteira_atualizada = await CarteiraService.processar_transacao(
        db=db,
        carteira_id=carteira.id,
        tipo=TipoTransacaoCarteira.DEBITO_PEDIDO,
        valor=valor_total,
        descricao=f"Self-Checkout: {payload.quantidade}x {produto.nome}"
    )

    # 5. Dá baixa no Estoque da Gôndola aplicando FEFO (Prioriza lotes com menor validade)
    from app.services.produto_service import ProdutoService
    produto_service = ProdutoService(db, estabelecimento.id)
    lotes_consumidos = await produto_service.consumir_gondola_fefo(
        produto_id=produto.id,
        quantidade=payload.quantidade,
        motivo="Self-Checkout Mobile"
    )

    # 6. Registra na Comanda (Bypass no Bartender KDS)
    comanda = Comanda(
        tenant_id=estabelecimento.id,
        cliente_id=cliente.id,
        nome_cliente=cliente.nome,
        status=StatusComanda.FECHADA, # Nasce e morre instantaneamente
        data_fechamento=utc_now()
    )
    db.add(comanda)
    await db.flush() # Para pegar o ID da comanda

    item = ItemComanda(
        comanda_id=comanda.id,
        produto_id=produto.id,
        quantidade=payload.quantidade,
        valor_unitario=produto.preco_venda,
        status=StatusPreparoItem.ENTREGUE # Bypass do KDS
    )
    db.add(item)

    # Comita todas as ações atômicas
    await db.commit()

    return {
        "mensagem": "Saúde! Produto liberado.",
        "recibo": {
            "comanda_id": comanda.id,
            "produto": produto.nome,
            "quantidade": payload.quantidade,
            "valor_total": valor_total,
            "saldo_restante": carteira_atualizada.saldo
        }
    }


@router.get("/saldo")
async def obter_meu_saldo(
    usuario_atual: Usuario = Depends(obter_usuario_logado),
    db: AsyncSession = Depends(obter_sessao)
):
    """
    Retorna o saldo da carteira do cliente autenticado no estabelecimento atual.
    """
    resultado_cli = await db.execute(select(Cliente).where(Cliente.cpf == usuario_atual.email))
    cliente = resultado_cli.scalars().first()
    
    if not cliente:
        return {"saldo": 0.0, "cliente_nome": usuario_atual.nome}

    resultado_cart = await db.execute(select(CarteiraCliente).where(
        CarteiraCliente.cliente_id == cliente.id,
        CarteiraCliente.tenant_id == usuario_atual.tenant_id
    ))
    carteira = resultado_cart.scalars().first()

    return {
        "saldo": float(carteira.saldo) if carteira else 0.0,
        "cliente_nome": cliente.nome
    }


class IniciarPagamentoRequest(BaseModel):
    comanda_id: Optional[int] = None
    cliente_id: Optional[int] = None
    modo_pagamento: str  # POINT_SMART_2 | PIX_DINAMICO | CARTEIRA | DINHEIRO | TAP_LINK
    valor: float
    device_id: Optional[str] = None
    idempotency_key: Optional[str] = None
    descricao: Optional[str] = None


@router.post("/iniciar-pagamento")
async def iniciar_pagamento(
    payload: IniciarPagamentoRequest,
    background_tasks: BackgroundTasks,
    idempotency_header: Optional[str] = Header(None, alias="Idempotency-Key"),
    usuario_atual: Usuario = Depends(obter_usuario_logado),
    db: AsyncSession = Depends(obter_sessao),
):
    """
    Inicia intenção de pagamento unificada com controle de idempotência:
    - POINT_SMART_2 (Totem): envia intenção para maquininha do estabelecimento e aguarda Webhook/SSE.
    - PIX_DINAMICO (App Cliente / Mobile): gera QR Code Pix dinâmico Mercado Pago e aguarda Webhook/SSE.
    - CARTEIRA / DINHEIRO: liquida imediatamente e publica evento SSE.
    """
    idem_key = (idempotency_header or payload.idempotency_key or uuid.uuid4().hex).strip()[:64]
    res_dup = await db.execute(select(PagamentoIntencao).where(PagamentoIntencao.idempotency_key == idem_key))
    existente = res_dup.scalars().first()
    if existente:
        return {
            "intent_id": existente.id,
            "status": existente.status,
            "provider": existente.provider,
            "modo_pagamento": existente.modo_pagamento,
            "valor": existente.valor,
            "external_id": existente.external_id,
            "device_id": existente.device_id,
            "qr_code_pix": existente.qr_code_pix,
            "qr_code_base64": existente.qr_code_base64,
        }

    modo = payload.modo_pagamento.upper().strip()
    if payload.valor <= 0:
        raise HTTPException(status_code=400, detail="Valor do pagamento deve ser maior que zero.")

    res_est = await db.execute(select(Estabelecimento).where(Estabelecimento.id == usuario_atual.tenant_id))
    est = res_est.scalars().first()
    tenant_id = est.id if est else (usuario_atual.tenant_id or 1)

    if modo in ("CARTEIRA", "DINHEIRO"):
        if modo == "CARTEIRA" and payload.cliente_id:
            carteira = await CarteiraService.obter_ou_criar_carteira(db, payload.cliente_id, tenant_id)
            await CarteiraService.processar_transacao(
                db=db,
                carteira_id=carteira.id,
                tipo=TipoTransacaoCarteira.DEBITO_PEDIDO,
                valor=payload.valor,
                descricao=payload.descricao or f"Pagamento Comanda #{payload.comanda_id or '-'}",
            )

        intent = PagamentoIntencao(
            tenant_id=tenant_id,
            comanda_id=payload.comanda_id,
            cliente_id=payload.cliente_id,
            idempotency_key=idem_key,
            provider="carteira" if modo == "CARTEIRA" else "balcao",
            modo_pagamento=modo,
            valor=payload.valor,
            status="PENDING",
        )
        db.add(intent)
        await db.commit()
        await db.refresh(intent)
        await confirmar_intencao_pagamento(intent.id, status_final="APPROVED")
        return {
            "intent_id": intent.id,
            "status": "APPROVED",
            "provider": intent.provider,
            "modo_pagamento": modo,
            "valor": intent.valor,
        }

    provider = get_payment_provider()
    ext_ref = f"COMANDA:{payload.comanda_id or 0}:CLI:{payload.cliente_id or 0}:{idem_key[:12]}"
    descricao = payload.descricao or f"Taverna Comanda #{payload.comanda_id or 'Avulsa'}"

    if modo == "POINT_SMART_2":
        device_id = (payload.device_id or (est.point_device_id if est else None) or "POINT-SMART-DEMO").strip()
        res_prov = await provider.criar_cobranca_point(
            valor=payload.valor,
            device_id=device_id,
            external_reference=ext_ref,
            idempotency_key=idem_key,
            descricao=descricao,
        )
    elif modo == "PIX_DINAMICO":
        device_id = None
        res_prov = await provider.criar_cobranca_pix(
            valor=payload.valor,
            external_reference=ext_ref,
            idempotency_key=idem_key,
            descricao=descricao,
            email_pagador=usuario_atual.email or "cliente@taverna.e-sigma.app",
        )
    else:
        raise HTTPException(status_code=400, detail=f"Modo de pagamento '{modo}' não suportado.")

    intent = PagamentoIntencao(
        tenant_id=tenant_id,
        comanda_id=payload.comanda_id,
        cliente_id=payload.cliente_id,
        idempotency_key=idem_key,
        provider=res_prov.provider,
        modo_pagamento=modo,
        valor=payload.valor,
        status=res_prov.status,
        external_id=res_prov.external_id,
        device_id=device_id,
        qr_code_pix=res_prov.qr_code_pix,
        qr_code_base64=res_prov.qr_code_base64,
        payload_retorno=res_prov.raw_payload,
    )
    db.add(intent)
    await db.commit()
    await db.refresh(intent)

    if res_prov.provider == "mock":
        background_tasks.add_task(agendar_confirmacao_mock, intent.id, 2.5)

    return {
        "intent_id": intent.id,
        "status": intent.status,
        "provider": intent.provider,
        "modo_pagamento": intent.modo_pagamento,
        "valor": intent.valor,
        "external_id": intent.external_id,
        "device_id": intent.device_id,
        "qr_code_pix": intent.qr_code_pix,
        "qr_code_base64": intent.qr_code_base64,
    }


@router.get("/pagamento/{intent_id}")
async def consultar_status_pagamento(
    intent_id: int,
    usuario_atual: Usuario = Depends(obter_usuario_logado),
    db: AsyncSession = Depends(obter_sessao),
):
    """Consulta o status atual de uma intenção de pagamento (fallback de polling para SSE)."""
    res = await db.execute(select(PagamentoIntencao).where(PagamentoIntencao.id == intent_id))
    intent = res.scalars().first()
    if not intent:
        raise HTTPException(status_code=404, detail="Intenção de pagamento não encontrada.")
    return {
        "intent_id": intent.id,
        "status": intent.status,
        "modo_pagamento": intent.modo_pagamento,
        "valor": intent.valor,
        "comanda_id": intent.comanda_id,
    }


@router.post("/pagamento/{intent_id}/cancelar")
async def cancelar_pagamento(
    intent_id: int,
    usuario_atual: Usuario = Depends(obter_usuario_logado),
    db: AsyncSession = Depends(obter_sessao),
):
    """Cancela uma intenção de pagamento pendente (Point Smart 2 ou Pix) e notifica via SSE."""
    res = await db.execute(select(PagamentoIntencao).where(PagamentoIntencao.id == intent_id))
    intent = res.scalars().first()
    if not intent:
        raise HTTPException(status_code=404, detail="Intenção de pagamento não encontrada.")
    if intent.status == "APPROVED":
        raise HTTPException(status_code=400, detail="Pagamento já aprovado não pode ser cancelado.")
    intent.status = "CANCELLED"
    intent.atualizado_em = utc_now()
    await db.commit()
    await realtime_bus.publish(
        intent.tenant_id,
        "PAYMENT_UPDATE",
        {"intent_id": intent.id, "comanda_id": intent.comanda_id, "status": "CANCELLED"},
    )
    return {"intent_id": intent.id, "status": "CANCELLED"}
