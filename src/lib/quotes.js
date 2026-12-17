export const QUOTE_STAGES = ['Draft', 'Negotiation', 'Delivered', 'On Hold', 'Confirmed', 'Closed Won', 'Closed Lost'];
export const CARRIERS = ['FedEX', 'UPS', 'USPS', 'DHL', 'BlueDart'];

// The older status field (Draft / Sent / Accepted / Declined) is still kept on each quote,
// because the dashboard, calendar and account pages read it.
const STATUS_FOR_STAGE = { Draft: 'Draft', 'Closed Won': 'Accepted', 'Closed Lost': 'Declined' };
const STAGE_FOR_STATUS = { Draft: 'Draft', Sent: 'Delivered', Accepted: 'Closed Won', Declined: 'Closed Lost' };

export const statusForStage = (stage) => STATUS_FOR_STAGE[stage] || 'Sent';
export const stageForStatus = (status) => STAGE_FOR_STATUS[status] || 'Draft';

/** Quotes saved before the current fields are shown with the nearest current values. */
export function normalizeQuote(q) {
  return {
    ...q,
    subject: q.subject || q.quoteNumber || '',
    stage: q.stage || stageForStatus(q.status),
    grandTotal: q.grandTotal ?? q.total ?? 0,
    dealName: q.dealName ?? q.relatedDeal ?? '',
    contactName: q.contactName || '',
    accountName: q.accountName || q.customer || '',
    owner: q.owner || q.preparedBy || '',
  };
}

/** One quoted item's amounts: amount = quantity × list price; total = amount − discount + tax. */
export function itemAmounts(item) {
  const amount = (Number(item.quantity) || 0) * (Number(item.listPrice) || 0);
  const discount = Number(item.discount) || 0;
  const tax = Number(item.tax) || 0;
  return { amount, discount, tax, total: amount - discount + tax };
}

/** Quote totals from its items plus the adjustment. */
export function quoteTotals(items, adjustment) {
  const sum = (k) => items.reduce((s, i) => s + itemAmounts(i)[k], 0);
  const subTotal = sum('amount');
  const discount = sum('discount');
  const tax = sum('tax');
  const adj = Number(adjustment) || 0;
  return { subTotal, discount, tax, adjustment: adj, grandTotal: subTotal - discount + tax + adj };
}
