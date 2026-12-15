import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  createNotice,
  getManagedNotices,
  getNoticeManagementOptions,
  updateNotice,
  updateNoticeStatus,
} from '../services/noticeService';
import '../styles/NoticeManagement.css';

const todayLocal = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
};

const toDateInput = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

const toDateTimeLocal = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

const newForm = () => ({
  title: '',
  content: '',
  category: 'general',
  priority: 'normal',
  status: 'draft',
  audience_type: 'everyone',
  audience_ids: [],
  effective_date: todayLocal(),
  expires_at: '',
  publish_at: '',
  is_pinned: false,
});

const statusText = (status) => ({
  published: 'Published',
  draft: 'Draft',
  archived: 'Archived',
}[status] || status || 'Unknown');

const NoticeManagement = () => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(newForm);
  const [editingId, setEditingId] = useState(null);
  const [formVisible, setFormVisible] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [targetSearch, setTargetSearch] = useState('');
  const [savingError, setSavingError] = useState('');

  const { data: notices = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['noticeManagement'],
    queryFn: getManagedNotices,
    staleTime: 30 * 1000,
  });

  const { data: options = { roles: [], departments: [], users: [] }, isLoading: optionsLoading } = useQuery({
    queryKey: ['noticeManagementOptions'],
    queryFn: getNoticeManagementOptions,
    staleTime: 5 * 60 * 1000,
  });

  const refreshNotices = () => {
    queryClient.invalidateQueries({ queryKey: ['noticeManagement'] });
    queryClient.invalidateQueries({ queryKey: ['activeNotices'] });
  };

  const saveMutation = useMutation({
    mutationFn: ({ id, payload }) => id
      ? updateNotice({ id, payload })
      : createNotice(payload),
    onSuccess: () => {
      refreshNotices();
      toast.success(editingId ? 'Notice updated' : 'Notice created');
      setForm(newForm());
      setEditingId(null);
      setFormVisible(false);
      setSavingError('');
    },
    onError: (error) => {
      const message = error?.response?.data?.message || error?.message || 'Could not save notice';
      setSavingError(message);
    },
  });

  const statusMutation = useMutation({
    mutationFn: updateNoticeStatus,
    onSuccess: () => {
      refreshNotices();
      toast.success('Notice status updated');
    },
    onError: (error) => toast.error(error?.response?.data?.message || 'Could not update notice status'),
  });

  const filteredNotices = useMemo(() => {
    const term = search.trim().toLowerCase();
    return notices.filter((notice) => {
      const matchesStatus = statusFilter === 'all' || notice.status === statusFilter;
      const matchesSearch = !term ||
        String(notice.title || '').toLowerCase().includes(term) ||
        String(notice.content || '').toLowerCase().includes(term) ||
        String(notice.reference_no || '').toLowerCase().includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [notices, search, statusFilter]);

  const counts = useMemo(() => ({
    total: notices.length,
    published: notices.filter((notice) => notice.status === 'published' && notice.is_active).length,
    drafts: notices.filter((notice) => notice.status === 'draft').length,
    archived: notices.filter((notice) => notice.status === 'archived').length,
  }), [notices]);

  const targetOptions = useMemo(() => {
    if (form.audience_type === 'roles') {
      return (options.roles || []).map((role) => ({
        value: String(role.id),
        label: role.name,
      }));
    }
    if (form.audience_type === 'departments') {
      return (options.departments || []).map((name) => ({ value: name, label: name }));
    }
    if (form.audience_type === 'users') {
      return (options.users || []).map((user) => ({
        value: String(user.id),
        label: String(user.full_name || 'Unnamed') + (user.employee_id ? ' · ' + user.employee_id : ''),
      }));
    }
    return [];
  }, [form.audience_type, options]);

  const visibleTargetOptions = useMemo(() => {
    const term = targetSearch.trim().toLowerCase();
    return term
      ? targetOptions.filter((option) => option.label.toLowerCase().includes(term))
      : targetOptions;
  }, [targetOptions, targetSearch]);

  const updateField = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const openCreateForm = () => {
    setEditingId(null);
    setForm(newForm());
    setSavingError('');
    setTargetSearch('');
    setFormVisible(true);
  };

  const openEditForm = (notice) => {
    setEditingId(notice.id);
    setForm({
      title: notice.title || '',
      content: notice.content || '',
      category: notice.category || 'general',
      priority: notice.priority || 'normal',
      status: notice.status || (notice.is_active ? 'published' : 'draft'),
      audience_type: notice.audience_type || 'everyone',
      audience_ids: Array.isArray(notice.audience_ids) ? notice.audience_ids.map(String) : [],
      effective_date: notice.effective_date ? toDateInput(notice.effective_date) : todayLocal(),
      expires_at: notice.expires_at ? toDateInput(notice.expires_at) : '',
      publish_at: toDateTimeLocal(notice.publish_at),
      is_pinned: Boolean(notice.is_pinned),
    });
    setSavingError('');
    setTargetSearch('');
    setFormVisible(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    setSavingError('');
    if (form.audience_type !== 'everyone' && form.audience_ids.length === 0) {
      setSavingError('Select at least one audience target.');
      return;
    }
    const payload = {
      ...form,
      publish_at: form.publish_at ? new Date(form.publish_at).toISOString() : null,
    };
    saveMutation.mutate({ id: editingId, payload });
  };

  const handleStatus = (notice, status) => {
    statusMutation.mutate({ id: notice.id, status });
  };

  const cancelForm = () => {
    setFormVisible(false);
    setEditingId(null);
    setForm(newForm());
    setSavingError('');
  };

  return (
    <div className="notice-management-page">
      <header className="nm-page-header">
        <div>
          <p className="nm-eyebrow">COMMUNICATION CENTER</p>
          <h1>Notice Management</h1>
          <p className="nm-page-subtitle">Create, schedule and manage announcements shown on employee dashboards.</p>
        </div>
        <button type="button" className="nm-primary-btn" onClick={openCreateForm}>
          <i className="fas fa-plus" aria-hidden="true"></i> Create notice
        </button>
      </header>

      <section className="nm-stats" aria-label="Notice summary">
        <div className="nm-stat-card"><span>Total notices</span><strong>{counts.total}</strong></div>
        <div className="nm-stat-card is-published"><span>Published</span><strong>{counts.published}</strong></div>
        <div className="nm-stat-card is-draft"><span>Drafts</span><strong>{counts.drafts}</strong></div>
        <div className="nm-stat-card is-archived"><span>Archived</span><strong>{counts.archived}</strong></div>
      </section>

      {formVisible && (
        <section className="nm-form-card">
          <div className="nm-section-heading">
            <div>
              <p className="nm-eyebrow">{editingId ? 'UPDATE ANNOUNCEMENT' : 'NEW ANNOUNCEMENT'}</p>
              <h2>{editingId ? 'Edit notice' : 'Create notice'}</h2>
            </div>
            <button type="button" className="nm-close-btn" onClick={cancelForm} aria-label="Close notice form">
              <i className="fas fa-times" aria-hidden="true"></i>
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="nm-form-grid">
              <label className="nm-field nm-field-wide">
                <span>Notice title <b>*</b></span>
                <input
                  type="text"
                  maxLength={200}
                  value={form.title}
                  onChange={(event) => updateField('title', event.target.value)}
                  placeholder="Enter a clear notice title"
                  required
                />
              </label>

              <label className="nm-field">
                <span>Category</span>
                <select value={form.category} onChange={(event) => updateField('category', event.target.value)}>
                  <option value="general">General</option>
                  <option value="it_security">IT & Security</option>
                  <option value="operations">Operations</option>
                  <option value="policy">Policy</option>
                  <option value="hr">Human Resources</option>
                  <option value="billing">Billing</option>
                </select>
              </label>

              <label className="nm-field">
                <span>Priority</span>
                <select value={form.priority} onChange={(event) => updateField('priority', event.target.value)}>
                  <option value="normal">Normal</option>
                  <option value="important">Important</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>

              <label className="nm-field nm-field-wide">
                <span>Notice details <b>*</b></span>
                <textarea
                  rows={6}
                  maxLength={20000}
                  value={form.content}
                  onChange={(event) => updateField('content', event.target.value)}
                  placeholder="Write the complete notice..."
                  required
                />
                <small>{form.content.length.toLocaleString()} / 20,000 characters</small>
              </label>

              <label className="nm-field">
                <span>Audience</span>
                <select
                  value={form.audience_type}
                  onChange={(event) => {
                    updateField('audience_type', event.target.value);
                    updateField('audience_ids', []);
                    setTargetSearch('');
                  }}
                >
                  <option value="everyone">Everyone</option>
                  <option value="roles">Selected roles</option>
                  <option value="departments">Selected departments</option>
                  <option value="users">Selected employees</option>
                </select>
              </label>

              <div className="nm-field">
                <span>Publishing status</span>
                <select value={form.status} onChange={(event) => updateField('status', event.target.value)}>
                  <option value="draft">Save as draft</option>
                  <option value="published">Publish / schedule</option>
                  <option value="archived">Archived</option>
                </select>
              </div>

              {form.audience_type !== 'everyone' && (
                <div className="nm-field nm-field-wide">
                  <span>
                    Select {form.audience_type === 'roles' ? 'roles' : form.audience_type === 'departments' ? 'departments' : 'employees'}
                    <b> *</b>
                  </span>
                  <input
                    type="search"
                    className="nm-target-search"
                    value={targetSearch}
                    onChange={(event) => setTargetSearch(event.target.value)}
                    placeholder="Search available targets"
                  />
                  <select
                    className="nm-multi-select"
                    multiple
                    size={Math.min(6, Math.max(3, visibleTargetOptions.length))}
                    value={form.audience_ids}
                    onChange={(event) => {
                      const visibleIds = new Set(visibleTargetOptions.map((option) => option.value));
                      const selectedVisibleIds = Array.from(
                        event.target.selectedOptions,
                        (option) => option.value,
                      );
                      const preservedHiddenIds = form.audience_ids.filter((id) => !visibleIds.has(id));
                      updateField('audience_ids', [...new Set([...preservedHiddenIds, ...selectedVisibleIds])]);
                    }}
                    disabled={optionsLoading}
                    aria-label="Select audience targets"
                  >
                    {visibleTargetOptions.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                  <small>
                    {optionsLoading ? 'Loading available targets…' : form.audience_ids.length + ' selected. Use Ctrl (Windows) or Command (Mac) to select multiple items.'}
                  </small>
                </div>
              )}

              <label className="nm-field">
                <span>Effective from</span>
                <input type="date" value={form.effective_date} onChange={(event) => updateField('effective_date', event.target.value)} />
              </label>

              <label className="nm-field">
                <span>Expiry date (optional)</span>
                <input type="date" value={form.expires_at} min={form.effective_date || undefined} onChange={(event) => updateField('expires_at', event.target.value)} />
              </label>

              <label className="nm-field">
                <span>Publish at (optional)</span>
                <input type="datetime-local" value={form.publish_at} onChange={(event) => updateField('publish_at', event.target.value)} />
                <small>Leave empty to publish as soon as the status is Published and the effective date is reached.</small>
              </label>

              <label className="nm-pin-control">
                <input type="checkbox" checked={form.is_pinned} onChange={(event) => updateField('is_pinned', event.target.checked)} />
                <span><strong>Pin this notice</strong><small>Keep it above other notices on dashboards.</small></span>
              </label>
            </div>

            {savingError && <div className="nm-error-message" role="alert">{savingError}</div>}

            <div className="nm-form-actions">
              <button type="button" className="nm-secondary-btn" onClick={cancelForm}>Cancel</button>
              <button type="submit" className="nm-primary-btn" disabled={saveMutation.isPending}>
                <i className={'fas fa-' + (saveMutation.isPending ? 'spinner fa-spin' : 'floppy-disk')} aria-hidden="true"></i>
                {saveMutation.isPending ? 'Saving…' : editingId ? 'Save changes' : 'Save notice'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="nm-list-card">
        <div className="nm-list-heading">
          <div>
            <p className="nm-eyebrow">NOTICE LIBRARY</p>
            <h2>All notices</h2>
          </div>
          <button type="button" className="nm-icon-btn" onClick={() => refetch()} title="Refresh notices" aria-label="Refresh notices">
            <i className="fas fa-rotate" aria-hidden="true"></i>
          </button>
        </div>

        <div className="nm-filters">
          <label className="nm-search-field">
            <i className="fas fa-search" aria-hidden="true"></i>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title, content or reference…" />
          </label>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status">
            <option value="all">All statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        {isLoading ? (
          <div className="nm-empty-state"><i className="fas fa-spinner fa-spin" aria-hidden="true"></i> Loading notices…</div>
        ) : isError ? (
          <div className="nm-empty-state is-error" role="alert">
            Could not load notices. <button type="button" onClick={() => refetch()}>Try again</button>
          </div>
        ) : filteredNotices.length === 0 ? (
          <div className="nm-empty-state">
            <i className="far fa-bell-slash" aria-hidden="true"></i>
            <strong>No notices found</strong>
            <span>{search || statusFilter !== 'all' ? 'Try changing your search or filter.' : 'Create the first notice to share an update with your team.'}</span>
          </div>
        ) : (
          <div className="nm-table-wrap">
            <table className="nm-table">
              <thead>
                <tr>
                  <th>Notice</th>
                  <th>Audience</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredNotices.map((notice) => {
                  const audienceCount = Array.isArray(notice.audience_ids) ? notice.audience_ids.length : 0;
                  const audienceText = notice.audience_type === 'everyone'
                    ? 'Everyone'
                    : String(notice.audience_type || 'everyone') + ' · ' + audienceCount;
                  return (
                    <tr key={notice.id}>
                      <td>
                        <div className="nm-notice-title">
                          {notice.is_pinned && <i className="fas fa-thumbtack" title="Pinned" aria-label="Pinned"></i>}
                          <strong>{notice.title}</strong>
                        </div>
                        <small className="nm-reference">{notice.reference_no || ('Notice #' + notice.id)} · {String(notice.category || 'general').replace(/_/g, ' ')}</small>
                      </td>
                      <td><span className="nm-audience-text">{audienceText}</span></td>
                      <td><span className={'nm-priority-badge priority-' + (notice.priority || 'normal')}>{notice.priority || 'normal'}</span></td>
                      <td><span className={'nm-status-badge status-' + (notice.status || (notice.is_active ? 'published' : 'draft'))}>{statusText(notice.status || (notice.is_active ? 'published' : 'draft'))}</span></td>
                      <td><span className="nm-date">{notice.updated_at ? new Date(notice.updated_at).toLocaleDateString() : '—'}</span></td>
                      <td>
                        <div className="nm-row-actions">
                          <button type="button" className="nm-icon-btn" title="Edit notice" aria-label={'Edit ' + notice.title} onClick={() => openEditForm(notice)}>
                            <i className="fas fa-pen" aria-hidden="true"></i>
                          </button>
                          {notice.status === 'published' ? (
                            <button type="button" className="nm-icon-btn" title="Unpublish" aria-label={'Unpublish ' + notice.title} disabled={statusMutation.isPending} onClick={() => handleStatus(notice, 'draft')}>
                              <i className="fas fa-eye-slash" aria-hidden="true"></i>
                            </button>
                          ) : notice.status !== 'archived' ? (
                            <button type="button" className="nm-icon-btn is-publish" title="Publish" aria-label={'Publish ' + notice.title} disabled={statusMutation.isPending} onClick={() => handleStatus(notice, 'published')}>
                              <i className="fas fa-bullhorn" aria-hidden="true"></i>
                            </button>
                          ) : (
                            <button type="button" className="nm-icon-btn is-publish" title="Restore as draft" aria-label={'Restore ' + notice.title} disabled={statusMutation.isPending} onClick={() => handleStatus(notice, 'draft')}>
                              <i className="fas fa-rotate-left" aria-hidden="true"></i>
                            </button>
                          )}
                          {notice.status !== 'archived' && (
                            <button type="button" className="nm-icon-btn is-danger" title="Archive" aria-label={'Archive ' + notice.title} disabled={statusMutation.isPending} onClick={() => handleStatus(notice, 'archived')}>
                              <i className="fas fa-box-archive" aria-hidden="true"></i>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="nm-list-footer">{filteredNotices.length} of {notices.length} notices</div>
      </section>
    </div>
  );
};

export default NoticeManagement;
