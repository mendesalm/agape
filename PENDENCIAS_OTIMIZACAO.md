# Lista de Pendências de Otimização e Evolução — **E-Sigma ∴ Taverna**

Registro vivo das melhorias técnicas, integrações pendentes e evoluções planejadas para o projeto.

---

## Já Concluído
- [x] **SSE Multi-Worker (`PostgreSQL LISTEN/NOTIFY`):** broadcast entre workers Uvicorn em `backend/app/services/realtime_bus.py` e `backend/app/main.py`.
- [x] **Code-Splitting (`React.lazy()` + `Suspense`):** carregamento sob demanda em `frontend/src/App.tsx` (bundle inicial reduzido de ~1,46 MB para ~349 kB).
- [x] **Impressão Silenciosa conectada ao PDV:** disparo automático de `imprimirCupomSilencioso()` no modo `KIOSK_TABLET` em `frontend/src/pages/Comandas.tsx`.
- [x] **Configuração de Hardware por Loja:** exposição de `point_device_id` e `impressora_rede_ip` em `tenant_schema.py`, `tenant_router.py` e `frontend/src/pages/Instancias.tsx`.
- [x] **Swagger UI (`/api/docs`):** correção de `root_path="/api"` e atualização de título/descrição em `backend/app/main.py`.
- [x] **Suíte Inicial de Testes:** `backend/tests/test_core_flows.py` com testes unitários base (`unittest`) e `frontend/src/services/barcodeRouter.test.ts` (`node --test`).
- [x] **Adoção do Alembic:** `backend/alembic.ini`, `backend/alembic/env.py` e revisão baseline `0001_baseline` configurados.
- [x] **Remoção de Segredos Hardcoded:** `ASAAS_WEBHOOK_SECRET` movido para `config.py` (`backend/.env`).
- [x] **Modernização de `datetime.utcnow()`:** substituído pelo helper `utc_now()` em `backend/app/core/datetime_utils.py` e `datetime.now(timezone.utc)` no JWT.
- [x] **Modularização de Modais:** extraídos `ListaComprasEconomoModal.tsx`, `RelatorioEstoquePeriodoModal.tsx` e `utils/pdfImpressao.ts` de `GerenteLogistica.tsx`.
- [x] **Bundle Local Android (Capacitor):** `capacitor.config.ts` configurado com `dist/` embutido (sem `server.url`), fallback `Capacitor.isNativePlatform()` em `api.ts` e workflow `.github/workflows/android-apk.yml` para geração do APK.

---

## Pendências — Prioridade Alta (Produção & Hardware)

### 1. Pagamentos Mercado Pago (Aguardando Credenciais / Homologação)
- [ ] **Validação HMAC-SHA256 do Webhook:** validar assinatura `x-signature` com `MERCADOPAGO_WEBHOOK_SECRET` em `backend/app/api/routers/webhook_router.py` (`POST /webhooks/mercadopago`).
- [ ] **Ativação em Produção:** configurar `MOCK_PAYMENT=false` e `MERCADOPAGO_ACCESS_TOKEN` no `.env` da VPS para operar Pix Dinâmico e **Point Smart 2** reais.
- [ ] **Tap to Pay / App-to-App (`STANDALONE_MOBILE`):** implementar fluxo `TAP_LINK` / deep link do Mercado Pago Point Tap no celular do operador.

### 2. Hardware Nativo Android (Capacitor)
- [ ] **Instalar `@capacitor-mlkit/barcode-scanning`:** adicionar pacote nativo em `frontend/` e ativar leitura contínua com controle de lanterna em `frontend/src/services/cameraScannerService.ts`.
- [ ] **Modo Inventário Contínuo (`INVENTORY_MODE`):** criar modo dedicado de contagem rápida (bipagem contínua somando `+1` e exibindo divergência em tempo real) em `frontend/src/pages/GerenteLogistica.tsx` + endpoint `POST /produtos/inventario/contagem`.
- [ ] **Homologação Física Coibeu 8360 & Tomate MDK-104:** validar `ThermalPrinterPlugin.java` (`CP850`/`CP860` e corte `GS V`) com `VITE_MOCK_PRINTER=false` e testar USB HID no Samsung Galaxy Tab A11+.
- [ ] **Lock Task Mode (Modo Kiosk):** configurar Device Owner / MDM no tablet do balcão para travamento completo no app.

---

## Pendências — Prioridade Média (Arquitetura, Segurança & Qualidade)

### 3. Segurança & Banco de Dados
- [x] **Adoção do Alembic:** configurado em `backend/alembic.ini` e `backend/alembic/` com `0001_baseline.py` (mantido `_migrar_colunas_pendentes` como fallback de startup).
- [x] **Remoção de Segredos Padrão:** `ASAAS_WEBHOOK_SECRET` movido para `Configuracoes` em `backend/app/core/config.py` sem fallback hardcoded em `webhook_router.py`. *(Pendente: exigir `SECRET_KEY` obrigatória em produção sem valor padrão).*
- [x] **Modernizar `datetime.utcnow()`:** todas as ocorrências em `backend/app/` migradas para `utc_now()` (`backend/app/core/datetime_utils.py`) e `datetime.now(timezone.utc)` (`security.py`).

### 4. Manutenibilidade & Consolidação
- [x] **Modularização de Páginas Grandes (Parcial):** `ListaComprasEconomoModal.tsx`, `RelatorioEstoquePeriodoModal.tsx` e `pdfImpressao.ts` extraídos de `GerenteLogistica.tsx`. *(Pendente: modularizar `Comandas.tsx` e `PortalCliente.tsx`).*
- [ ] **Manutenção do App Mobile:** pasta `mobile/` (Expo/React Native) **mantida** no repositório por decisão do projeto.

### 5. Cobertura de Testes Automatizados
- [x] **Testes Unitários Backend (Parcial):** `backend/tests/test_core_flows.py` expandido (5 testes cobrindo `MockPaymentProvider`, `RealtimeBus`, schemas de cliente/pagamento, hash/JWT e `utc_now`). *(Pendente: testes de integração com PostgreSQL para baixa FEFO, trava de dependentes e idempotência de checkout/webhook).*
- [x] **Testes Frontend (Parcial):** `frontend/src/services/barcodeRouter.test.ts` criado e executado com `node --test` (5 casos cobrindo `CMD-*`, `USR-*`, legados, `PRD-*`/EAN, `ADM-*` e `UNKNOWN`). *(Pendente: testes E2E com `playwright` para fluxo híbrido do PDV e seleção múltipla de EANs).*
