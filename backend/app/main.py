from fastapi import FastAPI
from contextlib import asynccontextmanager

from app.core.config import config
from app.core.logger import configurar_logs, logger
from app.core.database import engine, Base
import app.models # Garante que os modelos sejam carregados
from app.core.exceptions import (
    BipFyException, 
    tratar_excecao_customizada, 
    tratar_excecao_global
)
from app.api.routers.produto_router import router as produto_router
from app.api.routers.comanda_router import router as comanda_router
from app.api.routers.auth_router import router as auth_router
from app.api.routers.tenant_router import router as tenant_router
from app.api.routers.usuario_router import router as usuario_router
from app.api.routers.financeiro_router import router as financeiro_router
from app.api.routers.upload_router import router as upload_router
from app.api.routers.webhook_router import router as webhook_router
from app.api.routers.kds_router import router as kds_router
from app.api.routers.checkout_router import router as checkout_router
from app.api.routers.cartao_router import router as cartao_router
from app.api.routers.metagob_router import router as metagob_router
from app.api.routers.catalogo_mestre_router import router as catalogo_mestre_router
from app.api.routers.realtime_router import router as realtime_router
from app.api.routers.pre_pedido_router import router as pre_pedido_router
from app.api.routers.log_evento_router import router as log_evento_router
from app.api.routers.esigma_router import router as esigma_router
from app.services.realtime_bus import realtime_bus

from fastapi.middleware.cors import CORSMiddleware

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Executado ao iniciar a aplicação
    configurar_logs()
    
    # Criando as tabelas no banco de dados automaticamente para o ambiente de desenvolvimento
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

        def _migrar_colunas_pendentes(sync_conn):
            from sqlalchemy import inspect, text
            from app.models.produto import Produto
            from app.models.cliente import Cliente
            from app.models.usuario import Usuario
            from app.models.estabelecimento import Estabelecimento
            tabela_prod = Produto.__tablename__
            tabela_cli = Cliente.__tablename__
            tabela_usr = Usuario.__tablename__
            tabela_est = Estabelecimento.__tablename__
            insp = inspect(sync_conn)
            colunas_produtos = {c["name"] for c in insp.get_columns(tabela_prod)}
            if "codigos_barras_alternativos" not in colunas_produtos:
                if sync_conn.dialect.name == "postgresql":
                    sync_conn.execute(text(
                        f"ALTER TABLE {tabela_prod} ADD COLUMN codigos_barras_alternativos JSONB NOT NULL DEFAULT '[]'::jsonb"
                    ))
                else:
                    sync_conn.execute(text(
                        f"ALTER TABLE {tabela_prod} ADD COLUMN codigos_barras_alternativos JSON NOT NULL DEFAULT '[]'"
                    ))

            colunas_clientes = {c["name"] for c in insp.get_columns(tabela_cli)}
            if "limite_sessao" not in colunas_clientes:
                sync_conn.execute(text(f"ALTER TABLE {tabela_cli} ADD COLUMN limite_sessao FLOAT NULL"))
            if "autorizacao_pausada" not in colunas_clientes:
                default_bool = "FALSE" if sync_conn.dialect.name == "postgresql" else "0"
                sync_conn.execute(text(
                    f"ALTER TABLE {tabela_cli} ADD COLUMN autorizacao_pausada BOOLEAN NOT NULL DEFAULT {default_bool}"
                ))

            colunas_usuarios = {c["name"] for c in insp.get_columns(tabela_usr)}
            if "cpf" not in colunas_usuarios:
                sync_conn.execute(text(f"ALTER TABLE {tabela_usr} ADD COLUMN cpf VARCHAR(20) NULL"))
            if "telefone" not in colunas_usuarios:
                sync_conn.execute(text(f"ALTER TABLE {tabela_usr} ADD COLUMN telefone VARCHAR(30) NULL"))
            if "tipo_vinculo" not in colunas_usuarios:
                sync_conn.execute(text(
                    f"ALTER TABLE {tabela_usr} ADD COLUMN tipo_vinculo VARCHAR(40) NOT NULL DEFAULT 'CONTRATADO_EXTERNO'"
                ))
            if "familiar_esigma_id" not in colunas_usuarios:
                sync_conn.execute(text(f"ALTER TABLE {tabela_usr} ADD COLUMN familiar_esigma_id INTEGER NULL"))
            if "obreiro_responsavel_id" not in colunas_usuarios:
                sync_conn.execute(text(f"ALTER TABLE {tabela_usr} ADD COLUMN obreiro_responsavel_id INTEGER NULL"))
            if "codigo_qr_operador" not in colunas_usuarios:
                sync_conn.execute(text(f"ALTER TABLE {tabela_usr} ADD COLUMN codigo_qr_operador VARCHAR(64) NULL"))

            colunas_est = {c["name"] for c in insp.get_columns(tabela_est)}
            if "point_device_id" not in colunas_est:
                sync_conn.execute(text(f"ALTER TABLE {tabela_est} ADD COLUMN point_device_id VARCHAR(80) NULL"))
            if "impressora_rede_ip" not in colunas_est:
                sync_conn.execute(text(f"ALTER TABLE {tabela_est} ADD COLUMN impressora_rede_ip VARCHAR(45) NULL"))
            if "trigrama" not in colunas_est:
                sync_conn.execute(text(f"ALTER TABLE {tabela_est} ADD COLUMN trigrama VARCHAR(6) NULL"))

        await conn.run_sync(_migrar_colunas_pendentes)
        logger.info("Tabelas do banco de dados sincronizadas.")

    await realtime_bus.start_pg_listener()
    logger.info("API do BipFy iniciada com sucesso.")
    yield
    # Executado ao encerrar a aplicação
    await realtime_bus.stop_pg_listener()
    logger.info("API do BipFy sendo desligada.")

app = FastAPI(
    title="e-Sigma Taverna — Gestão de Consumo, Estoque e Autoatendimento",
    description="API do módulo Taverna integrado ao e-Sigma (lojas_db): PDV Totem/Mobile, Estoque FEFO, Pagamentos e Tempo Real (SSE).",
    version=config.VERSAO,
    root_path="/api",
    lifespan=lifespan
)

# Configuração de CORS (Permitir que o Frontend Local, Mobile LAN e Produção conectem na API)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8081", # Expo Web / Mobile
        "capacitor://localhost",
        "http://69.62.89.211",
        "https://69.62.89.211",
    ],
    allow_origin_regex=r"^https?://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Registro dos middlewares de tratamento de erros
app.add_exception_handler(BipFyException, tratar_excecao_customizada) # type: ignore
app.add_exception_handler(Exception, tratar_excecao_global)

# Registro das Rotas (Routers)
app.include_router(auth_router)
app.include_router(tenant_router)
app.include_router(usuario_router)
app.include_router(produto_router)
app.include_router(comanda_router)
app.include_router(financeiro_router)
app.include_router(upload_router)
app.include_router(webhook_router)
app.include_router(kds_router)
app.include_router(checkout_router)
app.include_router(cartao_router)
app.include_router(metagob_router)
app.include_router(catalogo_mestre_router)
app.include_router(realtime_router)
app.include_router(pre_pedido_router)
app.include_router(log_evento_router)
app.include_router(esigma_router)

@app.get("/", tags=["Healthcheck"])
async def root():
    """
    Rota básica para verificação de disponibilidade (Healthcheck).
    """
    logger.info("Requisição recebida na rota raiz.")
    return {"mensagem": "Bem-vindo à API do BipFy Sistema de Gerenciamento de Comércios"}
