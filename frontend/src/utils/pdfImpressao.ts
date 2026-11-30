/**
 * Utilitários para geração e impressão de relatórios A4 em PDF via janela nativa do navegador.
 */

export function escapeHtml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function imprimirHtmlComoPdf(titulo: string, corpoHtml: string): void {
  const win = window.open('', '_blank', 'width=960,height=720');
  if (!win) {
    alert('Permita pop-ups no navegador para gerar o PDF.');
    return;
  }

  const lojaTitulo = localStorage.getItem('@Barix:ambito_titulo') || 'E-Sigma ∴ Taverna';
  const dataHoraAgora = new Date().toLocaleString('pt-BR');

  win.document.write(`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(titulo)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 16px; font-size: 12px; }
  .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 14px; }
  .brand { font-size: 16px; font-weight: 800; }
  .sub { font-size: 11px; color: #475569; margin-top: 2px; }
  .meta { text-align: right; font-size: 10px; color: #475569; }
  .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
  .card-label { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 700; }
  .card-val { font-size: 15px; font-weight: 800; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; font-size: 11px; }
  th { background: #e2e8f0; font-weight: 700; text-transform: uppercase; font-size: 10px; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .badge-crit { background: #fee2e2; color: #991b1b; padding: 2px 6px; border-radius: 4px; font-weight: 700; font-size: 10px; }
  .badge-rep { background: #fef3c7; color: #92400e; padding: 2px 6px; border-radius: 4px; font-weight: 700; font-size: 10px; }
  .footer { margin-top: 16px; font-size: 10px; color: #64748b; text-align: right; border-top: 1px solid #e2e8f0; padding-top: 6px; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">E-Sigma ∴ Taverna — ${escapeHtml(titulo)}</div>
      <div class="sub">${escapeHtml(lojaTitulo)}</div>
    </div>
    <div class="meta">Emitido em ${escapeHtml(dataHoraAgora)}</div>
  </div>
  ${corpoHtml}
  <div class="footer">Documento gerado pelo módulo de Logística • E-Sigma ∴ Taverna</div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`);
  win.document.close();
}
