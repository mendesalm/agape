import React from 'react';
import { Printer } from 'lucide-react';
import { escapeHtml, imprimirHtmlComoPdf } from '../utils/pdfImpressao';

export interface ListaComprasDados {
  num_sessoes_analisadas: number;
  total_itens_repor: number;
  custo_estimado_total: number;
  itens: Array<{
    produto_id: number;
    nome: string;
    estoque_atual: number;
    estoque_minimo: number;
    consumo_medio_sessao: number;
    sugestao_compra: number;
    custo_estimado: number;
    prioridade: string;
  }>;
  texto_whatsapp: string;
}

interface ListaComprasEconomoModalProps {
  isOpen: boolean;
  carregando: boolean;
  listaCompras: ListaComprasDados | null;
  onClose: () => void;
}

export const ListaComprasEconomoModal: React.FC<ListaComprasEconomoModalProps> = ({
  isOpen,
  carregando,
  listaCompras,
  onClose,
}) => {
  if (!isOpen) return null;

  const gerarPdf = () => {
    if (!listaCompras) return;
    const linhas =
      listaCompras.itens.length === 0
        ? '<tr><td colspan="7" style="text-align:center;color:#059669;font-weight:700;">Estoque abastecido! Nenhum item abaixo do ponto de reposição.</td></tr>'
        : listaCompras.itens
            .map(
              (it) => `
          <tr>
            <td><span class="${it.prioridade === 'critico' ? 'badge-crit' : 'badge-rep'}">${
              it.prioridade === 'critico' ? 'CRÍTICO' : 'REPOR'
            }</span></td>
            <td><strong>${escapeHtml(it.nome)}</strong></td>
            <td class="num">${it.estoque_atual} un</td>
            <td class="num">${it.estoque_minimo} un</td>
            <td class="num">${it.consumo_medio_sessao} un</td>
            <td class="num"><strong>+${it.sugestao_compra} un</strong></td>
            <td class="num">R$ ${it.custo_estimado.toFixed(2).replace('.', ',')}</td>
          </tr>
        `
            )
            .join('');

    const corpo = `
      <div class="cards">
        <div class="card"><div class="card-label">Sessões Analisadas</div><div class="card-val">${listaCompras.num_sessoes_analisadas}</div></div>
        <div class="card"><div class="card-label">Itens a Repor</div><div class="card-val">${listaCompras.total_itens_repor}</div></div>
        <div class="card"><div class="card-label">Custo Estimado</div><div class="card-val">R$ ${listaCompras.custo_estimado_total.toFixed(2).replace('.', ',')}</div></div>
        <div class="card"><div class="card-label">Destinatário</div><div class="card-val" style="font-size:12px;">Ecônomo / Compras</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Prioridade</th>
            <th>Produto</th>
            <th class="num">Atual</th>
            <th class="num">Mínimo</th>
            <th class="num">Média/Sessão</th>
            <th class="num">Comprar</th>
            <th class="num">Custo Est.</th>
          </tr>
        </thead>
        <tbody>${linhas}</tbody>
      </table>
    `;
    imprimirHtmlComoPdf('Lista de Compras (Ecônomo)', corpo);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-3xl bg-[#0B1324] border border-emerald-400/30 p-5 space-y-4 shadow-2xl max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-emerald-300">Lista de Compras Inteligente (Ecônomo)</h3>
            <p className="text-[11px] text-slate-400">
              {listaCompras
                ? `Baseado nas últimas ${listaCompras.num_sessoes_analisadas} sessões • Custo estimado: R$ ${listaCompras.custo_estimado_total.toFixed(2).replace('.', ',')}`
                : 'Calculando média de consumo e estoque mínimo...'}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-sm font-bold">
            ×
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {carregando ? (
            <div className="py-10 text-center text-xs text-slate-400 animate-pulse">
              Analisando estoque e histórico das sessões...
            </div>
          ) : !listaCompras || listaCompras.itens.length === 0 ? (
            <div className="py-10 text-center text-xs text-emerald-300">
              Estoque abastecido! Nenhum item abaixo do ponto de reposição.
            </div>
          ) : (
            listaCompras.itens.map((item) => (
              <div
                key={item.produto_id}
                className={`p-3 rounded-2xl border flex items-center justify-between gap-2 ${
                  item.prioridade === 'critico'
                    ? 'bg-rose-500/10 border-rose-400/30'
                    : 'bg-white/[0.04] border-white/10'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                        item.prioridade === 'critico' ? 'bg-rose-500 text-white' : 'bg-amber-400/20 text-amber-300'
                      }`}
                    >
                      {item.prioridade === 'critico' ? 'Crítico' : 'Repor'}
                    </span>
                    <span className="text-xs font-bold text-white truncate">{item.nome}</span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Atual: {item.estoque_atual} un (mín: {item.estoque_minimo}) • Média/sessão: {item.consumo_medio_sessao} un
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs font-black text-emerald-400 block">+{item.sugestao_compra} un</span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    ~R$ {item.custo_estimado.toFixed(2).replace('.', ',')}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              if (listaCompras?.texto_whatsapp) {
                navigator.clipboard.writeText(listaCompras.texto_whatsapp);
                alert('Lista copiada para enviar ao Ecônomo!');
              }
            }}
            disabled={!listaCompras}
            className="flex-1 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition disabled:opacity-40"
          >
            Copiar Lista
          </button>
          <button
            type="button"
            onClick={gerarPdf}
            disabled={!listaCompras}
            className="flex-1 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-bold transition disabled:opacity-40 flex items-center justify-center gap-1.5"
          >
            <Printer size={14} />
            <span>Gerar PDF</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (listaCompras?.texto_whatsapp) {
                window.open(
                  `https://wa.me/?text=${encodeURIComponent(listaCompras.texto_whatsapp)}`,
                  '_blank',
                  'noopener,noreferrer'
                );
              }
            }}
            disabled={!listaCompras}
            className="flex-1 py-2 rounded-xl bg-emerald-400 text-slate-950 text-xs font-black hover:bg-emerald-300 transition disabled:opacity-40"
          >
            Enviar WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
};
