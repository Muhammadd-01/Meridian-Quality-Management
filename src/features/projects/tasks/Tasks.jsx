import React, { useState, useMemo } from 'react';
import { format, parseISO } from 'date-fns';
import {
  CheckSquare, Plus, Pencil, Trash2, CheckCircle2, Clock, AlertTriangle, ListChecks, MessageSquare, BellRing, Repeat,
} from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import StatCard from '../../../components/ui/StatCard';
import SearchInput from '../../../components/ui/SearchInput';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import { useToast } from '../../../components/ui/Toast';
import DataTransferActions from '../../../components/data-transfer/DataTransferActions';
import useQuickAction from '../../../hooks/useQuickAction';
import useCollection from '../../../hooks/useCollection';
import useSearch from '../../../hooks/useSearch';
import { generateId } from '../../../utils/format';
import { ENTITIES } from '../../../data/entities';
import TaskDetailModal from './TaskDetailModal';
import { SuggestInput, SelectDropdown } from '../../sales-analytics/deals/DealFormModal';
import { Row, Toggle, useLookupNames } from '../../../components/ui/FormRow';
import { useSettings } from '../../../lib/settings';
import { TASK_STATUSES, TASK_PRIORITIES, TASK_REPEATS, normalizeTask, nextRepeat } from '../../../lib/tasks';

// Flat-file exports add subtask/comment summaries; full detail is kept on the record.
const taskExportFields = [
  ...ENTITIES.tasks.fields,
  { key: 'subtasks', label: 'Subtasks', accessor: r => (r.subtasks || []).map(st => `${st.done ? '[x]' : '[ ]'} ${st.title}`).join('; ') },
  { key: 'commentCount', label: 'Comments', accessor: r => (r.comments || []).length },
];

const PRIORITY_CLS = {
  Highest: 'text-danger-600', High: 'text-accent-700', Normal: 'text-gray-600', Low: 'text-gray-500', Lowest: 'text-gray-400',
};
const showDate = (d) => { try { return d ? format(parseISO(d), 'dd/MM/yyyy') : ''; } catch { return d; } };
const SEARCH_KEYS = ['title', 'assignedTo', 'name', 'relatedTo', 'project', 'description'];
const initialsOf = (name) => (name || '').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

const blankForm = (owner) => ({
  assignedTo: owner, title: '', dueDate: '', nameType: 'Contact', name: '', relatedToType: 'Account', relatedTo: '',
  status: 'Not Started', priority: 'High', repeatOn: false, repeat: 'Weekly',
  reminderOn: false, reminderDate: '', reminderTime: '09:00', description: '',
});

const formFromTask = (t) => {
  const at = t.reminderAt ? new Date(t.reminderAt) : null;
  return {
    assignedTo: t.assignedTo || '', title: t.title || '', dueDate: t.dueDate || '',
    nameType: t.nameType || 'Contact', name: t.name || '', relatedToType: t.relatedToType || 'Account', relatedTo: t.relatedTo || '',
    status: t.status, priority: t.priority, repeatOn: !!t.repeat, repeat: t.repeat || 'Weekly',
    reminderOn: !!at, reminderDate: at ? format(at, 'yyyy-MM-dd') : '', reminderTime: at ? format(at, 'HH:mm') : '09:00',
    description: t.description || '',
  };
};

function TaskFormModal({ form, setForm, editing, onClose, onSave, names }) {
  if (!form) return null;
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }));
  const nameOptions = form.nameType === 'Lead' ? names.leads : names.contacts;
  const relatedOptions = form.relatedToType === 'Deal' ? names.deals : names.accounts;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={editing ? 'Edit Task' : 'Create Task'}
      size="lg"
      footer={(
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" form="task-form" className="btn-primary">Save</button>
        </div>
      )}
    >
      <form id="task-form" onSubmit={(e) => { e.preventDefault(); onSave(form); }} className="space-y-4">
        <h3 className="text-sm font-bold text-gray-900">Task Information</h3>
        <Row label="Task Owner" htmlFor="task-owner">
          <SuggestInput id="task-owner" value={form.assignedTo} onChange={set('assignedTo')} options={names.users} placeholder="Choose a user" />
        </Row>
        <Row label="Subject" htmlFor="task-subject" required>
          <input id="task-subject" className="form-input" required value={form.title} onChange={e => set('title')(e.target.value)} />
        </Row>
        <Row label="Due Date" htmlFor="task-due">
          <input id="task-due" type="date" className="form-input" value={form.dueDate} onChange={e => set('dueDate')(e.target.value)} />
        </Row>
        <Row label="Name" htmlFor="task-name">
          <div className="flex gap-2">
            <div className="w-32 shrink-0"><SelectDropdown id="task-name-type" value={form.nameType} onChange={v => setForm(f => ({ ...f, nameType: v || 'Contact', name: '' }))} options={['Contact', 'Lead']} /></div>
            <div className="flex-1 min-w-0"><SuggestInput id="task-name" value={form.name} onChange={set('name')} options={nameOptions} placeholder={`Search ${form.nameType.toLowerCase()}s`} /></div>
          </div>
        </Row>
        <Row label="Related To" htmlFor="task-related">
          <div className="flex gap-2">
            <div className="w-32 shrink-0"><SelectDropdown id="task-related-type" value={form.relatedToType} onChange={v => setForm(f => ({ ...f, relatedToType: v || 'Account', relatedTo: '' }))} options={['Account', 'Deal']} /></div>
            <div className="flex-1 min-w-0"><SuggestInput id="task-related" value={form.relatedTo} onChange={set('relatedTo')} options={relatedOptions} placeholder={`Search ${form.relatedToType.toLowerCase()}s`} /></div>
          </div>
        </Row>
        <Row label="Status" htmlFor="task-status">
          <SelectDropdown id="task-status" value={form.status} onChange={v => set('status')(v || 'Not Started')} options={TASK_STATUSES} />
        </Row>
        <Row label="Priority" htmlFor="task-priority">
          <SelectDropdown id="task-priority" value={form.priority} onChange={v => set('priority')(v || 'Normal')} options={TASK_PRIORITIES} />
        </Row>
        <Row label="Repeat" htmlFor="task-repeat">
          <div className="flex flex-wrap items-center gap-3">
            <Toggle id="task-repeat" checked={form.repeatOn} onChange={set('repeatOn')} label="Repeat" />
            {form.repeatOn && (
              <div className="w-40"><SelectDropdown id="task-repeat-every" value={form.repeat} onChange={v => set('repeat')(v || 'Weekly')} options={TASK_REPEATS} /></div>
            )}
            {form.repeatOn && !form.dueDate && <span className="text-xs text-gray-500">Set a due date so the next one can be created.</span>}
          </div>
        </Row>
        <Row label="Reminder" htmlFor="task-reminder">
          <div className="flex flex-wrap items-center gap-3">
            <Toggle id="task-reminder" checked={form.reminderOn} onChange={(v) => setForm(f => ({ ...f, reminderOn: v, reminderDate: f.reminderDate || f.dueDate || format(new Date(), 'yyyy-MM-dd') }))} label="Reminder" />
            {form.reminderOn && (
              <>
                <input type="date" aria-label="Reminder date" className="form-input !w-auto" required value={form.reminderDate} onChange={e => set('reminderDate')(e.target.value)} />
                <input type="time" aria-label="Reminder time" className="form-input !w-auto" required value={form.reminderTime} onChange={e => set('reminderTime')(e.target.value)} />
              </>
            )}
          </div>
        </Row>

        <h3 className="text-sm font-bold text-gray-900 pt-2">Description Information</h3>
        <Row label="Description" htmlFor="task-description">
          <textarea id="task-description" rows={3} className="form-input" value={form.description} onChange={e => set('description')(e.target.value)} />
        </Row>
      </form>
    </Modal>
  );
}

export default function Tasks() {
  const [rawTasks, setTasks] = useCollection('tasks');
  const [{ profile }] = useSettings();
  const names = useLookupNames();
  const addToast = useToast();
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [form, setForm] = useState(null);
  const [editTask, setEditTask] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [detailTaskId, setDetailTaskId] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [dropCol, setDropCol] = useState(null);

  const tasks = useMemo(() => rawTasks.map(normalizeTask), [rawTasks]);
  const todayKey = format(new Date(), 'yyyy-MM-dd');
  const isOverdue = (t) => t.status !== 'Completed' && t.dueDate && t.dueDate < todayKey;

  const { query, setQuery, filtered: searched } = useSearch(tasks, SEARCH_KEYS);
  const visible = useMemo(
    () => searched.filter(t => priorityFilter === 'All' || t.priority === priorityFilter),
    [searched, priorityFilter]
  );

  const handleOpenAdd = () => { setEditTask(null); setForm(blankForm(profile.name)); };
  useQuickAction('new', handleOpenAdd); // Quick Create menu / command palette open this form via ?action=new
  const handleOpenEdit = (task) => { setEditTask(task); setForm(formFromTask(task)); };
  const closeForm = () => { setForm(null); setEditTask(null); };

  /** A repeating task that gets completed creates its next copy (worked out before saving). */
  const repeatFor = (task, status) => (status === 'Completed' && task.status !== 'Completed'
    ? nextRepeat({ ...task, status }, `task-${generateId()}`) : null);
  const withStatus = (t, status) => ({ ...t, status, progress: status === 'Completed' ? 100 : t.progress });

  const handleSave = (f) => {
    const reminderAt = f.reminderOn && f.reminderDate ? new Date(`${f.reminderDate}T${f.reminderTime || '09:00'}`).toISOString() : '';
    const fields = {
      assignedTo: f.assignedTo.trim(), assigneeAvatar: initialsOf(f.assignedTo), title: f.title.trim(), dueDate: f.dueDate,
      nameType: f.nameType, name: f.name.trim(), relatedToType: f.relatedToType, relatedTo: f.relatedTo.trim(),
      priority: f.priority, repeat: f.repeatOn ? f.repeat : '', reminderAt, description: f.description.trim(),
    };
    if (editTask) {
      const next = repeatFor({ ...editTask, ...fields }, f.status);
      setTasks(prev => {
        const list = prev.map(t => (t.id === editTask.id ? withStatus({ ...t, ...fields }, f.status) : t));
        return next ? [next, ...list] : list;
      });
      addToast(next ? `Task updated. Next one due ${showDate(next.dueDate)}.` : 'Task updated.', 'success');
    } else {
      const task = {
        id: `task-${generateId()}`, project: '', startDate: todayKey, progress: 0, estimatedHours: 0, loggedHours: 0,
        subtasks: [], comments: [], ...fields, status: f.status,
      };
      setTasks(prev => [task, ...prev]);
      addToast('Task created.', 'success');
    }
    closeForm();
  };

  const moveTo = (task, status) => {
    if (!task || task.status === status) return;
    const next = repeatFor(task, status);
    setTasks(prev => {
      const list = prev.map(t => (t.id === task.id ? withStatus(t, status) : t));
      return next ? [next, ...list] : list;
    });
    addToast(next ? `Moved to ${status}. Next one due ${showDate(next.dueDate)}.` : `Moved to ${status}.`, 'success');
  };

  // Subtask / comment edits from the detail view are saved straight onto the task record.
  const detailTask = tasks.find(t => t.id === detailTaskId) || null;
  const handleDetailUpdate = (patch) => {
    setTasks(prev => prev.map(t => (t.id === detailTaskId ? { ...t, ...patch } : t)));
  };

  const handleDelete = () => {
    if (!deleteConfirm) return;
    setTasks(prev => prev.filter(t => t.id !== deleteConfirm.id));
    addToast('Task removed.', 'success');
    setDeleteConfirm(null);
  };

  // KPIs
  const inProgressCount = tasks.filter(t => t.status === 'In Progress').length;
  const completedCount = tasks.filter(t => t.status === 'Completed').length;
  const urgentCount = tasks.filter(t => t.status !== 'Completed' && (t.priority === 'Highest' || t.priority === 'High')).length;

  return (
    <div>
      <PageHeader
        title="Tasks"
        subtitle="Track discrete quality management deliverables, audit requirements, and technical validations."
        breadcrumbs={[
          { label: 'Project Management', href: '/projects' },
          { label: 'Tasks' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <DataTransferActions entityType="tasks" records={rawTasks} setRecords={setTasks} filtered={visible} exportFields={taskExportFields} />
            <button onClick={handleOpenAdd} className="btn-primary">
              <Plus size={16} /> Create Task
            </button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard title="Total Tasks" value={tasks.length} subtitle="All deliverables" icon={CheckSquare} iconColor="bg-primary-100 text-brand" />
        <StatCard title="In Progress" value={inProgressCount} subtitle="Currently active" icon={Clock} iconColor="bg-info/10 text-info" />
        <StatCard title="Completed" value={completedCount} subtitle="Quality verified" icon={CheckCircle2} iconColor="bg-success/10 text-success" />
        <StatCard title="Highest / High" value={urgentCount} subtitle="Open, priority focus" icon={AlertTriangle} iconColor="bg-danger/10 text-danger" />
      </div>

      {/* Search & Filters */}
      <div className="card p-4 mb-6">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="w-full sm:w-80">
            <SearchInput value={query} onChange={setQuery} placeholder="Search subject, owner, contact, account..." />
          </div>
          <FilterDropdown
            value={priorityFilter}
            onChange={setPriorityFilter}
            options={[{ value: 'All', label: 'All Priorities' }, ...TASK_PRIORITIES.map(p => ({ value: p, label: p }))]}
          />
        </div>
      </div>

      {/* Board: one column per status; drag a card to change its status */}
      <div className="overflow-x-auto pb-2 mb-6">
        <div className="grid grid-flow-col auto-cols-[minmax(230px,1fr)] gap-3 min-w-[1180px]">
          {TASK_STATUSES.map(status => {
            const col = visible.filter(t => t.status === status);
            return (
              <section
                key={status}
                aria-label={`${status} tasks`}
                onDragOver={(e) => { e.preventDefault(); setDropCol(status); }}
                onDragLeave={() => setDropCol(c => (c === status ? null : c))}
                onDrop={(e) => { e.preventDefault(); setDropCol(null); moveTo(tasks.find(t => t.id === dragId), status); setDragId(null); }}
                className={`flex flex-col rounded-xl bg-gray-100/80 ring-1 transition-colors ${dropCol === status ? 'ring-brand bg-primary-50' : 'ring-[color:var(--border-subtle)]'}`}
              >
                <header className="flex items-center gap-2 px-3 py-2.5 rounded-t-xl bg-teal-50 border-b-2 border-teal-200">
                  <h2 className="text-sm font-bold text-gray-900">{status}</h2>
                  <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-teal-200/70 text-teal-900">{col.length}</span>
                </header>
                <ul className="flex-1 p-2 space-y-2 overflow-y-auto max-h-[560px] min-h-[160px]">
                  {col.length === 0 && <li className="h-full min-h-[140px] grid place-items-center text-sm text-gray-500">No Tasks found.</li>}
                  {col.map(task => (
                    <li
                      key={task.id}
                      draggable
                      onDragStart={() => setDragId(task.id)}
                      onDragEnd={() => { setDragId(null); setDropCol(null); }}
                      className={`group relative rounded-lg bg-white p-3 shadow-sm ring-1 ring-gray-200 hover:ring-brand/40 cursor-grab active:cursor-grabbing ${dragId === task.id ? 'opacity-50' : ''}`}
                    >
                      <button type="button" onClick={() => setDetailTaskId(task.id)} className="block w-full text-left pr-12">
                        <span className={`block text-[13px] font-bold leading-snug ${status === 'Completed' ? 'text-gray-500' : 'text-gray-900'}`}>{task.title}</span>
                      </button>
                      <div className="mt-1 space-y-0.5 text-xs text-gray-700">
                        {task.dueDate && (
                          <p className={isOverdue(task) ? 'text-danger-600 font-semibold' : ''}>
                            {showDate(task.dueDate)}{isOverdue(task) && ' · Overdue'}
                          </p>
                        )}
                        <p className={PRIORITY_CLS[task.priority]}>{task.priority}</p>
                        {task.assignedTo && <p>{task.assignedTo}</p>}
                        {task.name && <p className="truncate">{task.name}</p>}
                        {task.relatedTo && <p className="truncate text-brand">{task.relatedTo}</p>}
                        {!task.relatedTo && task.project && <p className="truncate text-gray-500">{task.project}</p>}
                      </div>
                      {(task.repeat || task.reminderAt || (task.subtasks || []).length > 0 || (task.comments || []).length > 0) && (
                        <p className="flex items-center gap-2.5 mt-1.5 text-2xs text-gray-400">
                          {task.repeat && <span className="inline-flex items-center gap-0.5" title={`Repeats ${task.repeat.toLowerCase()}`}><Repeat size={11} aria-hidden="true" /> {task.repeat}</span>}
                          {task.reminderAt && <span className="inline-flex items-center gap-0.5" title="Reminder"><BellRing size={11} aria-hidden="true" /> {format(new Date(task.reminderAt), 'dd/MM h:mm a')}</span>}
                          {(task.subtasks || []).length > 0 && <span className="inline-flex items-center gap-0.5" title="Subtasks done"><ListChecks size={11} aria-hidden="true" /> {task.subtasks.filter(st => st.done).length}/{task.subtasks.length}</span>}
                          {(task.comments || []).length > 0 && <span className="inline-flex items-center gap-0.5" title="Comments"><MessageSquare size={11} aria-hidden="true" /> {task.comments.length}</span>}
                        </p>
                      )}
                      <div className="absolute top-2 right-2 flex gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                        <button type="button" onClick={() => handleOpenEdit(task)} className="p-1 text-gray-500 hover:text-info rounded hover:bg-gray-100" title="Edit Task" aria-label={`Edit ${task.title}`}><Pencil size={13} /></button>
                        <button type="button" onClick={() => setDeleteConfirm(task)} className="p-1 text-gray-500 hover:text-danger rounded hover:bg-gray-100" title="Delete Task" aria-label={`Delete ${task.title}`}><Trash2 size={13} /></button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>

      <TaskFormModal form={form} setForm={setForm} editing={!!editTask} onClose={closeForm} onSave={handleSave} names={names} />

      {/* Task detail: subtasks & comments */}
      {detailTask && (
        <TaskDetailModal
          task={detailTask}
          onClose={() => setDetailTaskId(null)}
          onUpdate={handleDetailUpdate}
          onEdit={() => { setDetailTaskId(null); handleOpenEdit(detailTask); }}
        />
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={handleDelete}
        title="Delete Task"
        message={`Are you sure you want to remove "${deleteConfirm?.title}"?`}
      />
    </div>
  );
}
