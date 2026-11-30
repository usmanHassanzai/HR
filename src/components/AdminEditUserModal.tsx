import { useMemo, useState } from 'react';
import { Pencil, Loader2, CheckCircle, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Profile, UserRole, WorkMode, roleNeedsDepartment, roleNeedsJobTitle, roleNeedsReportsTo } from '../utils/kpiHelpers';
import { Department } from '../utils/departmentHelpers';
import { WORK_MODE_OPTIONS, normalizeWorkMode } from '../utils/workModeHelpers';

interface AdminEditUserModalProps {
  user: Profile;
  currentAdminId: string;
  departments: Department[];
  allUsers: Profile[];
  onClose: () => void;
  onSaved: () => void;
}

function rpcErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  return fallback;
}

function supervisorLabel(m: Profile, departments: Department[]): string {
  const dept = departments.find((d) => d.id === m.department_id)?.name;
  if (m.role === 'admin') return `${m.full_name} — Admin`;
  if (m.role === 'hr') return `${m.full_name} — HR`;
  if (dept) return `${m.full_name} — Manager · ${dept}`;
  return `${m.full_name} — Manager`;
}

export default function AdminEditUserModal({
  user,
  currentAdminId,
  departments,
  allUsers,
  onClose,
  onSaved,
}: AdminEditUserModalProps) {
  const [email, setEmail] = useState(user.email);
  const [fullName, setFullName] = useState(user.full_name);
  const [role, setRole] = useState<UserRole>(user.role);
  const [departmentId, setDepartmentId] = useState(user.department_id ?? '');
  const [managerId, setManagerId] = useState(user.manager_id ?? '');
  const [jobTitle, setJobTitle] = useState(user.job_title ?? '');
  const [workMode, setWorkMode] = useState<WorkMode>(normalizeWorkMode(user.work_mode));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const isSelf = user.id === currentAdminId;

  const supervisors = useMemo(() => {
    const rank = (r: UserRole) => (r === 'admin' ? 0 : r === 'hr' ? 1 : 2);
    return allUsers
      .filter((m) => {
        if (m.id === user.id) return false;
        if (role === 'hr') return m.role === 'admin';
        return (
          m.role === 'admin' ||
          m.role === 'hr' ||
          (m.role === 'manager' && !!departmentId && m.department_id === departmentId)
        );
      })
      .sort((a, b) => {
        const byRole = rank(a.role) - rank(b.role);
        if (byRole !== 0) return byRole;
        return a.full_name.localeCompare(b.full_name);
      });
  }, [allUsers, user.id, departmentId, role]);

  const editDeptName = departments.find((d) => d.id === departmentId)?.name ?? '';
  const staleSupervisor =
    managerId && !supervisors.some((m) => m.id === managerId)
      ? allUsers.find((m) => m.id === managerId)
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const name = fullName.trim();
    const nextEmail = email.trim().toLowerCase();
    if (!name) {
      setError('Full name is required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (roleNeedsDepartment(role) && !departmentId) {
      setError('Select a department. Employees and managers cannot be saved without one.');
      return;
    }
    if (role === 'hr' && !managerId) {
      setError('HR must report to a company admin.');
      return;
    }
    if (isSelf && role !== 'admin' && role !== 'hr') {
      setError('You cannot remove your own admin/HR role.');
      return;
    }

    setLoading(true);
    try {
      if (nextEmail !== user.email.trim().toLowerCase()) {
        const { error: emailError } = await supabase.rpc('admin_update_user_email', {
          p_user_id: user.id,
          p_email: nextEmail,
        });
        if (emailError) throw emailError;
      }

      const { error: updateError } = await supabase.rpc('admin_update_user_account', {
        p_user_id: user.id,
        p_full_name: name,
        p_role: role,
        p_department_id: roleNeedsDepartment(role) ? departmentId || null : null,
        p_manager_id: roleNeedsReportsTo(role) ? managerId || null : null,
        p_job_title: roleNeedsJobTitle(role) ? jobTitle.trim() || null : null,
      });
      if (updateError) throw updateError;

      if (role === 'employee' || role === 'manager' || role === 'hr') {
        const { error: modeErr } = await supabase.rpc('set_user_work_mode', {
          p_user_id: user.id,
          p_work_mode: workMode,
        });
        if (modeErr) throw modeErr;
      }

      setSuccess(true);
      onSaved();
    } catch (err: unknown) {
      setError(rpcErrorMessage(err, 'Failed to update user.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ backdropFilter: 'blur(4px)' }}>
      <div className="glass-panel modal-panel admin-edit-user-modal" style={{ maxWidth: 460 }}>
        <div className="admin-edit-user-modal__head">
          <div className="admin-edit-user-modal__title-row">
            <div className="admin-edit-user-modal__icon" aria-hidden>
              <Pencil size={16} color="white" />
            </div>
            <div className="admin-edit-user-modal__titles">
              <h3>Edit person</h3>
              <p>
                Update the login email, role, and team placement for <strong>{user.full_name}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            className="scorr-dialog-close"
            onClick={onClose}
            aria-label="Close"
            title="Close"
          >
            ×
          </button>
        </div>

        {success ? (
          <div style={{ textAlign: 'center', padding: '1rem 0' }}>
            <CheckCircle size={42} style={{ color: 'var(--color-success)', marginBottom: '0.75rem' }} />
            <h4 style={{ marginBottom: '0.5rem' }}>Account updated</h4>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
              Changes for <strong>{fullName.trim() || user.full_name}</strong> are saved.
            </p>
            <button type="button" className="btn btn-primary" onClick={onClose} style={{ width: '100%' }}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {error && (
              <div
                style={{
                  display: 'flex',
                  gap: '0.45rem',
                  alignItems: 'flex-start',
                  color: 'var(--color-danger)',
                  fontSize: '0.85rem',
                }}
              >
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{error}</span>
              </div>
            )}

            <div className="form-group" style={{ margin: 0 }}>
              <label htmlFor="edit-user-email">Email *</label>
              <input
                id="edit-user-email"
                className="input-field"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="off"
              />
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                They sign in with this email. The password stays the same.
              </span>
            </div>

            <div className="form-group" style={{ margin: 0 }}>
              <label>Full name *</label>
              <input
                className="input-field"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                placeholder="Full name"
              />
            </div>

            <div className="form-group" style={{ margin: 0 }}>
              <label>Role *</label>
              <select
                className="input-field"
                value={role}
                onChange={(e) => {
                  const next = e.target.value as UserRole;
                  setRole(next);
                  if (next === 'admin') {
                    setDepartmentId('');
                    setManagerId('');
                    setJobTitle('');
                  } else if (next === 'hr') {
                    setDepartmentId('');
                    const current = allUsers.find((m) => m.id === managerId);
                    if (!current || current.role !== 'admin') setManagerId('');
                  }
                }}
                disabled={isSelf}
              >
                <option value="employee">Employee</option>
                <option value="manager">Manager</option>
                <option value="hr">HR (reports to admin)</option>
                <option value="admin">Admin</option>
              </select>
              {isSelf && (
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  You cannot change your own role.
                </span>
              )}
            </div>

            {roleNeedsJobTitle(role) && (
              <div className="form-group" style={{ margin: 0 }}>
                <label>
                  {role === 'hr'
                    ? 'HR job title'
                    : role === 'manager'
                      ? 'Manager type / job title'
                      : 'Employee type / job title'}
                </label>
                <input
                  className="input-field"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder={
                    role === 'hr'
                      ? 'e.g. HR Manager, People Operations'
                      : role === 'manager'
                        ? 'e.g. Sales Manager, Engineering Lead'
                        : 'e.g. Software Engineer, Accountant'
                  }
                />
              </div>
            )}

            {roleNeedsDepartment(role) && (
              <div className="form-group" style={{ margin: 0 }}>
                <label>Department *</label>
                <select
                  className="input-field"
                  value={departmentId}
                  onChange={(e) => {
                    const nextDept = e.target.value;
                    setDepartmentId(nextDept);
                    const current = allUsers.find((m) => m.id === managerId);
                    const keep =
                      !!current &&
                      (current.role === 'admin' ||
                        current.role === 'hr' ||
                        (current.role === 'manager' && current.department_id === nextDept));
                    if (!keep) setManagerId('');
                  }}
                  required
                >
                  <option value="">— Select department —</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(role === 'employee' || role === 'manager' || role === 'hr') && (
              <div className="form-group" style={{ margin: 0 }}>
                <label>Work location</label>
                <select
                  className="input-field"
                  value={workMode}
                  onChange={(e) => setWorkMode(e.target.value as WorkMode)}
                >
                  {WORK_MODE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
            )}

            {roleNeedsReportsTo(role) && (
              <div className="form-group" style={{ margin: 0 }}>
                <label>{role === 'hr' ? 'Reports to (admin) *' : 'Reports to'}</label>
                <select
                  className="input-field"
                  value={managerId}
                  onChange={(e) => setManagerId(e.target.value)}
                  required={role === 'hr'}
                >
                  <option value="">{role === 'hr' ? '— Select admin —' : '— Unassigned —'}</option>
                  {staleSupervisor && role !== 'hr' && (
                    <option value={staleSupervisor.id}>
                      {supervisorLabel(staleSupervisor, departments)} (other department)
                    </option>
                  )}
                  {supervisors.filter((m) => m.role === 'admin').length > 0 && (
                    <optgroup label="Admins">
                      {supervisors
                        .filter((m) => m.role === 'admin')
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {supervisorLabel(m, departments)}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {role !== 'hr' && supervisors.filter((m) => m.role === 'hr').length > 0 && (
                    <optgroup label="HR">
                      {supervisors
                        .filter((m) => m.role === 'hr')
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {supervisorLabel(m, departments)}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {role !== 'hr' && supervisors.filter((m) => m.role === 'manager').length > 0 && (
                    <optgroup label={editDeptName ? `Managers · ${editDeptName}` : 'Department manager'}>
                      {supervisors
                        .filter((m) => m.role === 'manager')
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {supervisorLabel(m, departments)}
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.35rem' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose} style={{ flex: 1 }} disabled={loading}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={loading}>
                {loading ? <Loader2 size={16} className="spin-icon" /> : 'Save changes'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
