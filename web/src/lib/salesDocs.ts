import type { SalesDocument } from './types';

export const DOC_TYPE_LABEL: Record<SalesDocument['type'], string> = {
  quote: 'Cotización',
  order: 'Pedido',
};

export const DOC_STATUS_LABEL: Record<SalesDocument['status'], string> = {
  draft: 'Borrador',
  sent: 'Enviada',
  confirmed: 'Confirmado',
  fulfilled: 'Cumplido',
  cancelled: 'Cancelado',
};

function money(value: number): string {
  return new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

export function buildSalesDocumentWhatsAppText(doc: SalesDocument, orgName: string): string {
  const label = DOC_TYPE_LABEL[doc.type];
  const lines = [
    `Hola ${doc.clientName}, te comparto ${doc.type === 'quote' ? 'la' : 'el'} ${label.toLowerCase()} ${doc.number} de ${orgName}.`,
    '',
    ...doc.lines.map(
      (line) =>
        `• ${line.quantity} x ${line.name} (${line.sku}) — USD ${money(line.totalUsd)}`,
    ),
    '',
    `Subtotal: USD ${money(doc.subtotalUsd)}`,
    ...(doc.discountPct > 0 ? [`Descuento: ${doc.discountPct}%`] : []),
    `Total: USD ${money(doc.totalUsd)}`,
    ...(doc.validUntil ? [`Vigencia: ${doc.validUntil}`] : []),
    ...(doc.notes ? [`Notas: ${doc.notes}`] : []),
    '',
    `Atendido por ${doc.sellerName}.`,
  ];
  return lines.join('\n');
}

export function openSalesDocumentWhatsApp(doc: SalesDocument, orgName: string): void {
  const phone = doc.clientPhone.replace(/[^\d]/g, '');
  const text = encodeURIComponent(buildSalesDocumentWhatsAppText(doc, orgName));
  const url = phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function openSalesDocumentPrint(doc: SalesDocument, orgName: string, clientAddress?: string): void {
  const label = DOC_TYPE_LABEL[doc.type];
  const rows = doc.lines
    .map(
      (line) => `
      <tr>
        <td>${escapeHtml(line.name)}<div class="muted">${escapeHtml(line.sku)} · ${escapeHtml(line.unit)}</div></td>
        <td class="num">${line.quantity}</td>
        <td class="num">USD ${money(line.priceUsd)}</td>
        <td class="num">USD ${money(line.totalUsd)}</td>
      </tr>`,
    )
    .join('');
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>${label} ${escapeHtml(doc.number)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #111827; margin: 32px; }
  header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #111827; padding-bottom: 16px; }
  h1 { margin: 0; font-size: 22px; }
  h2 { margin: 0 0 4px; font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #6b7280; }
  .muted { color: #6b7280; font-size: 11px; }
  .meta { text-align: right; font-size: 12px; line-height: 1.6; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin: 24px 0; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12.5px; }
  th, td { border-bottom: 1px solid #e5e7eb; padding: 9px 6px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
  .num { text-align: right; white-space: nowrap; }
  .totals { margin-left: auto; margin-top: 18px; width: 280px; font-size: 13px; }
  .totals div { display: flex; justify-content: space-between; padding: 5px 0; }
  .totals .total { border-top: 2px solid #111827; margin-top: 6px; padding-top: 8px; font-weight: 700; font-size: 15px; }
  .notes { margin-top: 28px; font-size: 12px; white-space: pre-wrap; }
  footer { margin-top: 48px; display: grid; grid-template-columns: 1fr 1fr; gap: 32px; font-size: 11.5px; color: #4b5563; }
  .sign { border-top: 1px solid #111827; padding-top: 6px; text-align: center; }
  @media print { body { margin: 18mm; } }
</style></head>
<body>
  <header>
    <div>
      <div class="muted">${escapeHtml(orgName)}</div>
      <h1>${label} ${escapeHtml(doc.number)}</h1>
      <div class="muted">Documento local de apoyo comercial</div>
    </div>
    <div class="meta">
      <div><strong>Fecha:</strong> ${escapeHtml(doc.date)}</div>
      ${doc.validUntil ? `<div><strong>Vigencia:</strong> ${escapeHtml(doc.validUntil)}</div>` : ''}
      <div><strong>Vendedor:</strong> ${escapeHtml(doc.sellerName)}</div>
      <div><strong>Estado:</strong> ${escapeHtml(DOC_STATUS_LABEL[doc.status])}</div>
    </div>
  </header>
  <div class="grid">
    <div>
      <h2>Cliente</h2>
      <div><strong>${escapeHtml(doc.clientName)}</strong></div>
      ${doc.clientCod ? `<div class="muted">Código: ${escapeHtml(doc.clientCod)}</div>` : ''}
      ${clientAddress ? `<div class="muted">${escapeHtml(clientAddress)}</div>` : ''}
      ${doc.clientPhone ? `<div class="muted">Teléfono: ${escapeHtml(doc.clientPhone)}</div>` : ''}
    </div>
    <div>
      <h2>Condiciones</h2>
      <div class="muted">Precios expresados en USD. Documento sin efectos fiscales electrónicos; apoya la gestión comercial local.</div>
    </div>
  </div>
  <table>
    <thead><tr><th>Producto</th><th class="num">Cantidad</th><th class="num">Precio</th><th class="num">Importe</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="totals">
    <div><span>Subtotal</span><span>USD ${money(doc.subtotalUsd)}</span></div>
    ${doc.discountPct > 0 ? `<div><span>Descuento (${doc.discountPct}%)</span><span>- USD ${money(doc.subtotalUsd - doc.totalUsd)}</span></div>` : ''}
    <div class="total"><span>Total</span><span>USD ${money(doc.totalUsd)}</span></div>
  </div>
  ${doc.notes ? `<div class="notes"><h2>Notas</h2>${escapeHtml(doc.notes)}</div>` : ''}
  <footer>
    <div class="sign">Firma del vendedor</div>
    <div class="sign">Firma del cliente</div>
  </footer>
</body></html>`;
  const win = window.open('', '_blank', 'width=900,height=1100');
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => win.print(), 350);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
