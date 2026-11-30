import React from 'react';
import { FileText, Printer } from 'lucide-react';
import { escapeHtml, imprimirHtmlComoPdf } from '../utils/pdfImpressao';

export interface RelatorioEstoqueDados {
  data_inicio: string;
  data_fim: string;
  totais: {
    total_produtos: number;
    total_entradas: number;
    total_saidas: number;
    total_perdas: number;
    valor_estoque_atual_custo: number;
  };
  itens: Array<{
    produto_id: number;
    nome: string;
    categoria: string;
    codigo_barras?: string | null;
    qtd_gondola: number;
    qtd_armazem: number;
    estoque_atual: number;
    preco_custo: number;
    valor_estoque_custo: number;
    entradas: number;
    saidas_venda: number;
    perdas: number;
    transferencias: number;
    ajustes: number;
  }>;
}

interface RelatorioEstoquePeriodoModalProps {
  isOpen: boolean;
  dataInicio: string;
  dataFim: string;
  carregando: boolean;
  relatorio: RelatorioEstoqueDados | null;
  onChangeDataInicio: (val: string) => void;
  onChangeDataFim: (val: string) => void;
  onConsultar: (ini: string, fim: string) => void;
  onClose: () => void;
}

export const RelatorioEstoquePeriodoModal: React.FC<RelatorioEstoquePeriodoModalProps> = ({
  isOpen,
  dataInicio,
  dataFim,
  carregando,
  relatorio,
  onChangeDataInicio,
  onChangeDataFim,
  onConsultar,
  onClose,
}) => {
  if (!isOpen) return null;

  const gerarPdf = () => {
    if (!relatorio) return;
    const fmtData = (iso: string) => {
      const [y, m, d] = iso.split('-');
      return `${d}/${m}/${y}`;
    };
    const linhas = relatorio.itens
      .map(
        (it) => `
      <tr>
        <td><strong>${escapeHtml(it.nome)}</strong><div style="font-size:9px;color:#64748b;">${escapeHtml(it.categoria || '')}${it.codigo_barras ? ` • ${escapeHtml(it.codigo_barras)}` : ''}</div></td>
        <td class="num">${it.qtd_gondola}</td>
        <td class="num">${it.qtd_armazem}</td>
        <td class="num"><strong>${it.estoque_atual}</strong></td>
        <td class="num">+${it.entradas}</td>
        <td class="num">-${it.saidas_venda}</td>
        <td class="num">${it.perdas > 0 ? `-${it.perdas}` : '0'}</td>
        <td class="num">R$ ${it.valor_estoque_custo.toFixed(2).replace('.', ',')}</td>
      </tr>
    `
      )
      .join('');

    const corpo = `
      <div style="margin-bottom:10px;font-size:11px;color:#334155;">
        Período analisado: <strong>${fmtData(relatorio.data_inicio)}</strong> a <strong>${fmtData(relatorio.data_fim)}</strong>
      </div>
      <div class="cards">
        <div class="card"><div class="card-label">Entradas (Compras)</div><div class="card-val">+${relatorio.totais.total_entradas} un</div></div>
        <div class="card"><div class="card-label">Saídas (Vendas)</div><div class="card-val">-${relatorio.totais.total_saidas} un</div></div>
        <div class="card"><div class="card-label">Perdas / Avarias</div><div class="card-val">-${relatorio.totais.total_perdas} un</div></div>
        <div class="card"><div class="card-label">Valor Estoque (Custo)</div><div class="card-val">R$ ${relatorio.totais.valor_estoque_atual_custo.toFixed(2).replace('.', ',')}</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Produto</th>
            <th class="num">Bar</th>
            <th class="num">Armazém</th>
            <th class="num">Total Atual</th>
            <th class="num">Entradas</th>
            <th class="num">Vendas</th>
            <th class="num">Perdas</th>
            <th class="num">Valor Custo</th>
          </tr>
        </thead>
        <tbody>${linhas}</tbody>
      </table>
    `;
    imprimirHtmlComoPdf('Relatório de Estoque por Período', corpo);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-3xl bg-[#0B1324] border border-cyan-400/30 p-5 space-y-4 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-cyan-300 flex items-center gap-2">
              <FileText size={16} />
              <span>Relatório de Estoque por Período</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Posição atual, entradas, vendas e perdas no intervalo selecionado.
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-sm font-bold">
            ×
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2 bg-white/[0.04] p-3 rounded-2xl border border-white/10">
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Data Início</label>
            <input
              type="date"
              value={dataInicio}
              onChange={(e) => onChangeDataInicio(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Data Fim</label>
            <input
              type="date"
              value={dataFim}
              onChange={(e) => onChangeDataFim(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
            />
          </div>
          <button
            type="button"
            onClick={() => onConsultar(dataInicio, dataFim)}
            disabled={carregando}
            className="px-4 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-bold transition disabled:opacity-40"
          >
            {carregando ? 'Consultando...' : 'Consultar Período'}
          </button>
        </div>

        {relatorio && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <span className="text-[9px] uppercase text-slate-400 block font-bold">Entradas</span>
              <span className="text-sm font-black text-emerald-400">+{relatorio.totais.total_entradas} un</span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <span className="text-[9px] uppercase text-slate-400 block font-bold">Vendas</span>
              <span className="text-sm font-black text-cyan-300">-{relatorio.totais.total_saidas} un</span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <span className="text-[9px] uppercase text-slate-400 block font-bold">Perdas</span>
              <span className="text-sm font-black text-rose-400">-{relatorio.totais.total_perdas} un</span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <span className="text-[9px] uppercase text-slate-400 block font-bold">Valor em Estoque</span>
              <span className="text-sm font-black text-amber-300">
                R$ {relatorio.totais.valor_estoque_atual_custo.toFixed(2).replace('.', ',')}
              </span>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
          {carregando ? (
            <div className="py-10 text-center text-xs text-slate-400 animate-pulse">
              Consolidando movimentações de estoque...
            </div>
          ) : !relatorio || relatorio.itens.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Nenhum produto encontrado para o período.
            </div>
          ) : (
            relatorio.itens.map((it) => (
              <div
                key={it.produto_id}
                className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-bold text-white block truncate">{it.nome}</span>
                  <span className="text-[10px] text-slate-400">
                    Bar: {it.qtd_gondola} • Armazém: {it.qtd_armazem} • Ent: +{it.entradas} • Vnd: -{it.saidas_venda} • Perdas: -{it.perdas}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-black text-white block">{it.estoque_atual} un</span>
                  <span className="text-[10px] text-amber-300 font-mono">
                    R$ {it.valor_estoque_custo.toFixed(2).replace('.', ',')}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition"
          >
            Fechar
          </button>
          <button
            type="button"
            onClick={gerarPdf}
            disabled={!relatorio || carregando}
            className="flex-1 py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-black transition disabled:opacity-40 flex items-center justify-center gap-1.5"
          >
            <Printer size={15} />
            <span>Gerar PDF do Período</span>
          </button>
        </div>
      </div>
    </div>
  );
};
