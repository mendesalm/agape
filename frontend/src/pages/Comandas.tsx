import { useEffect, useState, useRef, type FormEvent } from 'react';
import { api } from '../services/api';
import {
  QrCode,
  ScanBarcode,
  Keyboard,
  Camera,
  UserPlus,
  Users,
  Wallet,
  CheckCircle2,
  ArrowRight,
  Search,
  Plus,
  Minus,
  UtensilsCrossed,
  Receipt,
  CreditCard,
  X,
  ShoppingBag,
  Sparkles,
  BadgeCheck,
  Radio,
  RotateCcw,
  ClipboardList,
  Lock,
  Printer,
  AlertTriangle,
} from 'lucide-react';
import { LeitorQrCameraModal } from '../components/LeitorQrCameraModal';
import { ProdutoGlassThumb } from '../components/ProdutoGlassThumb';
import { FecharComandaModal } from '../components/FecharComandaModal';
import { ComprovanteTermicoModal, type DadosComprovante } from '../components/ComprovanteTermicoModal';
import { GeradorComandasLoteModal } from '../components/GeradorComandasLoteModal';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { useRealtimeEvents } from '../hooks/useRealtimeEvents';
import { parseBarcode, type BarcodeAction } from '../services/barcodeRouter';
import { getRuntimeConfig } from '../config/runtimeProfile';
import { emitirFeedbackBip } from '../services/cameraScannerService';
import { imprimirCupomSilencioso } from '../services/printerService';

interface ItemComanda {
  id: number;
  produto_id: number;
  produto_nome?: string;
  produto_foto_url?: string;
  quantidade: number;
  valor_unitario: number;
  status?: string;
  observacao?: string;
}

interface Comanda {
  id: number;
  cliente_id?: number;
  nome_cliente?: string;
  identificador_cartao?: string;
  status: 'ABERTA' | 'FECHADA' | 'CANCELADA';
  data_abertura: string;
  total?: number;
  itens: ItemComanda[];
}

interface Produto {
  id: number;
  nome: string;
  preco_venda: number;
  quantidade_gondola?: number;
  quantidade_estoque: number;
  codigo_barras?: string;
  codigos_barras_alternativos?: string[];
  qr_code_tag?: string;
  marca?: string;
  categoria?: string;
  subcategoria?: string;
  foto_url?: string;
}

type AbaStitch = 'comanda' | 'cardapio' | 'historico' | 'fechamento';
type ModoIdentificacao = 'qr' | 'manual';

export function Comandas() {
  const userStr = localStorage.getItem('bipfy_user') || localStorage.getItem('barix_user') || localStorage.getItem('@Barix:user');
  const userObj = userStr ? JSON.parse(userStr) : null;
  const lojaNome = localStorage.getItem('@Barix:ambito_titulo') || userObj?.loja_atual?.nome_fantasia || 'Loja João Pedro Junqueira';

  const [abaAtiva, setAbaAtiva] = useState<AbaStitch>('comanda');
  const [modoIdentificacao, setModoIdentificacao] = useState<ModoIdentificacao>('qr');
  const [modoCadastro1D, setModoCadastro1D] = useState(false);

  const [comandas, setComandas] = useState<Comanda[]>([]);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [loading, setLoading] = useState(true);
  const [sucessoFeedback, setSucessoFeedback] = useState<string | null>(null);
  const [erroFeedback, setErroFeedback] = useState<string | null>(null);

  const notificarErro = (msg: string) => {
    setErroFeedback(msg);
    setTimeout(() => setErroFeedback(null), 4000);
  };

  // Cliente / Comanda ativa
  const [cartaoClienteInput, setCartaoClienteInput] = useState('');
  const [comandaBalcaoAtiva, setComandaBalcaoAtiva] = useState<Comanda | null>(null);
  const [clienteDetalhesAtivo, setClienteDetalhesAtivo] = useState<{
    cliente: { id: number; nome: string; cpf?: string; cim?: string; email?: string; telefone?: string; tipo_consumidor?: string };
    carteira: { saldo: number; limite_fiado: number };
    cartao_ativo?: string | null;
    dependentes: Array<{ id: number; nome: string; parentesco: string; email?: string; telefone?: string; autorizacao_pausada?: boolean; limite_sessao?: number | null }>;
  } | null>(null);
  const [retiranteSelecionado, setRetiranteSelecionado] = useState<{ id: number; nome: string; parentesco: string } | null>(null);
  const [resultadosBuscaCliente, setResultadosBuscaCliente] = useState<Array<{ id: number; nome: string; cpf?: string; cim?: string }>>([]);
  const [isModalComandasAbertas, setIsModalComandasAbertas] = useState(false);

  // Câmera
  const [isCameraAberta, setIsCameraAberta] = useState(false);
  const [cameraContexto, setCameraContexto] = useState<'cartao' | 'produto' | 'cad_cartao' | 'cad_doc'>('cartao');

  // 1D: Cadastro Novo Cliente
  const [cadClienteCim, setCadClienteCim] = useState('');
  const [cadClienteCpf, setCadClienteCpf] = useState('');
  const [cadClienteNome, setCadClienteNome] = useState('');
  const [cadClienteEmail, setCadClienteEmail] = useState('');
  const [cadClienteTelefone, setCadClienteTelefone] = useState('');
  const [cadClienteTipo, setCadClienteTipo] = useState<'IRMAO_QUADRO' | 'CONVIDADO_NAO_MACOM'>('IRMAO_QUADRO');
  const [cadCartaoGenerico, setCadCartaoGenerico] = useState('');
  const [cadDocumentosQr, setCadDocumentosQr] = useState<Array<{ tipo: string; rotulo: string; codigo: string }>>([]);
  const [salvandoCadastroCliente, setSalvandoCadastroCliente] = useState(false);

  // Cadastro Rápido Dependente (1C)
  const [isModalCadastroDependenteOpen, setIsModalCadastroDependenteOpen] = useState(false);
  const [depNome, setDepNome] = useState('');
  const [depEmail, setDepEmail] = useState('');
  const [depTelefone, setDepTelefone] = useState('');
  const [depParentesco, setDepParentesco] = useState('Esposa');
  const [salvandoDependente, setSalvandoDependente] = useState(false);

  // Tela 2: Cardápio & Bandeja
  const [buscaMenuProduto, setBuscaMenuProduto] = useState('');
  const [categoriaFiltroMenu, setCategoriaFiltroMenu] = useState('todos');
  const [bandeja, setBandeja] = useState<Record<number, number>>({});
  const [enviandoBandeja, setEnviandoBandeja] = useState(false);
  const [estornandoItemId, setEstornandoItemId] = useState<number | null>(null);
  const [prePedidoAtivo, setPrePedidoAtivo] = useState<{
    codigo_qr: string;
    cliente_id: number;
    cliente_nome: string;
    itens: { produto_id: number; nome: string; quantidade: number; preco_unitario: number }[];
    total: number;
    status: string;
    forma_pagamento?: string;
  } | null>(null);
  const [clienteLiberadoSinal, setClienteLiberadoSinal] = useState<{
    comandaId: number;
    nome: string;
    origem?: string;
  } | null>(null);
  const [filtroSalao, setFiltroSalao] = useState<'todas' | 'abertas' | 'encerradas'>('todas');
  const comandasImpressasRef = useRef<Set<number>>(new Set());

  // Tela 4: Fechamento & Comprovante
  const [isModalFecharOpen, setIsModalFecharOpen] = useState(false);
  const [comprovanteAtual, setComprovanteAtual] = useState<DadosComprovante | null>(null);
  const [isModalComprovanteOpen, setIsModalComprovanteOpen] = useState(false);

  // Devolver Cartão Coringa e Gerador em Lote
  const [isModalDevolverCoringaOpen, setIsModalDevolverCoringaOpen] = useState(false);
  const [devolverCodigoCartao, setDevolverCodigoCartao] = useState('');
  const [isModalGeradorLoteOpen, setIsModalGeradorLoteOpen] = useState(false);

  // Devolução / Cancelamento de item lançado (exige Supervisor SPV)
  const [modalDevolucao, setModalDevolucao] = useState<{ item: ItemComanda; quantidade: number } | null>(null);
  const [codigoSupervisorDevolucao, setCodigoSupervisorDevolucao] = useState('');
  const [erroDevolucaoSpv, setErroDevolucaoSpv] = useState<string | null>(null);
  const isUsuarioSupervisor = ['SUPERADMIN', 'WEBMASTER'].includes((userObj?.cargo || '').toUpperCase());

  const inputCartaoRef = useRef<HTMLInputElement>(null);
  const ultimoBipOperadorFechamentoRef = useRef<{ code: string; at: number } | null>(null);

  const [isKioskLayout, setIsKioskLayout] = useState<boolean>(() => {
    const cfg = getRuntimeConfig();
    return cfg.profile === 'KIOSK_TABLET' && cfg.isLandscapeTablet;
  });

  useEffect(() => {
    carregarDados();
    const onResize = () => {
      const cfg = getRuntimeConfig();
      setIsKioskLayout(cfg.profile === 'KIOSK_TABLET' && cfg.isLandscapeTablet);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Timer de inatividade no modo Kiosk (90s sem interação retorna ao estado inicial)
  useEffect(() => {
    if (!isKioskLayout || isModalFecharOpen || isCameraAberta || modoCadastro1D) return;
    if (!comandaBalcaoAtiva && Object.keys(bandeja).length === 0) return;

    let timer = window.setTimeout(() => {
      finalizarAtendimentoBalcao();
    }, 90000);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        finalizarAtendimentoBalcao();
      }, 90000);
    };

    window.addEventListener('pointerdown', resetTimer);
    window.addEventListener('keydown', resetTimer);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
    };
  }, [isKioskLayout, isModalFecharOpen, isCameraAberta, modoCadastro1D, comandaBalcaoAtiva, bandeja]);

  // Trava anti-erro: limpa bandeja livre sem cliente após 60s de inatividade
  useEffect(() => {
    if (comandaBalcaoAtiva || Object.keys(bandeja).length === 0) return;
    const timer = window.setTimeout(() => {
      setBandeja({});
    }, 60000);
    return () => window.clearTimeout(timer);
  }, [bandeja, comandaBalcaoAtiva]);

  const handleBarcodeAction = async (action: BarcodeAction) => {
    emitirFeedbackBip();
    if (action.kind === 'ADMIN_ACTION') {
      if (action.action === 'ESTOQUE') {
        window.location.href = '/logistica';
      } else if (action.action === 'MENU') {
        setIsModalComandasAbertas(true);
      }
      return;
    }

    if (action.kind === 'PRE_ORDER') {
      try {
        const resPre = await api.get(`/pre-pedidos/${encodeURIComponent(action.code)}`);
        setPrePedidoAtivo(resPre.data);
        setSucessoFeedback(
          `Pré-pedido ${resPre.data.codigo_qr} (${resPre.data.cliente_nome}) carregado! Bipe o crachá OPR-* ou toque em Confirmar.`
        );
        setTimeout(() => setSucessoFeedback(null), 5000);
      } catch (err: any) {
        notificarErro(err.response?.data?.detail || 'Pré-pedido não encontrado ou expirado.');
      }
      return;
    }

    if (action.kind === 'OPERATOR_ACTION') {
      const papelLabel = action.role === 'SPV' ? 'Supervisor' : 'Operador';
      if (modalDevolucao) {
        setCodigoSupervisorDevolucao(action.code);
        await confirmarDevolucaoComSupervisor(action.code);
        return;
      }
      try {
        const resOp = await api.post('/esigma/operadores/validar-qr', { codigo_qr: action.code });
        const operador = resOp.data as { id: number; nome: string; cargo: string; codigo_qr_operador: string };

        // Caso 0: Pré-pedido do smartphone aguardando validação -> confirma direto!
        if (prePedidoAtivo) {
          await confirmarPrePedidoAtivo(operador.codigo_qr_operador, operador.nome);
          return;
        }

        // Caso A: Bandeja com itens + cliente identificado -> lança itens direto na comanda
        if (totalItensBandeja > 0 && comandaBalcaoAtiva) {
          await lancarBandejaNaComanda(operador.codigo_qr_operador, operador.nome);
          return;
        }

        // Caso B: Bandeja com itens + sem cliente -> orienta bipar cliente
        if (totalItensBandeja > 0 && !comandaBalcaoAtiva) {
          setSucessoFeedback(`${papelLabel} ${operador.nome}: bipe agora o QR do Cliente para lançar.`);
          setTimeout(() => setSucessoFeedback(null), 4000);
          setAbaAtiva('comanda');
          return;
        }

        // Caso C: Bandeja vazia + comanda aberta com consumo -> 1º bip abre Pagamento; 2º bip (<=6s) quita na Carteira
        if (comandaBalcaoAtiva && comandaBalcaoAtiva.itens.length > 0) {
          const agora = Date.now();
          const ultimo = ultimoBipOperadorFechamentoRef.current;
          if (
            abaAtiva === 'fechamento' &&
            ultimo &&
            ultimo.code === operador.codigo_qr_operador &&
            agora - ultimo.at <= 6000
          ) {
            ultimoBipOperadorFechamentoRef.current = null;
            await fecharComandaExpressoCarteira(operador.codigo_qr_operador, operador.nome);
            return;
          }
          ultimoBipOperadorFechamentoRef.current = { code: operador.codigo_qr_operador, at: agora };
          setAbaAtiva('fechamento');
          setSucessoFeedback(
            `${papelLabel} ${operador.nome}: escolha o pagamento ou bipe o crachá novamente para quitar na Carteira.`
          );
          setTimeout(() => setSucessoFeedback(null), 4500);
          return;
        }

        setSucessoFeedback(`${papelLabel} ${operador.nome} validado! Bipe um cliente ou produto para iniciar.`);
        setTimeout(() => setSucessoFeedback(null), 3000);
      } catch (err: any) {
        notificarErro(err.response?.data?.detail || `Crachá QR de ${papelLabel.toLowerCase()} inválido ou desativado.`);
      }
      return;
    }

    if (action.kind === 'PRODUCT') {
      try {
        const res = await api.get(`/produtos/codigo/${encodeURIComponent(action.code)}`);
        if (res.data?.id) {
          alterarBandeja(res.data.id, 1);
          setSucessoFeedback(`+1 ${res.data.nome} adicionado à bandeja!`);
          setTimeout(() => setSucessoFeedback(null), 2500);
          if (abaAtiva === 'comanda') {
            setAbaAtiva('cardapio');
          }
        }
      } catch {
        notificarErro(`Produto com código "${action.code}" não encontrado.`);
      }
      return;
    }

    if (action.kind === 'CLIENT_OR_COMANDA') {
      setCartaoClienteInput(action.code);
      await handleIdentificarClienteBalcao(undefined, action.code);
      return;
    }

    // Fallback: se está na aba Cardápio tenta produto; senão tenta identificar cliente
    if (action.code) {
      if (abaAtiva === 'cardapio') {
        try {
          const res = await api.get(`/produtos/codigo/${encodeURIComponent(action.code)}`);
          if (res.data?.id) {
            alterarBandeja(res.data.id, 1);
            setSucessoFeedback(`+1 ${res.data.nome} adicionado à bandeja!`);
            setTimeout(() => setSucessoFeedback(null), 2500);
            return;
          }
        } catch {
          // Segue para tentativa de cliente
        }
      }
      setCartaoClienteInput(action.code);
      await handleIdentificarClienteBalcao(undefined, action.code);
    }
  };

  useBarcodeScanner({
    enabled: !isCameraAberta && !isModalFecharOpen && !modoCadastro1D,
    onScan: handleBarcodeAction,
  });

  const registrarLogTotem = async (
    tipo_evento: string,
    status: 'SUCESSO' | 'FALHA' | 'ALERTA',
    mensagem: string,
    extra?: { categoria?: 'TECNICO' | 'FINANCEIRO' | 'OPERACIONAL'; comanda_id?: number; codigo_lido?: string }
  ) => {
    try {
      await api.post('/auditoria-eventos', {
        categoria: extra?.categoria || 'TECNICO',
        tipo_evento,
        status,
        comanda_id: extra?.comanda_id,
        codigo_lido: extra?.codigo_lido,
        mensagem,
      });
    } catch {
      // Silencioso para não interromper o PDV
    }
  };

  const emitirSomLiberacao = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const tocarNota = (freq: number, inicio: number, duracao: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, inicio);
        gain.gain.setValueAtTime(0.14, inicio);
        gain.gain.exponentialRampToValueAtTime(0.001, inicio + duracao);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(inicio);
        osc.stop(inicio + duracao);
      };
      const t0 = ctx.currentTime;
      tocarNota(660, t0, 0.14);
      tocarNota(880, t0 + 0.14, 0.22);
    } catch {
      // Ignora bloqueio de áudio sem interação prévia
    }
  };

  const imprimirComandaAutomatica = async (comandaId: number, forcarReimpressao = false) => {
    if (!forcarReimpressao && comandasImpressasRef.current.has(comandaId)) return;
    comandasImpressasRef.current.add(comandaId);
    try {
      const res = await api.get(`/comandas/${comandaId}/comprovante-termico`);
      const comp = res.data;
      const itens = (comp.itens || []).map((it: any) => ({
        nome: it.nome || `Item`,
        quantidade: Number(it.quantidade || 1),
        valorUnitario: Number(it.valor_unitario || 0),
        subtotal: Number(it.subtotal || 0),
      }));
      const result = await imprimirCupomSilencioso({
        lojaNome: comp.estabelecimento_nome || lojaNome,
        comandaId,
        clienteNome: comp.cliente_nome || `Comanda #${comandaId}`,
        itens,
        total: Number(comp.total || 0),
        formaPagamento: comp.forma_pagamento || 'Carteira',
        dataHora: comp.data_hora || new Date().toISOString(),
      });
      let impressoRede = false;
      if (!result.printedSilently) {
        const resRede = await api.post(`/comandas/${comandaId}/imprimir-rede`).catch(() => ({ data: { ok: false } }));
        impressoRede = Boolean(resRede.data?.ok);
      }
      if (forcarReimpressao) {
        setSucessoFeedback(
          result.printedSilently || impressoRede
            ? `2ª via da comanda #${comandaId} enviada para impressão!`
            : `Impressão da comanda #${comandaId} simulada (sem impressora conectada).`
        );
        setTimeout(() => setSucessoFeedback(null), 3000);
      }
      await registrarLogTotem(
        'IMPRESSAO_COMANDA',
        result.printedSilently || impressoRede || result.mocked ? 'SUCESSO' : 'ALERTA',
        result.printedSilently
          ? `Comanda #${comandaId} impressa via dispositivo.`
          : impressoRede
          ? `Comanda #${comandaId} impressa via rede.`
          : result.mocked
          ? `Impressão automática registrada em modo simulação para comanda #${comandaId}.`
          : `Impressora não conectada para impressão da comanda #${comandaId}.`,
        { categoria: 'TECNICO', comanda_id: comandaId }
      );
    } catch (err: any) {
      await registrarLogTotem(
        'IMPRESSAO_COMANDA',
        'FALHA',
        `Falha ao imprimir comanda #${comandaId}: ${err?.message || 'erro desconhecido'}`,
        { categoria: 'TECNICO', comanda_id: comandaId }
      );
    }
  };

  const acionarSinalVerdeLiberacao = (comandaId: number, nome: string, origem?: string) => {
    emitirSomLiberacao();
    setClienteLiberadoSinal({ comandaId, nome, origem });
    window.setTimeout(() => {
      setClienteLiberadoSinal((prev) => (prev?.comandaId === comandaId ? null : prev));
    }, 10000);
    imprimirComandaAutomatica(comandaId);
  };

  useRealtimeEvents({
    onEvent: (ev) => {
      if (ev.type === 'PAYMENT_UPDATE' && ev.data?.status === 'FECHADA' && ev.data?.comanda_id) {
        acionarSinalVerdeLiberacao(
          Number(ev.data.comanda_id),
          ev.data.cliente_nome || `Comanda #${ev.data.comanda_id}`,
          ev.data.origem
        );
      }
      if (ev.type === 'COMANDA_UPDATE' || ev.type === 'PAYMENT_UPDATE') {
        carregarDados();
      }
    },
  });

  const carregarDados = async () => {
    try {
      setLoading(true);
      const [respComandas, respProdutos] = await Promise.all([
        api.get('/comandas/').catch(() => ({ data: [] })),
        api.get('/produtos/?apenas_com_estoque=true').catch(() => ({ data: [] })),
      ]);
      const lista = Array.isArray(respComandas.data) ? respComandas.data : [];
      setComandas(lista);
      setProdutos(Array.isArray(respProdutos.data) ? respProdutos.data : []);
      if (comandaBalcaoAtiva) {
        const atual = lista.find((c: Comanda) => c.id === comandaBalcaoAtiva.id);
        if (atual) setComandaBalcaoAtiva(atual);
      }
    } finally {
      setLoading(false);
    }
  };

  const carregarDetalhesClienteAtivo = async (clienteId?: number | null) => {
    if (!clienteId) {
      setClienteDetalhesAtivo(null);
      return;
    }
    try {
      const res = await api.get(`/comandas/cliente/${clienteId}/detalhes`);
      setClienteDetalhesAtivo(res.data);
    } catch {
      setClienteDetalhesAtivo(null);
    }
  };

  const handleIdentificarClienteBalcao = async (e?: FormEvent, codigoForcado?: string) => {
    if (e) e.preventDefault();
    const termo = (codigoForcado || cartaoClienteInput).trim();
    if (!termo) return;

    // Garante que códigos OPR-*, SPV-*, PED-*, ADM-* ou de Produto digitados/bipados no input sigam o roteador
    const parsed = parseBarcode(termo);
    if (parsed.kind !== 'CLIENT_OR_COMANDA' && parsed.kind !== 'UNKNOWN') {
      setCartaoClienteInput('');
      await handleBarcodeAction(parsed);
      return;
    }

    try {
      const res = await api.post('/comandas/identificar-cartao', { identificador_cartao: termo });
      setComandaBalcaoAtiva(res.data);
      setRetiranteSelecionado(null);
      setResultadosBuscaCliente([]);
      setModoCadastro1D(false);
      await carregarDetalhesClienteAtivo(res.data.cliente_id);
      setSucessoFeedback(`Cliente identificado: ${res.data.nome_cliente || res.data.identificador_cartao}`);
      setTimeout(() => setSucessoFeedback(null), 3000);
      carregarDados();
    } catch (err: any) {
      const msg = err.response?.data?.detail || 'Cliente não identificado.';
      if (confirm(`${msg}\n\nDeseja cadastrar "${termo}" como Novo Irmão ou Convidado agora?`)) {
        abrirTelaCadastro1D(termo);
      }
    }
  };

  const formatarCpfInput = (valor: string) => {
    const digitos = valor.replace(/\D/g, '').slice(0, 11);
    if (digitos.length <= 3) return digitos;
    if (digitos.length <= 6) return `${digitos.slice(0, 3)}.${digitos.slice(3)}`;
    if (digitos.length <= 9) return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6)}`;
    return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9)}`;
  };

  const abrirTelaCadastro1D = (docInicial = '') => {
    const digitos = docInicial.replace(/\D/g, '');
    if (digitos.length === 11) {
      setCadClienteCpf(formatarCpfInput(digitos));
      setCadClienteCim('');
    } else if (digitos.length >= 4 && digitos.length <= 8) {
      setCadClienteCim(digitos);
      setCadClienteCpf('');
    } else {
      setCadClienteCim('');
      setCadClienteCpf('');
    }
    setCadClienteNome('');
    setCadClienteEmail('');
    setCadClienteTelefone('');
    setCadClienteTipo('IRMAO_QUADRO');
    setCadCartaoGenerico('');
    setCadDocumentosQr([]);
    setModoCadastro1D(true);
    setAbaAtiva('comanda');
  };

  const handleBuscarClientesPorNome = async (termo: string) => {
    if (!termo.trim()) {
      setResultadosBuscaCliente([]);
      return;
    }
    try {
      const res = await api.get(`/comandas/clientes/busca?q=${encodeURIComponent(termo.trim())}`);
      setResultadosBuscaCliente(Array.isArray(res.data) ? res.data : []);
    } catch {
      setResultadosBuscaCliente([]);
    }
  };

  const handleNumpadPress = (tecla: string) => {
    if (tecla === 'LIMPAR') {
      setCartaoClienteInput('');
      return;
    }
    if (tecla === 'BACK') {
      setCartaoClienteInput((prev) => prev.slice(0, -1));
      return;
    }
    setCartaoClienteInput((prev) => prev + tecla);
  };

  const handleSalvarCadastroCliente = async (e: FormEvent) => {
    e.preventDefault();
    const cimLimpo = cadClienteCim.replace(/\D/g, '');
    const cpfLimpo = cadClienteCpf.replace(/\D/g, '');
    if (!cimLimpo && !cpfLimpo) {
      alert('Informe pelo menos o CIM ou o CPF do cliente.');
      return;
    }
    if (cimLimpo && (cimLimpo.length < 4 || cimLimpo.length > 8)) {
      alert('CIM inválido. Informe entre 4 e 8 dígitos.');
      return;
    }
    if (cpfLimpo && cpfLimpo.length !== 11) {
      alert('CPF inválido. Informe os 11 dígitos do CPF.');
      return;
    }
    if (!cadClienteNome.trim() || !cadClienteEmail.trim()) {
      alert('Nome completo e e-mail são obrigatórios.');
      return;
    }
    try {
      setSalvandoCadastroCliente(true);
      const res = await api.post('/comandas/clientes', {
        nome: cadClienteNome.trim(),
        email: cadClienteEmail.trim(),
        telefone: cadClienteTelefone.trim() || null,
        cim: cimLimpo || null,
        cpf: cpfLimpo || null,
        tipo_consumidor: cadClienteTipo,
        documentos_qr: cadDocumentosQr,
        codigo_cartao_coringa: cadCartaoGenerico.trim() || null,
      });
      const novoCliente = res.data?.cliente;
      setModoCadastro1D(false);
      if (novoCliente) {
        const identificador = res.data.cartao_ativo || novoCliente.cim || novoCliente.cpf;
        await handleIdentificarClienteBalcao(undefined, identificador);
      }
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Erro ao cadastrar novo cliente.');
    } finally {
      setSalvandoCadastroCliente(false);
    }
  };

  const handleSalvarDependente = async (e: FormEvent) => {
    e.preventDefault();
    const titularId = clienteDetalhesAtivo?.cliente?.id;
    if (!titularId) return;
    if (!depNome.trim() || !depEmail.trim()) {
      alert('Nome e e-mail do dependente são obrigatórios.');
      return;
    }
    try {
      setSalvandoDependente(true);
      const res = await api.post(`/comandas/cliente/${titularId}/dependentes`, {
        nome: depNome.trim(),
        email: depEmail.trim(),
        telefone: depTelefone.trim() || null,
        parentesco: depParentesco,
      });
      setClienteDetalhesAtivo(res.data);
      setDepNome('');
      setDepEmail('');
      setDepTelefone('');
      setDepParentesco('Esposa');
      setIsModalCadastroDependenteOpen(false);
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Erro ao cadastrar dependente.');
    } finally {
      setSalvandoDependente(false);
    }
  };

  const finalizarAtendimentoBalcao = () => {
    setComandaBalcaoAtiva(null);
    setClienteDetalhesAtivo(null);
    setRetiranteSelecionado(null);
    setCartaoClienteInput('');
    setBandeja({});
    setModoCadastro1D(false);
    setAbaAtiva('comanda');
  };

  const handleCameraScan = async (codigo: string) => {
    setIsCameraAberta(false);
    const limpo = codigo.trim();
    if (!limpo) return;

    if (cameraContexto === 'cartao') {
      const parsed = parseBarcode(limpo);
      if (parsed.kind !== 'CLIENT_OR_COMANDA' && parsed.kind !== 'UNKNOWN') {
        await handleBarcodeAction(parsed);
      } else {
        setCartaoClienteInput(limpo);
        await handleIdentificarClienteBalcao(undefined, limpo);
      }
    } else if (cameraContexto === 'cad_cartao') {
      setCadCartaoGenerico(limpo);
    } else if (cameraContexto === 'cad_doc') {
      setCadDocumentosQr((prev) =>
        prev.some((d) => d.codigo === limpo)
          ? prev
          : [...prev, { tipo: 'DOCUMENTO_QR', rotulo: `Doc QR (${limpo.slice(0, 10)})`, codigo: limpo }]
      );
    } else if (cameraContexto === 'produto') {
      const parsed = parseBarcode(limpo);
      if (parsed.kind !== 'UNKNOWN') {
        await handleBarcodeAction(parsed);
      } else {
        try {
          const res = await api.get(`/produtos/codigo/${encodeURIComponent(limpo)}`);
          if (res.data?.id) {
            alterarBandeja(res.data.id, 1);
            setSucessoFeedback(`+1 ${res.data.nome} adicionado à bandeja!`);
            setTimeout(() => setSucessoFeedback(null), 2500);
          }
        } catch {
          notificarErro(`Produto com código "${limpo}" não encontrado.`);
        }
      }
    }
  };

  const alterarBandeja = (produtoId: number, delta: number) => {
    setBandeja((prev) => {
      const atual = prev[produtoId] || 0;
      const prox = Math.max(0, atual + delta);
      if (prox === 0) {
        const copy = { ...prev };
        delete copy[produtoId];
        return copy;
      }
      return { ...prev, [produtoId]: prox };
    });
  };

  const confirmarPrePedidoAtivo = async (codigoQrOperador?: string | unknown, nomeOperador?: string) => {
    if (!prePedidoAtivo) return;
    const qrOperadorValido = typeof codigoQrOperador === 'string' ? codigoQrOperador : undefined;
    try {
      setEnviandoBandeja(true);
      const res = await api.post(`/pre-pedidos/${encodeURIComponent(prePedidoAtivo.codigo_qr)}/confirmar`, {
        codigo_qr_operador: qrOperadorValido,
      });
      const confirmado = res.data;
      const estavaPago = prePedidoAtivo.status === 'PAGO';
      setPrePedidoAtivo(null);
      await carregarDados();
      if (!estavaPago && confirmado.comanda_id) {
        const resCom = await api.get(`/comandas/${confirmado.comanda_id}`);
        setComandaBalcaoAtiva(resCom.data);
        await carregarDetalhesClienteAtivo(resCom.data.cliente_id);
        setAbaAtiva('historico');
      } else if (estavaPago && confirmado.comanda_id) {
        acionarSinalVerdeLiberacao(confirmado.comanda_id, confirmado.cliente_nome, 'SMARTPHONE');
      }
      setSucessoFeedback(
        estavaPago
          ? `Retirada expressa ${confirmado.codigo_qr} liberada${nomeOperador ? ` por ${nomeOperador}` : ''}!`
          : `Pré-pedido ${confirmado.codigo_qr} lançado na comanda${nomeOperador ? ` por ${nomeOperador}` : ''}!`
      );
      setTimeout(() => setSucessoFeedback(null), 4000);
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Erro ao confirmar pré-pedido.');
    } finally {
      setEnviandoBandeja(false);
    }
  };

  const lancarBandejaNaComanda = async (codigoQrOperador?: string | unknown, nomeOperador?: string) => {
    if (!comandaBalcaoAtiva) {
      alert('Identifique um cliente na aba Comanda primeiro.');
      setAbaAtiva('comanda');
      return;
    }
    const entries = Object.entries(bandeja);
    if (entries.length === 0) return;

    const qrOperadorValido = typeof codigoQrOperador === 'string' ? codigoQrOperador : undefined;

    try {
      setEnviandoBandeja(true);
      const obs = retiranteSelecionado
        ? `Retirado por: ${retiranteSelecionado.nome} (${retiranteSelecionado.parentesco})`
        : undefined;

      for (const [prodIdStr, qtd] of entries) {
        await api.post(`/comandas/${comandaBalcaoAtiva.id}/itens`, {
          produto_id: parseInt(prodIdStr, 10),
          quantidade: qtd,
          observacao: obs,
          codigo_qr_operador: qrOperadorValido,
        });
      }

      const res = await api.get(`/comandas/${comandaBalcaoAtiva.id}`);
      setComandaBalcaoAtiva(res.data);
      setBandeja({});
      await carregarDados();
      setSucessoFeedback(
        nomeOperador
          ? `Itens lançados na comanda por ${nomeOperador}!`
          : 'Itens lançados na comanda!'
      );
      setTimeout(() => setSucessoFeedback(null), 3000);
      setAbaAtiva('historico');
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Erro ao lançar itens na comanda.');
    } finally {
      setEnviandoBandeja(false);
    }
  };

  const fecharComandaExpressoCarteira = async (codigoQrOperador: string, nomeOperador: string) => {
    if (!comandaBalcaoAtiva) return;
    try {
      setEnviandoBandeja(true);
      await api.patch(`/comandas/${comandaBalcaoAtiva.id}/fechar`, {
        forma_pagamento: 'saldo_bar_fiado',
        codigo_qr_operador: codigoQrOperador,
        observacao: `Fechamento expresso via Crachá QR (${nomeOperador})`,
      });
      await carregarDados();
      acionarSinalVerdeLiberacao(
        comandaBalcaoAtiva.id,
        comandaBalcaoAtiva.nome_cliente || `Comanda #${comandaBalcaoAtiva.id}`,
        'TOTEM'
      );
      setSucessoFeedback(`Comanda #${comandaBalcaoAtiva.id} quitada na Carteira por ${nomeOperador}!`);
      setTimeout(() => {
        setSucessoFeedback(null);
        finalizarAtendimentoBalcao();
      }, 3000);
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Não foi possível quitar automaticamente na Carteira.');
    } finally {
      setEnviandoBandeja(false);
    }
  };

  const devolverItemComanda = (item: ItemComanda, quantidade?: number) => {
    if (!comandaBalcaoAtiva || comandaBalcaoAtiva.status !== 'ABERTA') return;
    const qtdInicial = quantidade && quantidade > 0 && quantidade <= item.quantidade ? quantidade : item.quantidade;
    setErroDevolucaoSpv(null);
    setCodigoSupervisorDevolucao('');
    setModalDevolucao({ item, quantidade: qtdInicial });
  };

  const confirmarDevolucaoComSupervisor = async (codigoQrOverride?: string) => {
    if (!modalDevolucao || !comandaBalcaoAtiva) return;
    const codigoQr = (codigoQrOverride ?? codigoSupervisorDevolucao).trim();
    if (!codigoQr && !isUsuarioSupervisor) {
      setErroDevolucaoSpv('Bipe o crachá QR do Supervisor (SPV) ou informe o código.');
      return;
    }

    const { item, quantidade } = modalDevolucao;
    const nomeItem = item.produto_nome || getProduto(item.produto_id)?.nome || `Item #${item.produto_id}`;
    const qtdLabel = quantidade < item.quantidade ? `${quantidade}x` : `${item.quantidade}x (total)`;

    try {
      setErroDevolucaoSpv(null);
      setEstornandoItemId(item.id);
      const params: Record<string, any> = {};
      if (quantidade < item.quantidade) {
        params.quantidade = quantidade;
      }
      if (codigoQr) {
        params.codigo_qr_supervisor = codigoQr;
      }
      const res = await api.delete(`/comandas/${comandaBalcaoAtiva.id}/itens/${item.id}`, { params });
      setComandaBalcaoAtiva(res.data);
      setModalDevolucao(null);
      setCodigoSupervisorDevolucao('');
      await carregarDados();
      setSucessoFeedback(`Devolução de ${qtdLabel} ${nomeItem} autorizada e estoque estornado!`);
      setTimeout(() => setSucessoFeedback(null), 3500);
    } catch (err: any) {
      setErroDevolucaoSpv(err.response?.data?.detail || 'Autorização de Supervisor negada ou inválida.');
    } finally {
      setEstornandoItemId(null);
    }
  };

  const handleDevolverCoringa = async (e: FormEvent) => {
    e.preventDefault();
    if (!devolverCodigoCartao.trim()) return;
    try {
      const res = await api.post('/cartoes/devolver-coringa', {
        codigo_cartao: devolverCodigoCartao.trim(),
        confirmar_pagamento_e_fechamento: true,
      });
      alert(res.data.mensagem || 'Cartão liberado!');
      setIsModalDevolverCoringaOpen(false);
      setDevolverCodigoCartao('');
      carregarDados();
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Erro ao devolver cartão.');
    }
  };

  const getProduto = (id: number) => produtos.find((p) => p.id === id);

  const produtosDisponiveis = produtos.filter((p) => (p.quantidade_estoque ?? 0) > 0);
  const produtosFiltradosMenu = produtosDisponiveis.filter((p) => {
    if (buscaMenuProduto.trim()) {
      const q = buscaMenuProduto.toLowerCase();
      const matchNome = (p.nome || '').toLowerCase().includes(q);
      const matchMarca = (p.marca || '').toLowerCase().includes(q);
      const matchEan =
        (p.codigo_barras || '').toLowerCase().includes(q) ||
        (p.codigos_barras_alternativos || []).some((c) => c.toLowerCase().includes(q));
      if (!matchNome && !matchMarca && !matchEan) return false;
    }
    if (categoriaFiltroMenu === 'todos') return true;
    const cat = (p.categoria || '').toLowerCase();
    const sub = (p.subcategoria || '').toLowerCase();
    if (categoriaFiltroMenu === 'alcoolicas') return cat.includes('bebida') && sub.includes('alcool') && !sub.includes('nao');
    if (categoriaFiltroMenu === 'nao_alcoolicas') return cat.includes('bebida') && (sub.includes('nao') || !sub.includes('alcool'));
    if (categoriaFiltroMenu === 'alimentos') return cat.includes('alimento');
    return true;
  });

  const totalItensBandeja = Object.values(bandeja).reduce((a, b) => a + b, 0);
  const totalValorBandeja = Object.entries(bandeja).reduce((acc, [id, qtd]) => {
    const prod = getProduto(parseInt(id, 10));
    return acc + (prod ? prod.preco_venda * qtd : 0);
  }, 0);

  const comandasAbertas = comandas.filter((c) => c.status === 'ABERTA');
  const digitosInput = cartaoClienteInput.replace(/\D/g, '');
  const totalAcumuladoAtiva = comandaBalcaoAtiva?.total || 0;
  const saldoCarteiraAtivo = clienteDetalhesAtivo?.carteira?.saldo ?? null;

  const categoriasMenu = [
    { id: 'todos', label: `Todos (${produtosDisponiveis.length})` },
    {
      id: 'alcoolicas',
      label: `Alcoólicas (${produtosDisponiveis.filter((p) => (p.categoria || '').toLowerCase() === 'bebidas' && (p.subcategoria || '').toLowerCase() === 'alcoolicas').length})`,
    },
    {
      id: 'nao_alcoolicas',
      label: `Não Alcoólicas (${produtosDisponiveis.filter((p) => (p.categoria || '').toLowerCase() === 'bebidas' && (p.subcategoria || '').toLowerCase() !== 'alcoolicas').length})`,
    },
    {
      id: 'alimentos',
      label: `Alimentos (${produtosDisponiveis.filter((p) => (p.categoria || '').toLowerCase() === 'alimentos').length})`,
    },
  ];

  return (
    <div className="h-[calc(100vh-3.5rem)] bg-[#090d16] text-slate-100 flex flex-col items-center justify-between px-2 sm:px-3 md:px-4 py-1.5 sm:py-2.5 overflow-hidden">
      <div className="w-full 2xl:max-w-[1600px] flex-1 min-h-0 flex flex-col justify-between bg-[#0f131c] border border-white/10 rounded-3xl overflow-hidden shadow-2xl transition-all">
        {/* TOP HEADER PADRÃO STITCH (TELA 1) */}
        <header className="px-3 sm:px-4 py-2 sm:py-2.5 bg-[#0a0e17] border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400 shrink-0">
              <QrCode size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black tracking-tight text-white leading-tight truncate">
                E-Sigma ∴ Taverna
              </div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 truncate">
                {lojaNome}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsModalComandasAbertas(true)}
              className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/10 border border-white/10 text-[10px] font-bold text-slate-200 flex items-center gap-1.5 transition"
              title="Ver comandas abertas"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Abertas ({comandasAbertas.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setIsModalGeradorLoteOpen(true)}
              className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 flex items-center justify-center text-cyan-300 transition"
              title="Gerar e Imprimir Comandas Genéricas (Lote QR)"
            >
              <QrCode size={14} />
            </button>
            <button
              type="button"
              onClick={() => setIsModalDevolverCoringaOpen(true)}
              className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 flex items-center justify-center text-amber-300 transition"
              title="Devolver Cartão Genérico"
            >
              <RotateCcw size={14} />
            </button>
          </div>
        </header>

        {/* SINALIZADOR DE LIBERAÇÃO (LUZ VERDE) */}
        {clienteLiberadoSinal && (
          <div className="mx-3 mt-2 px-4 py-3 rounded-2xl bg-emerald-500/25 border-2 border-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.35)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-4 h-4 rounded-full bg-emerald-400 shadow-[0_0_16px_#34d399] animate-ping shrink-0" />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black uppercase tracking-wider text-emerald-200">
                  Cliente Liberado • Pagamento Confirmado
                </div>
                <div className="text-xs font-bold text-white truncate">
                  #{clienteLiberadoSinal.comandaId} • {clienteLiberadoSinal.nome}
                  {clienteLiberadoSinal.origem ? ` (${clienteLiberadoSinal.origem})` : ''}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setClienteLiberadoSinal(null)}
              className="px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-400/40 text-emerald-200 text-[10px] font-bold shrink-0 cursor-pointer"
            >
              OK
            </button>
          </div>
        )}

        {/* FEEDBACK RÁPIDO */}
        {sucessoFeedback && (
          <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
            <span className="truncate">{sucessoFeedback}</span>
          </div>
        )}
        {erroFeedback && (
          <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-bold flex items-center gap-2">
            <AlertTriangle size={15} className="text-rose-400 shrink-0" />
            <span className="truncate">{erroFeedback}</span>
          </div>
        )}

        {/* BANNER DE PRÉ-PEDIDO SMARTPHONE (PED-*) */}
        {prePedidoAtivo && (
          <div className="mx-3 mt-2 p-3 rounded-2xl bg-cyan-950/60 border border-cyan-400/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-lg">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 font-mono text-[10px] font-black">
                  {prePedidoAtivo.codigo_qr}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    prePedidoAtivo.status === 'PAGO'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {prePedidoAtivo.status === 'PAGO' ? 'PAGO • Retirada Expressa' : 'PENDENTE • Lançar na Comanda'}
                </span>
                <span className="text-xs font-black text-white truncate">{prePedidoAtivo.cliente_nome}</span>
              </div>
              <div className="text-[11px] text-slate-300 mt-1 truncate">
                {prePedidoAtivo.itens.map((it) => `${it.quantidade}x ${it.nome}`).join(', ')} •{' '}
                <strong className="text-emerald-400">R$ {prePedidoAtivo.total.toFixed(2).replace('.', ',')}</strong>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPrePedidoAtivo(null)}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-slate-300 cursor-pointer"
              >
                Dispensar
              </button>
              <button
                type="button"
                disabled={enviandoBandeja}
                onClick={() => confirmarPrePedidoAtivo()}
                className="px-4 py-2 rounded-xl bg-[#10b981] hover:bg-[#34d399] text-[#022c22] text-xs font-black transition disabled:opacity-50 cursor-pointer"
              >
                {enviandoBandeja
                  ? 'Confirmando...'
                  : prePedidoAtivo.status === 'PAGO'
                  ? 'Liberar Retirada ✓'
                  : 'Lançar na Comanda ✓'}
              </button>
            </div>
          </div>
        )}

        {/* CONTEÚDO PRINCIPAL (POR ABA) */}
        <div className="flex-1 min-h-0 flex flex-col p-3.5 gap-3 overflow-y-auto">
          {/* ============================================================== */}
          {/* ABA 1: COMANDA (TELAS 1, 1B, 1C, 1D) — 2 COLUNAS NO TABLET     */}
          {/* ============================================================== */}
          {abaAtiva === 'comanda' && (
            <div className="flex-1 flex flex-col lg:flex-row gap-3 min-h-0">
              {/* COLUNA ESQUERDA: LEITOR QR/BARCODE, CPF/CIM E CADASTRO */}
              <div className="w-full lg:w-[400px] xl:w-[430px] shrink-0 flex flex-col gap-2.5 min-h-0 overflow-y-auto pr-0.5">
                {/* CARD DE ESTADO DA COMANDA */}
              <div className="p-3 rounded-2xl bg-[#181b25] border border-white/10 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <Radio size={12} className="text-emerald-400" />
                    <span>Comanda Eletrônica</span>
                  </div>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-2xl font-black text-white tabular-nums">
                      Nº #{comandaBalcaoAtiva ? comandaBalcaoAtiva.id : '---'}
                    </span>
                    <span className="text-[11px] text-slate-400">(NFC / Físico)</span>
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <span
                    className={`inline-block px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${
                      comandaBalcaoAtiva
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                        : modoCadastro1D
                        ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                        : 'bg-cyan-500/15 border-cyan-400/30 text-cyan-300'
                    }`}
                  >
                    {comandaBalcaoAtiva ? '• Cliente Identificado' : modoCadastro1D ? 'Aguardando Cadastro' : 'Aguardando Cliente'}
                  </span>
                  <div className="text-[10px] text-slate-400 font-semibold">Balcão Principal</div>
                </div>
              </div>

              {/* MODO 1D: PÁGINA COMPLETA DE CADASTRO NOVO CLIENTE */}
              {modoCadastro1D ? (
                <form onSubmit={handleSalvarCadastroCliente} className="flex-1 flex flex-col justify-between gap-2.5 bg-[#181b25] border border-white/10 rounded-2xl p-3.5">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-sm font-black text-white">Novo Cliente</span>
                        <span className="ml-2 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase">
                          Novo
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setModoCadastro1D(false)}
                        className="text-slate-400 hover:text-white"
                      >
                        <X size={16} />
                      </button>
                    </div>

                    <div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
                            CIM {!cadClienteCpf.replace(/\D/g, '') && '*'}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={cadClienteCim}
                            onChange={(e) => setCadClienteCim(e.target.value.replace(/\D/g, '').slice(0, 8))}
                            placeholder="5–7 dígitos"
                            className="w-full px-3 py-2 rounded-xl bg-[#0a0e17] border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-emerald-400"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
                            CPF {!cadClienteCim.replace(/\D/g, '') && '*'}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={cadClienteCpf}
                            onChange={(e) => setCadClienteCpf(formatarCpfInput(e.target.value))}
                            placeholder="000.000.000-00"
                            className="w-full px-3 py-2 rounded-xl bg-[#0a0e17] border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-emerald-400"
                          />
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-1">
                        Obrigatório informar pelo menos o CIM ou o CPF.
                      </p>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Nome Completo *</label>
                      <input
                        type="text"
                        required
                        value={cadClienteNome}
                        onChange={(e) => setCadClienteNome(e.target.value)}
                        placeholder="Ex: Marcos Vinicius de Oliveira"
                        className="w-full px-3 py-2 rounded-xl bg-[#0a0e17] border border-white/10 text-xs text-white focus:outline-none focus:border-emerald-400"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">E-mail *</label>
                        <input
                          type="email"
                          required
                          value={cadClienteEmail}
                          onChange={(e) => setCadClienteEmail(e.target.value)}
                          placeholder="email@exemplo.com"
                          className="w-full px-3 py-2 rounded-xl bg-[#0a0e17] border border-white/10 text-xs text-white focus:outline-none focus:border-emerald-400"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">WhatsApp / Tel</label>
                        <input
                          type="text"
                          value={cadClienteTelefone}
                          onChange={(e) => setCadClienteTelefone(e.target.value)}
                          placeholder="(11) 99999-9999"
                          className="w-full px-3 py-2 rounded-xl bg-[#0a0e17] border border-white/10 text-xs text-white focus:outline-none focus:border-emerald-400"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Vínculo do Cliente / Obreiro</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setCadClienteTipo('IRMAO_QUADRO')}
                          className={`py-2 rounded-xl text-xs font-bold border transition ${
                            cadClienteTipo === 'IRMAO_QUADRO'
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                              : 'bg-[#0a0e17] border-white/10 text-slate-400'
                          }`}
                        >
                          Novo Irmão
                        </button>
                        <button
                          type="button"
                          onClick={() => setCadClienteTipo('CONVIDADO_NAO_MACOM')}
                          className={`py-2 rounded-xl text-xs font-bold border transition ${
                            cadClienteTipo === 'CONVIDADO_NAO_MACOM'
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                              : 'bg-[#0a0e17] border-white/10 text-slate-400'
                          }`}
                        >
                          Convidado
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-1">
                        Dependentes (esposa e filhos) são cadastrados na ficha do Irmão titular.
                      </p>
                    </div>

                    {/* VINCULAR CARTÃO / DOC QR */}
                    <div className="p-2.5 rounded-xl bg-[#0a0e17] border border-white/10 space-y-2">
                      <span className="text-[10px] font-bold uppercase text-cyan-300 block">Vincular Cartão / Doc QR</span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCameraContexto('cad_cartao');
                            setIsCameraAberta(true);
                          }}
                          className="py-1.5 px-2 rounded-lg bg-white/[0.06] border border-white/10 text-[10px] font-semibold text-slate-200 flex items-center justify-center gap-1"
                        >
                          <CreditCard size={12} className="text-emerald-400" />
                          + Ler Cartão Genérico
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCameraContexto('cad_doc');
                            setIsCameraAberta(true);
                          }}
                          className="py-1.5 px-2 rounded-lg bg-white/[0.06] border border-white/10 text-[10px] font-semibold text-slate-200 flex items-center justify-center gap-1"
                        >
                          <QrCode size={12} className="text-cyan-400" />
                          + Ler Doc. c/ QR
                        </button>
                      </div>
                      <input
                        type="text"
                        value={cadCartaoGenerico}
                        onChange={(e) => setCadCartaoGenerico(e.target.value)}
                        placeholder="Ou digite código do cartão genérico"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#181b25] border border-white/10 text-[11px] text-white font-mono focus:outline-none"
                      />
                      {(cadCartaoGenerico || cadDocumentosQr.length > 0) && (
                        <div className="flex flex-wrap gap-1.5">
                          {cadCartaoGenerico && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10px] text-emerald-300 font-mono">
                              Cartão {cadCartaoGenerico}
                              <button type="button" onClick={() => setCadCartaoGenerico('')}>×</button>
                            </span>
                          )}
                          {cadDocumentosQr.map((d) => (
                            <span key={d.codigo} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-[10px] text-cyan-200 font-mono">
                              {d.rotulo}
                              <button type="button" onClick={() => setCadDocumentosQr((prev) => prev.filter((x) => x.codigo !== d.codigo))}>×</button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setModoCadastro1D(false)}
                      className="flex-1 py-2.5 rounded-xl bg-white/10 text-xs font-bold text-slate-200"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={salvandoCadastroCliente}
                      className="flex-1 py-2.5 rounded-xl bg-[#10b981] hover:bg-[#34d399] text-[#022c22] text-xs font-black transition disabled:opacity-50"
                    >
                      {salvandoCadastroCliente ? 'Salvando...' : 'Cadastrar e Abrir →'}
                    </button>
                  </div>
                </form>
              ) : comandaBalcaoAtiva ? (
                /* MODO 1C: CLIENTE IDENTIFICADO COM DEPENDENTES */
                <div className="flex-1 flex flex-col justify-between gap-3 bg-[#181b25] border border-emerald-400/25 rounded-2xl p-4">
                  <div className="space-y-3">
                    <div className="flex items-center gap-3.5">
                      <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-300 font-black text-xl shrink-0 shadow-[0_0_15px_rgba(16,185,129,0.25)]">
                        {(comandaBalcaoAtiva.nome_cliente || 'CL')
                          .split(' ')
                          .slice(0, 2)
                          .map((n) => n[0])
                          .join('')
                          .toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-base font-black text-white truncate">
                            {comandaBalcaoAtiva.nome_cliente || 'Cliente Identificado'}
                          </h3>
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[9px] font-black uppercase shrink-0">
                            {clienteDetalhesAtivo?.cliente?.tipo_consumidor?.includes('IRMAO')
                              ? 'Irmão'
                              : clienteDetalhesAtivo?.cliente?.tipo_consumidor === 'FAMILIAR'
                              ? 'Dependente'
                              : 'Convidado'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {clienteDetalhesAtivo?.cliente?.cim ? `CIM: ${clienteDetalhesAtivo.cliente.cim} • ` : ''}
                          Cartão: {comandaBalcaoAtiva.identificador_cartao || `#${comandaBalcaoAtiva.id}`}
                        </p>
                      </div>
                    </div>

                    {saldoCarteiraAtivo !== null && (
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-200 flex items-center gap-2">
                          <Wallet size={16} className="text-emerald-400" />
                          Saldo / Limite Pré-Pago
                        </span>
                        <span className="text-lg font-black text-emerald-400 tabular-nums">
                          R$ {Number(saldoCarteiraAtivo).toFixed(2).replace('.', ',')}
                        </span>
                      </div>
                    )}

                    {/* DEPENDENTES AUTORIZADOS */}
                    {clienteDetalhesAtivo && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                            <Users size={14} className="text-cyan-400" />
                            Dependentes Autorizados
                          </span>
                          <button
                            type="button"
                            onClick={() => setIsModalCadastroDependenteOpen(true)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10px] font-bold hover:bg-emerald-500/25 transition"
                          >
                            + Cadastrar
                          </button>
                        </div>

                        <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                          <button
                            type="button"
                            onClick={() => setRetiranteSelecionado(null)}
                            className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between text-xs transition ${
                              !retiranteSelecionado
                                ? 'bg-emerald-500/15 border-emerald-400/50 text-white'
                                : 'bg-[#0a0e17] border-white/10 text-slate-300'
                            }`}
                          >
                            <span className="font-bold">Titular ({comandaBalcaoAtiva.nome_cliente})</span>
                            <span className="text-[10px] text-emerald-400 font-bold">
                              {!retiranteSelecionado ? '✓ Retirando' : 'Selecionar'}
                            </span>
                          </button>

                          {(clienteDetalhesAtivo.dependentes || []).map((dep) => (
                            <button
                              key={dep.id}
                              type="button"
                              disabled={Boolean(dep.autorizacao_pausada)}
                              onClick={() =>
                                setRetiranteSelecionado(
                                  retiranteSelecionado?.id === dep.id
                                    ? null
                                    : { id: dep.id, nome: dep.nome, parentesco: dep.parentesco }
                                )
                              }
                              className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between text-xs transition ${
                                dep.autorizacao_pausada
                                  ? 'bg-rose-500/10 border-rose-400/20 text-rose-300/60 cursor-not-allowed'
                                  : retiranteSelecionado?.id === dep.id
                                  ? 'bg-cyan-500/15 border-cyan-400/50 text-white'
                                  : 'bg-[#0a0e17] border-white/10 text-slate-200 hover:border-cyan-400/30'
                              }`}
                            >
                              <div>
                                <span className="font-bold block">{dep.nome}</span>
                                <span className="text-[10px] text-slate-400">{dep.parentesco}</span>
                              </div>
                              <span className={`text-[10px] font-bold ${dep.autorizacao_pausada ? 'text-rose-400' : 'text-emerald-400'}`}>
                                {dep.autorizacao_pausada
                                  ? 'Pausado'
                                  : retiranteSelecionado?.id === dep.id
                                  ? '✓ Retirando'
                                  : 'Autorizado'}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 pt-2">
                    {totalItensBandeja > 0 ? (
                      <>
                        <button
                          type="button"
                          disabled={enviandoBandeja}
                          onClick={lancarBandejaNaComanda}
                          className="w-full py-3.5 rounded-2xl bg-[#10b981] hover:bg-[#34d399] text-[#022c22] font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition disabled:opacity-50"
                        >
                          <ShoppingBag size={18} />
                          <span>
                            {enviandoBandeja
                              ? 'Lançando Bandeja...'
                              : `Lançar ${totalItensBandeja} itens • R$ ${totalValorBandeja.toFixed(2).replace('.', ',')} →`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAbaAtiva('cardapio')}
                          className="w-full py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-bold text-slate-200 transition"
                        >
                          + Adicionar mais itens ao Cardápio
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAbaAtiva('cardapio')}
                        className="w-full py-3.5 rounded-2xl bg-[#10b981] hover:bg-[#34d399] text-[#022c22] font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition"
                      >
                        <CheckCircle2 size={18} />
                        <span>Confirmar e Iniciar Pedidos →</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={finalizarAtendimentoBalcao}
                      className="w-full py-1.5 text-xs font-semibold text-slate-400 hover:text-white transition"
                    >
                      Trocar cliente
                    </button>
                  </div>
                </div>
              ) : (
                /* MODO 1 & 1B: SELETOR + VISOR QR OU NUMPAD */
                <>
                  <div className="grid grid-cols-2 p-1 rounded-2xl bg-[#181b25] border border-white/10 gap-1">
                    <button
                      type="button"
                      onClick={() => setModoIdentificacao('qr')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                        modoIdentificacao === 'qr'
                          ? 'bg-[#0a0e17] border border-emerald-400/50 text-emerald-300 shadow'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <QrCode size={15} />
                      <span>Escanear QR / Cartão</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setModoIdentificacao('manual')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                        modoIdentificacao === 'manual'
                          ? 'bg-[#0a0e17] border border-emerald-400/50 text-emerald-300 shadow'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Keyboard size={15} />
                      <span>Digitar CPF ou CIM</span>
                    </button>
                  </div>

                  {modoIdentificacao === 'qr' ? (
                    <div className="flex-1 flex flex-col justify-between gap-2.5">
                      {/* VISOR DE CÂMERA NEON (IGUAL À TELA APROVADA) */}
                      <div
                        onClick={() => {
                          setCameraContexto('cartao');
                          setIsCameraAberta(true);
                        }}
                        className="relative flex-1 min-h-[240px] rounded-2xl bg-[#070a11] border border-white/10 flex flex-col items-center justify-center cursor-pointer group overflow-hidden p-4"
                      >
                        <div className="relative w-40 h-40 flex items-center justify-center">
                          <span className="absolute top-0 left-0 w-7 h-7 border-t-2 border-l-2 border-emerald-400 rounded-tl-xl" />
                          <span className="absolute top-0 right-0 w-7 h-7 border-t-2 border-r-2 border-emerald-400 rounded-tr-xl" />
                          <span className="absolute bottom-0 left-0 w-7 h-7 border-b-2 border-l-2 border-emerald-400 rounded-bl-xl" />
                          <span className="absolute bottom-0 right-0 w-7 h-7 border-b-2 border-r-2 border-emerald-400 rounded-br-xl" />
                          <div className="w-32 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_#10b981]" />
                        </div>
                        <span className="mt-4 px-3 py-1 rounded-full bg-[#181b25] border border-white/10 text-[11px] font-semibold text-slate-200 flex items-center gap-1.5 group-hover:border-emerald-400/50 transition">
                          <Camera size={13} className="text-emerald-400" />
                          Toque para abrir câmera • Leitor QR
                        </span>
                      </div>

                      <form onSubmit={(e) => handleIdentificarClienteBalcao(e)} className="flex gap-2">
                        <input
                          ref={inputCartaoRef}
                          type="text"
                          value={cartaoClienteInput}
                          onChange={(e) => setCartaoClienteInput(e.target.value)}
                          placeholder="Ou bipe com leitor USB / digite o código..."
                          className="flex-1 px-3 py-2 rounded-xl bg-[#181b25] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400/50"
                        />
                        <button
                          type="submit"
                          className="px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-bold"
                        >
                          OK
                        </button>
                      </form>

                      <div className="px-3 py-2 rounded-xl bg-[#181b25] border border-white/10 text-[11px] text-slate-300 flex items-center gap-2">
                        <BadgeCheck size={16} className="text-emerald-400 shrink-0" />
                        <span>Aponte para o QR Code do Obreiro ou Cartão da Comanda</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => abrirTelaCadastro1D(cartaoClienteInput.trim())}
                        className="w-full py-2.5 rounded-xl bg-[#181b25] hover:bg-white/[0.06] border border-emerald-400/30 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 transition"
                      >
                        <UserPlus size={15} />
                        <span>+ Cadastrar Novo Cliente / Visitante</span>
                      </button>
                    </div>
                  ) : (
                    /* MODO 1B: NUMPAD IN-PLACE */
                    <div className="flex-1 flex flex-col justify-between gap-2.5 bg-[#181b25] border border-white/10 rounded-2xl p-3">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-bold text-slate-300 uppercase">CPF ou CIM do Cliente / Obreiro</span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold">
                            {digitosInput.length <= 7 ? 'CIM (Obreiro)' : 'CPF'} • {digitosInput.length} díg.
                          </span>
                        </div>
                        <input
                          type="text"
                          value={cartaoClienteInput}
                          onChange={(e) => {
                            const v = e.target.value;
                            setCartaoClienteInput(v);
                            if (/[a-zA-Z]/.test(v) && v.trim().length >= 2) {
                              handleBuscarClientesPorNome(v);
                            } else {
                              setResultadosBuscaCliente([]);
                            }
                          }}
                          placeholder="Digite o CIM (5-7 dígitos), CPF ou Nome"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a0e17] border border-emerald-400/30 text-base font-black text-white text-center tracking-wider tabular-nums focus:outline-none"
                        />

                        {resultadosBuscaCliente.length > 0 && (
                          <div className="rounded-xl bg-[#0a0e17] border border-white/10 divide-y divide-white/5 max-h-28 overflow-y-auto">
                            {resultadosBuscaCliente.map((cli) => (
                              <button
                                key={cli.id}
                                type="button"
                                onClick={() => handleIdentificarClienteBalcao(undefined, cli.cim || cli.cpf || String(cli.id))}
                                className="w-full px-3 py-2 text-left hover:bg-white/[0.06] flex items-center justify-between text-xs"
                              >
                                <span className="font-bold text-white">{cli.nome}</span>
                                <span className="text-[10px] font-mono text-slate-400">{cli.cim ? `CIM ${cli.cim}` : cli.cpf}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'LIMPAR', '0', 'BACK'].map((k) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => handleNumpadPress(k)}
                            className={`py-3 rounded-xl font-bold transition active:scale-95 ${
                              k === 'LIMPAR'
                                ? 'bg-rose-500/15 text-rose-300 border border-rose-400/20 text-xs'
                                : k === 'BACK'
                                ? 'bg-white/10 text-slate-200 border border-white/10 text-sm'
                                : 'bg-[#0a0e17] hover:bg-white/10 text-white border border-white/10 text-base'
                            }`}
                          >
                            {k === 'BACK' ? '⌫' : k}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => handleIdentificarClienteBalcao()}
                          className="w-full py-3 rounded-xl bg-[#10b981] hover:bg-[#34d399] text-[#022c22] font-black text-xs uppercase tracking-wider transition"
                        >
                          Buscar Cliente ou Obreiro
                        </button>
                        <button
                          type="button"
                          onClick={() => abrirTelaCadastro1D(cartaoClienteInput.trim())}
                          className="w-full py-2 rounded-xl bg-[#0a0e17] border border-white/10 text-emerald-300 text-xs font-bold"
                        >
                          + Cadastrar Novo Cliente / Visitante
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
              </div>

              {/* COLUNA DIREITA (TABLET PAISAGEM / DESKTOP): COMANDAS ABERTAS + BANDEJA */}
              <aside className="hidden lg:flex flex-1 min-w-0 flex-col bg-[#0a0e17] border border-white/10 rounded-2xl p-4 gap-3 min-h-0">
                {totalItensBandeja > 0 && (
                  <div className="shrink-0 p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/40 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                        <ShoppingBag size={18} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-black text-white">
                          Bandeja: {totalItensBandeja} {totalItensBandeja === 1 ? 'item' : 'itens'} • R$ {totalValorBandeja.toFixed(2).replace('.', ',')}
                        </div>
                        <div className="text-[10px] text-emerald-300 truncate">
                          {comandaBalcaoAtiva
                            ? `Pronto para lançar na comanda #${comandaBalcaoAtiva.id}`
                            : 'Identifique o cliente à esquerda para lançar'}
                        </div>
                      </div>
                    </div>
                    {comandaBalcaoAtiva && (
                      <button
                        type="button"
                        disabled={enviandoBandeja}
                        onClick={lancarBandejaNaComanda}
                        className="px-3.5 py-2 rounded-xl bg-[#10b981] hover:bg-[#34d399] text-[#022c22] font-black text-xs transition shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {enviandoBandeja ? 'Lançando...' : 'Lançar Agora →'}
                      </button>
                    )}
                  </div>
                )}

                <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-200">
                      Comandas do Salão ({comandasAbertas.length} abertas)
                    </h3>
                  </div>
                  <div className="flex items-center gap-1 bg-[#181b25] border border-white/10 rounded-xl p-0.5 text-[10px] font-bold">
                    {(['todas', 'abertas', 'encerradas'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFiltroSalao(f)}
                        className={`px-2 py-1 rounded-lg capitalize transition cursor-pointer ${
                          filtroSalao === f
                            ? 'bg-[#10b981] text-[#022c22]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto pr-1">
                  {(() => {
                    const listaFiltrada = comandas
                      .filter((c) => {
                        if (filtroSalao === 'abertas') return c.status === 'ABERTA';
                        if (filtroSalao === 'encerradas') return c.status === 'FECHADA';
                        return c.status === 'ABERTA' || c.status === 'FECHADA';
                      })
                      .sort((a, b) => {
                        if (a.status === b.status) return b.id - a.id;
                        return a.status === 'ABERTA' ? -1 : 1;
                      });

                    if (listaFiltrada.length === 0) {
                      return (
                        <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center p-6 rounded-2xl border border-dashed border-white/10 text-slate-500 gap-2">
                          <QrCode size={28} className="text-slate-600" />
                          <p className="text-xs font-semibold">Nenhuma comanda encontrada neste filtro.</p>
                          <p className="text-[11px] text-slate-500">
                            Leia um QR Code ou informe o CPF/CIM à esquerda para abrir um atendimento.
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                        {listaFiltrada.map((c) => {
                          const selecionada = comandaBalcaoAtiva?.id === c.id;
                          const encerrada = c.status === 'FECHADA';
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={async () => {
                                setComandaBalcaoAtiva(c);
                                setRetiranteSelecionado(null);
                                await carregarDetalhesClienteAtivo(c.cliente_id);
                              }}
                              className={`p-3 rounded-2xl border text-left transition flex items-center justify-between gap-2 cursor-pointer ${
                                encerrada
                                  ? 'bg-emerald-500/15 border-emerald-400/60 shadow-[0_0_16px_rgba(16,185,129,0.18)]'
                                  : selecionada
                                  ? 'bg-cyan-500/15 border-cyan-400/60 shadow-[0_0_16px_rgba(34,211,238,0.16)]'
                                  : 'bg-[#181b25] border-white/10 hover:border-emerald-400/40'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                      encerrada
                                        ? 'bg-emerald-400 shadow-[0_0_10px_#34d399]'
                                        : 'bg-amber-400'
                                    }`}
                                  />
                                  <span className="text-xs font-bold text-white truncate">
                                    {c.nome_cliente || `Comanda #${c.id}`}
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-300 font-mono truncate mt-0.5">
                                  #{c.id} • {c.identificador_cartao || 'Sem cartão'} • {c.itens.reduce((acc, it) => acc + it.quantidade, 0)} un
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <div className="text-right">
                                  <span className="text-xs font-black text-emerald-400 tabular-nums block">
                                    R$ {(c.total || 0).toFixed(2).replace('.', ',')}
                                  </span>
                                  <span
                                    className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                      encerrada
                                        ? 'bg-emerald-400 text-[#022c22]'
                                        : 'bg-amber-500/20 text-amber-300'
                                    }`}
                                  >
                                    {encerrada ? 'ENCERRADA' : 'ABERTA'}
                                  </span>
                                </div>
                                {encerrada ? (
                                  <span
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      imprimirComandaAutomatica(c.id, true);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        imprimirComandaAutomatica(c.id, true);
                                      }
                                    }}
                                    className="p-2 rounded-xl bg-emerald-400/20 hover:bg-emerald-400/35 border border-emerald-400/40 text-emerald-200 transition cursor-pointer"
                                    title="Reimprimir 2ª via do cupom"
                                  >
                                    <Printer size={14} />
                                  </span>
                                ) : (
                                  <ArrowRight size={14} className="text-slate-400" />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </aside>
            </div>
          )}

          {/* ============================================================== */}
          {/* ABA 2: CARDÁPIO (TELA 2) — SPLIT-SCREEN NO TABLET PAISAGEM     */}
          {/* ============================================================== */}
          {abaAtiva === 'cardapio' && (
            <div className="flex-1 flex flex-col lg:flex-row gap-3 min-h-0">
              {/* COLUNA DIREITA: BUSCA + GRID + ABAS VERTICAIS NA BORDA EXTERNA */}
              <div className="flex-1 lg:order-2 flex flex-col gap-2 min-w-0 min-h-0">
                {/* RESUMO COMANDA ATIVA (OCULTO NO SPLIT-SCREEN PAISAGEM) */}
                <div className="shrink-0 lg:hidden p-2.5 rounded-2xl bg-[#181b25] border border-white/10 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-black text-white truncate">
                        {comandaBalcaoAtiva ? `#${comandaBalcaoAtiva.id} • ${comandaBalcaoAtiva.nome_cliente}` : 'Bandeja Livre • Monte o pedido'}
                      </span>
                    </div>
                    <div className="text-[10px] text-cyan-300 truncate">
                      {retiranteSelecionado
                        ? `Retirando: ${retiranteSelecionado.nome} (${retiranteSelecionado.parentesco})`
                        : comandaBalcaoAtiva
                        ? 'Retirando: Titular'
                        : 'Passe os produtos e identifique o cliente ao finalizar'}
                    </div>
                  </div>
                  {comandaBalcaoAtiva ? (
                    <div className="text-right shrink-0">
                      <div className="text-[10px] text-slate-400">Acumulado: <strong className="text-white">R$ {totalAcumuladoAtiva.toFixed(2).replace('.', ',')}</strong></div>
                      {saldoCarteiraAtivo !== null && (
                        <div className="text-[10px] text-emerald-400 font-bold">Saldo: R$ {Number(saldoCarteiraAtivo).toFixed(2).replace('.', ',')}</div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAbaAtiva('comanda')}
                      className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-[10px] font-bold transition"
                    >
                      Identificar →
                    </button>
                  )}
                </div>

                {/* LISTA PRIORITÁRIA DA BANDEJA (RETRATO / MOBILE) */}
                {totalItensBandeja > 0 && (
                  <div className="shrink-0 lg:hidden rounded-2xl bg-[#0d161b] border border-emerald-400/45 p-2.5 space-y-2 shadow-[0_0_20px_rgba(16,185,129,0.15)]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShoppingBag size={14} className="text-emerald-400" />
                        <span className="text-[11px] font-black uppercase tracking-wider text-emerald-300">
                          Itens na Bandeja ({totalItensBandeja})
                        </span>
                      </div>
                      <span className="text-xs font-black text-emerald-400">
                        R$ {totalValorBandeja.toFixed(2).replace('.', ',')}
                      </span>
                    </div>
                    <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                      {Object.entries(bandeja).map(([prodIdStr, qtd]) => {
                        const prod = getProduto(Number(prodIdStr));
                        if (!prod) return null;
                        return (
                          <div
                            key={prod.id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-[#181b25] border border-white/10 px-2.5 py-1.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-white truncate">{prod.nome}</div>
                              <div className="text-[10px] text-slate-400">
                                {qtd}x R$ {Number(prod.preco_venda || 0).toFixed(2).replace('.', ',')}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => alterarBandeja(prod.id, -1)}
                                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-rose-500/30 text-white font-black text-xs flex items-center justify-center"
                              >
                                −
                              </button>
                              <span className="w-6 text-center text-xs font-black text-emerald-300">
                                {qtd}
                              </span>
                              <button
                                type="button"
                                onClick={() => alterarBandeja(prod.id, 1)}
                                className="w-7 h-7 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/40 text-emerald-300 font-black text-xs flex items-center justify-center"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* BUSCA + BOTÃO LIMPAR + SCANNER */}
                <div className="shrink-0 flex items-stretch gap-2">
                  <div className="relative flex-1">
                    <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={buscaMenuProduto}
                      onChange={(e) => setBuscaMenuProduto(e.target.value)}
                      placeholder="Buscar produto ou código EAN..."
                      className="w-full h-11 pl-10 pr-9 rounded-2xl bg-[#181b25] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400/50"
                    />
                    {buscaMenuProduto && (
                      <button
                        type="button"
                        onClick={() => setBuscaMenuProduto('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
                        title="Limpar busca"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCameraContexto('produto');
                      setIsCameraAberta(true);
                    }}
                    className="h-11 px-4 rounded-2xl bg-[#10b981] hover:bg-[#34d399] active:scale-[0.98] text-[#022c22] font-black text-xs flex items-center justify-center gap-2 shrink-0 shadow-[0_0_16px_rgba(16,185,129,0.28)] transition"
                    title="Ler código de barras do produto"
                  >
                    <ScanBarcode size={20} />
                    <span>Bipar</span>
                  </button>
                </div>

                {/* CARROSSEL HORIZONTAL DE CATEGORIAS (CELULAR) */}
                <div className="shrink-0 flex md:hidden items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {categoriasMenu.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoriaFiltroMenu(cat.id)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                        categoriaFiltroMenu === cat.id
                          ? 'bg-[#10b981] text-[#022c22]'
                          : 'bg-[#181b25] border border-white/10 text-slate-300'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* ÁREA PRINCIPAL: GRID DE PRODUTOS + ABAS LATERAIS VERTICAIS (TABLET/DESKTOP) */}
                <div className="flex-1 min-h-0 flex gap-2.5">
                  <div className="flex-1 min-w-0 overflow-y-auto space-y-2 pr-1">
                    {loading ? (
                      <div className="py-10 text-center text-xs text-slate-400">Carregando cardápio...</div>
                    ) : produtosFiltradosMenu.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-400">Nenhum produto com estoque disponível.</div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-3">
                        {produtosFiltradosMenu.map((prod) => {
                          const qtd = bandeja[prod.id] || 0;
                          const disp = prod.quantidade_gondola ?? prod.quantidade_estoque;
                          const semMaisEstoque = qtd >= disp;
                          const estoqueBaixo = disp <= 3;
                          return (
                            <div
                              key={prod.id}
                              className={`rounded-2xl sm:rounded-3xl bg-[#0e1422] border transition-all flex flex-col justify-between overflow-hidden ${
                                qtd > 0
                                  ? 'border-emerald-400/60 shadow-[0_0_18px_rgba(16,185,129,0.16)]'
                                  : 'border-white/10 hover:border-cyan-400/40'
                              }`}
                            >
                              <div
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  if (!semMaisEstoque) alterarBandeja(prod.id, 1);
                                }}
                                onKeyDown={(e) => {
                                  if ((e.key === 'Enter' || e.key === ' ') && !semMaisEstoque) {
                                    e.preventDefault();
                                    alterarBandeja(prod.id, 1);
                                  }
                                }}
                                className={semMaisEstoque ? 'cursor-not-allowed' : 'cursor-pointer'}
                                title={semMaisEstoque ? 'Limite de estoque atingido' : `Adicionar ${prod.nome}`}
                              >
                                <ProdutoGlassThumb
                                  fotoUrl={prod.foto_url}
                                  nome={prod.nome}
                                  categoria={prod.categoria}
                                  subcategoria={prod.subcategoria}
                                  tamanho="full"
                                  aspectRatio="auto"
                                  containerClassName="w-full h-28 sm:h-32 xl:h-36 rounded-none border-0 p-3"
                                >
                                  {qtd > 0 && (
                                    <span className="absolute top-2 left-2 z-20 px-2 py-0.5 rounded-full bg-emerald-500 text-[#022c22] text-[10px] font-black shadow-lg">
                                      {qtd}x
                                    </span>
                                  )}
                                  <span
                                    className={`absolute top-2 right-2 z-20 px-2 py-0.5 rounded-full text-[10px] font-bold backdrop-blur-sm border ${
                                      estoqueBaixo
                                        ? 'bg-amber-950/85 border-amber-400/50 text-amber-300'
                                        : 'bg-cyan-950/85 border-cyan-400/30 text-cyan-300'
                                    }`}
                                  >
                                    {disp} UN
                                  </span>
                                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11 bg-gradient-to-t from-[#0e1422] via-[#0e1422]/75 to-transparent z-10" />
                                  <span className="absolute bottom-1.5 right-2.5 z-20 text-base sm:text-lg font-black italic text-emerald-400 tabular-nums drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                                    R$ {prod.preco_venda.toFixed(2).replace('.', ',')}
                                  </span>
                                </ProdutoGlassThumb>
                              </div>

                              <div className="p-2.5 pt-1.5 flex flex-col gap-2">
                                <h4 className="text-xs sm:text-sm font-bold text-white line-clamp-2 leading-snug min-h-[2.25rem] text-center">
                                  {prod.nome}
                                </h4>

                                {qtd > 0 ? (
                                  <div className="flex items-center justify-between gap-1.5 p-1 rounded-full bg-emerald-500/15 border border-emerald-400/50">
                                    <button
                                      type="button"
                                      onClick={() => alterarBandeja(prod.id, -1)}
                                      className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center font-bold transition cursor-pointer"
                                    >
                                      <Minus size={14} />
                                    </button>
                                    <span className="flex-1 text-center text-sm font-black text-white tabular-nums">
                                      {qtd}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={semMaisEstoque}
                                      onClick={() => alterarBandeja(prod.id, 1)}
                                      className={`w-8 h-8 rounded-full bg-[#10b981] text-[#022c22] flex items-center justify-center font-bold transition ${
                                        semMaisEstoque ? 'opacity-40 cursor-not-allowed' : 'hover:bg-[#34d399] cursor-pointer'
                                      }`}
                                      title={semMaisEstoque ? 'Estoque máximo atingido' : 'Adicionar mais 1'}
                                    >
                                      <Plus size={14} />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={semMaisEstoque}
                                    onClick={() => alterarBandeja(prod.id, 1)}
                                    className={`w-full py-2 px-3 rounded-full bg-[#0a0e17] border border-cyan-400/40 text-xs font-bold text-white flex items-center justify-center gap-1.5 transition ${
                                      semMaisEstoque
                                        ? 'opacity-40 cursor-not-allowed'
                                        : 'hover:bg-cyan-500/15 cursor-pointer active:scale-[0.98]'
                                    }`}
                                  >
                                    <Plus size={14} className="text-cyan-300" />
                                    <span>Adicionar</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* ABAS LATERAIS VERTICAIS DE CATEGORIA (ESTILO FICHÁRIO PARA TABLET/DESKTOP) */}
                  <aside className="hidden md:flex flex-col gap-2 w-12 lg:w-14 shrink-0 py-0.5">
                    {categoriasMenu.map((cat) => {
                      const ativa = categoriaFiltroMenu === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCategoriaFiltroMenu(cat.id)}
                          style={{ writingMode: 'vertical-rl' }}
                          className={`flex-1 min-h-[76px] max-h-[150px] px-1.5 py-3 rounded-r-2xl rounded-l-md border text-[11px] font-extrabold tracking-wide flex items-center justify-center transition-all cursor-pointer select-none ${
                            ativa
                              ? 'bg-[#10b981] text-[#022c22] border-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.35)] -ml-1'
                              : 'bg-[#181b25] border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
                          }`}
                          title={cat.label}
                        >
                          <span className="rotate-180 whitespace-nowrap">{cat.label}</span>
                        </button>
                      );
                    })}
                  </aside>
                </div>

                {/* BANDEJA COMPACTA NO RODAPÉ (APENAS MOBILE / RETRATO) */}
                {totalItensBandeja > 0 && (
                  <div className="shrink-0 lg:hidden p-2.5 rounded-2xl bg-[#181b25] border border-emerald-400/35 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                        <ShoppingBag size={16} />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-white">Bandeja: {totalItensBandeja} itens</div>
                        <div className="text-[10px] text-slate-400">
                          {comandaBalcaoAtiva ? 'Prontos para lançar' : `R$ ${totalValorBandeja.toFixed(2).replace('.', ',')} • Aguardando cliente`}
                        </div>
                      </div>
                    </div>
                    {comandaBalcaoAtiva ? (
                      <button
                        type="button"
                        disabled={enviandoBandeja}
                        onClick={lancarBandejaNaComanda}
                        className="px-4 py-2.5 rounded-xl bg-[#10b981] hover:bg-[#34d399] text-[#022c22] font-black text-xs transition disabled:opacity-50"
                      >
                        {enviandoBandeja
                          ? 'Lançando...'
                          : `Lançar ${totalItensBandeja} • R$ ${totalValorBandeja.toFixed(2).replace('.', ',')} →`}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAbaAtiva('comanda')}
                        className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#090d16] font-black text-xs transition"
                      >
                        Identificar Cliente & Lançar →
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* COLUNA ESQUERDA (SPLIT-SCREEN TABLET PAISAGEM / DESKTOP): BANDEJA & COMANDA FIXA */}
              <aside className={`hidden lg:flex lg:order-1 w-80 xl:w-96 shrink-0 flex-col bg-[#0a0e17] rounded-2xl p-3.5 gap-3 min-h-0 border ${totalItensBandeja > 0 ? 'border-emerald-400/50 shadow-[0_0_24px_rgba(16,185,129,0.12)]' : 'border-white/10'}`}>
                <div className="shrink-0 p-3 rounded-xl bg-[#181b25] border border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-white truncate">
                      {comandaBalcaoAtiva ? `#${comandaBalcaoAtiva.id} • ${comandaBalcaoAtiva.nome_cliente}` : 'Bandeja Livre'}
                    </span>
                    {!comandaBalcaoAtiva && (
                      <button
                        type="button"
                        onClick={() => setAbaAtiva('comanda')}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-[10px] font-bold transition shrink-0 cursor-pointer"
                      >
                        Identificar →
                      </button>
                    )}
                  </div>
                  <div className="text-[10px] text-cyan-300 truncate">
                    {retiranteSelecionado
                      ? `Retirando: ${retiranteSelecionado.nome} (${retiranteSelecionado.parentesco})`
                      : comandaBalcaoAtiva
                      ? 'Retirando: Titular'
                      : 'Selecione produtos e identifique o cliente'}
                  </div>
                  {comandaBalcaoAtiva && (
                    <div className="flex items-center justify-between pt-1.5 border-t border-white/10 text-[11px]">
                      <span className="text-slate-400">
                        Comanda: <strong className="text-white">R$ {totalAcumuladoAtiva.toFixed(2).replace('.', ',')}</strong>
                      </span>
                      {saldoCarteiraAtivo !== null && (
                        <span className="text-emerald-400 font-bold">
                          Saldo: R$ {Number(saldoCarteiraAtivo).toFixed(2).replace('.', ',')}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* LISTA DE ITENS NA BANDEJA */}
                <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                    <span>Bandeja Atual</span>
                    <span>{totalItensBandeja} {totalItensBandeja === 1 ? 'item' : 'itens'}</span>
                  </div>
                  {totalItensBandeja === 0 ? (
                    comandaBalcaoAtiva && comandaBalcaoAtiva.itens.length > 0 ? (
                      <div className="space-y-2">
                        <div className="py-2 text-center text-[11px] text-slate-500 border border-dashed border-white/10 rounded-xl">
                          Toque nos produtos ao lado para adicionar à bandeja.
                        </div>
                        <div className="pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                          Já lançados na comanda
                        </div>
                        {comandaBalcaoAtiva.itens.map((item) => {
                          const nomeItem = item.produto_nome || getProduto(item.produto_id)?.nome || `Item #${item.produto_id}`;
                          return (
                            <div
                              key={item.id}
                              className="p-2 rounded-xl bg-[#181b25] border border-white/10 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-bold text-white truncate">
                                  {item.quantidade}x {nomeItem}
                                </div>
                                <div className="text-[10px] text-emerald-400 font-bold tabular-nums">
                                  R$ {(item.quantidade * item.valor_unitario).toFixed(2).replace('.', ',')}
                                </div>
                              </div>
                              {comandaBalcaoAtiva.status === 'ABERTA' && (
                                <div className="flex items-center gap-1 shrink-0">
                                  {item.quantidade > 1 && (
                                    <button
                                      type="button"
                                      disabled={estornandoItemId === item.id}
                                      onClick={() => devolverItemComanda(item, 1)}
                                      className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-300 text-[10px] font-bold transition disabled:opacity-40 cursor-pointer"
                                      title="Devolver 1 unidade não consumida"
                                    >
                                      -1
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={estornandoItemId === item.id}
                                    onClick={() => devolverItemComanda(item)}
                                    className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-300 transition disabled:opacity-40 cursor-pointer"
                                    title="Devolver item completo"
                                  >
                                    <RotateCcw size={12} />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-white/10 rounded-xl">
                        Toque nos produtos ao lado para adicionar à bandeja.
                      </div>
                    )
                  ) : (
                    Object.entries(bandeja).map(([prodIdStr, qtd]) => {
                      const prod = getProduto(Number(prodIdStr));
                      if (!prod) return null;
                      const disp = prod.quantidade_gondola ?? prod.quantidade_estoque;
                      return (
                        <div
                          key={prod.id}
                          className="p-2.5 rounded-xl bg-[#181b25] border border-white/10 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-white truncate">{prod.nome}</div>
                            <div className="text-[10px] text-emerald-400 font-bold tabular-nums">
                              R$ {(prod.preco_venda * qtd).toFixed(2).replace('.', ',')}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => alterarBandeja(prod.id, -1)}
                              className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                            >
                              <Minus size={12} />
                            </button>
                            <span className="w-5 text-center text-xs font-black text-white tabular-nums">{qtd}</span>
                            <button
                              type="button"
                              disabled={qtd >= disp}
                              onClick={() => alterarBandeja(prod.id, 1)}
                              className={`w-7 h-7 rounded-lg bg-[#10b981] text-[#022c22] flex items-center justify-center ${
                                qtd >= disp ? 'opacity-40 cursor-not-allowed' : 'hover:bg-[#34d399] cursor-pointer'
                              }`}
                            >
                              <Plus size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* AÇÕES FIXAS DO PAINEL */}
                <div className="shrink-0 pt-2 border-t border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs px-1">
                    <span className="text-slate-400 font-semibold">Subtotal Bandeja</span>
                    <span className="text-base font-black text-emerald-400 tabular-nums">
                      R$ {totalValorBandeja.toFixed(2).replace('.', ',')}
                    </span>
                  </div>

                  {totalItensBandeja > 0 && (
                    comandaBalcaoAtiva ? (
                      <button
                        type="button"
                        disabled={enviandoBandeja}
                        onClick={lancarBandejaNaComanda}
                        className="w-full py-3 rounded-xl bg-[#10b981] hover:bg-[#34d399] text-[#022c22] font-black text-xs transition disabled:opacity-50 cursor-pointer"
                      >
                        {enviandoBandeja ? 'Lançando...' : `Lançar ${totalItensBandeja} itens na Comanda →`}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAbaAtiva('comanda')}
                        className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#090d16] font-black text-xs transition cursor-pointer"
                      >
                        Identificar Cliente & Lançar →
                      </button>
                    )
                  )}

                  {comandaBalcaoAtiva && (
                    <button
                      type="button"
                      onClick={() => setAbaAtiva('fechamento')}
                      className="w-full py-2.5 rounded-xl bg-[#181b25] hover:bg-white/10 border border-white/15 text-xs font-bold text-white transition cursor-pointer"
                    >
                      Ir para Fechamento (R$ {totalAcumuladoAtiva.toFixed(2).replace('.', ',')})
                    </button>
                  )}
                </div>
              </aside>
            </div>
          )}

          {/* ============================================================== */}
          {/* ABA 3: HISTÓRICO SEQUENCIAL (TELA 3)                           */}
          {/* ============================================================== */}
          {abaAtiva === 'historico' && (
            <div className="flex-1 flex flex-col justify-between gap-3">
              {!comandaBalcaoAtiva ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-12 text-slate-400 space-y-2">
                  <ClipboardList size={36} className="text-slate-600" />
                  <p className="text-xs font-semibold">Nenhuma comanda selecionada.</p>
                  <button
                    type="button"
                    onClick={() => setAbaAtiva('comanda')}
                    className="px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-bold"
                  >
                    Identificar Cliente
                  </button>
                </div>
              ) : (
                <>
                  <div className="p-3 rounded-2xl bg-[#181b25] border border-white/10 grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Acumulado</span>
                      <span className="text-lg font-black text-emerald-400 tabular-nums">
                        R$ {totalAcumuladoAtiva.toFixed(2).replace('.', ',')}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Itens Lançados</span>
                      <span className="text-lg font-black text-white tabular-nums">
                        {comandaBalcaoAtiva.itens.reduce((a, b) => a + b.quantidade, 0)} un
                      </span>
                    </div>
                  </div>

                  {/* LEGENDA DE STATUS COM QUADRADOS COLORIDOS */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] text-slate-400 px-1">
                    <span className="font-bold uppercase tracking-wider">Histórico Sequencial</span>
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-amber-400" /> Solicitado</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-blue-500" /> Balcão</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-cyan-400" /> Mesa</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-emerald-400" /> Pago</span>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto max-h-[300px] space-y-2 pr-1">
                    {comandaBalcaoAtiva.itens.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-500">Nenhum item lançado ainda.</div>
                    ) : (
                      comandaBalcaoAtiva.itens.map((item, idx) => {
                        const prod = getProduto(item.produto_id);
                        const statusCor =
                          comandaBalcaoAtiva.status === 'FECHADA'
                            ? 'bg-emerald-400'
                            : (item.observacao || '').toLowerCase().includes('mesa')
                            ? 'bg-cyan-400'
                            : (item.observacao || '').toLowerCase().includes('solicitado')
                            ? 'bg-amber-400'
                            : 'bg-blue-500';
                        return (
                          <div key={idx} className="p-2.5 rounded-2xl bg-[#181b25] border border-white/10 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ProdutoGlassThumb
                                fotoUrl={item.produto_foto_url || prod?.foto_url}
                                nome={item.produto_nome || prod?.nome || `Item #${item.produto_id}`}
                                tamanho="sm"
                                aspectRatio="square"
                                containerClassName="w-10 h-10 rounded-xl shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">
                                  {item.quantidade}x {item.produto_nome || prod?.nome || `Produto #${item.produto_id}`}
                                </div>
                                <div className="text-[10px] text-slate-400 truncate">
                                  R$ {item.valor_unitario.toFixed(2).replace('.', ',')} cada
                                  {item.observacao ? ` • ${item.observacao}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className={`w-2.5 h-2.5 rounded-[3px] ${statusCor}`} />
                              <span className="text-xs font-black text-emerald-400 tabular-nums">
                                R$ {(item.quantidade * item.valor_unitario).toFixed(2).replace('.', ',')}
                              </span>
                              {comandaBalcaoAtiva.status === 'ABERTA' && (
                                <div className="flex items-center gap-1 ml-1">
                                  {item.quantidade > 1 && (
                                    <button
                                      type="button"
                                      disabled={estornandoItemId === item.id}
                                      onClick={() => devolverItemComanda(item, 1)}
                                      className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-300 text-[10px] font-bold transition disabled:opacity-40 cursor-pointer"
                                      title="Devolver 1 unidade não consumida"
                                    >
                                      -1
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={estornandoItemId === item.id}
                                    onClick={() => devolverItemComanda(item)}
                                    className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-300 transition disabled:opacity-40 cursor-pointer"
                                    title="Devolver item não consumido para o estoque"
                                  >
                                    <RotateCcw size={13} />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAbaAtiva('cardapio')}
                      className="py-3 rounded-xl bg-[#181b25] border border-white/15 text-xs font-bold text-white"
                    >
                      + Adicionar Itens
                    </button>
                    <button
                      type="button"
                      onClick={() => setAbaAtiva('fechamento')}
                      className="py-3 rounded-xl bg-[#10b981] text-[#022c22] text-xs font-black"
                    >
                      Fechar Comanda →
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* ABA 4: FECHAMENTO & PAGAMENTO (TELA 4)                         */}
          {/* ============================================================== */}
          {abaAtiva === 'fechamento' && (
            <div className="flex-1 flex flex-col justify-between gap-3">
              {!comandaBalcaoAtiva ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-12 text-slate-400 space-y-2">
                  <Receipt size={36} className="text-slate-600" />
                  <p className="text-xs font-semibold">Selecione ou identifique uma comanda para fechar.</p>
                  <button
                    type="button"
                    onClick={() => setIsModalComandasAbertas(true)}
                    className="px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-bold"
                  >
                    Ver Comandas Abertas ({comandasAbertas.length})
                  </button>
                </div>
              ) : (
                <>
                  <div className="p-4 rounded-2xl bg-[#181b25] border border-white/10 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Comanda #{comandaBalcaoAtiva.id}</span>
                        <h3 className="text-base font-black text-white">{comandaBalcaoAtiva.nome_cliente}</h3>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[10px] font-bold">
                        {comandaBalcaoAtiva.status}
                      </span>
                    </div>

                    <div className="pt-3 border-t border-white/10 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-400 uppercase">Total a Pagar</span>
                      <span className="text-2xl font-black text-emerald-400 tabular-nums">
                        R$ {totalAcumuladoAtiva.toFixed(2).replace('.', ',')}
                      </span>
                    </div>

                    {saldoCarteiraAtivo !== null && (
                      <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-between text-xs">
                        <span className="text-slate-200 font-semibold">Saldo da Carteira</span>
                        <span className="font-black text-emerald-400">
                          R$ {Number(saldoCarteiraAtivo).toFixed(2).replace('.', ',')}
                        </span>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsModalFecharOpen(true)}
                    className="w-full py-4 rounded-2xl bg-[#10b981] hover:bg-[#34d399] text-[#022c22] font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition"
                  >
                    <Sparkles size={18} />
                    <span>Confirmar Pagamento & Liberar Comanda →</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* BARRA DE NAVEGAÇÃO INFERIOR INTELIGENTE (FLUXO SEQUENCIAL) */}
        <nav className="shrink-0 grid grid-cols-4 bg-[#0a0e17] border-t border-white/10 py-1.5 px-2 gap-1">
          {[
            {
              id: 'comanda' as AbaStitch,
              label: 'Comanda',
              icon: QrCode,
              requerCliente: false,
              badge: comandaBalcaoAtiva ? '✓' : null,
              badgeCor: 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40',
            },
            {
              id: 'cardapio' as AbaStitch,
              label: 'Cardápio',
              icon: UtensilsCrossed,
              requerCliente: false,
              badge: totalItensBandeja > 0 ? String(totalItensBandeja) : null,
              badgeCor: 'bg-[#10b981] text-[#022c22]',
            },
            {
              id: 'historico' as AbaStitch,
              label: 'Histórico',
              icon: Receipt,
              requerCliente: true,
              badge:
                comandaBalcaoAtiva && comandaBalcaoAtiva.itens.length > 0
                  ? String(comandaBalcaoAtiva.itens.reduce((a, b) => a + b.quantidade, 0))
                  : null,
              badgeCor: 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30',
            },
            {
              id: 'fechamento' as AbaStitch,
              label: 'Fechamento',
              icon: CreditCard,
              requerCliente: true,
              badge: comandaBalcaoAtiva && totalAcumuladoAtiva > 0 ? 'R$' : null,
              badgeCor: 'bg-amber-400 text-[#090d16]',
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const ativo = abaAtiva === tab.id;
            const bloqueada = tab.requerCliente && !comandaBalcaoAtiva;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={bloqueada}
                aria-disabled={bloqueada}
                title={bloqueada ? 'Identifique um cliente na aba Comanda primeiro' : tab.label}
                onClick={() => {
                  if (bloqueada) return;
                  setAbaAtiva(tab.id);
                }}
                className={`relative py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${
                  bloqueada
                    ? 'text-slate-600 opacity-45 cursor-not-allowed'
                    : ativo
                    ? 'text-emerald-400 bg-emerald-500/10 cursor-pointer'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] cursor-pointer'
                }`}
              >
                <div className="relative">
                  <Icon size={18} />
                  {bloqueada ? (
                    <Lock size={10} className="absolute -top-1 -right-2 text-slate-500" />
                  ) : tab.badge ? (
                    <span
                      className={`absolute -top-1.5 -right-3 px-1 min-w-[14px] h-[14px] rounded-full text-[8px] font-black flex items-center justify-center ${tab.badgeCor}`}
                    >
                      {tab.badge}
                    </span>
                  ) : null}
                </div>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* MODAL: LISTAR COMANDAS ABERTAS */}
      {isModalComandasAbertas && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#0f131c] border border-white/15 p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Comandas Abertas ({comandasAbertas.length})</h3>
              <button onClick={() => setIsModalComandasAbertas(false)} className="text-slate-400 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {comandasAbertas.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">Nenhuma comanda aberta no momento.</p>
              ) : (
                comandasAbertas.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={async () => {
                      setComandaBalcaoAtiva(c);
                      setRetiranteSelecionado(null);
                      await carregarDetalhesClienteAtivo(c.cliente_id);
                      setIsModalComandasAbertas(false);
                      setAbaAtiva('comanda');
                    }}
                    className="w-full p-3 rounded-2xl bg-[#181b25] hover:border-emerald-400/50 border border-white/10 flex items-center justify-between text-left transition"
                  >
                    <div>
                      <div className="text-xs font-bold text-white">{c.nome_cliente || `Comanda #${c.id}`}</div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        #{c.id} • {c.identificador_cartao || 'Sem cartão'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-emerald-400 tabular-nums">
                        R$ {(c.total || 0).toFixed(2).replace('.', ',')}
                      </span>
                      <ArrowRight size={14} className="text-slate-400" />
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL CADASTRO DEPENDENTE (1C) */}
      {isModalCadastroDependenteOpen && clienteDetalhesAtivo && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSalvarDependente} className="w-full max-w-sm rounded-3xl bg-[#0f131c] border border-cyan-400/30 p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-white">Cadastrar Dependente</h3>
                <p className="text-[11px] text-slate-400">
                  Vinculado a <strong className="text-white">{clienteDetalhesAtivo.cliente.nome}</strong>
                </p>
              </div>
              <button type="button" onClick={() => setIsModalCadastroDependenteOpen(false)} className="text-slate-400 hover:text-white">
                <X size={18} />
              </button>
            </div>

            <input
              type="text"
              required
              value={depNome}
              onChange={(e) => setDepNome(e.target.value)}
              placeholder="Nome Completo *"
              className="w-full px-3 py-2 rounded-xl bg-[#181b25] border border-white/10 text-xs text-white"
            />
            <div className="grid grid-cols-3 gap-1.5">
              {['Esposa', 'Filho', 'Filha'].map((par) => (
                <button
                  key={par}
                  type="button"
                  onClick={() => setDepParentesco(par)}
                  className={`py-1.5 rounded-xl text-xs font-bold border ${
                    depParentesco === par
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                      : 'bg-[#181b25] border-white/10 text-slate-400'
                  }`}
                >
                  {par}
                </button>
              ))}
            </div>
            <input
              type="email"
              required
              value={depEmail}
              onChange={(e) => setDepEmail(e.target.value)}
              placeholder="E-mail * (Obrigatório)"
              className="w-full px-3 py-2 rounded-xl bg-[#181b25] border border-white/10 text-xs text-white"
            />
            <input
              type="text"
              value={depTelefone}
              onChange={(e) => setDepTelefone(e.target.value)}
              placeholder="WhatsApp / Telefone"
              className="w-full px-3 py-2 rounded-xl bg-[#181b25] border border-white/10 text-xs text-white"
            />

            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setIsModalCadastroDependenteOpen(false)} className="flex-1 py-2 rounded-xl bg-white/10 text-xs font-semibold">
                Cancelar
              </button>
              <button type="submit" disabled={salvandoDependente} className="flex-1 py-2 rounded-xl bg-[#10b981] text-[#022c22] text-xs font-black">
                {salvandoDependente ? 'Salvando...' : 'Salvar Dependente'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL DEVOLVER CARTÃO GENÉRICO */}
      {isModalDevolverCoringaOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleDevolverCoringa} className="w-full max-w-sm rounded-3xl bg-[#0f131c] border border-amber-400/30 p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-amber-300">Devolver Cartão Genérico</h3>
              <button type="button" onClick={() => setIsModalDevolverCoringaOpen(false)} className="text-slate-400 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <input
              type="text"
              required
              value={devolverCodigoCartao}
              onChange={(e) => setDevolverCodigoCartao(e.target.value)}
              placeholder="Código do cartão / tag QR..."
              className="w-full px-3 py-2 rounded-xl bg-[#181b25] border border-white/10 text-xs text-white font-mono"
              autoFocus
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setIsModalDevolverCoringaOpen(false)} className="flex-1 py-2 rounded-xl bg-white/10 text-xs font-semibold">
                Cancelar
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-black">
                Liberar Cartão
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL GERADOR DE COMANDAS GENÉRICAS EM LOTE */}
      <GeradorComandasLoteModal
        isOpen={isModalGeradorLoteOpen}
        onClose={() => setIsModalGeradorLoteOpen(false)}
      />

      {/* LEITOR DE CÂMERA REAL */}
      {isCameraAberta && (
        <LeitorQrCameraModal
          isOpen={isCameraAberta}
          onClose={() => setIsCameraAberta(false)}
          onScanSuccess={handleCameraScan}
          titulo={
            cameraContexto === 'cartao'
              ? 'Ler QR Code do Obreiro ou Cartão'
              : cameraContexto === 'cad_cartao'
              ? 'Ler Cartão Genérico'
              : cameraContexto === 'cad_doc'
              ? 'Ler Documento com QR Code'
              : 'Bipar Produto'
          }
          subtitulo="Aponte a câmera para o QR Code ou código de barras"
        />
      )}

      {/* MODAL DEVOLUÇÃO / CANCELAMENTO COM SUPERVISOR (SPV) */}
      {modalDevolucao && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/30 bg-[#0d161b] p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  Autorização de Supervisor (SPV)
                </span>
                <h3 className="mt-2 text-lg font-bold text-white">
                  Devolver / Cancelar Item Lançado
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  {modalDevolucao.item.produto_nome ||
                    getProduto(modalDevolucao.item.produto_id)?.nome ||
                    `Item #${modalDevolucao.item.produto_id}`}{' '}
                  — Lançado: <strong className="text-slate-200">{modalDevolucao.item.quantidade}x</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalDevolucao(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="mb-4 rounded-xl border border-white/10 bg-black/30 p-4">
              <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Quantidade a devolver para a gôndola
              </label>
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setModalDevolucao((prev) =>
                      prev ? { ...prev, quantidade: Math.max(1, prev.quantidade - 1) } : null
                    )
                  }
                  disabled={modalDevolucao.quantidade <= 1}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-lg font-bold text-white hover:bg-white/10 disabled:opacity-40"
                >
                  −
                </button>
                <div className="text-center">
                  <div className="text-2xl font-extrabold text-amber-400">
                    {modalDevolucao.quantidade}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {modalDevolucao.quantidade === modalDevolucao.item.quantidade
                      ? 'Devolução total (remove o item)'
                      : `Permanecerão ${modalDevolucao.item.quantidade - modalDevolucao.quantidade}x na comanda`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setModalDevolucao((prev) =>
                      prev
                        ? { ...prev, quantidade: Math.min(prev.item.quantidade, prev.quantidade + 1) }
                        : null
                    )
                  }
                  disabled={modalDevolucao.quantidade >= modalDevolucao.item.quantidade}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-lg font-bold text-white hover:bg-white/10 disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>

            <div className="mb-4">
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Crachá QR do Supervisor (SPV-*)
              </label>
              <input
                type="text"
                value={codigoSupervisorDevolucao}
                onChange={(e) => setCodigoSupervisorDevolucao(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    confirmarDevolucaoComSupervisor();
                  }
                }}
                placeholder="Bipe o crachá SPV-* no leitor ou digite..."
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-slate-400">
                {isUsuarioSupervisor
                  ? 'Você está logado como Supervisor e pode confirmar diretamente ou bipar outro crachá SPV.'
                  : 'O leitor externo autoriza automaticamente ao bipar o crachá SPV-*.'}
              </p>
            </div>

            {erroDevolucaoSpv && (
              <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {erroDevolucaoSpv}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setModalDevolucao(null)}
                className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  estornandoItemId === modalDevolucao.item.id ||
                  (!isUsuarioSupervisor && !codigoSupervisorDevolucao.trim())
                }
                onClick={() => confirmarDevolucaoComSupervisor()}
                className="rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {estornandoItemId === modalDevolucao.item.id
                  ? 'Estornando...'
                  : isUsuarioSupervisor && !codigoSupervisorDevolucao.trim()
                  ? 'Confirmar (Supervisor Logado)'
                  : 'Autorizar e Devolver'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL FECHAR COMANDA (TELA 4) */}
      {comandaBalcaoAtiva && (
        <FecharComandaModal
          isOpen={isModalFecharOpen}
          onClose={() => setIsModalFecharOpen(false)}
          comandaId={comandaBalcaoAtiva.id}
          totalComanda={totalAcumuladoAtiva}
          clienteId={comandaBalcaoAtiva.cliente_id}
          clienteNome={comandaBalcaoAtiva.nome_cliente}
          clienteCim={clienteDetalhesAtivo?.cliente?.cim}
          identificadorCartao={comandaBalcaoAtiva.identificador_cartao}
          onSuccess={async (comp) => {
            if (isKioskLayout) {
              await imprimirCupomSilencioso({
                lojaNome: lojaNome,
                comandaId: comp.comanda_id,
                clienteNome: comp.cliente_nome || 'Consumidor',
                itens: (comp.itens || []).map((i) => ({
                  nome: i.produto_nome,
                  quantidade: i.quantidade,
                  valorUnitario: i.valor_unitario,
                  subtotal: i.subtotal,
                })),
                total: comp.total,
                formaPagamento: comp.forma_pagamento || 'PAGO',
                dataHora: comp.data_hora || new Date().toLocaleString('pt-BR'),
              });
            }
            setComprovanteAtual(comp);
            setIsModalComprovanteOpen(true);
            finalizarAtendimentoBalcao();
            carregarDados();
          }}
        />
      )}

      {/* MODAL COMPROVANTE TÉRMICO + WHATSAPP / E-MAIL */}
      <ComprovanteTermicoModal
        isOpen={isModalComprovanteOpen}
        comprovante={comprovanteAtual}
        onClose={() => setIsModalComprovanteOpen(false)}
        clienteId={comprovanteAtual ? comandaBalcaoAtiva?.cliente_id : null}
      />
    </div>
  );
}
