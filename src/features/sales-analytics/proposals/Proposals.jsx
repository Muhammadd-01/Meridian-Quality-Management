import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus, Folder, FolderOpen, FolderPlus, Link2, FileText, ExternalLink, Pencil, Trash2, Search, StickyNote, Upload, X,
  Loader2, AlertTriangle, Files,
} from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import { useToast } from '../../../components/ui/Toast';
import { useAuth } from '../../../lib/auth';
import { api } from '../../../lib/api';
import useCollection from '../../../hooks/useCollection';
import useQuickAction from '../../../hooks/useQuickAction';
import { formatDate } from '../../../utils/format';
import { SelectDropdown, SuggestInput } from '../deals/DealFormModal';
import {
  FOLDER_COLORS, FILE_ACCEPT, checkProposal, checkProposalFile, cleanLink, deleteProposalFile, fileSize, newNote,
  openProposalFile, uploadProposalFile,
} from '../../../lib/proposals';

const notesOf = (r) => (Array.isArray(r?.notes) ? r.notes.filter(n => String(n?.text ?? '').trim()) : []);
const enc = encodeURIComponent;

/** Notes list with an "add a note" box. */
function NotesEditor({ notes, onAdd, onRemove, me, idPrefix, disabled }) {
  const [text, setText] = useState('');
  const add = () => {
    if (!text.trim()) return;
    onAdd(text);
    setText('');
  };
  return (
    <div>
      {notes.length > 0 && (
        <ul className="space-y-2 mb-3">
          {[...notes].reverse().map(n => (
            <li key={n.id} className="rounded-lg bg-primrose/30 border border-[color:var(--border-subtle)] px-3 py-2">
              <div className="flex items-start gap-2">
                <p className="flex-1 text-sm text-gray-800 whitespace-pre-wrap break-words">{n.text}</p>
                {!disabled && (
                  <button type="button" className="p-0.5 text-gray-400 hover:text-danger rounded shrink-0" onClick={() => onRemove(n.id)} aria-label="Remove note">
                    <X size={13} />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-gray-500 mt-1">{n.by || me} · {n.at ? formatDate(n.at) : ''}</p>
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <div className="flex gap-2 items-start">
          <label htmlFor={`${idPrefix}-note`} className="sr-only">New note</label>
          <textarea id={`${idPrefix}-note`} rows={2} className="form-input flex-1" placeholder="Write a note…" value={text} onChange={e => setText(e.target.value)} maxLength={2000} />
          <button type="button" className="btn-outline btn-sm shrink-0" onClick={add} disabled={!text.trim()}><Plus size={13} /> Add note</button>
        </div>
      )}
    </div>
  );
}

export default function Proposals() {
  const addToast = useToast();
  const { user, can } = useAuth();
  const me = user?.fullName || 'You';
  const canDelete = can('records.delete');
  const [accounts] = useCollection('companies');
  const clientNames = useMemo(
    () => [...new Set(accounts.map(a => String(a?.name ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [accounts]
  );

  const [folders, setFolders] = useState([]);
  const [proposals, setProposals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [selected, setSelected] = useState('all');
  const [query, setQuery] = useState('');
  const [folderForm, setFolderForm] = useState(null);
  const [form, setForm] = useState(null); // proposal being added or edited
  const [file, setFile] = useState({}); // { pick?: File, remove?: boolean, error?: string }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null); // { kind: 'folder' | 'proposal', record }
  const [opening, setOpening] = useState(null);
  const fileInput = useRef(null);

  // Loaded here rather than at sign-in, so the rest of the CRM is unaffected until
  // supabase/proposals.sql has been run.
  const load = useCallback(() => {
    let live = true;
    setLoading(true);
    Promise.all([api.get('/proposal-folders'), api.get('/proposals')])
      .then(([f, p]) => {
        if (!live) return;
        setFolders(Array.isArray(f) ? f : []);
        setProposals(Array.isArray(p) ? p : []);
        setLoadError(null);
      })
      .catch(err => { if (live) setLoadError(err); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);
  useEffect(load, [load]);

  const notSetUp = loadError && ([404, 503].includes(loadError.status) || /proposal|do not exist/i.test(`${loadError.title} ${loadError.message}`));
  const sortedFolders = useMemo(() => [...folders].sort((a, b) => String(a.name).localeCompare(String(b.name))), [folders]);
  const folderById = useMemo(() => new Map(folders.map(f => [f.id, f])), [folders]);
  const currentFolder = selected !== 'all' ? folderById.get(selected) : null;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return proposals
      .filter(p => selected === 'all' || p.folderId === selected)
      .filter(p => !q || [p.title, p.client, p.link, p.file?.name, ...notesOf(p).map(n => n.text)].join(' ').toLowerCase().includes(q))
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  }, [proposals, selected, query]);

  // ── Folders ──
  const saveFolder = async (e) => {
    e.preventDefault();
    const name = folderForm.name.trim();
    if (!name) return;
    if (folders.some(f => f.id !== folderForm.id && f.name.trim().toLowerCase() === name.toLowerCase())) {
      setError('You already have a folder with this name.');
      return;
    }
    setSaving(true);
    try {
      if (folderForm.id) {
        const saved = await api.put(`/proposal-folders/${enc(folderForm.id)}`, { ...folderById.get(folderForm.id), name, color: folderForm.color });
        setFolders(prev => prev.map(f => (f.id === saved.id ? saved : f)));
        addToast('Folder updated.', 'success');
      } else {
        const saved = await api.post('/proposal-folders', { name, color: folderForm.color, notes: [] });
        setFolders(prev => [...prev, saved]);
        setSelected(saved.id);
        addToast(`Folder “${name}” created.`, 'success');
      }
      setFolderForm(null);
    } catch (err) {
      setError(err?.message || 'The folder could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const setFolderNotes = async (folder, notes) => {
    try {
      const saved = await api.put(`/proposal-folders/${enc(folder.id)}`, { ...folder, notes });
      setFolders(prev => prev.map(f => (f.id === saved.id ? saved : f)));
    } catch (err) {
      addToast(err?.message || 'The note could not be saved.', 'error');
    }
  };

  // ── Proposals ──
  const openNew = () => {
    if (!folders.length) {
      setFolderForm({ name: '', color: FOLDER_COLORS[0] });
      setError('');
      addToast('Create a folder first, then add proposals to it.', 'info');
      return;
    }
    setForm({ folderId: currentFolder?.id || sortedFolders[0].id, title: '', client: '', link: '', notes: [] });
    setFile({});
    setError('');
  };
  useQuickAction('new', openNew);

  const openEdit = (p) => {
    setForm({ ...p, link: p.link || '', client: p.client || '', notes: notesOf(p) });
    setFile({});
    setError('');
  };

  const pickFile = (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    const problem = checkProposalFile(chosen);
    setFile(problem ? { error: problem } : { pick: chosen });
  };

  const hasFile = !!file.pick || (!!form?.file?.path && !file.remove);

  const saveProposal = async (e) => {
    e.preventDefault();
    if (saving) return;
    const problem = checkProposal(form, { hasFile });
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError('');
    const record = { ...form, title: form.title.trim(), client: form.client.trim(), link: cleanLink(form.link) };
    const oldPath = form.file?.path || '';
    if (file.remove && !file.pick) record.file = null;
    try {
      let saved = record.id
        ? await api.put(`/proposals/${enc(record.id)}`, record)
        : await api.post('/proposals', { ...record, file: record.file || null });
      if (file.pick) {
        try {
          const uploaded = await uploadProposalFile(saved.id, file.pick);
          saved = await api.put(`/proposals/${enc(saved.id)}`, { ...saved, file: uploaded });
        } catch (err) {
          setProposals(prev => (prev.some(p => p.id === saved.id) ? prev.map(p => (p.id === saved.id ? saved : p)) : [saved, ...prev]));
          setForm({ ...saved, link: saved.link || '', client: saved.client || '', notes: notesOf(saved) });
          setError(`The proposal was saved, but the file was not uploaded: ${err?.message || 'upload failed'}`);
          return;
        }
      }
      if (oldPath && oldPath !== saved.file?.path) deleteProposalFile(saved.id, oldPath).catch(() => {}); // tidy-up only
      setProposals(prev => (prev.some(p => p.id === saved.id) ? prev.map(p => (p.id === saved.id ? saved : p)) : [saved, ...prev]));
      addToast(form.id ? 'Proposal updated.' : 'Proposal saved.', 'success');
      setForm(null);
    } catch (err) {
      setError(err?.message || 'The proposal could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const openFile = async (p) => {
    setOpening(p.id);
    try {
      await openProposalFile(p.id);
    } catch (err) {
      addToast(err?.message || 'The file could not be opened.', 'error');
    } finally {
      setOpening(null);
    }
  };

  const confirmDelete = async () => {
    const { kind, record } = deleteTarget;
    try {
      if (kind === 'folder') {
        await api.delete(`/proposal-folders/${enc(record.id)}`);
        setFolders(prev => prev.filter(f => f.id !== record.id));
        if (selected === record.id) setSelected('all');
        addToast(`Folder “${record.name}” deleted.`, 'success');
      } else {
        // The file goes first: its storage rules check the proposal, so they need it to still exist.
        if (record.file?.path) {
          const unlinked = await api.put(`/proposals/${enc(record.id)}`, { ...record, file: null });
          setProposals(prev => prev.map(p => (p.id === record.id ? unlinked : p)));
          await deleteProposalFile(record.id, record.file.path).catch(() => {});
        }
        await api.delete(`/proposals/${enc(record.id)}`);
        setProposals(prev => prev.filter(p => p.id !== record.id));
        addToast(`“${record.title}” deleted.`, 'success');
      }
    } catch (err) {
      addToast(err?.message || 'It could not be deleted.', 'error');
    }
    setDeleteTarget(null);
  };

  const countIn = (id) => proposals.filter(p => p.folderId === id).length;
  const folderLabel = (f) => f?.name || 'Folder not available';
  const folderNames = sortedFolders.map(f => f.id);

  return (
    <div className="relative">
      <PageHeader
        title="Proposals"
        subtitle="Keep your proposals in folders, as links or files, with notes on each folder and proposal."
        actions={!loadError && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-outline" onClick={() => { setFolderForm({ name: '', color: FOLDER_COLORS[0] }); setError(''); }}><FolderPlus size={16} /> New Folder</button>
            <button type="button" className="btn-primary" onClick={openNew}><Plus size={16} /> New Proposal</button>
          </div>
        )}
      />

      {loadError ? (
        <div className="card p-6 flex gap-3 items-start" role="alert">
          <AlertTriangle className="text-warning shrink-0" size={20} />
          <div className="text-sm">
            {notSetUp ? (
              <>
                <p className="font-semibold text-gray-900">Proposals is not set up in the database yet.</p>
                <p className="text-gray-600 mt-1">Run <code>supabase/proposals.sql</code> in the Supabase SQL Editor, then reload this page.</p>
              </>
            ) : (
              <>
                <p className="font-semibold text-gray-900">Your proposals could not be loaded.</p>
                <p className="text-gray-600 mt-1">{loadError.message || loadError.title || 'Try again in a moment.'}</p>
                <button type="button" className="btn-secondary btn-sm mt-3" onClick={load}>Try again</button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
          {/* Folders */}
          <nav className="card p-2" aria-label="Proposal folders">
            <button type="button" onClick={() => setSelected('all')} aria-current={selected === 'all' ? 'true' : undefined}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-semibold ${selected === 'all' ? 'bg-teal-800 text-primrose' : 'text-gray-700 hover:bg-gray-50'}`}>
              <Files size={16} aria-hidden="true" /> <span className="flex-1 text-left">All proposals</span>
              <span className="text-xs opacity-80">{proposals.length}</span>
            </button>
            {loading && <p className="text-xs text-gray-500 px-3 py-3 flex items-center gap-2"><Loader2 size={13} className="animate-spin" /> Loading…</p>}
            {!loading && !folders.length && <p className="text-xs text-gray-500 px-3 py-3">No folders yet. Create one to start.</p>}
            {sortedFolders.map(f => {
              const active = selected === f.id;
              const Icon = active ? FolderOpen : Folder;
              return (
                <button key={f.id} type="button" onClick={() => setSelected(f.id)} aria-current={active ? 'true' : undefined}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm mt-0.5 ${active ? 'bg-primary-50 font-semibold text-gray-900' : 'text-gray-700 hover:bg-gray-50'}`}>
                  <Icon size={16} style={{ color: f.color || FOLDER_COLORS[0] }} aria-hidden="true" />
                  <span className="flex-1 text-left truncate">{f.name}</span>
                  {notesOf(f).length > 0 && <StickyNote size={12} className="text-gray-400" aria-label={`${notesOf(f).length} notes`} />}
                  <span className="text-xs text-gray-500">{countIn(f.id)}</span>
                </button>
              );
            })}
          </nav>

          <div className="space-y-5 min-w-0">
            {currentFolder && (
              <section className="card p-5" aria-labelledby="folder-heading">
                <div className="flex items-start gap-3 mb-4">
                  <FolderOpen size={22} style={{ color: currentFolder.color || FOLDER_COLORS[0] }} aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <h2 id="folder-heading" className="text-base font-bold text-gray-900 truncate">{currentFolder.name}</h2>
                    <p className="text-xs text-gray-500">{countIn(currentFolder.id)} proposal{countIn(currentFolder.id) === 1 ? '' : 's'} · {notesOf(currentFolder).length} note{notesOf(currentFolder).length === 1 ? '' : 's'}</p>
                  </div>
                  <button type="button" className="btn-icon" onClick={() => { setFolderForm({ id: currentFolder.id, name: currentFolder.name, color: currentFolder.color || FOLDER_COLORS[0] }); setError(''); }} aria-label={`Rename ${currentFolder.name}`}><Pencil size={15} /></button>
                  {canDelete && (
                    <button type="button" className="btn-icon !text-danger" onClick={() => (countIn(currentFolder.id)
                      ? addToast('Move or delete the proposals in this folder first.', 'info')
                      : setDeleteTarget({ kind: 'folder', record: currentFolder }))} aria-label={`Delete ${currentFolder.name}`}><Trash2 size={15} /></button>
                  )}
                </div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2 flex items-center gap-1.5"><StickyNote size={13} aria-hidden="true" /> Folder notes</h3>
                <NotesEditor
                  idPrefix="folder"
                  me={me}
                  notes={notesOf(currentFolder)}
                  onAdd={(text) => setFolderNotes(currentFolder, [...notesOf(currentFolder), newNote(text, me)])}
                  onRemove={(id) => setFolderNotes(currentFolder, notesOf(currentFolder).filter(n => n.id !== id))}
                />
              </section>
            )}

            <section className="card overflow-hidden">
              <div className="p-4 border-b border-[color:var(--border-subtle)]">
                <div className="relative max-w-md">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" aria-hidden="true" />
                  <input type="search" className="form-input !pl-9" placeholder="Search title, client, file or notes…" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search proposals" />
                </div>
              </div>
              {!loading && shown.length === 0 && (
                <p className="py-14 text-center text-sm text-gray-500">
                  {query ? 'No proposals match.' : folders.length ? 'No proposals here yet. Add one with New Proposal.' : 'Create a folder, then add your first proposal.'}
                </p>
              )}
              <ul className="divide-y divide-[color:var(--border-subtle)]">
                {shown.map(p => (
                  <li key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-gray-50">
                    <div className="flex-1 min-w-0">
                      <button type="button" className="font-semibold text-gray-900 hover:text-brand text-left" onClick={() => openEdit(p)}>{p.title}</button>
                      <p className="text-xs text-gray-500 mt-0.5 truncate">
                        {[p.client, selected === 'all' ? folderLabel(folderById.get(p.folderId)) : null, p.updatedAt ? `Updated ${formatDate(p.updatedAt)}` : null].filter(Boolean).join(' · ')}
                      </p>
                      {notesOf(p).length > 0 && (
                        <p className="text-xs text-gray-600 mt-1 truncate"><StickyNote size={11} className="inline -mt-0.5 mr-1 text-gray-400" aria-hidden="true" />{notesOf(p)[notesOf(p).length - 1].text}{notesOf(p).length > 1 ? ` (+${notesOf(p).length - 1} more)` : ''}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {p.link && (
                        <a href={p.link} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm"><Link2 size={13} aria-hidden="true" /> Open link</a>
                      )}
                      {p.file?.path && (
                        <button type="button" className="btn-outline btn-sm" onClick={() => openFile(p)} disabled={opening === p.id} title={`${p.file.name} · ${fileSize(p.file.size)}`}>
                          {opening === p.id ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <FileText size={13} aria-hidden="true" />} Open file
                        </button>
                      )}
                      <button type="button" className="btn-icon" onClick={() => openEdit(p)} aria-label={`Edit ${p.title}`}><Pencil size={15} /></button>
                      {canDelete && <button type="button" className="btn-icon !text-danger" onClick={() => setDeleteTarget({ kind: 'proposal', record: p })} aria-label={`Delete ${p.title}`}><Trash2 size={15} /></button>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}

      {/* Folder modal */}
      <Modal
        isOpen={!!folderForm}
        onClose={() => !saving && setFolderForm(null)}
        title={folderForm?.id ? 'Rename Folder' : 'New Folder'}
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setFolderForm(null)} disabled={saving}>Cancel</button>
            <button type="submit" form="folder-form" className="btn-primary" disabled={saving || !folderForm?.name.trim()}>{saving ? 'Saving…' : 'Save Folder'}</button>
          </>
        )}
      >
        {folderForm && (
          <form id="folder-form" onSubmit={saveFolder} className="space-y-4">
            <div>
              <label htmlFor="folder-name" className="form-label">Folder name *</label>
              <input id="folder-name" className="form-input" maxLength={120} value={folderForm.name} onChange={e => setFolderForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Aramco tenders 2027" />
            </div>
            <div>
              <span className="form-label">Colour</span>
              <div className="flex flex-wrap gap-2">
                {FOLDER_COLORS.map(c => (
                  <button key={c} type="button" onClick={() => setFolderForm(f => ({ ...f, color: c }))} aria-pressed={folderForm.color === c} aria-label={`Colour ${c}`}
                    className={`w-7 h-7 rounded-full ${folderForm.color === c ? 'ring-2 ring-offset-2 ring-[color:var(--focus-border)]' : ''}`} style={{ backgroundColor: c }} />
                ))}
              </div>
            </div>
            {error && <p className="text-sm text-danger-600" role="alert">{error}</p>}
          </form>
        )}
      </Modal>

      {/* Proposal modal */}
      <Modal
        isOpen={!!form}
        onClose={() => !saving && setForm(null)}
        title={form?.id ? 'Edit Proposal' : 'New Proposal'}
        size="lg"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
            <button type="submit" form="proposal-form" className="btn-primary" disabled={saving} aria-busy={saving}>{saving ? 'Saving…' : 'Save Proposal'}</button>
          </>
        )}
      >
        {form && (
          <form id="proposal-form" onSubmit={saveProposal} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="proposal-title" className="form-label">Title *</label>
                <input id="proposal-title" className="form-input" maxLength={200} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. ISO 9001 rollout proposal — Apex Industrial" />
              </div>
              <div>
                <label htmlFor="proposal-folder" className="form-label">Folder *</label>
                <SelectDropdown id="proposal-folder"
                  value={form.folderId ? folderLabel(folderById.get(form.folderId)) : ''}
                  onChange={(label) => { const f = sortedFolders.find(x => x.name === label); if (f) setForm(x => ({ ...x, folderId: f.id })); }}
                  options={[...new Set(folderNames.map(id => folderById.get(id).name))]}
                  emptyLabel="Choose a folder"
                />
              </div>
              <div>
                <label htmlFor="proposal-client" className="form-label">Client</label>
                <SuggestInput id="proposal-client" value={form.client} onChange={v => setForm(f => ({ ...f, client: v }))} options={clientNames} placeholder="Choose or type a client" />
              </div>
            </div>

            <div>
              <label htmlFor="proposal-link" className="form-label">Link</label>
              <input id="proposal-link" type="text" inputMode="url" autoComplete="off" className="form-input" maxLength={2000} value={form.link} onChange={e => setForm(f => ({ ...f, link: e.target.value }))} placeholder="https://drive.google.com/…" />
            </div>

            <div>
              <span className="form-label" id="proposal-file-label">File</span>
              <input ref={fileInput} type="file" accept={FILE_ACCEPT} className="sr-only" onChange={pickFile} aria-labelledby="proposal-file-label" />
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 py-2 min-h-[2.75rem]">
                {file.pick ? (
                  <>
                    <FileText size={16} className="text-brand shrink-0" aria-hidden="true" />
                    <span className="text-sm text-gray-800 truncate flex-1 min-w-0">{file.pick.name}</span>
                    <span className="text-2xs text-gray-500">{fileSize(file.pick.size)} · uploads when you save</span>
                    <button type="button" className="p-1 text-gray-400 hover:text-danger rounded" onClick={() => setFile({})} aria-label="Don't upload this file"><X size={14} /></button>
                  </>
                ) : form.file?.path && !file.remove ? (
                  <>
                    <FileText size={16} className="text-brand shrink-0" aria-hidden="true" />
                    <span className="text-sm text-gray-800 truncate flex-1 min-w-0">{form.file.name}</span>
                    <span className="text-2xs text-gray-500">{fileSize(form.file.size)}</span>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => openFile(form)}><ExternalLink size={13} aria-hidden="true" /> Open</button>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => fileInput.current?.click()}><Upload size={13} aria-hidden="true" /> Replace</button>
                    <button type="button" className="p-1 text-gray-400 hover:text-danger rounded" onClick={() => setFile({ remove: true })} aria-label="Remove the file"><X size={14} /></button>
                  </>
                ) : (
                  <>
                    <span className="text-sm text-gray-500 flex-1">{file.remove ? 'Will be removed when you save.' : 'No file attached.'}</span>
                    {file.remove && <button type="button" className="btn-secondary btn-sm" onClick={() => setFile({})}>Undo</button>}
                    <button type="button" className="btn-secondary btn-sm" onClick={() => fileInput.current?.click()}><Upload size={13} aria-hidden="true" /> Choose file</button>
                  </>
                )}
              </div>
              {file.error ? <p className="text-2xs text-danger-600 mt-1" role="alert">{file.error}</p>
                : <p className="text-2xs text-gray-500 mt-1">PDF, Word, PowerPoint or Excel, up to 4 MB. Add a link, a file, or both.</p>}
            </div>

            <div>
              <span className="form-label flex items-center gap-1.5"><StickyNote size={13} aria-hidden="true" /> Notes</span>
              <NotesEditor
                idPrefix="proposal"
                me={me}
                notes={form.notes}
                onAdd={(text) => setForm(f => ({ ...f, notes: [...f.notes, newNote(text, me)] }))}
                onRemove={(id) => setForm(f => ({ ...f, notes: f.notes.filter(n => n.id !== id) }))}
              />
              <p className="text-2xs text-gray-500 mt-1">Notes are saved with the proposal.</p>
            </div>
            {error && <p className="text-sm text-danger-600" role="alert">{error}</p>}
          </form>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title={deleteTarget?.kind === 'folder' ? 'Delete folder' : 'Delete proposal'}
        message={deleteTarget?.kind === 'folder'
          ? `Delete the folder “${deleteTarget?.record.name}” and its notes? This cannot be undone.`
          : `Delete “${deleteTarget?.record.title}”, its file and its notes? This cannot be undone.`}
      />
    </div>
  );
}
