import { Business, InventoryItemCount, InventorySession } from '../types';

export interface InventorySummaryTotals {
  totalItems: number;
  countedItems: number;
  discrepancyItems: number;
  totalVirtualUnits: number;
  totalRealUnits: number;
  totalShortageUnits: number;
  totalSurplusUnits: number;
  totalShortageValue: number;
  totalSurplusValue: number;
  netDiscrepancyValue: number;
}

export function computeInventorySummary(items: InventoryItemCount[]): InventorySummaryTotals {
  let countedItems = 0;
  let discrepancyItems = 0;
  let totalVirtualUnits = 0;
  let totalRealUnits = 0;
  let totalShortageUnits = 0;
  let totalSurplusUnits = 0;
  let totalShortageValue = 0;
  let totalSurplusValue = 0;

  for (const item of items) {
    totalVirtualUnits += Number(item.virtualStock || 0);
    if (item.realStock !== null && item.realStock !== undefined && !Number.isNaN(item.realStock)) {
      countedItems += 1;
      totalRealUnits += Number(item.realStock);
      const diff = Number(item.realStock) - Number(item.virtualStock || 0);
      const val = diff * Number(item.purchasePrice || 0);
      if (diff !== 0) {
        discrepancyItems += 1;
        if (diff < 0) {
          totalShortageUnits += Math.abs(diff);
          totalShortageValue += Math.abs(val);
        } else {
          totalSurplusUnits += diff;
          totalSurplusValue += val;
        }
      }
    }
  }

  return {
    totalItems: items.length,
    countedItems,
    discrepancyItems,
    totalVirtualUnits,
    totalRealUnits,
    totalShortageUnits,
    totalSurplusUnits,
    totalShortageValue,
    totalSurplusValue,
    netDiscrepancyValue: totalSurplusValue - totalShortageValue,
  };
}

export const INVENTORY_DISCREPANCY_REASONS = [
  'Erreur de saisie',
  'Casse / Avarie',
  'Produit périmé',
  'Vol / Perte inconnue',
  'Entrée non enregistrée',
  'Retour client non saisi',
  'Vente non enregistrée',
  'Autre',
] as const;

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function isSafeLogoUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed) ||
    /^https?:\/\//i.test(trimmed)
  );
}

export function generateInventoryReportHtml(
  session: InventorySession,
  business: Business,
  options: { onlyDiscrepancies?: boolean } = {}
): string {
  const onlyDisc = Boolean(options.onlyDiscrepancies);
  const rowsToPrint = onlyDisc
    ? session.items.filter(i => i.realStock !== null && i.realStock !== i.virtualStock)
    : session.items;

  const statusLabel =
    session.status === 'validated'
      ? 'VALIDÉ'
      : session.status === 'cancelled'
      ? 'ANNULÉ'
      : 'EN COURS';

  const dateCreated = new Date(session.createdAt).toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateValidated = session.validatedAt
    ? new Date(session.validatedAt).toLocaleString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const tableRows = rowsToPrint
    .map((item, idx) => {
      const hasCount = item.realStock !== null && item.realStock !== undefined;
      const diff = hasCount ? Number(item.realStock) - Number(item.virtualStock) : null;
      const val = diff !== null ? diff * Number(item.purchasePrice || 0) : null;
      const diffColor =
        diff === null
          ? '#64748b'
          : diff < 0
          ? '#b91c1c'
          : diff > 0
          ? '#047857'
          : '#334155';
      const diffText =
        diff === null ? '—' : diff > 0 ? `+${diff}` : diff === 0 ? '0' : `${diff}`;
      const valText =
        val === null
          ? '—'
          : val === 0
          ? '0'
          : `${val > 0 ? '+' : ''}${val.toLocaleString('fr-FR')} ${escapeHtml(business.currency)}`;

      return `
        <tr>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:11px;">${idx + 1}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">
            <div style="font-weight:700;color:#0f172a;">${escapeHtml(item.productName)}</div>
            <div style="font-size:10px;color:#64748b;">${escapeHtml(item.sku)} • ${escapeHtml(item.category)}</div>
          </td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${item.virtualStock} ${escapeHtml(item.unit)}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;font-weight:700;">${hasCount ? `${item.realStock} ${escapeHtml(item.unit)}` : 'Non compté'}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;font-weight:800;color:${diffColor};">${diffText}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;font-size:11px;color:${diffColor};">${valText}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:11px;color:#334155;">${escapeHtml(item.reason || '')}</td>
        </tr>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>Inventaire_${escapeHtml(session.reference)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      font-size: 12px;
      line-height: 1.4;
      background: #fff;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 16px;
      gap: 16px;
    }
    .store-logo {
      max-height: 52px;
      max-width: 150px;
      object-fit: contain;
      margin-bottom: 6px;
      display: block;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 16px;
    }
    .kpi {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 8px 10px;
      background: #f8fafc;
    }
    .kpi-label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .kpi-val { font-size: 15px; font-weight: 800; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    thead th {
      background: #0f172a;
      color: #fff;
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      padding: 7px 8px;
      text-align: left;
    }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-top: 28px;
      page-break-inside: avoid;
    }
    .sig-box {
      border: 1px dashed #94a3b8;
      border-radius: 8px;
      padding: 12px;
      min-height: 85px;
      font-size: 11px;
      color: #475569;
    }
    .screen-actions {
      display: flex;
      gap: 8px;
      justify-content: flex-end;
      margin-bottom: 14px;
    }
    .btn {
      padding: 7px 14px;
      border: none;
      border-radius: 6px;
      font-weight: 700;
      cursor: pointer;
      font-size: 12px;
    }
    .btn-primary { background: #0f172a; color: #fff; }
    .btn-sec { background: #e2e8f0; color: #0f172a; }
    @media print {
      .screen-actions { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="screen-actions">
    <button class="btn btn-primary" onclick="window.print()">Imprimer le rapport</button>
    <button class="btn btn-sec" onclick="window.close()">Fermer</button>
  </div>

  <div class="header">
    <div>
      ${isSafeLogoUrl(business.logoUrl) ? `<img class="store-logo" src="${escapeHtml(business.logoUrl!)}" alt="${escapeHtml(business.name)}" />` : ''}
      <div style="font-size:18px;font-weight:900;">${escapeHtml(business.name.toUpperCase())}</div>
      ${business.city ? `<div style="font-size:11px;color:#475569;">${escapeHtml(business.city)}</div>` : ''}
      ${business.phone ? `<div style="font-size:11px;color:#475569;">Tél : ${escapeHtml(business.phone)}</div>` : ''}
      ${business.ifu ? `<div style="font-size:11px;color:#475569;">N° IFU : ${escapeHtml(business.ifu)}</div>` : ''}
    </div>
    <div style="text-align:right;">
      <div style="font-size:16px;font-weight:900;">FICHE D'INVENTAIRE</div>
      <div style="font-size:12px;font-weight:700;color:#1d4ed8;">Réf : ${escapeHtml(session.reference)}</div>
      <div style="font-size:11px;margin-top:3px;"><strong>${escapeHtml(session.title)}</strong></div>
      <div style="font-size:11px;color:#475569;">Statut : <strong>${statusLabel}</strong></div>
      <div style="font-size:10px;color:#64748b;">Ouvert le ${dateCreated} par ${escapeHtml(session.createdByName)}</div>
      ${dateValidated ? `<div style="font-size:10px;color:#64748b;">Validé le ${dateValidated} par ${escapeHtml(session.validatedByName || '')}</div>` : ''}
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">Articles comptés</div>
      <div class="kpi-val">${session.countedItems} / ${session.totalItems}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Articles en écart</div>
      <div class="kpi-val">${session.discrepancyItems}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Manquants (achat)</div>
      <div class="kpi-val" style="color:#b91c1c;">-${session.totalShortageValue.toLocaleString('fr-FR')} ${escapeHtml(business.currency)}</div>
      <div style="font-size:10px;color:#64748b;">${session.totalShortageUnits} unité(s)</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Excédents (achat)</div>
      <div class="kpi-val" style="color:#047857;">+${session.totalSurplusValue.toLocaleString('fr-FR')} ${escapeHtml(business.currency)}</div>
      <div style="font-size:10px;color:#64748b;">${session.totalSurplusUnits} unité(s)</div>
    </div>
  </div>

  ${onlyDisc ? '<p style="font-size:11px;font-weight:700;color:#b45309;margin:0 0 8px 0;">Vue filtrée : uniquement les articles présentant un écart entre le stock réel et le stock virtuel.</p>' : ''}

  <table>
    <thead>
      <tr>
        <th style="width:28px;">#</th>
        <th>Article</th>
        <th style="text-align:right;">Stock Virtuel</th>
        <th style="text-align:right;">Stock Réel</th>
        <th style="text-align:right;">Écart</th>
        <th style="text-align:right;">Impact (${escapeHtml(business.currency)})</th>
        <th>Motif / Observation</th>
      </tr>
    </thead>
    <tbody>
      ${tableRows || '<tr><td colspan="7" style="padding:16px;text-align:center;color:#64748b;">Aucune ligne à afficher.</td></tr>'}
    </tbody>
  </table>

  <div style="margin-top:12px;text-align:right;font-size:13px;font-weight:800;">
    Impact net de l'inventaire :
    <span style="color:${session.netDiscrepancyValue < 0 ? '#b91c1c' : session.netDiscrepancyValue > 0 ? '#047857' : '#0f172a'};">
      ${session.netDiscrepancyValue > 0 ? '+' : ''}${session.netDiscrepancyValue.toLocaleString('fr-FR')} ${escapeHtml(business.currency)}
    </span>
  </div>

  ${session.notes ? `<div style="margin-top:12px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:11px;"><strong>Notes :</strong> ${escapeHtml(session.notes)}</div>` : ''}

  <div class="signatures">
    <div class="sig-box"><strong>Responsable du comptage</strong><br/>Nom &amp; Signature :</div>
    <div class="sig-box"><strong>Validation Gérant / Direction</strong><br/>Nom &amp; Signature :</div>
  </div>
</body>
</html>`;
}

export function printInventoryReport(
  session: InventorySession,
  business: Business,
  options: { onlyDiscrepancies?: boolean } = {}
): void {
  const html = generateInventoryReportHtml(session, business, options);
  const iframe = document.createElement('iframe');
  iframe.setAttribute(
    'style',
    'position:fixed;top:-10000px;left:-10000px;width:210mm;height:297mm;border:none;visibility:hidden;'
  );
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }
  }, 350);
}

export function exportInventoryCsv(session: InventorySession, currency: string): void {
  const escapeCsv = (val: string | number | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    return `"${str.replace(/"/g, '""')}"`;
  };

  const headers = [
    'Reference',
    'SKU',
    'Article',
    'Categorie',
    'Unite',
    `Prix Achat (${currency})`,
    'Stock Virtuel',
    'Stock Reel',
    'Ecart',
    `Impact (${currency})`,
    'Motif',
  ];

  const rows = session.items.map(item => {
    const diff = item.realStock !== null ? item.realStock - item.virtualStock : null;
    const val = diff !== null ? diff * item.purchasePrice : null;
    return [
      session.reference,
      item.sku,
      item.productName,
      item.category,
      item.unit,
      item.purchasePrice,
      item.virtualStock,
      item.realStock ?? '',
      diff ?? '',
      val ?? '',
      item.reason || '',
    ]
      .map(escapeCsv)
      .join(';');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(';'), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Inventaire_${session.reference}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);
}
