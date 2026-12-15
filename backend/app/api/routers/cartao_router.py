from fastapi import APIRouter, Depends, HTTPException, Query, status
import re
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload
from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime

from app.core.database import obter_sessao
from app.api.dependencias import obter_usuario_logado
from app.models.usuario import Usuario
from app.models.cliente import Cliente, CartaoFisico, VinculoCartaoCliente, StatusCartaoFisico, TipoCartaoFisico, CarteiraCliente
from app.models.comanda import Comanda, StatusComanda
from app.models.estabelecimento import Estabelecimento
from app.schemas.comanda_schema import ComandaResponse
from loguru import logger
from app.core.datetime_utils import utc_now
from app.core.qr_utils import resolver_trigrama_estabelecimento, extrair_trigrama_codigo

router = APIRouter(prefix="/cartoes", tags=["Gestão de Cartões Coringa & Identificação"])

# ==============================================================
# SCHEMAS (Pydantic)
# ==============================================================
class AssociarCoringaRequest(BaseModel):
    codigo_cartao: str = Field(..., max_length=100, description="QR Code impresso no cartão ou RFID")
    cliente_cpf: str = Field(..., max_length=30, description="CPF ou CIM do Irmão/Visitante/Familiar")
    cliente_nome: Optional[str] = Field(None, max_length=100, description="Opcional se CIM/CPF já constar em obreiros ou visitantes")
    cliente_telefone: Optional[str] = Field(None, max_length=20)
    cliente_email: Optional[str] = Field(None, max_length=100)
    tipo_consumidor: Optional[str] = Field(None, max_length=30)

class DevolverCoringaRequest(BaseModel):
    codigo_cartao: str
    confirmar_pagamento_e_fechamento: bool = True

class DevolucaoResponse(BaseModel):
    mensagem: str
    codigo_cartao: str
    cliente_nome: str
    cliente_cpf: str
    total_consumido: float
    status_cartao: str
    data_devolucao: datetime

class IdentificadorClienteResponse(BaseModel):
    identificador_qr: str
    cliente_id: int
    nome: str
    cpf_mascarado: str
    saldo_carteira: float
    data_geracao: datetime

# ==============================================================
# ENDPOINTS
# ==============================================================

@router.post("/associar-coringa", response_model=ComandaResponse, status_code=status.HTTP_201_CREATED)
async def associar_cartao_coringa(
    dados: AssociarCoringaRequest,
    db: AsyncSession = Depends(obter_sessao),
    usuario: Usuario = Depends(obter_usuario_logado)
):
    """
    (SITUAÇÃO ASSISTIDA / BALCÃO - OPÇÃO B)
    Associa um cartão físico coringa (QR Code/RFID do bar) a um cliente visitante.
    Registra Nome, CPF, Telefone e Email para auditoria e abre a comanda pós-paga.
    """
    tenant_id = usuario.tenant_id
    codigo_limpo = dados.codigo_cartao.strip().upper()
    trigrama_card, _, _ = extrair_trigrama_codigo(codigo_limpo)
    if trigrama_card and tenant_id:
        res_est = await db.execute(select(Estabelecimento).where(Estabelecimento.id == tenant_id))
        est_atual = res_est.scalars().first()
        trigrama_atual = resolver_trigrama_estabelecimento(est_atual, tenant_id)
        if trigrama_card != trigrama_atual:
            raise HTTPException(
                status_code=403,
                detail=f"Cartão '{codigo_limpo}' pertence ao estabelecimento '{trigrama_card}' (atual: '{trigrama_atual}').",
            )
    cpf_limpo = dados.cliente_cpf.strip().replace(".", "").replace("-", "")

    # 1. Busca por CPF ou CIM em agape_clientes (ou sincroniza de obreiros/visitantes no lojas_db)
    from sqlalchemy import or_, text
    res_cli = await db.execute(
        select(Cliente).where(
            or_(
                Cliente.cpf == cpf_limpo,
                Cliente.cim == cpf_limpo,
                Cliente.cpf == f"CIM:{cpf_limpo}"
            )
        )
    )
    cliente = res_cli.scalars().first()
    
    if not cliente:
        nome_auto = (dados.cliente_nome or "").strip()
        cim_auto = None
        tipo_auto = dados.tipo_consumidor or "CONVIDADO_NAO_MACOM"
        obreiro_id_auto = None
        visitante_id_auto = None

        try:
            res_ob = await db.execute(
                text("""
                    SELECT id, nome_completo, cpf, cim, email, telefone
                    FROM obreiros
                    WHERE REPLACE(REPLACE(COALESCE(cpf, ''), '.', ''), '-', '') = :t
                       OR TRIM(COALESCE(cim, '')) = :t_raw
                    LIMIT 1
                """),
                {"t": cpf_limpo, "t_raw": dados.cliente_cpf.strip()}
            )
            row_ob = res_ob.mappings().first()
            if row_ob:
                nome_auto = nome_auto or row_ob["nome_completo"]
                cim_auto = str(row_ob["cim"]).strip() if row_ob["cim"] else None
                cpf_limpo = (row_ob["cpf"] or "").replace(".", "").replace("-", "").strip() or f"CIM:{cim_auto}"
                tipo_auto = "IRMAO_QUADRO"
                obreiro_id_auto = row_ob["id"]
                dados.cliente_email = dados.cliente_email or row_ob["email"]
                dados.cliente_telefone = dados.cliente_telefone or row_ob["telefone"]
            else:
                res_vis = await db.execute(
                    text("""
                        SELECT id, nome_completo, cpf, cim, email, telefone
                        FROM visitantes
                        WHERE REPLACE(REPLACE(COALESCE(cpf, ''), '.', ''), '-', '') = :t
                           OR TRIM(COALESCE(cim, '')) = :t_raw
                        LIMIT 1
                    """),
                    {"t": cpf_limpo, "t_raw": dados.cliente_cpf.strip()}
                )
                row_vis = res_vis.mappings().first()
                if row_vis:
                    nome_auto = nome_auto or row_vis["nome_completo"]
                    cim_auto = str(row_vis["cim"]).strip() if row_vis["cim"] else None
                    cpf_limpo = (row_vis["cpf"] or "").replace(".", "").replace("-", "").strip() or f"CIM:{cim_auto}"
                    tipo_auto = "IRMAO_VISITANTE"
                    visitante_id_auto = row_vis["id"]
                    dados.cliente_email = dados.cliente_email or row_vis["email"]
                    dados.cliente_telefone = dados.cliente_telefone or row_vis["telefone"]
        except Exception:
            pass

        cliente = Cliente(
            cpf=cpf_limpo,
            cim=cim_auto,
            nome=nome_auto or f"Consumidor {cpf_limpo}",
            telefone=dados.cliente_telefone,
            email=dados.cliente_email,
            tipo_consumidor=tipo_auto,
            obreiro_esigma_id=obreiro_id_auto,
            visitante_esigma_id=visitante_id_auto
        )
        db.add(cliente)
        await db.flush()
    else:
        # Atualiza dados se fornecidos
        if dados.cliente_nome: cliente.nome = dados.cliente_nome.strip()
        if dados.cliente_telefone: cliente.telefone = dados.cliente_telefone
        if dados.cliente_email: cliente.email = dados.cliente_email

    # 2. Busca ou Registra o Cartão Físico
    res_cart = await db.execute(select(CartaoFisico).where(
        CartaoFisico.codigo_identificador == codigo_limpo,
        CartaoFisico.tenant_id == tenant_id
    ))
    cartao = res_cart.scalars().first()

    if not cartao:
        cartao = CartaoFisico(
            tenant_id=tenant_id,
            codigo_identificador=codigo_limpo,
            tipo=TipoCartaoFisico.CORINGA_TEMPORARIO,
            status=StatusCartaoFisico.EM_USO
        )
        db.add(cartao)
        await db.flush()
    else:
        # Se já estava em uso por outro cliente sem devolução formal, fecha o vínculo anterior
        if cartao.status == StatusCartaoFisico.EM_USO:
            res_vinc_antigo = await db.execute(select(VinculoCartaoCliente).where(
                VinculoCartaoCliente.cartao_id == cartao.id,
                VinculoCartaoCliente.ativo == True
            ))
            vinc_antigo = res_vinc_antigo.scalars().first()
            if vinc_antigo:
                vinc_antigo.ativo = False
                vinc_antigo.data_desvinculo = utc_now()
                vinc_antigo.observacao = "Desvinculado por nova associação"

        cartao.status = StatusCartaoFisico.EM_USO

    # 3. Cria a Comanda Pós-Paga vinculada ao cartão e ao cliente
    comanda = Comanda(
        tenant_id=tenant_id,
        cliente_id=cliente.id,
        nome_cliente=cliente.nome,
        identificador_cartao=codigo_limpo,
        status=StatusComanda.ABERTA
    )
    db.add(comanda)
    await db.flush()

    # 4. Registra o Vínculo Temporal para Auditoria Eterna
    vinculo = VinculoCartaoCliente(
        cartao_id=cartao.id,
        cliente_id=cliente.id,
        tenant_id=tenant_id,
        comanda_id=comanda.id,
        ativo=True
    )
    db.add(vinculo)

    await db.commit()
    await db.refresh(comanda)

    setattr(comanda, "total", 0.0)
    logger.info(f"Cartão coringa {codigo_limpo} associado com sucesso a {cliente.nome} (CPF: {cliente.cpf}). Comanda #{comanda.id}.")
    return comanda


@router.post("/devolver-coringa", response_model=DevolucaoResponse)
async def devolver_cartao_coringa(
    dados: DevolverCoringaRequest,
    db: AsyncSession = Depends(obter_sessao),
    usuario: Usuario = Depends(obter_usuario_logado)
):
    """
    (SITUAÇÃO ASSISTIDA / BALCÃO - CHECK-OUT)
    O cliente devolve o cartão no final do dia. O operador encerra o vínculo e o cartão
    volta para o gaveteiro (DISPONIVEL).
    O histórico de auditoria do cliente e da comanda permanece intacto para sempre!
    """
    tenant_id = usuario.tenant_id
    codigo_limpo = dados.codigo_cartao.strip().upper()
    trigrama_card, _, _ = extrair_trigrama_codigo(codigo_limpo)
    if trigrama_card and tenant_id:
        res_est = await db.execute(select(Estabelecimento).where(Estabelecimento.id == tenant_id))
        est_atual = res_est.scalars().first()
        trigrama_atual = resolver_trigrama_estabelecimento(est_atual, tenant_id)
        if trigrama_card != trigrama_atual:
            raise HTTPException(
                status_code=403,
                detail=f"Cartão '{codigo_limpo}' pertence ao estabelecimento '{trigrama_card}' (atual: '{trigrama_atual}').",
            )

    # 1. Busca o Cartão Físico
    res_cart = await db.execute(select(CartaoFisico).where(
        CartaoFisico.codigo_identificador == codigo_limpo,
        CartaoFisico.tenant_id == tenant_id
    ))
    cartao = res_cart.scalars().first()
    if not cartao:
        raise HTTPException(status_code=404, detail="Cartão físico não encontrado no sistema.")

    # 2. Busca o Vínculo Ativo
    res_vinc = await db.execute(
        select(VinculoCartaoCliente)
        .options(
            selectinload(VinculoCartaoCliente.cliente),
            selectinload(VinculoCartaoCliente.comanda).selectinload(Comanda.itens)
        )
        .where(
            VinculoCartaoCliente.cartao_id == cartao.id,
            VinculoCartaoCliente.ativo == True
        )
    )
    vinculo = res_vinc.scalars().first()
    if not vinculo:
        raise HTTPException(status_code=400, detail="Este cartão não possui nenhum vínculo ativo no momento.")

    cliente = vinculo.cliente
    comanda = vinculo.comanda

    total_consumido = 0.0
    if comanda and comanda.itens:
        total_consumido = sum(item.quantidade * item.valor_unitario for item in comanda.itens)

    # 3. Encerra a Comanda se solicitado
    if dados.confirmar_pagamento_e_fechamento and comanda and comanda.status == StatusComanda.ABERTA:
        comanda.status = StatusComanda.FECHADA
        comanda.data_fechamento = utc_now()
        
        # Registra a receita no financeiro
        from app.models.transacao_financeira import TransacaoFinanceira, TipoTransacao
        db.add(TransacaoFinanceira(
            tenant_id=tenant_id,
            tipo=TipoTransacao.RECEITA,
            valor=total_consumido,
            descricao=f"Fechamento Cartão Devolvido #{codigo_limpo} ({cliente.nome})",
            origem_id=comanda.id
        ))

    # 4. Desassociação Segura: Encerra o vínculo atual mas mantém o histórico eternamente
    vinculo.ativo = False
    vinculo.data_desvinculo = utc_now()
    vinculo.observacao = f"Cartão devolvido e liberado. Total comanda: R$ {total_consumido:.2f}"

    # 5. Libera o cartão para o gaveteiro
    cartao.status = StatusCartaoFisico.DISPONIVEL

    await db.commit()
    logger.info(f"Cartão {codigo_limpo} devolvido por {cliente.nome}. Total: R$ {total_consumido:.2f}. Cartão liberado para gaveteiro.")

    return DevolucaoResponse(
        mensagem="Cartão desassociado com sucesso e liberado para novo uso!",
        codigo_cartao=codigo_limpo,
        cliente_nome=cliente.nome,
        cliente_cpf=cliente.cpf,
        total_consumido=total_consumido,
        status_cartao=cartao.status.value,
        data_devolucao=utc_now()
    )


@router.get("/meu-identificador-digital", response_model=IdentificadorClienteResponse)
async def obter_meu_identificador_digital(
    usuario_atual: Usuario = Depends(obter_usuario_logado),
    db: AsyncSession = Depends(obter_sessao)
):
    """
    (CLIENT-SIDE QR CODE / IDENTIFICAÇÃO NO APP DO CLIENTE)
    Gera o identificador pessoal oficial do cliente para ser exibido na tela do celular.
    O leitor do operador ou da geladeira lê este QR Code para identificação imediata.
    """
    res_cli = await db.execute(select(Cliente).where(Cliente.cpf == usuario_atual.email))
    cliente = res_cli.scalars().first()
    
    if not cliente:
        # Se não existe cliente com esse email/cpf, cadastra automaticamente
        cliente = Cliente(
            cpf=usuario_atual.email,
            nome=usuario_atual.nome,
            email=usuario_atual.email
        )
        db.add(cliente)
        await db.commit()
        await db.refresh(cliente)

    # Busca o saldo na carteira deste bar
    res_cart = await db.execute(select(CarteiraCliente).where(
        CarteiraCliente.cliente_id == cliente.id,
        CarteiraCliente.tenant_id == usuario_atual.tenant_id
    ))
    carteira = res_cart.scalars().first()
    saldo = carteira.saldo if carteira else 0.0

    # Máscara de CPF (Ex: ***.***.789-00)
    cpf_raw = cliente.cpf
    cpf_mask = f"***.***.{cpf_raw[-5:-2] if len(cpf_raw) >= 5 else '***'}-{cpf_raw[-2:] if len(cpf_raw) >= 2 else '**'}"

    # Tag de Identificação Oficial do cliente (padrão USR-<id>)
    qr_tag = f"USR-{cliente.id}"

    return IdentificadorClienteResponse(
        identificador_qr=qr_tag,
        cliente_id=cliente.id,
        nome=cliente.nome,
        cpf_mascarado=cpf_mask,
        saldo_carteira=saldo,
        data_geracao=utc_now()
    )


# ==============================================================
# GERAÇÃO EM LOTE DE COMANDAS GENÉRICAS (CARTÕES CORINGA)
# ==============================================================
class GerarLoteCartoesRequest(BaseModel):
    quantidade: int = Field(50, ge=1, le=500, description="Quantidade de comandas genéricas a gerar (1 a 500)")
    prefixo: str = Field("CMD", min_length=2, max_length=12, description="Prefixo alfanumérico (ex: CMD, CRG)")


class CartaoLoteItemResponse(BaseModel):
    id: int
    codigo_identificador: str
    status: str
    criado_em: datetime


class GerarLoteCartoesResponse(BaseModel):
    trigrama: str
    prefixo: str
    quantidade_gerada: int
    primeiro_codigo: str
    ultimo_codigo: str
    cartoes: List[CartaoLoteItemResponse]


def _normalizar_prefixo_lote(prefixo: str) -> str:
    limpo = re.sub(r"[^A-Z0-9-]", "", (prefixo or "CMD").upper()).strip("-")
    return limpo or "CMD"


@router.post("/gerar-lote", response_model=GerarLoteCartoesResponse, status_code=status.HTTP_201_CREATED)
async def gerar_lote_comandas_genericas(
    dados: GerarLoteCartoesRequest,
    usuario_atual: Usuario = Depends(obter_usuario_logado),
    db: AsyncSession = Depends(obter_sessao),
):
    """
    Gera um lote sequencial de comandas genéricas reutilizáveis (`CartaoFisico` do tipo
    `CORINGA_TEMPORARIO` com status `DISPONIVEL`), ex.: `CMD-0001` a `CMD-0200`.
    """
    tenant_id = usuario_atual.tenant_id
    if not tenant_id:
        raise HTTPException(
            status_code=400,
            detail="Selecione uma loja/estabelecimento antes de gerar comandas genéricas.",
        )
    res_est = await db.execute(select(Estabelecimento).where(Estabelecimento.id == tenant_id))
    est = res_est.scalars().first()
    trigrama = resolver_trigrama_estabelecimento(est, tenant_id)
    if est and not est.trigrama:
        est.trigrama = trigrama

    tipo_prefixo = _normalizar_prefixo_lote(dados.prefixo)
    prefixo = tipo_prefixo if tipo_prefixo.startswith(f"{trigrama}-") else f"{trigrama}-{tipo_prefixo}"

    res_exist = await db.execute(
        select(CartaoFisico.codigo_identificador).where(
            CartaoFisico.codigo_identificador.like(f"{prefixo}-%"),
        )
    )
    existentes = res_exist.scalars().all()

    maior_seq = 0
    padrao_seq = re.compile(rf"^{re.escape(prefixo)}-(\d+)$")
    for cod in existentes:
        m = padrao_seq.match((cod or "").upper())
        if m:
            maior_seq = max(maior_seq, int(m.group(1)))

    largura = max(4, len(str(maior_seq + dados.quantidade)))
    novos_cartoes: List[CartaoFisico] = []
    for i in range(1, dados.quantidade + 1):
        seq = maior_seq + i
        codigo = f"{prefixo}-{seq:0{largura}d}"
        novos_cartoes.append(
            CartaoFisico(
                tenant_id=tenant_id,
                codigo_identificador=codigo,
                tipo=TipoCartaoFisico.CORINGA_TEMPORARIO,
                status=StatusCartaoFisico.DISPONIVEL,
            )
        )

    db.add_all(novos_cartoes)
    await db.commit()
    for cartao in novos_cartoes:
        await db.refresh(cartao)

    return GerarLoteCartoesResponse(
        trigrama=trigrama,
        prefixo=prefixo,
        quantidade_gerada=len(novos_cartoes),
        primeiro_codigo=novos_cartoes[0].codigo_identificador,
        ultimo_codigo=novos_cartoes[-1].codigo_identificador,
        cartoes=[
            CartaoLoteItemResponse(
                id=c.id,
                codigo_identificador=c.codigo_identificador,
                status=c.status.value,
                criado_em=c.data_cadastro,
            )
            for c in novos_cartoes
        ],
    )


@router.get("/lote", response_model=List[CartaoLoteItemResponse])
async def listar_comandas_genericas(
    status_filtro: Optional[str] = Query(None, description="DISPONIVEL, EM_USO ou EXTRAVIADO"),
    usuario_atual: Usuario = Depends(obter_usuario_logado),
    db: AsyncSession = Depends(obter_sessao),
):
    """Lista as comandas genéricas (cartões coringa) cadastradas na loja, migrando códigos legados sem trigrama."""
    stmt = select(CartaoFisico).where(CartaoFisico.tenant_id == usuario_atual.tenant_id)
    if status_filtro:
        try:
            st_enum = StatusCartaoFisico(status_filtro.upper())
            stmt = stmt.where(CartaoFisico.status == st_enum)
        except ValueError:
            raise HTTPException(status_code=400, detail="status_filtro inválido. Use DISPONIVEL, EM_USO ou EXTRAVIADO.")

    res = await db.execute(stmt.order_by(CartaoFisico.id.asc()))
    cartoes = res.scalars().all()

    if usuario_atual.tenant_id and cartoes:
        res_est = await db.execute(select(Estabelecimento).where(Estabelecimento.id == usuario_atual.tenant_id))
        est = res_est.scalars().first()
        trigrama = resolver_trigrama_estabelecimento(est, usuario_atual.tenant_id)
        if est and not est.trigrama:
            res_tri_dup = await db.execute(
                select(Estabelecimento.id).where(Estabelecimento.trigrama == trigrama)
            )
            if not res_tri_dup.scalars().first():
                est.trigrama = trigrama

        res_todos_codigos = await db.execute(select(CartaoFisico.codigo_identificador))
        codigos_em_uso = {(cod or "").strip().upper() for cod in res_todos_codigos.scalars().all()}

        migrados = False
        for c in cartoes:
            tri_existente, tipo_existente, _ = extrair_trigrama_codigo(c.codigo_identificador or "")
            if not tri_existente and tipo_existente in ("CMD", "USR"):
                codigo_antigo = c.codigo_identificador
                novo_codigo = f"{trigrama}-{codigo_antigo.strip().upper()}"
                if novo_codigo in codigos_em_uso:
                    prefixo_tipo = f"{trigrama}-{tipo_existente}"
                    padrao_seq = re.compile(rf"^{re.escape(prefixo_tipo)}-(\d+)$")
                    maior_seq = 0
                    for cod_ex in codigos_em_uso:
                        m = padrao_seq.match(cod_ex)
                        if m:
                            maior_seq = max(maior_seq, int(m.group(1)))
                    seq = maior_seq + 1
                    while f"{prefixo_tipo}-{seq:04d}" in codigos_em_uso:
                        seq += 1
                    novo_codigo = f"{prefixo_tipo}-{seq:04d}"

                codigos_em_uso.add(novo_codigo)
                c.codigo_identificador = novo_codigo
                db.add(c)
                res_com = await db.execute(
                    select(Comanda).where(
                        Comanda.tenant_id == usuario_atual.tenant_id,
                        Comanda.identificador_cartao == codigo_antigo,
                    )
                )
                for com in res_com.scalars().all():
                    com.identificador_cartao = novo_codigo
                    db.add(com)
                migrados = True
        if migrados:
            await db.commit()
            for c in cartoes:
                await db.refresh(c)
    return [
        CartaoLoteItemResponse(
            id=c.id,
            codigo_identificador=c.codigo_identificador,
            status=c.status.value,
            criado_em=c.data_cadastro,
        )
        for c in cartoes
    ]


@router.delete("/lote/resetar")
async def resetar_comandas_genericas(
    usuario_atual: Usuario = Depends(obter_usuario_logado),
    db: AsyncSession = Depends(obter_sessao),
):
    """
    Remove todas as comandas genéricas que NÃO estão em uso (status != EM_USO)
    para permitir regenerar a numeração do zero com o trigrama oficial da Loja.
    """
    if (usuario_atual.cargo or "").upper() not in ("SUPERADMIN", "WEBMASTER"):
        raise HTTPException(status_code=403, detail="Apenas Webmaster ou SuperAdmin pode resetar o lote.")
    if not usuario_atual.tenant_id:
        raise HTTPException(status_code=400, detail="Selecione uma loja/estabelecimento.")

    res = await db.execute(
        select(CartaoFisico).where(
            CartaoFisico.tenant_id == usuario_atual.tenant_id,
            CartaoFisico.status != StatusCartaoFisico.EM_USO,
        )
    )
    removiveis = res.scalars().all()
    qtd = len(removiveis)
    for c in removiveis:
        await db.delete(c)
    await db.commit()
    return {"ok": True, "removidos": qtd}
