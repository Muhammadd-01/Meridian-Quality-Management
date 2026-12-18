import React, { useEffect, useMemo, useRef, useState } from 'react';
import { format, isToday, isYesterday, parseISO, isValid } from 'date-fns';
import {
  Search, Bell, Settings, MoreHorizontal, MoreVertical, Clock, Smile,
  Send, ArrowLeft, Users, X, Copy, Trash2, BellOff, Eraser, MessageSquare, Plus, Check,
} from 'lucide-react';
import { useToast } from '../../components/ui/Toast';
import Modal from '../../components/ui/Modal';
import useCollection from '../../hooks/useCollection';
import useLocalStorage from '../../hooks/useLocalStorage';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { ENTITIES } from '../../data/entities';
import { loadRemoteCollection } from '../../lib/remoteCollections';
import { generateId } from '../../utils/format';

/*
 * Team chat between CRM users. Conversations and messages are stored in the
 * database (only their members can read them) and checked for new messages
 * every few seconds while this page is open. What you have read, cleared or
 * muted is remembered in this browser only.
 */

const POLL_MS = 4000;

// Fixed colours (not theme variables) so initials stay legible in both modes.
const AVATAR_TONES = [
  'bg-teal-800 text-primrose',
  'bg-primrose text-primary-ink',
  'bg-teal-500 text-white',
  'bg-accent text-white',
  'bg-teal-300 text-teal-900',
  'bg-rust text-white',
];

const TABS = [
  { id: 'chat', label: 'Chat' },
  { id: 'groups', label: 'Groups' },
  { id: 'contacts', label: 'Contacts' },
];

const EMOJIS = ['😀', '😂', '😊', '😍', '👍', '👏', '🙏', '🎉', '✅', '📌', '📊', '📎', '🔥', '💡', '🤝', '👀'];

const norm = (name) => String(name || '').trim().toLowerCase();
const initials = (name) => String(name || '?').split(' ').filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase() || '?';
const toneFor = (key) => AVATAR_TONES[[...String(key || '')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % AVATAR_TONES.length];
const when = (iso) => {
  const d = iso ? parseISO(iso) : null;
  return d && isValid(d) ? d : null;
};
const shortTime = (iso) => {
  const d = when(iso);
  if (!d) return '';
  return isToday(d) ? format(d, 'HH:mm') : isYesterday(d) ? 'Yesterday' : format(d, 'd MMM');
};
const dayLabel = (iso) => {
  const d = when(iso);
  if (!d) return '';
  return isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, 'd MMM yyyy');
};

function Avatar({ name, size = 'md', group }) {
  const sizes = { sm: 'w-8 h-8 text-[11px]', md: 'w-10 h-10 text-xs', lg: 'w-11 h-11 text-sm' };
  return (
    <span className="relative shrink-0">
      <span className={`${sizes[size]} rounded-full grid place-items-center font-bold ${toneFor(name)}`} aria-hidden="true">
        {group ? <Users size={size === 'sm' ? 14 : 17} /> : initials(name)}
      </span>
    </span>
  );
}

/** Small popover that closes on outside click or Escape. */
function usePopover() {
  const [open, setOpen] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (open === null) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(null); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return [open, setOpen, ref];
}

/** Active CRM users you can message (name, title and role only). */
function useDirectory() {
  const [people, setPeople] = useState([]);
  useEffect(() => {
    let live = true;
    api.get('/chat/directory')
      .then(list => { if (live && Array.isArray(list)) setPeople(list); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return people;
}

export default function Chat() {
  const addToast = useToast();
  const { user, role } = useAuth();
  const me = (user?.fullName || '').trim();
  const isMe = (name) => norm(name) === norm(me);

  const [conversations, setConversations] = useCollection('chatConversations');
  const [messages, setMessages] = useCollection('chatMessages');
  const directory = useDirectory();
  // Per-user, this browser only: { read: {convId: iso}, cleared: {convId: iso}, muted: {convId: true} }
  const [local, setLocal] = useLocalStorage(`meridian-chat-state-${user?.id || 'me'}`, { read: {}, cleared: {}, muted: {} });
  const read = local.read || {};
  const cleared = local.cleared || {};
  const muted = local.muted || {};

  const [activeId, setActiveId] = useState(null);
  const [tab, setTab] = useState('chat');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [mobileThread, setMobileThread] = useState(false);
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadQuery, setThreadQuery] = useState('');
  const [groupForm, setGroupForm] = useState(null); // { name, members: Set }
  const [menu, setMenu, menuRef] = usePopover();
  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  // New messages from the others: check every few seconds while the page is visible.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      loadRemoteCollection(ENTITIES.chatConversations, { force: true });
      loadRemoteCollection(ENTITIES.chatMessages, { force: true });
    };
    tick();
    const t = setInterval(tick, POLL_MS);
    return () => clearInterval(t);
  }, []);

  // Escape closes the message search (an open menu takes the first Escape).
  useEffect(() => {
    if (!threadSearchOpen || menu !== null) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setThreadSearchOpen(false);
      setThreadQuery('');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [threadSearchOpen, menu]);

  const roleOf = useMemo(() => {
    const m = new Map(directory.map(p => [norm(p.fullName), p]));
    return (name) => m.get(norm(name));
  }, [directory]);

  /** Messages of each conversation, oldest first, without the ones you cleared. */
  const byConversation = useMemo(() => {
    const map = new Map();
    [...messages]
      .sort((a, b) => String(a.sentAt || '').localeCompare(String(b.sentAt || '')))
      .forEach(m => {
        if (cleared[m.conversationId] && String(m.sentAt || '') <= cleared[m.conversationId]) return;
        if (!map.has(m.conversationId)) map.set(m.conversationId, []);
        map.get(m.conversationId).push(m);
      });
    return map;
  }, [messages, cleared]);

  const describe = (conv) => {
    if (conv.kind === 'group') {
      const others = (conv.members || []).filter(n => !isMe(n)).map(n => n.split(' ')[0]);
      return { title: conv.name || 'Group', subtitle: `${(conv.members || []).length} members · You, ${others.join(', ')}`, group: true };
    }
    const other = (conv.members || []).find(n => !isMe(n)) || me;
    const person = roleOf(other);
    return { title: other, subtitle: [person?.jobTitle, person?.appRole].filter(Boolean).join(' · ') || 'Team member', group: false };
  };

  const unreadOf = (conv) => (byConversation.get(conv.id) || [])
    .filter(m => !isMe(m.from) && !m.deleted && String(m.sentAt || '') > String(read[conv.id] || '')).length;

  const lastAt = (conv) => {
    const list = byConversation.get(conv.id);
    return list?.length ? list[list.length - 1].sentAt : conv.createdAt || '';
  };

  // Most recent conversation first.
  const sorted = useMemo(
    () => [...conversations].sort((a, b) => String(lastAt(b)).localeCompare(String(lastAt(a)))),
    [conversations, byConversation], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const active = conversations.find(c => c.id === activeId) || null;
  const activeInfo = active ? describe(active) : null;
  const activeMessages = active ? (byConversation.get(active.id) || []) : [];

  const visibleMessages = useMemo(() => {
    const q = threadQuery.trim().toLowerCase();
    if (!q) return activeMessages;
    return activeMessages.filter(m => (m.text || '').toLowerCase().includes(q));
  }, [activeMessages, threadQuery]);

  // Reading the open conversation marks its messages as read.
  const newestActive = activeMessages.length ? activeMessages[activeMessages.length - 1].sentAt : '';
  useEffect(() => {
    if (!active || !newestActive || String(read[active.id] || '') >= newestActive) return;
    setLocal(prev => ({ ...prev, read: { ...(prev.read || {}), [active.id]: newestActive } }));
  }, [active, newestActive]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the newest message in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeId, activeMessages.length]);

  const contacts = useMemo(
    () => directory.filter(p => !isMe(p.fullName)).sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [directory, me], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const listItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (text) => !q || text.toLowerCase().includes(q);
    if (tab === 'contacts') return contacts.filter(c => matches(`${c.fullName} ${c.jobTitle} ${c.appRole}`));
    return sorted
      .filter(c => (tab === 'groups' ? c.kind === 'group' : c.kind !== 'group'))
      .filter(c => matches(describe(c).title));
  }, [sorted, contacts, tab, query]); // eslint-disable-line react-hooks/exhaustive-deps

  const openConversation = (id) => {
    setActiveId(id);
    setMobileThread(true);
    setThreadSearchOpen(false);
    setThreadQuery('');
  };

  const openContact = (person) => {
    const existing = conversations.find(c => c.kind !== 'group'
      && (c.members || []).length === 2
      && (c.members || []).some(isMe)
      && (c.members || []).some(n => norm(n) === norm(person.fullName)));
    if (existing) {
      openConversation(existing.id);
    } else {
      const conv = { id: `chat-${generateId()}`, kind: 'direct', name: '', members: [me, person.fullName] };
      setConversations(prev => [conv, ...prev]);
      openConversation(conv.id);
    }
    setTab('chat');
    setQuery('');
  };

  const createGroup = (e) => {
    e.preventDefault();
    const name = groupForm.name.trim();
    if (!name) { addToast('Give the group a name.', 'error'); return; }
    if (groupForm.members.size === 0) { addToast('Choose at least one person.', 'error'); return; }
    const conv = { id: `chat-${generateId()}`, kind: 'group', name, members: [me, ...groupForm.members] };
    setConversations(prev => [conv, ...prev]);
    setGroupForm(null);
    setTab('groups');
    openConversation(conv.id);
    addToast(`Group “${name}” created.`, 'success');
  };

  const send = (text) => {
    if (!active) return;
    const message = {
      id: `msg-${generateId()}`, conversationId: active.id, from: me, text, sentAt: new Date().toISOString(),
    };
    setMessages(prev => [...prev, message]);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !active) return;
    send(text);
    setDraft('');
    setMenu(null);
  };

  // Deleting a message removes it for everyone (only its sender can).
  const deleteMessage = (messageId) => {
    setMessages(prev => prev.map(m => (m.id === messageId ? { ...m, text: '', deleted: true } : m)));
    setMenu(null);
    addToast('Message deleted.', 'success');
  };

  const copyMessage = async (message) => {
    setMenu(null);
    try {
      await navigator.clipboard.writeText(message.text || '');
      addToast('Message copied to clipboard.', 'success');
    } catch {
      addToast('Could not copy the message.', 'error');
    }
  };

  // Clearing hides the messages for you only; the others keep theirs.
  const clearChat = () => {
    const stamp = newestActive || new Date().toISOString();
    setLocal(prev => ({ ...prev, cleared: { ...(prev.cleared || {}), [active.id]: stamp } }));
    setMenu(null);
    addToast('Conversation cleared for you.', 'success');
  };

  const toggleMute = () => {
    const next = !muted[active.id];
    setLocal(prev => ({ ...prev, muted: { ...(prev.muted || {}), [active.id]: next } }));
    setMenu(null);
    addToast(next ? `Notifications muted for ${activeInfo.title}.` : `Notifications on for ${activeInfo.title}.`, 'info');
  };

  const senderName = (from) => (isMe(from) ? 'You' : from || 'Unknown');
  const totalUnread = conversations.reduce((sum, c) => sum + (muted[c.id] ? 0 : unreadOf(c)), 0);
  const unreadFor = (group) => conversations
    .filter(c => (group ? c.kind === 'group' : c.kind !== 'group'))
    .reduce((sum, c) => sum + unreadOf(c), 0);

  // Contacts tab is grouped by first letter.
  const contactGroups = tab === 'contacts'
    ? listItems.reduce((acc, c) => {
      const letter = (c.fullName[0] || '#').toUpperCase();
      (acc[letter] ||= []).push(c);
      return acc;
    }, {})
    : null;

  return (
    <div className="flex gap-6 h-[calc(100vh-9.5rem)] min-h-[560px]" data-no-reveal>
      {/* ── Conversation list ─────────────────────────────────────────── */}
      <aside className={`${mobileThread ? 'hidden' : 'flex'} lg:flex flex-col w-full lg:w-[320px] xl:w-[340px] shrink-0 min-h-0`}>
        <div className="flex items-center gap-3 pb-5 border-b border-[color:var(--border-subtle)]">
          <Avatar name={me} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-bold text-gray-900 truncate">{me}</p>
            <p className="text-xs text-gray-500 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-success-400" />
              Active · {role}
            </p>
          </div>
          <button type="button" className="btn-icon relative" aria-label={`${totalUnread} unread messages`} title="Unread messages">
            <Bell size={18} />
            {totalUnread > 0 && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-accent" />}
          </button>
        </div>

        <div className="relative mt-5">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={tab === 'contacts' ? 'Search contacts…' : 'Search conversations…'}
            className="form-input !pl-9"
            aria-label="Search chats"
          />
        </div>

        <div role="tablist" aria-label="Chat lists" className="mt-5 grid grid-cols-3 gap-1 p-1 rounded-lg bg-surface-raised border border-[color:var(--border-subtle)]">
          {TABS.map(t => {
            const count = t.id === 'chat' ? unreadFor(false) : t.id === 'groups' ? unreadFor(true) : 0;
            const selected = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setTab(t.id)}
                className={`relative py-2 rounded-md text-[13px] font-semibold transition-colors ${
                  selected ? 'bg-primary text-primary-ink shadow-glow-primary' : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                }`}
              >
                {t.label}
                {count > 0 && !selected && <span className="ml-1.5 inline-grid place-items-center min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white text-[10px] font-bold align-middle">{count}</span>}
              </button>
            );
          })}
        </div>

        <div className="mt-5 mb-2 flex items-center justify-between">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-gray-500">
            {tab === 'chat' ? 'Recent' : tab === 'groups' ? 'Groups' : 'Contacts'}
          </p>
          {tab === 'groups' && (
            <button type="button" className="btn-ghost btn-xs" onClick={() => setGroupForm({ name: '', members: new Set() })}>
              <Plus size={13} /> New group
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1 pb-2 space-y-1">
          {listItems.length === 0 && (
            <p className="text-sm text-gray-500 text-center py-10">
              {query ? `No matches for “${query}”.`
                : tab === 'contacts' ? 'No other users yet.'
                  : tab === 'groups' ? 'No groups yet. Create one with “New group”.'
                    : 'No conversations yet. Pick someone in Contacts to start.'}
            </p>
          )}

          {tab !== 'contacts' && listItems.map(conv => {
            const info = describe(conv);
            const list = byConversation.get(conv.id) || [];
            const last = list[list.length - 1];
            const isActive = conv.id === active?.id;
            const unread = unreadOf(conv);
            const preview = last
              ? `${isMe(last.from) ? 'You: ' : conv.kind === 'group' ? `${String(last.from).split(' ')[0]}: ` : ''}${last.deleted ? 'Message deleted' : last.text}`
              : 'Say hello 👋';
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => openConversation(conv.id)}
                className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-left transition-all ${
                  isActive
                    ? 'bg-surface-raised shadow-sm ring-1 ring-[color:var(--hover-border)]'
                    : 'hover:bg-surface-raised/70'
                }`}
              >
                <Avatar name={info.title} group={info.group} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={`text-[13.5px] truncate ${unread ? 'font-bold text-gray-900' : 'font-semibold text-gray-800'}`}>{info.title}</span>
                    <span className="text-[11px] text-gray-500 shrink-0">{shortTime(last?.sentAt)}</span>
                  </span>
                  <span className="flex items-center justify-between gap-2 mt-0.5">
                    <span className={`text-xs truncate ${unread ? 'text-gray-700 font-medium' : 'text-gray-500'}`}>{preview}</span>
                    {unread > 0 && (
                      <span className="shrink-0 grid place-items-center min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white text-[10px] font-bold">{unread}</span>
                    )}
                    {muted[conv.id] && <BellOff size={12} className="shrink-0 text-gray-400" aria-label="Muted" />}
                  </span>
                </span>
              </button>
            );
          })}

          {tab === 'contacts' && Object.keys(contactGroups).map(letter => (
            <div key={letter} className="pb-2">
              <p className="px-3 pt-2 pb-1 text-xs font-extrabold text-brand">{letter}</p>
              {contactGroups[letter].map(person => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => openContact(person)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left hover:bg-surface-raised/70 transition-colors"
                >
                  <Avatar name={person.fullName} size="sm" />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-gray-800 truncate">{person.fullName}</span>
                    <span className="block text-[11.5px] text-gray-500 truncate">{[person.jobTitle, person.appRole].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>

      {/* ── Active conversation ──────────────────────────────────────── */}
      <section className={`${mobileThread ? 'flex' : 'hidden'} lg:flex card !rounded-xl flex-1 min-w-0 flex-col overflow-hidden hover:!shadow-sm`}>
        {!active ? (
          <div className="flex-1 grid place-items-center text-center p-6">
            <div>
              <span className="mx-auto w-14 h-14 rounded-2xl grid place-items-center bg-primary-100 text-brand-strong mb-3">
                <MessageSquare size={24} />
              </span>
              <p className="font-semibold text-gray-900">Choose a conversation</p>
              <p className="text-sm text-gray-500 mt-1">Pick a chat on the left, or someone in Contacts to start a new one.</p>
            </div>
          </div>
        ) : (
          <>
            <header className="flex items-center gap-3 px-4 sm:px-6 py-4 border-b border-[color:var(--border-subtle)]">
              <button type="button" className="btn-icon lg:hidden -ml-2" onClick={() => setMobileThread(false)} aria-label="Back to conversations">
                <ArrowLeft size={18} />
              </button>
              <Avatar name={activeInfo.title} group={activeInfo.group} />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold text-gray-900 truncate">{activeInfo.title}</p>
                <p className="text-xs text-gray-500 truncate">{activeInfo.subtitle}</p>
              </div>

              <div className="flex items-center gap-2" ref={menu === 'header' ? menuRef : undefined}>
                <button
                  type="button"
                  onClick={() => { setThreadSearchOpen(o => !o); setThreadQuery(''); }}
                  className={`w-10 h-10 rounded-full grid place-items-center transition-colors ${threadSearchOpen ? 'bg-primary text-primary-ink' : 'bg-gray-100 text-gray-600 hover:bg-primary-100 hover:text-brand-strong'}`}
                  aria-label="Search in conversation"
                  aria-pressed={threadSearchOpen}
                >
                  <Search size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => addToast('Chat settings are not available yet.', 'info')}
                  className="hidden sm:grid w-10 h-10 rounded-full place-items-center bg-gray-100 text-gray-600 hover:bg-primary-100 hover:text-brand-strong transition-colors"
                  aria-label="Chat settings"
                >
                  <Settings size={16} />
                </button>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMenu(menu === 'header' ? null : 'header')}
                    className="w-10 h-10 rounded-full grid place-items-center bg-gray-100 text-gray-600 hover:bg-primary-100 hover:text-brand-strong transition-colors"
                    aria-label="More options"
                    aria-expanded={menu === 'header'}
                  >
                    <MoreHorizontal size={16} />
                  </button>
                  {menu === 'header' && (
                    <div className="menu-panel absolute right-0 top-12 z-20 w-52 p-1.5" role="menu">
                      <button type="button" role="menuitem" className="menu-item" onClick={toggleMute}>
                        <BellOff size={15} /> {muted[active.id] ? 'Unmute notifications' : 'Mute notifications'}
                      </button>
                      <button type="button" role="menuitem" className="menu-item" onClick={() => { setThreadSearchOpen(true); setMenu(null); }}>
                        <Search size={15} /> Search messages
                      </button>
                      <button type="button" role="menuitem" className="menu-item !text-danger hover:!bg-danger-50" onClick={clearChat}>
                        <Eraser size={15} /> Clear chat
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {threadSearchOpen && (
              <div className="px-4 sm:px-6 py-2.5 border-b border-[color:var(--border-subtle)] bg-gray-50 flex items-center gap-2 animate-fade-in">
                <Search size={15} className="text-gray-400 shrink-0" />
                <input
                  autoFocus
                  value={threadQuery}
                  onChange={e => setThreadQuery(e.target.value)}
                  placeholder={`Search messages with ${activeInfo.title}…`}
                  className="flex-1 bg-transparent text-sm text-gray-900 placeholder:text-gray-400 outline-none"
                  aria-label="Search messages"
                />
                {threadQuery && <span className="text-xs text-gray-500 shrink-0">{visibleMessages.length} found</span>}
                <button type="button" className="btn-icon !w-7 !h-7" onClick={() => { setThreadSearchOpen(false); setThreadQuery(''); }} aria-label="Close search">
                  <X size={14} />
                </button>
              </div>
            )}

            <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 bg-[radial-gradient(circle_at_top_right,var(--canvas-glow),transparent_45%)]">
              {activeMessages.length === 0 && (
                <div className="h-full grid place-items-center text-center">
                  <div>
                    <span className="mx-auto w-14 h-14 rounded-2xl grid place-items-center bg-primary-100 text-brand-strong mb-3">
                      <MessageSquare size={24} />
                    </span>
                    <p className="font-semibold text-gray-900">No messages yet</p>
                    <p className="text-sm text-gray-500 mt-1">Start the conversation with {activeInfo.title}.</p>
                  </div>
                </div>
              )}

              {threadQuery && visibleMessages.length === 0 && (
                <p className="text-sm text-gray-500 text-center py-10">No messages match “{threadQuery}”.</p>
              )}

              {visibleMessages.map((m, i) => {
                const mine = isMe(m.from);
                const day = dayLabel(m.sentAt);
                const showDay = !threadQuery && day && day !== dayLabel(visibleMessages[i - 1]?.sentAt);
                return (
                  <React.Fragment key={m.id}>
                    {showDay && (
                      <div className="flex items-center gap-3" aria-hidden="true">
                        <span className="flex-1 h-px bg-[color:var(--border-subtle)]" />
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 px-3 py-1 rounded-full bg-gray-100">{day}</span>
                        <span className="flex-1 h-px bg-[color:var(--border-subtle)]" />
                      </div>
                    )}
                    <div className={`group flex items-start gap-1.5 ${mine ? 'flex-row-reverse' : ''}`}>
                      <div
                        className={`max-w-[85%] sm:max-w-[70%] rounded-xl px-4 py-3 animate-fade-in ${
                          mine
                            ? 'bg-primary-100 text-gray-900 rounded-tr-sm text-right'
                            : 'bg-teal-50 text-gray-900 rounded-tl-sm'
                        }`}
                      >
                        <p className={`text-xs font-bold mb-1 ${mine ? 'text-brand-strong' : 'text-brand'}`}>{senderName(m.from)}</p>
                        {m.deleted
                          ? <p className="text-[13px] italic text-gray-500 text-left">Message deleted</p>
                          : <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words text-left">{m.text}</p>}
                        <p className={`mt-2 text-[11px] text-gray-500 flex items-center gap-1 ${mine ? 'justify-end' : ''}`}>
                          <Clock size={11} /> {when(m.sentAt) ? format(when(m.sentAt), 'HH:mm') : ''}
                        </p>
                      </div>

                      {!m.deleted && (
                        <div className="relative" ref={menu === m.id ? menuRef : undefined}>
                          <button
                            type="button"
                            onClick={() => setMenu(menu === m.id ? null : m.id)}
                            className="p-1 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 opacity-60 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                            aria-label="Message options"
                            aria-expanded={menu === m.id}
                          >
                            <MoreVertical size={15} />
                          </button>
                          {menu === m.id && (
                            <div className={`menu-panel absolute top-7 z-20 w-36 p-1.5 ${mine ? 'right-0' : 'left-0'}`} role="menu">
                              <button type="button" role="menuitem" className="menu-item" onClick={() => copyMessage(m)}>
                                <Copy size={14} /> Copy
                              </button>
                              {mine && (
                                <button type="button" role="menuitem" className="menu-item !text-danger hover:!bg-danger-50" onClick={() => deleteMessage(m.id)}>
                                  <Trash2 size={14} /> Delete
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} className="flex items-center gap-3 px-4 sm:px-6 py-4 border-t border-[color:var(--border-subtle)]">
              <div className="relative flex-1 min-w-0 flex items-center rounded-full bg-gray-100 border border-transparent focus-within:border-[color:var(--focus-border)] focus-within:ring-[3px] focus-within:ring-[color:var(--focus-ring)] transition-shadow">
                <input
                  ref={inputRef}
                  value={draft}
                  onChange={e => setDraft(e.target.value)}
                  placeholder="Enter message…"
                  className="flex-1 min-w-0 bg-transparent pl-5 pr-2 py-3 text-sm text-gray-900 placeholder:text-gray-400 outline-none"
                  aria-label="Message"
                />
                <div className="flex items-center gap-0.5 pr-3 text-brand" ref={menu === 'emoji' ? menuRef : undefined}>
                  <button type="button" onClick={() => setMenu(menu === 'emoji' ? null : 'emoji')} className="p-1.5 rounded-full hover:bg-primary-100 transition-colors" aria-label="Insert emoji" aria-expanded={menu === 'emoji'}>
                    <Smile size={17} />
                  </button>
                  {menu === 'emoji' && (
                    <div className="menu-panel absolute right-0 bottom-14 z-20 p-2 grid grid-cols-8 gap-0.5 w-72">
                      {EMOJIS.map(emoji => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => { setDraft(d => d + emoji); inputRef.current?.focus(); }}
                          className="h-8 rounded-md text-lg hover:bg-primary-100 transition-colors"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <button type="submit" disabled={!draft.trim()} className="btn-primary !rounded-full !px-6 shrink-0">
                <span className="hidden sm:inline">Send</span> <Send size={15} />
              </button>
            </form>
          </>
        )}
      </section>

      <Modal
        isOpen={!!groupForm}
        onClose={() => setGroupForm(null)}
        title="New group"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setGroupForm(null)}>Cancel</button>
            <button type="submit" form="chat-group-form" className="btn-primary"><Users size={15} /> Create group</button>
          </>
        )}
      >
        {groupForm && (
          <form id="chat-group-form" onSubmit={createGroup} className="space-y-4" noValidate>
            <div>
              <label htmlFor="chat-group-name" className="form-label">Group name</label>
              <input
                id="chat-group-name"
                className="form-input"
                value={groupForm.name}
                onChange={e => setGroupForm(f => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Audit team"
              />
            </div>
            <div>
              <span className="form-label">Members</span>
              {contacts.length === 0 && <p className="text-sm text-gray-500">No other users yet.</p>}
              <ul className="max-h-64 overflow-y-auto space-y-1">
                {contacts.map(person => {
                  const picked = groupForm.members.has(person.fullName);
                  return (
                    <li key={person.id}>
                      <button
                        type="button"
                        aria-pressed={picked}
                        onClick={() => setGroupForm(f => {
                          const next = new Set(f.members);
                          if (next.has(person.fullName)) next.delete(person.fullName); else next.add(person.fullName);
                          return { ...f, members: next };
                        })}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg border text-left transition-colors ${picked ? 'border-[color:var(--focus-border)] bg-primary-50' : 'border-[color:var(--border-subtle)] hover:bg-gray-50'}`}
                      >
                        <Avatar name={person.fullName} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-semibold text-gray-800 truncate">{person.fullName}</span>
                          <span className="block text-[11.5px] text-gray-500 truncate">{[person.jobTitle, person.appRole].filter(Boolean).join(' · ')}</span>
                        </span>
                        {picked && <Check size={15} className="text-brand shrink-0" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
