# Handoff Técnico — E-Sigma ∴ Taverna (Totem, Mobile, Bar e Estoque)

**Data de Atualização:** 30/11/2026  
**Status do Projeto:** Operacional e Sincronizado (`origin/main` — commit `b94c0ac`)  
**Principais Entregas Recentes:**
- `b94c0ac`: *chore: aplicar otimizacoes de banco/seguranca, modularizacao e testes (itens 3, 4 e 5)*
- **Arquitetura Totem + Mobile (`KIOSK_TABLET` / `STANDALONE_MOBILE`):** `runtimeProfile.ts`, `barcodeRouter.ts`, `useBarcodeScanner.ts`, `cameraScannerService.ts`, `printerService.ts`, `ThermalPrinterPlugin.java`, `MainActivity.java` e `device_filter.xml`.
- **Pagamentos & Tempo Real:** `PaymentProvider` (`MockPaymentProvider` + interface Point Smart 2 / Pix Dinâmico), `PagamentoIntencao`, `realtime_bus.py` + `GET /realtime/stream` (SSE) e `useRealtimeEvents.ts`.
- **Banco, Segurança & Testes:** Alembic configurado (`0001_baseline.py`), migração completa de `datetime.utcnow()` para `utc_now()`, `ASAAS_WEBHOOK_SECRET` em `config.py`, modularização de `GerenteLogistica.tsx` e suíte de testes unitários backend/frontend.

---

## 1. Visão Geral da Arquitetura em 3 Macro-Níveis

O aplicativo **e-Sigma Ágape** (`https://agape.e-sigma.app`) foi formalmente reestruturado em **3 Níveis de Acesso e Experiência (Personas)**, unificados pela nova linguagem de design tátil **Tactile Velocity** (baseada no Google Stitch):

```
                                  E-SIGMA ÁGAPE
                                        │
         ┌──────────────────────────────┼──────────────────────────────┐
         ▼                              ▼                              ▼
  [NÍVEL GERENTE]               [NÍVEL VENDEDOR]               [NÍVEL CLIENTE]
  • /app/financeiro             • /app/comandas                • /app/cliente
  • /app/logistica              • Balcão & Salão               • Portal do Obreiro
```

---

## 2. Detalhamento dos Módulos Entregues

### A. Nível GERENTE

1. **Submenu Financeiro (`/app/financeiro` — `GerenteFinanceiro.tsx`):**
   - **4 KPIs Táteis:** Faturamento Bruto da Noite, Lucro Líquido do Bar, Inadimplência Total e Ticket Médio por Irmão.
   - **5 Tiles Simétricos de Arrecadação:** Separação precisa por forma de pagamento (Pix, Cartão de Débito, Cartão de Crédito, Dinheiro e Saldo Bar/Fiado).
   - **3 Abas Operacionais:**
     - *Extrato de Vendas:* Histórico de transações com filtros e valores.
     - *Irmãos Devedores:* Lista de débitos pendentes com dados de contato (WhatsApp/telefone) e botão `[ 📋 Copiar Cobrança Pix ]` com chave dinâmica pronta.
     - *Fechamento / Gaveta de Caixa:* Conciliação física entre valor contado em espécie na gaveta e valor do sistema, registrando sobras ou quebras com justificativa e assinatura digital do operador.
   - **Backend:** `GET /financeiro/resumo` enriquecido com cálculo de inadimplência e lista detalhada de devedores.

2. **Submenu Logística (`/app/logistica` — `GerenteLogistica.tsx`):**
   - **Controle de Estoque em 2 Níveis:** Separação física clara entre estoque no **Armazém/Depósito Central** e estoque exposto na **Gôndola/Display do Balcão**.
   - **Alertas de Reposição e Validade FEFO:** Identificação visual prioritária de itens com validade próxima (FEFO - *First Expire, First Out*) e estoque abaixo do mínimo.
   - **Modais Táteis Especializados:**
     - *Transferência para Gôndola:* Abastecimento do balcão retirando do armazém.
     - *Cadastro Rápido de Produto:* Criação com categorias, código de barras e QR Tag.
     - *Registro de Perda/Quebra:* Classificação de descarte com dedução automática de custo no caixa do bar.
     - *Entrada de Lote FEFO:* Cadastro de novos lotes com data de validade auditável.
     - *Etiqueta QR Code:* Pré-visualização e impressão de etiquetas térmicas para identificação de produtos.
   - **Modularização:** `ListaComprasEconomoModal.tsx`, `RelatorioEstoquePeriodoModal.tsx` e `utils/pdfImpressao.ts` extraídos para subcomponentes dedicados.

### D. Infraestrutura Totem / Mobile, Hardware & Segurança
- **Perfis Adaptativos (`runtimeProfile.ts` + `MainActivity.java`):** detecção dinâmica via `smallestScreenWidthDp >= 600` (`KIOSK_TABLET` em paisagem com modo imersivo e `FLAG_KEEP_SCREEN_ON`) vs `< 600` (`STANDALONE_MOBILE` em retrato), mantendo também a pasta `mobile/` (Expo/React Native).
- **Leitura Unificada (`barcodeRouter.ts` + `useBarcodeScanner.ts` + `cameraScannerService.ts`):** roteamento único para `CMD-*`, `USR-*`, `PRD-*`, `ADM-*`, EAN-8/13/UPC e legados `AGAPE:CLI:*` / `TAVERNA:CLI:*`, via leitor USB HID (`< 50ms + Enter`) ou câmera em leitura única (`html5-qrcode`).
- **Impressão Silenciosa (`ThermalPrinterPlugin.java` + `printerService.ts`):** suporte USB OTG ESC/POS (Coibeu 8360, codepage `CP860`/`CP850`, corte `GS V`) e TCP/IP porta `9100`, com modo mock via `VITE_MOCK_PRINTER`.
- **Pagamentos & Tempo Real (`PaymentProvider` + SSE):** `POST /checkout/iniciar-pagamento` com `idempotency_key`, `MockPaymentProvider`, `realtime_bus.py` (`GET /realtime/stream`) e `useRealtimeEvents.ts`.
- **Banco, Segurança & Testes:** Alembic (`backend/alembic/`), `utc_now()` (`backend/app/core/datetime_utils.py`), Swagger `/docs` documentado em PT-BR, `backend/tests/test_core_flows.py` (5 testes) e `frontend/src/services/barcodeRouter.test.ts` (5 testes).

---

### B. Nível VENDEDOR (Módulo Salão — `/app/comandas` — `Comandas.tsx`)

- **3 Pilares de Atendimento:**
  1. *Recepção:* Cadastrar novo cliente / visitante e associar cartão físico coringa (RFID / QR Code).
  2. *Balcão:* Bipagem ágil por câmera em leitura única (`PdvMobileScannerModal.tsx`), conferência tátil com atalhos `+1, +2, +5, +10`, e botão `[ ↶ Anular ]` com estorno imediato de itens lançados acidentalmente.
  3. *Caixa / Check-out:* Fechamento rápido (`FecharComandaModal.tsx`) com 3 tiles simétricos (`PIX`, `Cartão / POS`, `Dinheiro`), QR Code Pix com temporizador regressivo (`⏱ 05:00`) e opção integrada `[✓] Devolver e Liberar Cartão Físico`.
- **Identificação pelo Nome do Irmão:**
  - Avatar tipográfico com iniciais (foto de perfil opcional, nunca obrigatória).
  - Busca rápida em 3 tiles simétricos (`CPF`, `CIM`, `NOME/CARTÃO`).

---

### C. Nível CLIENTE (Portal do Obreiro — `/app/cliente` — `PortalCliente.tsx`)

- **Hero Bar de Telemetria:**
  - Saldo disponível na conta do Bar (esmeralda se positivo, âmbar se zerado).
  - Cartão físico atualmente vinculado (`CARTAO-XX`).
  - Total de consumo na comanda da noite.
- **Navegação Simétrica nas 4 Opções do Irmão:**
  1. **📋 Cadastro:** Visualização dos dados maçônicos e formulário instantâneo para edição de WhatsApp/celular (usado no envio automático de faturas) e e-mail.
  2. **📑 Relatório (Faturas):** Histórico de comandas de sessões anteriores com detalhamento item a item e botão `[ 🖨 Ver Cupom Térmico ]` (`ComprovanteTermicoModal.tsx`).
  3. **💳 Crédito (Inserção de Saldos):** Saldo atual e atalhos rápidos (`R$ 20`, `R$ 50`, `R$ 100`, `R$ 200` ou valor personalizado) com geração dinâmica de QR Code Pix e Copia e Cola.
  4. **⚡ Pagamentos (Quitação da Noite & Auto-checkout):**
     - Se houver comanda aberta: exibição dos itens consumidos e botão de pagamento direto via Pix no celular ou débito imediato do saldo da carteira do bar, incluindo devolução/desvinculação do cartão físico.
     - Se não houver pendências: card tátil em esmeralda confirmando que a conta está 100% liquidada.

---

## 3. Diretrizes de Design Aplicadas (Tactile Velocity)

- **Paleta de Cores:**
  - Fundo Obsidian: `#0B1326`
  - Superfícies Elevadas: `#131B2E`, `#171F33`, `#1E293B`
  - Bordas Sólidas: `#334155`
  - Ação / Sucesso: Esmeralda `#10B981` / `#4EDEA3`
  - Atenção / FEFO: Âmbar `#F59E0B` / `#FFB95F`
  - Telemetria / Financeiro: Ciano `#38BDF8` / `#7BD0FF`
  - **Purple Ban:** Zero tons de roxo/violeta no CSS e componentes.
- **Identificação:** Prioridade absoluta ao Nome do Irmão (`Ir.'. {nome}`) e CIM maçônico.
- **Ergonomia Móvel:** Alvos de toque generosos (`min-h-[44px]` a `min-h-[48px]`), fontes de alto contraste e otimização para economia de bateria em telas AMOLED.

---

## 4. Portas e Processos em Execução no Ambiente de Desenvolvimento

| Serviço | Diretório | Comando / Descrição | URL / Acesso |
| :--- | :--- | :--- | :--- |
| **Taverna Frontend (Vite)** | `c:\Users\engan\Documents\Barix\frontend` | `npm run dev` | `https://localhost:5179` / Build: `npm run build` |
| **Taverna Backend (FastAPI)** | `c:\Users\engan\Documents\Barix\backend` | `python -m uvicorn app.main:app --host 0.0.0.0 --port 8007` | `http://localhost:8007` / Swagger: `/docs` |

---

## 5. Próximos Passos & Pendências Registradas

As pendências detalhadas de evolução e homologação estão controladas em [`PENDENCIAS_OTIMIZACAO.md`](./PENDENCIAS_OTIMIZACAO.md), destacando-se:
1. **Integração Live Mercado Pago (Point Smart 2 + Pix Dinâmico):** credenciais de produção, validação real de `x-signature` no webhook e testes de ponta a ponta com a maquininha.
2. **Modo Inventário (`INVENTORY_MODE`):** conferência de estoque por leitura única + quantidade contada e endpoint `POST /produtos/inventario/contagem`.
3. **Homologação Física de Hardware:** testes presenciais com Coibeu 8360 (`VITE_MOCK_PRINTER=false`), leitor Tomate MDK-104 no Galaxy Tab A11+ e configuração de Lock Task Mode (MDM).
