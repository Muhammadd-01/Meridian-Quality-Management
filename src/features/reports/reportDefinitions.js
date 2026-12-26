/**
 * Report catalogue. Every report is computed from the live record collections
 * (the same data the module pages edit) — nothing is pre-aggregated or invented.
 * Each report documents its formula so figures can be audited.
 */
import { differenceInCalendarDays, parseISO, isValid } from 'date-fns';
import { formatCurrency } from '../../utils/format';
import { CHART } from '../../lib/chartColors';

const sum = (arr, fn) => arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—');
const groupCount = (arr, key) => arr.reduce((m, x) => m.set(x[key] ?? '—', [...(m.get(x[key] ?? '—') || []), x]), new Map());
const today = () => new Date();
const isOverdue = (t) => {
  const d = parseISO(String(t.dueDate || '').slice(0, 10));
  return isValid(d) && t.status !== 'Completed' && differenceInCalendarDays(d, today()) < 0;
};

export const REPORT_MODULES = ['CRM', 'Sales', 'Projects'];

export const REPORTS = [
  // ------------------------------------------------------------------ CRM
  {
    id: 'crm-activities',
    module: 'CRM',
    title: 'Activities by type',
    description: 'Calls, emails, meetings and tasks with completion status.',
    formula: 'Count of activity records grouped by type; completion rate = Completed ÷ total.',
    entities: ['activities'],
    dateField: { entity: 'activities', field: 'dateTime' },
    build: ({ activities }) => {
      const rows = [...groupCount(activities, 'type')].map(([type, list]) => ({
        id: type, type, total: list.length,
        completed: list.filter(a => a.status === 'Completed').length,
        scheduled: list.filter(a => a.status === 'Scheduled').length,
        overdue: list.filter(a => a.status === 'Overdue').length,
      }));
      return {
        columns: [
          { key: 'type', label: 'Type' }, { key: 'total', label: 'Total' }, { key: 'completed', label: 'Completed' },
          { key: 'scheduled', label: 'Scheduled' }, { key: 'overdue', label: 'Overdue' },
          { key: 'rate', label: 'Completion Rate', accessor: r => pct(r.completed, r.total) },
        ],
        rows,
        chart: { xKey: 'type', bars: [{ key: 'completed', label: 'Completed', color: CHART.teal }, { key: 'scheduled', label: 'Scheduled', color: CHART.primrose }, { key: 'overdue', label: 'Overdue', color: CHART.danger }], stacked: true },
        summary: [
          { label: 'Activities', value: activities.length },
          { label: 'Completion rate', value: pct(activities.filter(a => a.status === 'Completed').length, activities.length) },
        ],
      };
    },
  },
  {
    id: 'crm-communications',
    module: 'CRM',
    title: 'Communications by owner',
    description: 'Call and email volume per team member, split by direction.',
    formula: 'Count of communication records (emails, and calls logged before the Call Center) grouped by owner.',
    entities: ['communications'],
    dateField: { entity: 'communications', field: 'dateTime' },
    build: ({ communications }) => {
      const rows = [...groupCount(communications, 'owner')].map(([owner, list]) => ({
        id: owner, owner, calls: list.filter(c => c.type === 'Call').length, emails: list.filter(c => c.type === 'Email').length,
        inbound: list.filter(c => c.direction === 'Inbound').length, outbound: list.filter(c => c.direction === 'Outbound').length,
      }));
      return {
        columns: [{ key: 'owner', label: 'Owner' }, { key: 'calls', label: 'Calls' }, { key: 'emails', label: 'Emails' }, { key: 'inbound', label: 'Inbound' }, { key: 'outbound', label: 'Outbound' }],
        rows,
        chart: { xKey: 'owner', bars: [{ key: 'calls', label: 'Calls', color: CHART.teal }, { key: 'emails', label: 'Emails', color: CHART.primrose }], stacked: true },
        summary: [{ label: 'Communications', value: communications.length }],
      };
    },
  },
  {
    id: 'crm-companies',
    module: 'CRM',
    title: 'Accounts by relationship',
    description: 'Company directory split by relationship type and portfolio value.',
    formula: 'Companies grouped by relationship; value = Σ total spend (SAR).',
    entities: ['companies'],
    build: ({ companies }) => {
      const rows = [...groupCount(companies, 'relationship')].map(([relationship, list]) => ({
        id: relationship, relationship, companies: list.length, activeDeals: sum(list, c => c.activeDeals), value: sum(list, c => c.totalSpent),
      }));
      return {
        columns: [{ key: 'relationship', label: 'Relationship' }, { key: 'companies', label: 'Companies' }, { key: 'activeDeals', label: 'Active Deals' }, { key: 'value', label: 'Total Value', accessor: r => formatCurrency(r.value) }],
        rows,
        chart: { xKey: 'relationship', bars: [{ key: 'companies', label: 'Companies', color: CHART.teal }] },
        summary: [{ label: 'Companies', value: companies.length }, { label: 'Portfolio value', value: formatCurrency(sum(companies, c => c.totalSpent)) }],
      };
    },
  },
  // ---------------------------------------------------------------- Sales
  {
    id: 'sales-funnel',
    module: 'Sales',
    title: 'Lead funnel',
    description: 'Leads by status with conversion and value.',
    formula: 'Win rate = Won ÷ (Won + Lost). Lead conversion = Won ÷ all leads. Value = Σ expected deal value.',
    entities: ['leads'],
    dateField: { entity: 'leads', field: 'lastContact' },
    build: ({ leads }) => {
      const order = ['New', 'Contacted', 'Qualified', 'Proposal', 'Won', 'Lost'];
      const rows = order.map(status => {
        const list = leads.filter(l => l.status === status);
        return { id: status, status, leads: list.length, value: sum(list, l => l.dealValue), share: pct(list.length, leads.length) };
      });
      const won = leads.filter(l => l.status === 'Won').length;
      const lost = leads.filter(l => l.status === 'Lost').length;
      return {
        columns: [{ key: 'status', label: 'Status' }, { key: 'leads', label: 'Leads' }, { key: 'share', label: 'Share' }, { key: 'value', label: 'Expected Value', accessor: r => formatCurrency(r.value) }],
        rows,
        chart: { xKey: 'status', bars: [{ key: 'leads', label: 'Leads', color: CHART.teal }] },
        summary: [
          { label: 'Leads', value: leads.length },
          { label: 'Qualified or later', value: leads.filter(l => ['Qualified', 'Proposal', 'Won'].includes(l.status)).length },
          { label: 'Win rate', value: pct(won, won + lost) },
          { label: 'Lead conversion', value: pct(won, leads.length) },
        ],
      };
    },
  },
  {
    id: 'sales-sources',
    module: 'Sales',
    title: 'Performance by lead source',
    description: 'Which acquisition channels produce qualified and won leads.',
    formula: 'Conversion = Won ÷ leads from that source. Qualified = Qualified + Proposal + Won.',
    entities: ['leads'],
    dateField: { entity: 'leads', field: 'lastContact' },
    build: ({ leads }) => {
      const rows = [...groupCount(leads, 'source')].map(([source, list]) => {
        const won = list.filter(l => l.status === 'Won').length;
        return { id: source, source, leads: list.length, qualified: list.filter(l => ['Qualified', 'Proposal', 'Won'].includes(l.status)).length, won, conversion: pct(won, list.length), value: sum(list, l => l.dealValue) };
      }).sort((a, b) => b.leads - a.leads);
      return {
        columns: [{ key: 'source', label: 'Source' }, { key: 'leads', label: 'Leads' }, { key: 'qualified', label: 'Qualified+' }, { key: 'won', label: 'Won' }, { key: 'conversion', label: 'Conversion' }, { key: 'value', label: 'Pipeline Value', accessor: r => formatCurrency(r.value) }],
        rows,
        chart: { xKey: 'source', bars: [{ key: 'leads', label: 'Leads', color: CHART.soft }, { key: 'qualified', label: 'Qualified+', color: CHART.primrose }, { key: 'won', label: 'Won', color: CHART.deep }] },
        summary: [{ label: 'Sources', value: rows.length }],
      };
    },
  },
  {
    id: 'sales-pipeline',
    module: 'Sales',
    title: 'Pipeline by stage',
    description: 'Deal count, value and probability-weighted value per stage.',
    formula: 'Weighted value = Σ (deal value × probability ÷ 100). Open pipeline excludes Closed Won / Closed Lost.',
    entities: ['deals'],
    dateField: { entity: 'deals', field: 'expectedClose' },
    build: ({ deals }) => {
      const order = ['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost'];
      const rows = order.map(stage => {
        const list = deals.filter(d => d.stage === stage);
        return { id: stage, stage, deals: list.length, value: sum(list, d => d.value), weighted: Math.round(sum(list, d => (d.value || 0) * (d.probability || 0) / 100)) };
      });
      const open = deals.filter(d => !String(d.stage).startsWith('Closed'));
      const won = deals.filter(d => d.stage === 'Closed Won');
      return {
        columns: [{ key: 'stage', label: 'Stage' }, { key: 'deals', label: 'Deals' }, { key: 'value', label: 'Value', accessor: r => formatCurrency(r.value) }, { key: 'weighted', label: 'Weighted Value', accessor: r => formatCurrency(r.weighted) }],
        rows,
        chart: { xKey: 'stage', bars: [{ key: 'value', label: 'Value', color: CHART.soft }, { key: 'weighted', label: 'Weighted', color: CHART.teal }], currency: true },
        summary: [
          { label: 'Open pipeline', value: formatCurrency(sum(open, d => d.value)) },
          { label: 'Weighted pipeline', value: formatCurrency(Math.round(sum(open, d => (d.value || 0) * (d.probability || 0) / 100))) },
          { label: 'Won revenue', value: formatCurrency(sum(won, d => d.value)) },
          { label: 'Avg won deal', value: won.length ? formatCurrency(Math.round(sum(won, d => d.value) / won.length)) : '—' },
        ],
      };
    },
  },
  {
    id: 'sales-owners',
    module: 'Sales',
    title: 'Performance by owner',
    description: 'Open and won deals per sales owner, with win rate.',
    formula: 'Win rate = Closed Won ÷ (Closed Won + Closed Lost) for that owner.',
    entities: ['deals'],
    dateField: { entity: 'deals', field: 'expectedClose' },
    build: ({ deals }) => {
      const rows = [...groupCount(deals, 'owner')].map(([owner, list]) => {
        const won = list.filter(d => d.stage === 'Closed Won');
        const lost = list.filter(d => d.stage === 'Closed Lost');
        const open = list.filter(d => !String(d.stage).startsWith('Closed'));
        return { id: owner, owner, open: open.length, openValue: sum(open, d => d.value), won: won.length, wonValue: sum(won, d => d.value), winRate: pct(won.length, won.length + lost.length) };
      }).sort((a, b) => b.wonValue - a.wonValue);
      return {
        columns: [{ key: 'owner', label: 'Owner' }, { key: 'open', label: 'Open Deals' }, { key: 'openValue', label: 'Open Value', accessor: r => formatCurrency(r.openValue) }, { key: 'won', label: 'Won' }, { key: 'wonValue', label: 'Won Value', accessor: r => formatCurrency(r.wonValue) }, { key: 'winRate', label: 'Win Rate' }],
        rows,
        chart: { xKey: 'owner', bars: [{ key: 'openValue', label: 'Open value', color: CHART.soft }, { key: 'wonValue', label: 'Won value', color: CHART.teal }], currency: true },
        summary: [{ label: 'Owners', value: rows.length }],
      };
    },
  },
  {
    id: 'sales-quotations',
    module: 'Sales',
    title: 'Quotation acceptance',
    description: 'Quotation outcomes and value by status.',
    formula: 'Acceptance rate = Accepted ÷ (Accepted + Declined). Drafts and open quotes are excluded from the rate.',
    entities: ['quotations'],
    dateField: { entity: 'quotations', field: 'issueDate' },
    build: ({ quotations }) => {
      const rows = [...groupCount(quotations, 'status')].map(([status, list]) => ({ id: status, status, quotations: list.length, value: sum(list, q => q.total) }));
      const acc = quotations.filter(q => q.status === 'Accepted').length;
      const dec = quotations.filter(q => q.status === 'Declined').length;
      return {
        columns: [{ key: 'status', label: 'Status' }, { key: 'quotations', label: 'Quotations' }, { key: 'value', label: 'Total Value', accessor: r => formatCurrency(r.value) }],
        rows,
        chart: { xKey: 'status', bars: [{ key: 'quotations', label: 'Quotations', color: CHART.teal }] },
        summary: [{ label: 'Quotations', value: quotations.length }, { label: 'Acceptance rate', value: pct(acc, acc + dec) }],
      };
    },
  },
  // ------------------------------------------------------------- Projects
  {
    id: 'projects-tasks',
    module: 'Projects',
    title: 'Task status by assignee',
    description: 'Workload, completion and overdue tasks per person.',
    formula: 'Overdue = not Completed and due date before today. Open = not Completed.',
    entities: ['tasks'],
    dateField: { entity: 'tasks', field: 'dueDate' },
    build: ({ tasks }) => {
      const rows = [...groupCount(tasks, 'assignedTo')].map(([assignee, list]) => ({
        id: assignee, assignee, total: list.length, completed: list.filter(t => t.status === 'Completed').length,
        open: list.filter(t => t.status !== 'Completed').length, overdue: list.filter(isOverdue).length,
        estimated: sum(list, t => t.estimatedHours), logged: sum(list, t => t.loggedHours),
      }));
      return {
        columns: [{ key: 'assignee', label: 'Assignee' }, { key: 'total', label: 'Tasks' }, { key: 'open', label: 'Open' }, { key: 'completed', label: 'Completed' }, { key: 'overdue', label: 'Overdue' }, { key: 'estimated', label: 'Est. Hours' }, { key: 'logged', label: 'Logged Hours' }],
        rows,
        chart: { xKey: 'assignee', bars: [{ key: 'completed', label: 'Completed', color: CHART.teal }, { key: 'open', label: 'Open', color: CHART.primrose }, { key: 'overdue', label: 'Overdue', color: CHART.danger }] },
        summary: [
          { label: 'Tasks', value: tasks.length },
          { label: 'Overdue', value: tasks.filter(isOverdue).length },
          { label: 'Estimated vs logged', value: `${sum(tasks, t => t.estimatedHours)}h / ${sum(tasks, t => t.loggedHours)}h` },
        ],
      };
    },
  },
  {
    id: 'projects-time',
    module: 'Projects',
    title: 'Time logged by project',
    description: 'Hours from timesheets per project and approval status.',
    formula: 'Σ timesheet hours grouped by project and status.',
    entities: ['timesheets'],
    dateField: { entity: 'timesheets', field: 'date' },
    build: ({ timesheets }) => {
      const rows = [...groupCount(timesheets, 'project')].map(([project, list]) => ({
        id: project, project, entries: list.length, hours: sum(list, t => t.hours),
        approved: sum(list.filter(t => t.status === 'Approved'), t => t.hours),
        pending: sum(list.filter(t => t.status === 'Pending'), t => t.hours),
        rejected: sum(list.filter(t => t.status === 'Rejected'), t => t.hours),
      })).sort((a, b) => b.hours - a.hours);
      return {
        columns: [{ key: 'project', label: 'Project' }, { key: 'entries', label: 'Entries' }, { key: 'hours', label: 'Total Hours' }, { key: 'approved', label: 'Approved' }, { key: 'pending', label: 'Pending' }, { key: 'rejected', label: 'Rejected' }],
        rows,
        chart: { xKey: 'project', bars: [{ key: 'approved', label: 'Approved', color: CHART.teal }, { key: 'pending', label: 'Pending', color: CHART.orange }, { key: 'rejected', label: 'Rejected', color: CHART.danger }], stacked: true },
        summary: [{ label: 'Hours logged', value: `${sum(timesheets, t => t.hours)}h` }],
      };
    },
  },
  {
    id: 'projects-budget',
    module: 'Projects',
    title: 'Budget utilisation',
    description: 'Budget versus spend and progress per project.',
    formula: 'Utilisation = spent ÷ budget. Progress comes from each project record.',
    entities: ['projects'],
    dateField: { entity: 'projects', field: 'dueDate' },
    build: ({ projects }) => {
      const rows = projects.map(p => ({ id: p.id, project: p.name, status: p.status, budget: p.budget || 0, spent: p.spent || 0, utilisation: pct(p.spent || 0, p.budget || 0), progress: `${p.progress ?? 0}%` }));
      return {
        columns: [{ key: 'project', label: 'Project' }, { key: 'status', label: 'Status' }, { key: 'budget', label: 'Budget', accessor: r => `$${r.budget.toLocaleString()}` }, { key: 'spent', label: 'Spent', accessor: r => `$${r.spent.toLocaleString()}` }, { key: 'utilisation', label: 'Utilisation' }, { key: 'progress', label: 'Progress' }],
        rows,
        chart: { xKey: 'project', bars: [{ key: 'budget', label: 'Budget', color: CHART.soft }, { key: 'spent', label: 'Spent', color: CHART.teal }] },
        summary: [{ label: 'Projects', value: projects.length }, { label: 'Overall utilisation', value: pct(sum(projects, p => p.spent), sum(projects, p => p.budget)) }],
      };
    },
  },
];
