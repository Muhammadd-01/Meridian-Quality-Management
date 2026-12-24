/**
 * Proposal, quotation and purchase-order documents on a deal.
 *
 * Files go to the API (/api/deals/:id/documents), which keeps them in a private
 * storage bucket. The deal only stores what the API returns for each file
 * ({ path, name, size, contentType, uploadedAt }) in `proposalFile`,
 * `quotationFile` or `poFile`. Files are opened through a link that works for
 * 5 minutes, never a public URL.
 */
import { api } from './api';

export const DOC_KINDS = {
  proposal: { field: 'proposalFile', label: 'Proposal' },
  quotation: { field: 'quotationFile', label: 'External quotation' },
  po: { field: 'poFile', label: 'Purchase order document' },
};

export const MAX_DOC_BYTES = 4 * 1024 * 1024; // the API's limit (under Vercel's request limit)
export const DOC_ACCEPT = '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const EXTENSIONS = ['pdf', 'doc', 'docx'];

export const fileSize = (bytes) => {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
};

/** Why a chosen file can't be used, or '' when it can. */
export function checkDocument(file) {
  if (!file) return 'Choose a file.';
  const ext = String(file.name || '').split('.').pop().toLowerCase();
  if (!EXTENSIONS.includes(ext)) return 'Use a PDF, DOC or DOCX file.';
  if (!file.size) return 'That file is empty.';
  if (file.size > MAX_DOC_BYTES) return `That file is ${fileSize(file.size)}. The limit is 4 MB.`;
  return '';
}

const base = (dealId) => `/deals/${encodeURIComponent(dealId)}/documents`;

/** Uploads a file for a saved deal; resolves to the details to store on the deal. */
export function uploadDealDocument(dealId, kind, file) {
  const form = new FormData();
  form.append('file', file);
  return api.post(`${base(dealId)}/${kind}`, form);
}

/**
 * Opens the deal's saved document in a new tab. The tab is opened straight away
 * (so pop-up blockers allow it) and pointed at the short-lived link once it arrives.
 */
export async function openDealDocument(dealId, kind) {
  const tab = window.open('', '_blank');
  try {
    const { url } = await api.get(`${base(dealId)}/${kind}/link`);
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      window.location.assign(url);
    }
  } catch (err) {
    tab?.close();
    throw err;
  }
}

/** Deletes a file the deal no longer uses (the API refuses one it still uses). */
export const deleteDealDocument = (dealId, path) =>
  api.delete(`${base(dealId)}?path=${encodeURIComponent(path)}`);
