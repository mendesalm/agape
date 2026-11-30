# Lista de Pendências de Otimização e Evolução — **E-Sigma ∴ Taverna**

Registro vivo das melhorias técnicas, integrações pendentes e evoluções planejadas para o projeto.

---

## Já Concluído
- [x] **SSE Multi-Worker (`PostgreSQL LISTEN/NOTIFY`):** broadcast entre workers Uvicorn em `backend/app/services/realtime_bus.py` e `backend/app/main.py`.
- [x] **Code-Splitting (`React.lazy()` + `Suspense`):** carregamento sob demanda em `frontend/src/App.tsx` (bundle inicial reduzido de ~1,46 MB para ~349 kB).
- [x] **Impressão Silenciosa conectada ao PDV:** disparo automático de `imprimirCupomSilencioso()` no modo `KIOSK_TABLET` em `frontend/src/pages/Comandas.tsx`.
- [x] **Configuração de Hardware por Loja:** exposição de `point_device_id` e `impressora_rede_ip` em `tenant_schema.py`, `tenant_router.py` e `frontend/src/pages/Instancias.tsx`.
- [x] **Swagger UI (`/api/docs`):** correção de `root_path="/api"` e atualização de título/descrição em `backend/app/main.py`.
- [x] **Suíte Inicial de Testes:** `backend/tests/test_core_flows.py` com testes unitários base (`unittest`).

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
- [ ] **Adoção do Alembic:** substituir migrações manuais em `_migrar_colunas_pendentes` (`backend/app/main.py`) por versões controladas via Alembic.
- [ ] **Remoção de Segredos Padrão:** exigir `SECRET_KEY` e `ASAAS_WEBHOOK_SECRET` via variáveis de ambiente sem fallback inseguro (`backend/app/core/config.py` e `webhook_router.py`).
- [ ] **Modernizar `datetime.utcnow()`:** migrar ocorrências de `datetime.utcnow()` para `datetime.now(timezone.utc)` (evitando `DeprecationWarning` no Python 3.12+).

### 4. Manutenibilidade & Consolidação
- [ ] **Modularização de Páginas Grandes:** dividir `GerenteLogistica.tsx`, `Comandas.tsx` e `PortalCliente.tsx` em subcomponentes menores e focados.
- [ ] **Consolidação do App Mobile:** aposentar/arquivar a pasta `mobile/` (Expo/React Native) após validação do APK único gerado via `frontend/android/` (Capacitor).

### 5. Cobertura de Testes Automatizados
- [ ] **Testes de Integração Backend:** cobrir baixa FEFO de lotes, trava de limite/pausa de dependentes, idempotência de `POST /checkout/iniciar-pagamento` e processamento do webhook.
- [ ] **Testes Frontend (`vitest` / `playwright`):** cobrir `barcodeRouter`, fluxo híbrido do PDV e seleção múltipla de EANs.
