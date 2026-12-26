import React, { useState, useMemo, useEffect } from 'react';
import {
  Users, Plus, Pencil, Trash2, Mail, Phone,
  CheckSquare, ShieldCheck, UserCheck, Building2
} from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import StatCard from '../../../components/ui/StatCard';
import SearchInput from '../../../components/ui/SearchInput';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import StatusBadge from '../../../components/ui/StatusBadge';
import ProgressBar from '../../../components/ui/ProgressBar';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import Pagination from '../../../components/ui/Pagination';
import { useToast } from '../../../components/ui/Toast';
import useCollection from '../../../hooks/useCollection';
import DataTransferActions from '../../../components/data-transfer/DataTransferActions';
import useQuickAction from '../../../hooks/useQuickAction';
import useSearch from '../../../hooks/useSearch';
import usePagination from '../../../hooks/usePagination';
import { useAuth } from '../../../lib/auth';
import { api } from '../../../lib/api';
import { formatDate, generateId } from '../../../utils/format';
import { SelectDropdown, SuggestInput } from '../../sales-analytics/deals/DealFormModal';

const DEFAULT_DEPARTMENTS = [
  'Quality Assurance',
  'Audit & Compliance',
  'Quality Management',
  'Process Engineering',
];

/** Employees under a manager (records saved before this kept them as co-team members). */
const assignedEmployees = (m) => {
  if (Array.isArray(m?.employees)) return m.employees;
  return Array.isArray(m?.coMembers) ? m.coMembers : [];
};

export default function Team() {
  const [team, setTeam] = useCollection('team');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editMember, setEditMember] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const addToast = useToast();
  const { can, user } = useAuth();
  const canManageMembers = can('records.delete');
  // Everyone sees every team record; only its creator edits it (team-visible-to-all.sql).
  const isMine = (m) => !m.createdBy || m.createdBy === user?.id;
  const canListUsers = can('users.view');
  const [appEmployees, setAppEmployees] = useState([]);

  useEffect(() => {
    if (!canListUsers) return undefined;
    let live = true;
    api.get('/users')
      .then(list => {
        if (!live || !Array.isArray(list)) return;
        const active = list
          .filter(u => u.status !== 'Inactive' && u.isActive !== false && (u.fullName || '').trim())
          .sort((a, b) => a.fullName.localeCompare(b.fullName));
        setAppEmployees(active);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [canListUsers]);

  // Managers lead a team; employees are assigned under them.
  const managers = useMemo(() => appEmployees.filter(u => u.appRole === 'Manager'), [appEmployees]);
  const employeeUsers = useMemo(() => appEmployees.filter(u => u.appRole === 'Employee'), [appEmployees]);
  // Role titles already in use, offered in the Role Title list (a new one can still be typed).
  const roleTitles = useMemo(() => [...new Set([
    ...team.map(m => String(m.role || '').trim()),
    ...appEmployees.map(u => String(u.jobTitle || '').trim()),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b)), [team, appEmployees]);

  const departments = useMemo(() => {
    const extra = team.map(m => m.department).filter(d => d && !DEFAULT_DEPARTMENTS.includes(d));
    return [...DEFAULT_DEPARTMENTS, ...new Set(extra)];
  }, [team]);

  const departmentTeams = useMemo(() => {
    return departments.map(dept => {
      const members = team.filter(m => m.department === dept);
      const activeCount = members.filter(m => m.status === 'Active').length;
      return { name: dept, members, activeCount };
    });
  }, [team, departments]);

  // Search
  const { query, setQuery, filtered: searchFiltered } = useSearch(team, ['name', 'role', 'department', 'email']);

  // Filters
  const filteredTeam = useMemo(() => {
    return searchFiltered.filter(m => {
      const matchDept = departmentFilter === 'All' || m.department === departmentFilter;
      const matchStatus = statusFilter === 'All' || m.status.toLowerCase() === statusFilter.toLowerCase();
      return matchDept && matchStatus;
    });
  }, [searchFiltered, departmentFilter, statusFilter]);

  // Pagination
  const pagination = usePagination(filteredTeam, 6);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    role: '',
    department: 'Quality Assurance',
    email: '',
    phone: '',
    assignedProjects: 2,
    activeTasks: 4,
    workload: 65,
    status: 'Active',
    employees: [],
  });

  // Employee users, plus anyone already assigned who is not an employee user now.
  const employeeListFor = (form) => {
    const listed = employeeUsers.filter(u => u.fullName !== form.name);
    const extra = (form.employees || [])
      .filter(n => !listed.some(u => u.fullName === n))
      .map(n => ({ fullName: n }));
    return [...listed, ...extra];
  };

  const handleOpenAdd = () => {
    if (!canManageMembers) return;
    setEditMember(null);
    setFormData({
      name: '',
      role: '',
      department: 'Quality Assurance',
      email: '',
      phone: '',
      assignedProjects: 1,
      activeTasks: 2,
      workload: 50,
      status: 'Active',
      employees: [],
    });
    setModalOpen(true);
  };

  // Quick Create menu / command palette open this form via ?action=new
  useQuickAction('new', handleOpenAdd);

  const handleOpenEdit = (m) => {
    setEditMember(m);
    setFormData({
      ...m,
      employees: assignedEmployees(m),
    });
    setModalOpen(true);
  };

  const handleSelectEmployee = (selectedName) => {
    const matched = appEmployees.find(u => u.fullName === selectedName);
    setFormData(prev => ({
      ...prev,
      name: selectedName,
      role: matched?.jobTitle || prev.role,
      email: matched?.email || prev.email,
      phone: matched?.phone || prev.phone,
      employees: (prev.employees || []).filter(n => n !== selectedName),
    }));
  };

  const toggleEmployee = (memberName) => {
    setFormData(prev => {
      const current = Array.isArray(prev.employees) ? prev.employees : [];
      const exists = current.includes(memberName);
      return {
        ...prev,
        employees: exists ? current.filter(n => n !== memberName) : [...current, memberName],
      };
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!editMember && !canManageMembers) return;
    const initials = formData.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'TM';

    if (editMember) {
      setTeam(prev =>
        prev.map(m =>
          m.id === editMember.id
            ? {
                ...formData,
                avatar: initials,
                assignedProjects: Number(formData.assignedProjects),
                activeTasks: Number(formData.activeTasks),
                workload: Number(formData.workload),
              }
            : m
        )
      );
      addToast('Team member profile updated!', 'success');
    } else {
      const newMember = {
        id: `team-${generateId()}`,
        ...formData,
        avatar: initials,
        color: 'bg-primary text-primary-ink',
        joinedDate: new Date().toISOString().split('T')[0],
        assignedProjects: Number(formData.assignedProjects),
        activeTasks: Number(formData.activeTasks),
        workload: Number(formData.workload),
      };
      setTeam(prev => [newMember, ...prev]);
      addToast('New team member added!', 'success');
    }
    setModalOpen(false);
  };

  const handleDelete = () => {
    if (!canManageMembers || !deleteConfirm) return;
    setTeam(prev => prev.filter(m => m.id !== deleteConfirm.id));
    addToast(`Team member "${deleteConfirm.name}" removed.`, 'success');
    setDeleteConfirm(null);
  };

  // KPIs
  const activeMembers = team.filter(m => m.status === 'Active').length;
  const avgWorkload = team.length ? Math.round(team.reduce((acc, m) => acc + (m.workload || 0), 0) / team.length) : 0;
  const totalTasksUnderway = team.reduce((acc, m) => acc + (m.activeTasks || 0), 0);

  return (
    <div>
      <PageHeader
        title="Team"
        subtitle="Manage lead auditors, compliance engineers, and quality assurance specialists."
        breadcrumbs={[
          { label: 'Project Management', href: '/projects' },
          { label: 'Team' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <DataTransferActions entityType="team" records={team} setRecords={setTeam} filtered={filteredTeam} exportOnly={!canManageMembers} />
            {canManageMembers && (
              <button onClick={handleOpenAdd} className="btn-primary">
                <Plus size={16} /> Add Team Member
              </button>
            )}
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Total Staff"
          value={team.length}
          subtitle="Consulting personnel"
          icon={Users}
          iconColor="bg-primary-100 text-brand"
        />
        <StatCard
          title="Active on Engagements"
          value={activeMembers}
          subtitle="Currently deployed"
          icon={UserCheck}
          iconColor="bg-success/10 text-success"
        />
        <StatCard
          title="Avg Team Workload"
          value={`${avgWorkload}%`}
          subtitle="Capacity utilization"
          icon={ShieldCheck}
          iconColor="bg-info/10 text-info"
        />
        <StatCard
          title="Active Deliverables"
          value={totalTasksUnderway}
          subtitle="Total assigned tasks"
          icon={CheckSquare}
          iconColor="bg-accent/10 text-accent"
        />
      </div>

      {/* Teams by Department */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Building2 size={17} className="text-brand" />
            <h2 className="text-sm font-bold text-gray-900">Teams by Department</h2>
          </div>
          {departmentFilter !== 'All' && (
            <button
              type="button"
              onClick={() => setDepartmentFilter('All')}
              className="text-xs font-medium text-brand hover:underline"
            >
              Show all departments
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {departmentTeams.map(dept => {
            const isSelected = departmentFilter === dept.name;
            return (
              <button
                key={dept.name}
                type="button"
                onClick={() => setDepartmentFilter(isSelected ? 'All' : dept.name)}
                className={`card p-4 text-left transition-all duration-150 hover:shadow-card-hover ${
                  isSelected ? 'ring-2 ring-brand border-brand' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-gray-900">{dept.name}</h3>
                    <p className="text-2xs text-gray-500 mt-0.5">
                      {dept.members.length} {dept.members.length === 1 ? 'member' : 'members'} · {dept.activeCount} active
                    </p>
                  </div>
                </div>
                {dept.members.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">No members assigned</p>
                ) : (
                  <ul className="space-y-2">
                    {dept.members.map(member => (
                      <li key={member.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-6 h-6 rounded-full flex items-center justify-center text-2xs font-bold shrink-0 ${member.color || 'bg-primary text-primary-ink'}`}>
                            {member.avatar || 'TM'}
                          </span>
                          <div className="min-w-0">
                            <p className="font-medium text-gray-800 truncate">{member.name}</p>
                            <p className="text-2xs text-gray-400 truncate">{member.role}</p>
                          </div>
                        </div>
                        <StatusBadge status={member.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters and Search */}
      <div className="card p-4 mb-6">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="w-full sm:w-80">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search member name, role, email..."
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <FilterDropdown
              value={departmentFilter}
              onChange={setDepartmentFilter}
              options={[
                { value: 'All', label: 'All Departments' },
                ...departments.map(d => ({ value: d, label: d })),
              ]}
            />
            <FilterDropdown
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'All', label: 'All Statuses' },
                { value: 'Active', label: 'Active' },
                { value: 'On Leave', label: 'On Leave' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Team Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mb-6">
        {pagination.paginatedData.map(member => {
          let workloadColor = 'bg-success';
          if (member.workload > 85) workloadColor = 'bg-danger';
          else if (member.workload > 70) workloadColor = 'bg-warning';

          return (
            <div
              key={member.id}
              className="card hover:shadow-card-hover transition-all duration-200 flex flex-col justify-between"
            >
              <div className="p-5">
                <div className="flex items-start justify-between gap-2 mb-4">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center font-bold text-base shadow-sm ${member.color || 'bg-primary text-primary-ink'}`}>
                      {member.avatar || 'TM'}
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-gray-900">{member.name}</h3>
                      <p className="text-xs text-gray-500 font-medium">{member.role}</p>
                    </div>
                  </div>
                  <StatusBadge status={member.status} />
                </div>

                <div className="mb-3">
                  <span className="badge-secondary text-2xs uppercase tracking-wide font-semibold">
                    {member.department}
                  </span>
                </div>

                {/* Contact info */}
                <div className="space-y-1.5 py-3 border-y border-gray-100 text-xs">
                  <div className="flex items-center gap-2 text-gray-600">
                    <Mail size={13} className="text-gray-400 shrink-0" />
                    <span className="truncate">{member.email}</span>
                  </div>
                  <div className="flex items-center gap-2 text-gray-600">
                    <Phone size={13} className="text-gray-400 shrink-0" />
                    <span>{member.phone}</span>
                  </div>
                </div>

                {/* Workload */}
                <div className="mt-3.5">
                  <div className="flex justify-between items-center text-xs mb-1">
                    <span className="text-gray-500 font-medium">Workload Capacity</span>
                    <span className="font-semibold text-gray-800">{member.workload}%</span>
                  </div>
                  <ProgressBar value={member.workload} color={workloadColor} size="sm" showLabel={false} />
                </div>

                {/* Assigned stats */}
                <div className="grid grid-cols-2 gap-2 mt-4 bg-gray-50/70 p-3 rounded-lg border border-gray-100 text-center">
                  <div>
                    <span className="text-2xs text-gray-400 uppercase tracking-wide block">Projects</span>
                    <span className="text-sm font-bold text-gray-800">{member.assignedProjects} Assigned</span>
                  </div>
                  <div>
                    <span className="text-2xs text-gray-400 uppercase tracking-wide block">Active Tasks</span>
                    <span className="text-sm font-bold text-brand">{member.activeTasks} Tasks</span>
                  </div>
                </div>

                {assignedEmployees(member).length > 0 && (
                  <div className="mt-3 pt-3 border-t border-gray-100">
                    <span className="text-2xs text-gray-400 uppercase tracking-wide block mb-1.5">Assigned Employees</span>
                    <div className="flex flex-wrap gap-1.5">
                      {assignedEmployees(member).map(name => (
                        <span key={name} className="badge-secondary text-2xs font-medium">
                          {name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Card Footer */}
              <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/30 flex items-center justify-between">
                <span className="text-2xs text-gray-400">
                  Joined {formatDate(member.joinedDate)}
                </span>
                <div className="flex items-center gap-1">
                  {isMine(member) && <button
                    onClick={() => handleOpenEdit(member)}
                    className="p-1.5 text-gray-500 hover:text-info hover:bg-gray-100 rounded-lg transition-colors"
                    title="Edit Member"
                  >
                    <Pencil size={15} />
                  </button>}
                  {canManageMembers && isMine(member) && (
                    <button
                      onClick={() => setDeleteConfirm(member)}
                      className="p-1.5 text-gray-500 hover:text-danger hover:bg-gray-100 rounded-lg transition-colors"
                      title="Remove Member"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pagination */}
      <Pagination
        currentPage={pagination.currentPage}
        totalPages={pagination.totalPages}
        onPageChange={pagination.goToPage}
        totalItems={pagination.totalItems}
        startIndex={pagination.startIndex}
        endIndex={pagination.endIndex}
      />

      {/* Add / Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editMember ? 'Edit Team Member Profile' : 'Add Team Member'}
        size="md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" form="team-submit-form" className="btn-primary">
              {editMember ? 'Save Changes' : 'Add Member'}
            </button>
          </>
        }
      >
        <form id="team-submit-form" onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="team-field-1" className="form-label">Manager *</label>
            <SelectDropdown
              id="team-field-1"
              value={formData.name}
              onChange={handleSelectEmployee}
              // A name saved earlier that is not a manager now stays selected until changed.
              options={['', ...new Set([...(formData.name ? [formData.name] : []), ...managers.map(u => u.fullName)])]}
              emptyLabel="Select a manager..."
            />
            {!managers.length && <p className="text-2xs text-gray-500 mt-1">No users have the Manager role yet. Set roles on the Users page.</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="team-field-2" className="form-label">Role Title</label>
              <SuggestInput id="team-field-2"
                value={formData.role || ''}
                onChange={(v) => setFormData({ ...formData, role: v })}
                options={roleTitles}
                placeholder="Choose or type a role title"
              />
            </div>
            <div>
              <label htmlFor="team-field-3" className="form-label">Department</label>
              <select id="team-field-3"
                className="form-select"
                value={formData.department}
                onChange={(e) => setFormData({ ...formData, department: e.target.value })}
              >
                <option value="Quality Assurance">Quality Assurance</option>
                <option value="Audit & Compliance">Audit & Compliance</option>
                <option value="Quality Management">Quality Management</option>
                <option value="Process Engineering">Process Engineering</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="team-field-4" className="form-label">Email Address</label>
              <input id="team-field-4"
                type="email"
                className="form-input"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="name@meridian.com"
              />
            </div>
            <div>
              <label htmlFor="team-field-5" className="form-label">Phone Number</label>
              <input id="team-field-5"
                type="text"
                className="form-input"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="+92 300 1234567"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="form-label mb-0">Assigned Employees</span>
              {(formData.employees || []).length > 0 && (
                <button
                  type="button"
                  onClick={() => setFormData(prev => ({ ...prev, employees: [] }))}
                  className="text-2xs text-brand hover:underline"
                >
                  Clear ({formData.employees.length})
                </button>
              )}
            </div>
            <div className="border border-gray-200 rounded-lg max-h-40 overflow-y-auto p-2 space-y-1 bg-gray-50/40">
              {employeeListFor(formData).length === 0 ? (
                <p className="text-xs text-gray-400 py-1 px-1">No users have the Employee role yet.</p>
              ) : (
                employeeListFor(formData)
                  .map(u => {
                    const checked = (formData.employees || []).includes(u.fullName);
                    return (
                      <label
                        key={u.id || u.email || u.fullName}
                        className="flex items-center gap-2 px-2 py-1 rounded hover:bg-gray-100 cursor-pointer text-xs text-gray-700"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEmployee(u.fullName)}
                          className="rounded border-gray-300 text-brand focus:ring-brand"
                        />
                        <span className="font-medium truncate">{u.fullName}</span>
                        {u.jobTitle && <span className="text-2xs text-gray-400 truncate">({u.jobTitle})</span>}
                      </label>
                    );
                  })
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="team-field-6" className="form-label">Assigned Projects</label>
              <input id="team-field-6"
                type="number"
                min="0"
                className="form-input"
                value={formData.assignedProjects}
                onChange={(e) => setFormData({ ...formData, assignedProjects: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="team-field-7" className="form-label">Active Tasks</label>
              <input id="team-field-7"
                type="number"
                min="0"
                className="form-input"
                value={formData.activeTasks}
                onChange={(e) => setFormData({ ...formData, activeTasks: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="team-field-8" className="form-label">Workload (%)</label>
              <input id="team-field-8"
                type="number"
                min="0"
                max="100"
                className="form-input"
                value={formData.workload}
                onChange={(e) => setFormData({ ...formData, workload: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label htmlFor="team-field-9" className="form-label">Status</label>
            <select id="team-field-9"
              className="form-select"
              value={formData.status}
              onChange={(e) => setFormData({ ...formData, status: e.target.value })}
            >
              <option value="Active">Active</option>
              <option value="On Leave">On Leave</option>
            </select>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation */}
      {canManageMembers && (
        <ConfirmDialog
          isOpen={!!deleteConfirm}
          onClose={() => setDeleteConfirm(null)}
          onConfirm={handleDelete}
          title="Remove Team Member"
          message={`Are you sure you want to remove ${deleteConfirm?.name} from active staff?`}
        />
      )}
    </div>
  );
}
