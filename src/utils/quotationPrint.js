/**
 * Print-friendly quotation (browser print dialog → "Save as PDF").
 * Uses only the quotation record and the company header already shown in the
 * app. It is labelled as a quotation, not a tax invoice.
 */
const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

import { itemAmounts, normalizeQuote, quoteTotals } from '../lib/quotes';

const money = (n) => `SAR ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

export function quotationAmounts(q) {
  if (Array.isArray(q.items)) {
    const t = quoteTotals(q.items, q.adjustment);
    return { subtotal: t.subTotal, discount: t.discount, taxable: t.subTotal - t.discount, tax: t.tax, adjustment: t.adjustment, total: t.grandTotal };
  }
  const subtotal = Number(q.subtotal) || 0;
  const discount = (subtotal * (Number(q.discountPercent) || 0)) / 100;
  const taxable = subtotal - discount;
  const tax = (taxable * (Number(q.taxPercent) || 0)) / 100;
  return { subtotal, discount, taxable, tax, total: Number(q.total) || taxable + tax };
}

export function printQuotation(q) {
  const win = window.open('', '_blank');
  if (!win) return false;
  const a = quotationAmounts(q);
  const n = normalizeQuote(q);
  const items = Array.isArray(q.items);
  const rows = items
    ? q.items.map(i => { const x = itemAmounts(i); return `<tr><td>${esc(i.productName)}${i.description ? `<br/><span class="muted">${esc(i.description)}</span>` : ''}</td><td class="r">${esc(i.quantity)}</td><td class="r">${money(i.listPrice)}</td><td class="r">${money(x.discount)}</td><td class="r">${money(x.tax)}</td><td class="r">${money(x.total)}</td></tr>`; }).join('')
    : (q.lineItems || []).map(i => `<tr><td>${esc(i.description)}</td><td class="r">${esc(i.quantity)}</td><td class="r">${money(i.unitPrice)}</td><td class="r">${money(i.total)}</td></tr>`).join('');
  const head = items
    ? '<th>Product</th><th class="r">Qty</th><th class="r">List price</th><th class="r">Discount</th><th class="r">Tax</th><th class="r">Total</th>'
    : '<th>Description</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Total</th>';
  win.document.write(`<!DOCTYPE html><html><head><title>${esc(q.quoteNumber)}</title>
  <style>
    body{font-family:Inter,-apple-system,"Segoe UI",Roboto,sans-serif;color:#102C32;padding:32px;max-width:820px;margin:auto}
    .head{display:flex;justify-content:space-between;border-bottom:2px solid #093F50;padding-bottom:12px;margin-bottom:20px}
    h1{font-size:20px;margin:0;color:#093F50} .muted{color:#52676A;font-size:12px;margin:2px 0}
    table{width:100%;border-collapse:collapse;font-size:12px;margin-top:16px}
    th{background:#F5F3EC;text-align:left;padding:8px;border-bottom:1px solid #C9D9D8;color:#52676A}
    td{padding:8px;border-bottom:1px solid #DFE7E3} .r{text-align:right}
    .totals{margin-left:auto;width:280px;font-size:12px;margin-top:12px}
    .totals div{display:flex;justify-content:space-between;padding:3px 0}
    .grand{font-weight:700;font-size:14px;border-top:1px solid #C9D9D8;padding-top:6px!important}
    .terms{margin-top:24px;font-size:11px;color:#52676A;background:#F5F3EC;padding:10px;border-radius:6px}
    .note{margin-top:16px;font-size:10px;color:#627579}
  </style></head><body>
  <div class="head">
    <div><h1>Meridian Quality Management</h1><p class="muted">ISO 9001 / Six Sigma / GMP Advisory Services</p></div>
    <div style="text-align:right"><strong style="font-size:16px">QUOTATION</strong><p class="muted">${esc(q.quoteNumber)}</p><p class="muted">Stage: ${esc(n.stage)}</p></div>
  </div>
  <div style="display:flex;justify-content:space-between;font-size:12px">
    <div><p class="muted">Prepared for</p><strong>${esc(n.accountName)}</strong>${n.contactName ? `<p class="muted">Attn: ${esc(n.contactName)}</p>` : ''}<p class="muted">${esc(n.subject)}${n.dealName ? ` · ${esc(n.dealName)}` : ''}</p></div>
    <div style="text-align:right"><p class="muted">Issue date: <strong>${esc(q.issueDate)}</strong></p><p class="muted">Valid until: <strong>${esc(q.expiryDate)}</strong></p><p class="muted">Quote owner: <strong>${esc(n.owner)}</strong></p></div>
  </div>
  <table><thead><tr>${head}</tr></thead><tbody>
  ${rows}
  </tbody></table>
  <div class="totals">
    <div><span>Subtotal</span><span>${money(a.subtotal)}</span></div>
    ${a.discount ? `<div><span>Discount${items ? '' : ` (${esc(q.discountPercent)}%)`}</span><span>- ${money(a.discount)}</span></div>` : ''}
    <div><span>Tax${items ? '' : ` (${esc(q.taxPercent)}%)`}</span><span>${money(a.tax)}</span></div>
    ${a.adjustment ? `<div><span>Adjustment</span><span>${money(a.adjustment)}</span></div>` : ''}
    <div class="grand"><span>Total</span><span>${money(a.total)}</span></div>
  </div>
  ${q.notes ? `<div class="terms"><strong>Terms &amp; conditions</strong><br/>${esc(q.notes)}</div>` : ''}
  <p class="note">This document is a quotation for proposed services and is not a tax invoice.</p>
  <script>window.onload=function(){window.print();}</script>
  </body></html>`);
  win.document.close();
  return true;
}
