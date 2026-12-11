import secrets
from datetime import datetime, timedelta
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from app.core.database import obter_sessao
from app.core.datetime_utils import utc_now
from app.api.dependencias import obter_usuario_logado
from app.api.routers.comanda_router import _resolver_operador_por_qr
from app.models.usuario import Usuario
from app.models.cliente import Cliente, TipoTransacaoCarteira
from app.models.produto import Produto
from app.models.estoque import LoteEstoque
from app.models.comanda import Comanda, StatusComanda
from app.models.pre_pedido import PrePedido
from app.schemas.comanda_schema import ItemComandaCreate
from app.services.comanda_service import ComandaService
from app.services.carteira_service import CarteiraService
from app.services.realtime_bus import realtime_bus

router = APIRouter(prefix="/pre-pedidos", tags=["Pré-Pedidos Smartphone (PED-*)"])


class PrePedidoItemInput(BaseModel):
    produto_id: int
    quantidade: int = Field(..., gt=0)


class CriarPrePedidoRequest(BaseModel):
    cliente_id: int
    itens: List[PrePedidoItemInput] = Field(..., min_length=1)
    pagar_agora: bool = False
    forma_pagamento: Optional[str] = Field(default="carteira", pattern="^(carteira|pix)$")


class ConfirmarPrePedidoRequest(BaseModel):
    codigo_qr_operador: Optional[str] = Field(None, max_length=64)


class PrePedidoResponse(BaseModel):
    id: int
    codigo_qr: str
    cliente_id: int
    cliente_nome: str
    itens: list
    total: float
    status: str
    forma_pagamento: Optional[str] = None
    comanda_id: Optional[int] = None
    expira_em: datetime


def _gerar_codigo_ped() -> str:
    return f"PED-{secrets.token_hex(4).upper()}"


async def _gondola_disponivel(db: AsyncSession, produto_id: int) -> int:
    res = await db.execute(
        select(LoteEstoque.quantidade_gondola).where(
            LoteEstoque.produto_id == produto_id,
            LoteEstoque.ativo == True,
        )
    )
    return int(sum(q or 0 for q in res.scalars().all()))


@router.post("", response_model=PrePedidoResponse, status_code=status.HTTP_201_CREATED)
async def criar_pre_pedido(
    dados: CriarPrePedidoRequest,
    db: AsyncSession = Depends(obter_sessao),
    usuario: Usuario = Depends(obter_usuario_logado),
):
    """Gera um código QR temporário (PED-*) no smartphone do cliente, opcionalmente já pago."""
    res_cli = await db.execute(select(Cliente).where(Cliente.id == dados.cliente_id))
    cliente = res_cli.scalars().first()
    if not cliente:
        raise HTTPException(status_code=404, detail="Cliente não encontrado.")

    itens_validados = []
    total = 0.0

    for item_in in dados.itens:
        res_prod = await db.execute(
            select(Produto).where(
                Produto.id == item_in.produto_id,
                Produto.tenant_id == usuario.tenant_id,
                Produto.ativo == True,
            )
        )
        prod = res_prod.scalars().first()
        if not prod:
            raise HTTPException(status_code=404, detail=f"Produto #{item_in.produto_id} indisponível.")

        disp = await _gondola_disponivel(db, prod.id)
        if disp < item_in.quantidade:
            raise HTTPException(
                status_code=400,
                detail=f"Estoque insuficiente para {prod.nome} (disponível: {disp} un).",
            )

        subtotal = round(float(prod.preco_venda) * item_in.quantidade, 2)
        total = round(total + subtotal, 2)
        itens_validados.append(
            {
                "produto_id": prod.id,
                "nome": prod.nome,
                "quantidade": item_in.quantidade,
                "preco_unitario": float(prod.preco_venda),
            }
        )

    codigo_qr = _gerar_codigo_ped()
    status_inicial = "PENDENTE"
    forma_pgto = None

    if dados.pagar_agora:
        forma_pgto = dados.forma_pagamento or "carteira"
        if forma_pgto == "carteira":
            carteira = await CarteiraService.obter_ou_criar_carteira(db, cliente.id, usuario.tenant_id)
            await CarteiraService.processar_transacao(
                db=db,
                carteira_id=carteira.id,
                tipo=TipoTransacaoCarteira.DEBITO_PEDIDO,
                valor=total,
                descricao=f"Pré-pedido Smartphone ({codigo_qr})",
                referencia_externa=codigo_qr,
            )
        status_inicial = "PAGO"

    agora = utc_now()
    pre_pedido = PrePedido(
        tenant_id=usuario.tenant_id,
        cliente_id=cliente.id,
        codigo_qr=codigo_qr,
        itens=itens_validados,
        total=total,
        status=status_inicial,
        forma_pagamento=forma_pgto,
        criado_em=agora,
        expira_em=agora + timedelta(minutes=30),
    )
    db.add(pre_pedido)
    await db.commit()
    await db.refresh(pre_pedido)

    return PrePedidoResponse(
        id=pre_pedido.id,
        codigo_qr=pre_pedido.codigo_qr,
        cliente_id=cliente.id,
        cliente_nome=cliente.nome,
        itens=pre_pedido.itens,
        total=pre_pedido.total,
        status=pre_pedido.status,
        forma_pagamento=pre_pedido.forma_pagamento,
        comanda_id=pre_pedido.comanda_id,
        expira_em=pre_pedido.expira_em,
    )


@router.get("/cliente/{cliente_id}/ativos", response_model=List[PrePedidoResponse])
async def listar_pre_pedidos_ativos_cliente(
    cliente_id: int,
    db: AsyncSession = Depends(obter_sessao),
    usuario: Usuario = Depends(obter_usuario_logado),
):
    """Lista os pré-pedidos (PENDENTE ou PAGO) ainda não confirmados do cliente dentro da janela de validade."""
    agora = utc_now()
    res = await db.execute(
        select(PrePedido)
        .options(selectinload(PrePedido.cliente))
        .where(
            PrePedido.cliente_id == cliente_id,
            PrePedido.tenant_id == usuario.tenant_id,
            PrePedido.status.in_(["PENDENTE", "PAGO"]),
            PrePedido.expira_em > agora,
        )
        .order_by(PrePedido.id.desc())
    )
    lista = res.scalars().all()
    return [
        PrePedidoResponse(
            id=p.id,
            codigo_qr=p.codigo_qr,
            cliente_id=p.cliente_id,
            cliente_nome=p.cliente.nome if p.cliente else f"Cliente #{p.cliente_id}",
            itens=p.itens or [],
            total=p.total,
            status=p.status,
            forma_pagamento=p.forma_pagamento,
            comanda_id=p.comanda_id,
            expira_em=p.expira_em,
        )
        for p in lista
    ]


@router.get("/{codigo_qr}", response_model=PrePedidoResponse)
async def consultar_pre_pedido(
    codigo_qr: str,
    db: AsyncSession = Depends(obter_sessao),
    usuario: Usuario = Depends(obter_usuario_logado),
):
    """Consulta um código PED-* lido no Totem antes da confirmação pelo operador."""
    res = await db.execute(
        select(PrePedido)
        .options(selectinload(PrePedido.cliente))
        .where(
            PrePedido.codigo_qr == codigo_qr.strip().upper(),
            PrePedido.tenant_id == usuario.tenant_id,
        )
    )
    pre = res.scalars().first()
    if not pre:
        raise HTTPException(status_code=404, detail="Pré-pedido não encontrado.")

    if pre.status in ("PENDENTE", "PAGO") and pre.expira_em < utc_now():
        if pre.status == "PENDENTE":
            pre.status = "EXPIRADO"
            await db.commit()
            raise HTTPException(status_code=400, detail="Pré-pedido expirado (limite 30 min).")

    if pre.status == "CONFIRMADO":
        raise HTTPException(status_code=400, detail="Este pré-pedido já foi confirmado e lançado.")

    return PrePedidoResponse(
        id=pre.id,
        codigo_qr=pre.codigo_qr,
        cliente_id=pre.cliente_id,
        cliente_nome=pre.cliente.nome if pre.cliente else f"Cliente #{pre.cliente_id}",
        itens=pre.itens or [],
        total=pre.total,
        status=pre.status,
        forma_pagamento=pre.forma_pagamento,
        comanda_id=pre.comanda_id,
        expira_em=pre.expira_em,
    )


@router.post("/{codigo_qr}/confirmar", response_model=PrePedidoResponse)
async def confirmar_pre_pedido(
    codigo_qr: str,
    dados: Optional[ConfirmarPrePedidoRequest] = None,
    db: AsyncSession = Depends(obter_sessao),
    usuario: Usuario = Depends(obter_usuario_logado),
):
    """
    Confirma um pré-pedido PED-* no Totem (via OPR-* ou toque do operador):
    - PENDENTE: acrescenta os itens na comanda aberta do cliente (ou abre uma nova).
    - PAGO: cria comanda registrada como FECHADA para manter rastreabilidade FEFO sem cobrar novamente.
    """
    operador_efetivo = await _resolver_operador_por_qr(
        db, usuario, dados.codigo_qr_operador if dados else None
    )

    res = await db.execute(
        select(PrePedido)
        .options(selectinload(PrePedido.cliente))
        .where(
            PrePedido.codigo_qr == codigo_qr.strip().upper(),
            PrePedido.tenant_id == usuario.tenant_id,
        )
    )
    pre = res.scalars().first()
    if not pre:
        raise HTTPException(status_code=404, detail="Pré-pedido não encontrado.")
    if pre.status == "CONFIRMADO":
        raise HTTPException(status_code=400, detail="Este pré-pedido já foi confirmado.")
    if pre.status == "EXPIRADO" or (pre.status == "PENDENTE" and pre.expira_em < utc_now()):
        pre.status = "EXPIRADO"
        await db.commit()
        raise HTTPException(status_code=400, detail="Pré-pedido expirado.")

    servico = ComandaService(db, usuario.tenant_id)
    estava_pago = pre.status == "PAGO"

    if estava_pago:
        comanda = Comanda(
            tenant_id=usuario.tenant_id,
            cliente_id=pre.cliente_id,
            nome_cliente=pre.cliente.nome if pre.cliente else f"Cliente #{pre.cliente_id}",
            operador_id=operador_efetivo.id,
            status=StatusComanda.ABERTA,
            forma_pagamento=pre.forma_pagamento or "carteira",
            observacao=f"Retirada Expressa Pré-Pedido PAGO ({pre.codigo_qr})",
        )
        db.add(comanda)
        await db.commit()
        await db.refresh(comanda)
    else:
        res_com = await db.execute(
            select(Comanda).where(
                Comanda.tenant_id == usuario.tenant_id,
                Comanda.cliente_id == pre.cliente_id,
                Comanda.status == StatusComanda.ABERTA,
            )
        )
        comanda = res_com.scalars().first()
        if not comanda:
            comanda = Comanda(
                tenant_id=usuario.tenant_id,
                cliente_id=pre.cliente_id,
                nome_cliente=pre.cliente.nome if pre.cliente else f"Cliente #{pre.cliente_id}",
                operador_id=operador_efetivo.id,
                status=StatusComanda.ABERTA,
            )
            db.add(comanda)
            await db.commit()
            await db.refresh(comanda)

    for item in pre.itens or []:
        await servico.adicionar_item(
            comanda.id,
            ItemComandaCreate(
                produto_id=int(item["produto_id"]),
                quantidade=int(item["quantidade"]),
                codigo_qr_operador=dados.codigo_qr_operador if dados else None,
            ),
            operador_id=operador_efetivo.id,
        )

    if estava_pago:
        comanda.status = StatusComanda.FECHADA
        comanda.data_fechamento = utc_now()
        db.add(comanda)

    pre.status = "CONFIRMADO"
    pre.comanda_id = comanda.id
    pre.operador_id = operador_efetivo.id
    pre.confirmado_em = utc_now()
    db.add(pre)
    await db.commit()
    await db.refresh(pre)

    await realtime_bus.publish(
        usuario.tenant_id,
        "COMANDA_UPDATE",
        {"comanda_id": comanda.id, "pre_pedido": pre.codigo_qr},
    )

    return PrePedidoResponse(
        id=pre.id,
        codigo_qr=pre.codigo_qr,
        cliente_id=pre.cliente_id,
        cliente_nome=pre.cliente.nome if pre.cliente else f"Cliente #{pre.cliente_id}",
        itens=pre.itens or [],
        total=pre.total,
        status=pre.status,
        forma_pagamento=pre.forma_pagamento,
        comanda_id=pre.comanda_id,
        expira_em=pre.expira_em,
    )
