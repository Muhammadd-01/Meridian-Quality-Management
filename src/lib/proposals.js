/**
 * Proposals page: folders of proposals, each with notes.
 *
 * A folder:   { id, name, color, notes: [{ id, text, by, at }] }
 * A proposal: { id, folderId, title, client, link, file, notes }
 *   link  an http(s) address, or ''
 *   file  what the API returns after an upload ({ path, name, size, contentType, uploadedAt }), or null
 *
 * Files go to the API (/api/proposals/:id/file), which keeps them in a private
 * storage bucket and opens them through links that work for 5 minutes.
 */
import { api } from './api';
import { fileSize } from './dealDocuments';

export { fileSize };

export const FOLDER_COLORS = ['#145D68', '#1C7D86', '#E0A100', '#C2410C', '#7C3AED', '#15803D', '#BE123C', '#475569'];

export const MAX_FILE_BYTES = 4 * 1024 * 1024;
const EXTENSIONS = ['pdf', 'doc', 'docx', 'pptx', 'xlsx'];
export const FILE_ACCEPT = '.pdf,.doc,.docx,.pptx,.xlsx';

/** Why a chosen file can't be used, or '' when it can. */
export function checkProposalFile(file) {
  if (!file) return 'Choose a file.';
  const ext = String(file.name || '').split('.').pop().toLowerCase();
  if (!EXTENSIONS.includes(ext)) return 'Use a PDF, DOC, DOCX, PPTX or XLSX file.';
  if (!file.size) return 'That file is empty.';
  if (file.size > MAX_FILE_BYTES) return `That file is ${fileSize(file.size)}. The limit is 4 MB.`;
  return '';
}

/** The link as saved (an https:// address is added when no scheme is typed), or '' when it is not a web address. */
export function cleanLink(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : '';
  } catch {
    return '';
  }
}

/** Why the proposal form can't be saved, or ''. */
export function checkProposal(form, { hasFile }) {
  if (!String(form.title || '').trim()) return 'Give the proposal a title.';
  if (!form.folderId) return 'Choose a folder.';
  if (String(form.link || '').trim() && !cleanLink(form.link)) return 'The link must be a web address, e.g. https://drive.google.com/…';
  if (!cleanLink(form.link) && !hasFile) return 'Add a link, a file, or both.';
  return '';
}

export const newNote = (text, by) => ({ id: `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, text: text.trim(), by, at: new Date().toISOString() });

const base = (id) => `/proposals/${encodeURIComponent(id)}/file`;

export function uploadProposalFile(id, file) {
  const form = new FormData();
  form.append('file', file);
  return api.post(base(id), form);
}

/** Opens the proposal's file in a new tab (opened at once so pop-up blockers allow it). */
export async function openProposalFile(id) {
  const tab = window.open('', '_blank');
  try {
    const { url } = await api.get(`${base(id)}/link`);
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

export const deleteProposalFile = (id, path) => api.delete(`${base(id)}?path=${encodeURIComponent(path)}`);
