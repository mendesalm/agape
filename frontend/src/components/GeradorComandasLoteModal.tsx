import React, { useEffect, useState } from 'react';
import QRCode from 'react-qr-code';
import { Download, Image as ImageIcon, Printer, QrCode, RefreshCw, Sparkles, Tag, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import { PREFIXOS_COMANDA_ENUM, type PrefixoComandaEnum } from '../services/barcodeRouter';

interface CartaoLoteItem {
  id: number;
  codigo_identificador: string;
  status: string;
  criado_em: string;
}

interface GeradorComandasLoteModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GeradorComandasLoteModal: React.FC<GeradorComandasLoteModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [quantidade, setQuantidade] = useState<number>(50);
  const [prefixo, setPrefixo] = useState<PrefixoComandaEnum>('CMD');
  const [trigramaLoja, setTrigramaLoja] = useState<string>('TAV');
  const [gerando, setGerando] = useState<boolean>(false);
  const [carregando, setCarregando] = useState<boolean>(false);
  const [cartoes, setCartoes] = useState<CartaoLoteItem[]>([]);
  const [loteRecente, setLoteRecente] = useState<CartaoLoteItem[] | null>(null);
  const [tamanhoEtiqueta, setTamanhoEtiqueta] = useState<'50x80' | '80x50' | '50x30' | '40x30'>('50x80');
  const [incluirLogo, setIncluirLogo] = useState<boolean>(true);
  const [logoUrl, setLogoUrl] = useState<string>('/logo-comanda-taverna.png');
  const [inicioImprimir, setInicioImprimir] = useState<string>('');
  const [fimImprimir, setFimImprimir] = useState<string>('');
  const [filtroTipoLista, setFiltroTipoLista] = useState<'TODOS' | 'CMD' | 'USR'>('TODOS');
  const [resetando, setResetando] = useState<boolean>(false);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregarExistentes = async () => {
    try {
      setCarregando(true);
      setErro(null);
      const [res, resEst] = await Promise.all([
        api.get<CartaoLoteItem[]>('/cartoes/lote'),
        api.get<{ trigrama?: string }>('/tenants/meu-estabelecimento').catch(() => ({ data: { trigrama: 'TAV' } })),
      ]);
      setCartoes(Array.isArray(res.data) ? res.data : []);
      if (resEst.data?.trigrama) {
        setTrigramaLoja(resEst.data.trigrama);
      }
    } catch (err: any) {
      setErro(err.response?.data?.detail || 'Erro ao carregar comandas genéricas.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setLoteRecente(null);
      setMensagem(null);
      carregarExistentes();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const extrairNumeroCodigo = (codigo: string): number | null => {
    const m = (codigo || '').match(/-(\d+)$/);
    return m ? parseInt(m[1], 10) : null;
  };

  const extrairTipoCodigo = (codigo: string): string => {
    const upper = (codigo || '').toUpperCase();
    if (upper.includes('-USR-') || upper.startsWith('USR-')) return 'USR';
    if (upper.includes('-CMD-') || upper.startsWith('CMD-')) return 'CMD';
    return 'OUTRO';
  };

  const listaBase = loteRecente ?? cartoes;
  const listaFiltradaTipo = listaBase.filter(
    (c) => filtroTipoLista === 'TODOS' || extrairTipoCodigo(c.codigo_identificador) === filtroTipoLista
  );

  const numIni = inicioImprimir.trim() !== '' ? Number(inicioImprimir) : null;
  const numFim = fimImprimir.trim() !== '' ? Number(fimImprimir) : null;

  const listaParaExibir = listaFiltradaTipo.filter((c, idx) => {
    const num = extrairNumeroCodigo(c.codigo_identificador) ?? idx + 1;
    if (numIni !== null && !Number.isNaN(numIni) && num < numIni) return false;
    if (numFim !== null && !Number.isNaN(numFim) && num > numFim) return false;
    return true;
  });
  const listaParaImprimir = listaParaExibir;

  const handleResetarLote = async () => {
    if (
      !confirm(
        'Deseja remover todas as comandas genéricas livres (não em uso) para gerar novamente do 0001?'
      )
    ) {
      return;
    }
    try {
      setResetando(true);
      setErro(null);
      const res = await api.delete('/cartoes/lote/resetar');
      setLoteRecente(null);
      setInicioImprimir('');
      setFimImprimir('');
      setMensagem(`${res.data?.removidos ?? 0} comandas livres removidas. Você já pode gerar um novo lote!`);
      await carregarExistentes();
    } catch (err: any) {
      setErro(err.response?.data?.detail || 'Erro ao resetar comandas.');
    } finally {
      setResetando(false);
    }
  };

  const handleGerarLote = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setGerando(true);
      setErro(null);
      setMensagem(null);
      const res = await api.post('/cartoes/gerar-lote', {
        quantidade: Number(quantidade),
        prefixo: prefixo.trim() || 'CMD',
      });
      const gerados: CartaoLoteItem[] = res.data?.cartoes || [];
      setLoteRecente(gerados);
      setMensagem(
        `${res.data.quantidade_gerada} comandas geradas (${res.data.primeiro_codigo} até ${res.data.ultimo_codigo}).`
      );
      await carregarExistentes();
    } catch (err: any) {
      setErro(err.response?.data?.detail || 'Erro ao gerar lote de comandas.');
    } finally {
      setGerando(false);
    }
  };

  const logoAbsoluto =
    logoUrl.startsWith('data:') || logoUrl.startsWith('http')
      ? logoUrl
      : `${typeof window !== 'undefined' ? window.location.origin : ''}${logoUrl}`;

  const handleUploadLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
        setIncluirLogo(true);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleImprimirFolhaA4 = () => {
    const area = document.getElementById('lote-qr-print-area');
    if (!area) return;
    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) {
      alert('Permita pop-ups para abrir a folha de impressão A4.');
      return;
    }

    const isPvcRetrato = tamanhoEtiqueta === '50x80';
    const isPvcPaisagem = tamanhoEtiqueta === '80x50';

    win.document.write(`
      <!doctype html>
      <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <title>Comandas Genéricas QR Code — E-Sigma Taverna</title>
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
            body { margin: 0; color: #0f172a; background: #fff; }
            .grid {
              display: grid;
              ${
                isPvcRetrato
                  ? 'grid-template-columns: repeat(3, 50mm); gap: 6mm 12mm; justify-content: center;'
                  : isPvcPaisagem
                  ? 'grid-template-columns: repeat(2, 80mm); gap: 5mm 12mm; justify-content: center;'
                  : 'grid-template-columns: repeat(4, 1fr); gap: 8mm;'
              }
            }
            .card {
              border: 1px dashed #64748b;
              border-radius: 6px;
              ${
                isPvcRetrato
                  ? 'width: 50mm; height: 80mm; padding: 3.5mm 3mm;'
                  : isPvcPaisagem
                  ? 'width: 80mm; height: 50mm; padding: 3mm 4mm;'
                  : 'padding: 6mm 4mm;'
              }
              display: flex;
              flex-direction: ${isPvcPaisagem && incluirLogo ? 'row' : 'column'};
              align-items: center;
              justify-content: ${isPvcRetrato && incluirLogo ? 'space-between' : isPvcPaisagem && incluirLogo ? 'space-between' : 'center'};
              gap: ${isPvcPaisagem && incluirLogo ? '3mm' : isPvcRetrato ? '1.5mm' : '0'};
              text-align: center;
              break-inside: avoid;
              page-break-inside: avoid;
            }
            .logo-box { display: ${incluirLogo ? 'flex' : 'none'}; align-items: center; justify-content: center; flex-shrink: 0; }
            .logo-img { max-height: ${isPvcRetrato ? '26mm' : isPvcPaisagem ? '38mm' : '12mm'}; max-width: ${isPvcRetrato ? '34mm' : isPvcPaisagem ? '30mm' : '12mm'}; object-fit: contain; }
            .qr-col { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; }
            .brand { font-size: 8pt; font-weight: 700; letter-spacing: 0.08em; color: #475569; margin-bottom: 1.5mm; text-transform: uppercase; }
            ${isPvcRetrato ? '.card svg { width: 28mm !important; height: 28mm !important; }' : isPvcPaisagem ? '.card svg { width: 27mm !important; height: 27mm !important; }' : ''}
            .code { font-size: ${isPvcRetrato || isPvcPaisagem ? '11.5pt' : '11pt'}; font-weight: 800; font-family: monospace; margin-top: 1.5mm; color: #0f172a; }
            .hint { font-size: 7pt; color: #64748b; margin-top: 0.8mm; }
          </style>
        </head>
        <body>
          <div class="grid">${area.innerHTML}</div>
          <script>
            window.onload = function() {
              setTimeout(function() { window.print(); }, 250);
            };
          </script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const handleExportarCsvNiimbot = () => {
    if (listaParaImprimir.length === 0) return;
    const linhas = [
      'codigo,titulo,subtitulo',
      ...listaParaImprimir.map(
        (c) => `"${c.codigo_identificador}","Taverna 33","Comanda Reutilizável"`
      ),
    ];
    const blob = new Blob(['\uFEFF' + linhas.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `comandas-niimbot-${(prefixo || 'CMD').toLowerCase()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImprimirEtiquetasNiimbot = () => {
    const area = document.getElementById('lote-qr-print-area');
    if (!area || listaParaImprimir.length === 0) return;
    const win = window.open('', '_blank', 'width=540,height=600');
    if (!win) {
      alert('Permita pop-ups para gerar o PDF de etiquetas Niimbot.');
      return;
    }
    const [largura, altura] =
      tamanhoEtiqueta === '50x80'
        ? [50, 80]
        : tamanhoEtiqueta === '80x50'
        ? [80, 50]
        : tamanhoEtiqueta === '40x30'
        ? [40, 30]
        : [50, 30];
    const is50x80 = tamanhoEtiqueta === '50x80';
    const is80x50 = tamanhoEtiqueta === '80x50';
    const isPvcGrande = is50x80 || is80x50;

    win.document.write(`
      <!doctype html>
      <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <title>Etiquetas NIIMBOT (${tamanhoEtiqueta}mm)</title>
          <style>
            @page { size: ${largura}mm ${altura}mm; margin: 1mm; }
            * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
            html, body { margin: 0; padding: 0; background: #fff; color: #000; }
            .card {
              width: ${largura - 2}mm;
              height: ${altura - 2}mm;
              padding: ${isPvcGrande ? '2.5mm' : '0'};
              display: flex;
              flex-direction: ${is80x50 && incluirLogo ? 'row' : 'column'};
              align-items: center;
              justify-content: ${isPvcGrande && incluirLogo ? 'space-between' : 'center'};
              gap: ${is80x50 && incluirLogo ? '2.5mm' : is50x80 ? '1.5mm' : '0'};
              text-align: center;
              page-break-after: always;
              break-after: page;
              overflow: hidden;
            }
            .card:last-child { page-break-after: auto; break-after: auto; }
            .logo-box { display: ${isPvcGrande && incluirLogo ? 'flex' : 'none'}; align-items: center; justify-content: center; flex-shrink: 0; }
            .logo-img { max-height: ${is50x80 ? '26mm' : '38mm'}; max-width: ${is50x80 ? '34mm' : '30mm'}; object-fit: contain; }
            .qr-col { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; }
            .brand { font-size: ${isPvcGrande ? '8pt' : '6pt'}; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 1mm; }
            .card svg { width: ${is50x80 ? '28mm' : is80x50 ? '27mm' : '15mm'} !important; height: ${is50x80 ? '28mm' : is80x50 ? '27mm' : '15mm'} !important; }
            .code { font-size: ${isPvcGrande ? '11pt' : '8.5pt'}; font-weight: 800; font-family: monospace; margin-top: 1mm; }
            .hint { display: ${isPvcGrande ? 'block' : 'none'}; font-size: 7pt; color: #475569; margin-top: 0.5mm; }
          </style>
        </head>
        <body>
          ${area.innerHTML}
          <script>
            window.onload = function() {
              setTimeout(function() { window.print(); }, 250);
            };
          </script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-3xl bg-[#0f131c] border border-cyan-400/30 shadow-2xl overflow-hidden text-white">
        {/* Cabeçalho */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-[#131926]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <QrCode size={18} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-white">
                Gerador de Comandas Genéricas (Lote QR)
              </h3>
              <p className="text-[11px] text-slate-400">
                Gere até 500 cartões reutilizáveis (`CMD-*`) e imprima em folha A4.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Formulário de geração */}
        <form onSubmit={handleGerarLote} className="p-4 sm:p-5 border-b border-white/10 space-y-3 bg-[#101521]">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Prefixo ({trigramaLoja}-TIPO)
              </label>
              <select
                value={prefixo}
                onChange={(e) => setPrefixo(e.target.value as PrefixoComandaEnum)}
                className="w-full px-3 py-2 rounded-xl bg-[#181f30] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-cyan-400/50"
              >
                {PREFIXOS_COMANDA_ENUM.map((item) => (
                  <option key={item.value} value={item.value} className="bg-[#0f131c]">
                    {trigramaLoja}-{item.value} ({item.label.split('—')[1]?.trim() || item.value})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Quantidade</label>
              <input
                type="number"
                min={1}
                max={500}
                value={quantidade}
                onChange={(e) => setQuantidade(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
                className="w-full px-3 py-2 rounded-xl bg-[#181f30] border border-white/10 text-xs font-mono text-white"
              />
            </div>

            <div className="flex gap-1.5 flex-wrap">
              {[20, 50, 100, 200].map((qtd) => (
                <button
                  key={qtd}
                  type="button"
                  onClick={() => setQuantidade(qtd)}
                  className={`px-2.5 py-2 rounded-xl text-[11px] font-bold border transition ${
                    quantidade === qtd
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {qtd}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={gerando}
              className="w-full py-2.5 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 transition"
            >
              <Sparkles size={14} />
              {gerando ? 'Gerando...' : 'Gerar Novo Lote'}
            </button>
          </div>

          {mensagem && (
            <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-semibold">
              {mensagem}
            </div>
          )}
          {erro && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-xs font-semibold">
              {erro}
            </div>
          )}
        </form>

        {/* Barra de ações da prévia */}
        <div className="px-5 py-2.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-[#0d111a]">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="font-bold">
              {loteRecente
                ? `Exibindo lote recém-gerado (${loteRecente.length})`
                : `Total cadastrado na loja (${cartoes.length})`}
            </span>
            {loteRecente && (
              <button
                type="button"
                onClick={() => setLoteRecente(null)}
                className="text-[11px] text-cyan-300 underline"
              >
                Ver todos ({cartoes.length})
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs font-semibold text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={incluirLogo}
                onChange={(e) => setIncluirLogo(e.target.checked)}
                className="accent-emerald-400"
              />
              Incluir Logo
            </label>
            <label className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer">
              <ImageIcon size={13} className="text-amber-300" />
              Trocar Logo
              <input type="file" accept="image/*" onChange={handleUploadLogo} className="hidden" />
            </label>
            <button
              type="button"
              onClick={carregarExistentes}
              disabled={carregando}
              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold flex items-center gap-1.5"
            >
              <RefreshCw size={13} className={carregando ? 'animate-spin' : ''} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={handleExportarCsvNiimbot}
              disabled={listaParaExibir.length === 0}
              className="px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 disabled:opacity-40 border border-cyan-400/40 text-cyan-200 text-xs font-bold flex items-center gap-1.5"
              title="Exportar planilha CSV para importar no app NIIMBOT (Bluetooth/USB)"
            >
              <Download size={13} />
              CSV Niimbot
            </button>
            <button
              type="button"
              onClick={handleResetarLote}
              disabled={resetando || cartoes.length === 0}
              className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 border border-rose-400/40 text-rose-300 text-xs font-bold flex items-center gap-1.5"
              title="Apagar comandas livres (não em uso) para gerar do zero"
            >
              <Trash2 size={13} />
              {resetando ? 'Resetando...' : 'Resetar Lote'}
            </button>
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 text-[11px]">
              <select
                value={filtroTipoLista}
                onChange={(e) => setFiltroTipoLista(e.target.value as 'TODOS' | 'CMD' | 'USR')}
                className="bg-transparent text-cyan-200 font-mono font-bold focus:outline-none"
                title="Filtrar por tipo de QR"
              >
                <option value="TODOS" className="bg-[#0f131c]">Tipo: Todos</option>
                <option value="CMD" className="bg-[#0f131c]">Tipo: CMD</option>
                <option value="USR" className="bg-[#0f131c]">Tipo: USR</option>
              </select>
              <span className="text-slate-500">|</span>
              <span className="text-slate-400">De</span>
              <input
                type="number"
                min={1}
                placeholder="1"
                value={inicioImprimir}
                onChange={(e) => setInicioImprimir(e.target.value)}
                className="w-14 px-1.5 py-0.5 rounded bg-[#181f30] border border-white/10 text-white font-mono text-center placeholder-slate-500"
                title="Numeração inicial (ex.: 1)"
              />
              <span className="text-slate-400">Até</span>
              <input
                type="number"
                min={1}
                placeholder="Fim"
                value={fimImprimir}
                onChange={(e) => setFimImprimir(e.target.value)}
                className="w-14 px-1.5 py-0.5 rounded bg-[#181f30] border border-white/10 text-white font-mono text-center placeholder-slate-500"
                title="Numeração final (ex.: 9)"
              />
            </div>
            <div className="flex items-center rounded-xl bg-white/5 border border-white/10 overflow-hidden">
              <select
                value={tamanhoEtiqueta}
                onChange={(e) => setTamanhoEtiqueta(e.target.value as '50x80' | '80x50' | '50x30' | '40x30')}
                className="bg-transparent px-2 py-1.5 text-[11px] font-mono text-slate-200 focus:outline-none"
                title="Tamanho da etiqueta (A4 ou Niimbot)"
              >
                <option value="50x80" className="bg-[#0f131c]">50×80mm (PVC Retrato)</option>
                <option value="80x50" className="bg-[#0f131c]">80×50mm (PVC Paisagem)</option>
                <option value="50x30" className="bg-[#0f131c]">50×30mm</option>
                <option value="40x30" className="bg-[#0f131c]">40×30mm</option>
              </select>
              <button
                type="button"
                onClick={handleImprimirEtiquetasNiimbot}
                disabled={listaParaImprimir.length === 0}
                className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 text-xs font-black flex items-center gap-1.5"
                title="Gerar PDF paginado 1 etiqueta por página para NIIMBOT B2 Pro"
              >
                <Tag size={13} />
                Niimbot PDF ({listaParaImprimir.length})
              </button>
            </div>
            <button
              type="button"
              onClick={handleImprimirFolhaA4}
              disabled={listaParaImprimir.length === 0}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-black flex items-center gap-1.5"
            >
              <Printer size={14} />
              Folha A4 ({listaParaImprimir.length})
            </button>
          </div>
        </div>

        {/* Grade de pré-visualização */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-[#090c12]">
          {listaParaExibir.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-400">
              Nenhuma comanda genérica cadastrada ainda. Informe a quantidade acima e clique em <strong>Gerar Novo Lote</strong>.
            </div>
          ) : (
            <div className={`grid gap-3 ${tamanhoEtiqueta === '80x50' && incluirLogo ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5'}`}>
              {listaParaExibir.map((c) => (
                <div
                  key={c.id}
                  className={`rounded-2xl bg-white text-slate-900 p-3 flex items-center justify-center shadow ${
                    tamanhoEtiqueta === '80x50' && incluirLogo ? 'flex-row gap-3 text-center' : 'flex-col text-center'
                  }`}
                >
                  {incluirLogo && (
                    <img
                      src={logoUrl}
                      alt="Logo Comanda"
                      className={
                        tamanhoEtiqueta === '50x80'
                          ? 'h-20 w-20 object-contain mb-1.5 shrink-0'
                          : tamanhoEtiqueta === '80x50'
                          ? 'h-24 w-20 object-contain shrink-0'
                          : 'h-8 w-8 object-contain mb-1'
                      }
                    />
                  )}
                  <div className="flex flex-col items-center">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Taverna 33
                    </span>
                    <QRCode value={c.codigo_identificador} size={84} level="M" />
                    <span className="mt-1.5 font-mono font-black text-xs text-slate-900">
                      {c.codigo_identificador}
                    </span>
                    <span
                      className={`mt-1 px-2 py-0.5 rounded-full text-[9px] font-bold ${
                        c.status === 'DISPONIVEL'
                          ? 'bg-emerald-100 text-emerald-800'
                          : c.status === 'EM_USO'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Área oculta formatada para impressão A4 / Niimbot limpa */}
          <div id="lote-qr-print-area" className="hidden">
            {listaParaImprimir.map((c) => (
              <div key={`print-${c.id}`} className="card">
                {incluirLogo && (
                  <div className="logo-box">
                    <img src={logoAbsoluto} alt="Logo Taverna" className="logo-img" />
                  </div>
                )}
                <div className="qr-col">
                  <div className="brand">Taverna 33</div>
                  <QRCode value={c.codigo_identificador} size={110} level="M" />
                  <div className="code">{c.codigo_identificador}</div>
                  <div className="hint">Comanda Reutilizável</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
