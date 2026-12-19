import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  createNotice,
  deleteNotice,
  getManagedNotices,
  getNoticeManagementOptions,
  toggleNoticePin,
  updateNotice,
  updateNoticeStatus,
} from '../services/noticeService';
import { t } from '../i18n';
import '../styles/NoticeManagement.css';

const todayLocal = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
};

const toDateInput = (value) => {
  if (!value) return '';
  const str = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return str.slice(0, 10);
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

const formatDisplayDate = (value) => {
  if (!value) return '—';
  const str = toDateInput(value);
  if (!str) return '—';
  const parsed = new Date(`${str}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return str;
  return parsed.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatDisplayDateTime = (value) => {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const generateClientReference = () => {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `NTC-${ym}-${rand}`;
};

const newForm = () => ({
  reference_no: '',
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
  show_popup: false,
});

/**
 * Derive true dashboard visibility state matching backend SQL rules.
 */
const getNoticeLifecycle = (notice) => {
  const rawStatus = notice?.status || (notice?.is_active ? 'published' : 'draft');
  if (rawStatus === 'archived') return 'archived';
  if (rawStatus === 'draft') return 'draft';

  const today = todayLocal();
  const effective = toDateInput(notice?.effective_date);
  const expires = toDateInput(notice?.expires_at);
  const publishAt = notice?.publish_at ? new Date(notice.publish_at) : null;

  if (publishAt && !Number.isNaN(publishAt.getTime()) && publishAt.getTime() > Date.now()) {
    return 'scheduled';
  }
  if (effective && effective > today) {
    return 'scheduled';
  }
  if (expires && expires < today) {
    return 'expired';
  }
  return 'live';
};

const escapeCsvCell = (raw) => {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
};

const CATEGORIES = ['general', 'it_security', 'operations', 'policy', 'hr', 'billing'];
const PRIORITIES = ['normal', 'important', 'urgent'];

const NoticeManagement = () => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(newForm);
  const [editingId, setEditingId] = useState(null);
  const [formVisible, setFormVisible] = useState(false);

  const [search, setSearch] = useState('');
  const [lifecycleFilter, setLifecycleFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [targetSearch, setTargetSearch] = useState('');
  const [savingError, setSavingError] = useState('');
  const [previewNotice, setPreviewNotice] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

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
    mutationFn: ({ id, payload }) => (id ? updateNotice({ id, payload }) : createNotice(payload)),
    onSuccess: (_data, variables) => {
      refreshNotices();
      toast.success(
        variables?.id
          ? t('noticeManagement.toastUpdated')
          : t('noticeManagement.toastCreated'),
      );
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
      toast.success(t('noticeManagement.toastStatusUpdated'));
    },
    onError: (error) => toast.error(error?.response?.data?.message || 'Could not update notice status'),
  });

  const pinMutation = useMutation({
    mutationFn: toggleNoticePin,
    onSuccess: () => {
      refreshNotices();
      toast.success(t('noticeManagement.toastPinUpdated'));
    },
    onError: (error) => toast.error(error?.response?.data?.message || 'Could not update pin state'),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteNotice,
    onSuccess: () => {
      refreshNotices();
      toast.success(t('noticeManagement.toastDeleted'));
      setDeleteTarget(null);
    },
    onError: (error) => {
      toast.error(error?.response?.data?.message || 'Could not delete notice');
    },
  });

  // Lookup maps so we display human-readable role/user names instead of raw IDs
  const lookupMaps = useMemo(() => {
    const roles = new Map();
    (options.roles || []).forEach((role) => roles.set(String(role.id), role.name));
    const users = new Map();
    (options.users || []).forEach((user) => {
      const label = String(user.full_name || 'Unnamed') + (user.employee_id ? ` (${user.employee_id})` : '');
      users.set(String(user.id), label);
    });
    return { roles, users };
  }, [options]);

  const resolveAudienceDisplay = (notice) => {
    const type = notice?.audience_type || 'everyone';
    if (type === 'everyone') {
      return {
        kind: t('noticeManagement.audienceEveryone'),
        names: [],
        preview: '',
      };
    }
    const ids = Array.isArray(notice?.audience_ids) ? notice.audience_ids.map(String) : [];
    const kind =
      type === 'roles'
        ? t('noticeManagement.audienceRoles')
        : type === 'departments'
          ? t('noticeManagement.audienceDepartments')
          : t('noticeManagement.audienceUsers');

    const names = ids.map((id) => {
      if (type === 'roles') return lookupMaps.roles.get(id) || `#${id}`;
      if (type === 'users') return lookupMaps.users.get(id) || `#${id}`;
      return id;
    });

    const preview =
      names.length <= 2
        ? names.join(', ')
        : `${names.slice(0, 2).join(', ')} ${t('noticeManagement.moreSuffix', { count: names.length - 2 })}`;

    return { kind, names, preview };
  };

  const annotatedNotices = useMemo(
    () => notices.map((notice) => ({ ...notice, _lifecycle: getNoticeLifecycle(notice) })),
    [notices],
  );

  const counts = useMemo(() => {
    let live = 0;
    let scheduled = 0;
    let drafts = 0;
    let expiredOrArchived = 0;
    annotatedNotices.forEach((n) => {
      if (n._lifecycle === 'live') live += 1;
      else if (n._lifecycle === 'scheduled') scheduled += 1;
      else if (n._lifecycle === 'draft') drafts += 1;
      else expiredOrArchived += 1;
    });
    return {
      total: annotatedNotices.length,
      live,
      scheduled,
      drafts,
      expiredOrArchived,
    };
  }, [annotatedNotices]);

  const filteredNotices = useMemo(() => {
    const term = search.trim().toLowerCase();
    return annotatedNotices.filter((notice) => {
      const matchesLifecycle =
        lifecycleFilter === 'all' ||
        (lifecycleFilter === 'expired_archived'
          ? notice._lifecycle === 'expired' || notice._lifecycle === 'archived'
          : notice._lifecycle === lifecycleFilter);
      const matchesCategory = categoryFilter === 'all' || (notice.category || 'general') === categoryFilter;
      const matchesPriority = priorityFilter === 'all' || (notice.priority || 'normal') === priorityFilter;
      const matchesSearch =
        !term ||
        String(notice.title || '').toLowerCase().includes(term) ||
        String(notice.content || '').toLowerCase().includes(term) ||
        String(notice.reference_no || '').toLowerCase().includes(term) ||
        String(notice.created_by_name || '').toLowerCase().includes(term);

      return matchesLifecycle && matchesCategory && matchesPriority && matchesSearch;
    });
  }, [annotatedNotices, search, lifecycleFilter, categoryFilter, priorityFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredNotices.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedNotices = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredNotices.slice(start, start + pageSize);
  }, [filteredNotices, safePage, pageSize]);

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
        label: String(user.full_name || 'Unnamed') + (user.employee_id ? ` · ${user.employee_id}` : ''),
      }));
    }
    return [];
  }, [form.audience_type, options]);

  const targetLabelMap = useMemo(() => {
    const map = new Map();
    targetOptions.forEach((opt) => map.set(opt.value, opt.label));
    return map;
  }, [targetOptions]);

  const visibleTargetOptions = useMemo(() => {
    const term = targetSearch.trim().toLowerCase();
    return term
      ? targetOptions.filter((option) => option.label.toLowerCase().includes(term))
      : targetOptions;
  }, [targetOptions, targetSearch]);

  const updateField = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const toggleTargetValue = (val) => {
    setForm((current) => {
      const exists = current.audience_ids.includes(val);
      return {
        ...current,
        audience_ids: exists
          ? current.audience_ids.filter((id) => id !== val)
          : [...current.audience_ids, val],
      };
    });
  };

  const selectAllVisibleTargets = () => {
    const visibleIds = visibleTargetOptions.map((o) => o.value);
    setForm((current) => ({
      ...current,
      audience_ids: [...new Set([...current.audience_ids, ...visibleIds])],
    }));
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
      reference_no: notice.reference_no || '',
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
      show_popup: Boolean(notice.show_popup),
    });
    setSavingError('');
    setTargetSearch('');
    setFormVisible(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openDuplicateForm = (notice) => {
    setEditingId(null);
    setForm({
      reference_no: '',
      title: `${notice.title || ''} (Copy)`.slice(0, 200),
      content: notice.content || '',
      category: notice.category || 'general',
      priority: notice.priority || 'normal',
      status: 'draft',
      audience_type: notice.audience_type || 'everyone',
      audience_ids: Array.isArray(notice.audience_ids) ? notice.audience_ids.map(String) : [],
      effective_date: todayLocal(),
      expires_at: '',
      publish_at: '',
      is_pinned: false,
      show_popup: false,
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
      setSavingError(t('noticeManagement.errSelectTarget'));
      return;
    }

    if (form.effective_date && form.expires_at && form.expires_at < form.effective_date) {
      setSavingError(t('noticeManagement.errExpiryOrder'));
      return;
    }

    let publishAtIso = null;
    if (form.publish_at) {
      const parsed = new Date(form.publish_at);
      if (Number.isNaN(parsed.getTime())) {
        setSavingError(t('noticeManagement.errInvalidPublishAt'));
        return;
      }
      publishAtIso = parsed.toISOString();
    }

    const payload = {
      ...form,
      reference_no: form.reference_no.trim() || null,
      publish_at: publishAtIso,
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

  const resetFilters = () => {
    setSearch('');
    setLifecycleFilter('all');
    setCategoryFilter('all');
    setPriorityFilter('all');
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(search.trim()) ||
    lifecycleFilter !== 'all' ||
    categoryFilter !== 'all' ||
    priorityFilter !== 'all';

  const handleExportCsv = () => {
    const headers = [
      'ID',
      'Reference No',
      'Title',
      'Category',
      'Priority',
      'Lifecycle',
      'Pinned',
      'Audience Type',
      'Audience Targets',
      'Effective Date',
      'Publish At',
      'Expires At',
      'Created By',
      'Updated At',
    ];
    const rows = filteredNotices.map((notice) => {
      const aud = resolveAudienceDisplay(notice);
      return [
        notice.id,
        notice.reference_no || `Notice #${notice.id}`,
        notice.title,
        t(`noticeManagement.categories.${notice.category || 'general'}`),
        t(`noticeManagement.priorities.${notice.priority || 'normal'}`),
        t(`noticeManagement.lifecycles.${notice._lifecycle}`),
        notice.is_pinned ? 'Yes' : 'No',
        aud.kind,
        aud.names.join('; ') || 'All',
        toDateInput(notice.effective_date),
        notice.publish_at ? new Date(notice.publish_at).toISOString() : '',
        toDateInput(notice.expires_at),
        notice.created_by_name || '',
        notice.updated_at ? new Date(notice.updated_at).toISOString() : '',
      ];
    });
    const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `notices-${todayLocal()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(t('noticeManagement.exportedCsv'));
  };

  const anyRowBusy = statusMutation.isPending || pinMutation.isPending || deleteMutation.isPending;

  return (
    <div className="notice-management-page">
      <div className="nm-container">
        <header className="nm-page-header">
          <div>
            <p className="nm-eyebrow">{t('noticeManagement.eyebrow')}</p>
            <h1>{t('noticeManagement.title')}</h1>
            <p className="nm-page-subtitle">{t('noticeManagement.subtitle')}</p>
          </div>
          <div className="nm-header-actions">
            <button
              type="button"
              className="nm-secondary-btn"
              onClick={handleExportCsv}
              disabled={filteredNotices.length === 0}
            >
              <i className="fas fa-file-csv" aria-hidden="true"></i>
              {t('noticeManagement.exportCsv')}
            </button>
            <button type="button" className="nm-primary-btn" onClick={openCreateForm}>
              <i className="fas fa-plus" aria-hidden="true"></i>
              {t('noticeManagement.createBtn')}
            </button>
          </div>
        </header>

        <section className="nm-stats" aria-label="Notice summary">
          <button
            type="button"
            className={`nm-stat-card ${lifecycleFilter === 'all' ? 'is-selected' : ''}`}
            onClick={() => { setLifecycleFilter('all'); setPage(1); }}
          >
            <span>{t('noticeManagement.statTotal')}</span>
            <strong>{counts.total}</strong>
          </button>
          <button
            type="button"
            className={`nm-stat-card is-live ${lifecycleFilter === 'live' ? 'is-selected' : ''}`}
            onClick={() => { setLifecycleFilter('live'); setPage(1); }}
          >
            <span>{t('noticeManagement.statLive')}</span>
            <strong>{counts.live}</strong>
          </button>
          <button
            type="button"
            className={`nm-stat-card is-scheduled ${lifecycleFilter === 'scheduled' ? 'is-selected' : ''}`}
            onClick={() => { setLifecycleFilter('scheduled'); setPage(1); }}
          >
            <span>{t('noticeManagement.statScheduled')}</span>
            <strong>{counts.scheduled}</strong>
          </button>
          <button
            type="button"
            className={`nm-stat-card is-draft ${lifecycleFilter === 'draft' ? 'is-selected' : ''}`}
            onClick={() => { setLifecycleFilter('draft'); setPage(1); }}
          >
            <span>{t('noticeManagement.statDrafts')}</span>
            <strong>{counts.drafts}</strong>
          </button>
          <button
            type="button"
            className={`nm-stat-card is-archived ${lifecycleFilter === 'expired_archived' ? 'is-selected' : ''}`}
            onClick={() => { setLifecycleFilter('expired_archived'); setPage(1); }}
          >
            <span>{t('noticeManagement.statExpired')}</span>
            <strong>{counts.expiredOrArchived}</strong>
          </button>
        </section>

        {formVisible && (
          <section className="nm-form-card">
            <div className="nm-section-heading">
              <div>
                <p className="nm-eyebrow">
                  {editingId ? t('noticeManagement.formEditEyebrow') : t('noticeManagement.formNewEyebrow')}
                </p>
                <h2>{editingId ? t('noticeManagement.formEditTitle') : t('noticeManagement.formCreateTitle')}</h2>
              </div>
              <button
                type="button"
                className="nm-close-btn"
                onClick={cancelForm}
                aria-label={t('noticeManagement.closeForm')}
              >
                <i className="fas fa-times" aria-hidden="true"></i>
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="nm-form-grid">
                <label className="nm-field">
                  <span>{t('noticeManagement.fieldTitle')} <b>*</b></span>
                  <input
                    type="text"
                    maxLength={200}
                    value={form.title}
                    onChange={(event) => updateField('title', event.target.value)}
                    placeholder={t('noticeManagement.titlePlaceholder')}
                    required
                  />
                </label>

                <div className="nm-field">
                  <span>{t('noticeManagement.fieldReference')}</span>
                  <div className="nm-input-with-action">
                    <input
                      type="text"
                      maxLength={100}
                      className="nm-mono"
                      value={form.reference_no}
                      onChange={(event) => updateField('reference_no', event.target.value)}
                      placeholder={t('noticeManagement.referencePlaceholder')}
                    />
                    <button
                      type="button"
                      className="nm-secondary-btn"
                      onClick={() => updateField('reference_no', generateClientReference())}
                    >
                      {t('noticeManagement.autoGenerateRef')}
                    </button>
                  </div>
                </div>

                <label className="nm-field">
                  <span>{t('noticeManagement.fieldCategory')}</span>
                  <select value={form.category} onChange={(event) => updateField('category', event.target.value)}>
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {t(`noticeManagement.categories.${cat}`)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="nm-field">
                  <span>{t('noticeManagement.fieldPriority')}</span>
                  <select value={form.priority} onChange={(event) => updateField('priority', event.target.value)}>
                    {PRIORITIES.map((prio) => (
                      <option key={prio} value={prio}>
                        {t(`noticeManagement.priorities.${prio}`)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="nm-field nm-field-wide">
                  <span>{t('noticeManagement.fieldContent')} <b>*</b></span>
                  <textarea
                    rows={6}
                    maxLength={20000}
                    value={form.content}
                    onChange={(event) => updateField('content', event.target.value)}
                    placeholder={t('noticeManagement.contentPlaceholder')}
                    required
                  />
                  <small className="nm-tabular">
                    {t('noticeManagement.charCount', { count: form.content.length.toLocaleString() })}
                  </small>
                </label>

                <label className="nm-field">
                  <span>{t('noticeManagement.fieldAudience')}</span>
                  <select
                    value={form.audience_type}
                    onChange={(event) => {
                      updateField('audience_type', event.target.value);
                      updateField('audience_ids', []);
                      setTargetSearch('');
                    }}
                  >
                    <option value="everyone">{t('noticeManagement.audienceEveryone')}</option>
                    <option value="roles">{t('noticeManagement.audienceRoles')}</option>
                    <option value="departments">{t('noticeManagement.audienceDepartments')}</option>
                    <option value="users">{t('noticeManagement.audienceUsers')}</option>
                  </select>
                </label>

                <label className="nm-field">
                  <span>{t('noticeManagement.fieldStatus')}</span>
                  <select value={form.status} onChange={(event) => updateField('status', event.target.value)}>
                    <option value="draft">{t('noticeManagement.statusDraft')}</option>
                    <option value="published">{t('noticeManagement.statusPublished')}</option>
                    <option value="archived">{t('noticeManagement.statusArchived')}</option>
                  </select>
                </label>

                {form.audience_type !== 'everyone' && (
                  <div className="nm-field nm-field-wide">
                    <span>
                      {t('noticeManagement.selectTargetLabel')} <b>*</b> ({t('noticeManagement.selectedCount', { count: form.audience_ids.length })})
                    </span>
                    <div className="nm-target-picker">
                      <div className="nm-target-toolbar">
                        <input
                          type="search"
                          className="nm-target-search"
                          value={targetSearch}
                          onChange={(event) => setTargetSearch(event.target.value)}
                          placeholder={t('noticeManagement.searchTargets')}
                        />
                        <button
                          type="button"
                          className="nm-ghost-btn"
                          onClick={selectAllVisibleTargets}
                          disabled={visibleTargetOptions.length === 0}
                        >
                          {t('noticeManagement.selectAllVisible')}
                        </button>
                        <button
                          type="button"
                          className="nm-ghost-btn"
                          onClick={() => updateField('audience_ids', [])}
                          disabled={form.audience_ids.length === 0}
                        >
                          {t('noticeManagement.clearTargets')}
                        </button>
                      </div>

                      {form.audience_ids.length > 0 && (
                        <div className="nm-selected-chips">
                          {form.audience_ids.map((id) => (
                            <span key={id} className="nm-target-chip">
                              <span>{targetLabelMap.get(id) || id}</span>
                              <button
                                type="button"
                                aria-label={`Remove ${targetLabelMap.get(id) || id}`}
                                onClick={() => toggleTargetValue(id)}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {optionsLoading ? (
                        <div className="nm-target-empty">{t('noticeManagement.loadingTargets')}</div>
                      ) : visibleTargetOptions.length === 0 ? (
                        <div className="nm-target-empty">{t('noticeManagement.noMatchingTargets')}</div>
                      ) : (
                        <div className="nm-target-grid">
                          {visibleTargetOptions.map((option) => {
                            const checked = form.audience_ids.includes(option.value);
                            return (
                              <label
                                key={option.value}
                                className={`nm-target-option ${checked ? 'is-checked' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleTargetValue(option.value)}
                                />
                                <span title={option.label}>{option.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <label className="nm-field">
                  <span>{t('noticeManagement.fieldEffective')}</span>
                  <input
                    type="date"
                    value={form.effective_date}
                    onChange={(event) => updateField('effective_date', event.target.value)}
                  />
                </label>

                <label className="nm-field">
                  <span>{t('noticeManagement.fieldExpires')}</span>
                  <input
                    type="date"
                    value={form.expires_at}
                    min={form.effective_date || undefined}
                    onChange={(event) => updateField('expires_at', event.target.value)}
                  />
                </label>

                <label className="nm-field">
                  <span>{t('noticeManagement.fieldPublishAt')}</span>
                  <input
                    type="datetime-local"
                    value={form.publish_at}
                    onChange={(event) => updateField('publish_at', event.target.value)}
                  />
                  <small>{t('noticeManagement.publishAtHint')}</small>
                </label>

                <label className="nm-pin-control">
                  <input
                    type="checkbox"
                    checked={form.is_pinned}
                    onChange={(event) => updateField('is_pinned', event.target.checked)}
                  />
                  <span>
                    <strong>{t('noticeManagement.pinLabel')}</strong>
                    <small>{t('noticeManagement.pinHint')}</small>
                  </span>
                </label>

                <label className="nm-pin-control">
                  <input
                    type="checkbox"
                    checked={form.show_popup}
                    onChange={(event) => updateField('show_popup', event.target.checked)}
                  />
                  <span>
                    <strong>{t('noticeManagement.popupLabel')}</strong>
                    <small>{t('noticeManagement.popupHint')}</small>
                  </span>
                </label>
              </div>

              {savingError && <div className="nm-error-message" role="alert">{savingError}</div>}

              <div className="nm-form-actions">
                <button type="button" className="nm-secondary-btn" onClick={cancelForm}>
                  {t('noticeManagement.cancel')}
                </button>
                <button type="submit" className="nm-primary-btn" disabled={saveMutation.isPending}>
                  <i className={`fas fa-${saveMutation.isPending ? 'spinner fa-spin' : 'floppy-disk'}`} aria-hidden="true"></i>
                  {saveMutation.isPending
                    ? t('noticeManagement.saving')
                    : editingId
                      ? t('noticeManagement.saveChanges')
                      : t('noticeManagement.saveNotice')}
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="nm-list-card">
          <div className="nm-list-heading">
            <div>
              <p className="nm-eyebrow">{t('noticeManagement.libraryEyebrow')}</p>
              <h2>{t('noticeManagement.libraryTitle')}</h2>
            </div>
            <button
              type="button"
              className="nm-icon-btn"
              onClick={() => refetch()}
              title={t('noticeManagement.refresh')}
              aria-label={t('noticeManagement.refresh')}
            >
              <i className="fas fa-rotate" aria-hidden="true"></i>
            </button>
          </div>

          <div className="nm-filters">
            <label className="nm-search-field">
              <i className="fas fa-search" aria-hidden="true"></i>
              <input
                type="search"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                placeholder={t('noticeManagement.searchPlaceholder')}
              />
            </label>
            <select
              value={lifecycleFilter}
              onChange={(event) => { setLifecycleFilter(event.target.value); setPage(1); }}
              aria-label={t('noticeManagement.colLifecycle')}
            >
              <option value="all">{t('noticeManagement.allLifecycles')}</option>
              <option value="live">{t('noticeManagement.lifecycles.live')}</option>
              <option value="scheduled">{t('noticeManagement.lifecycles.scheduled')}</option>
              <option value="expired">{t('noticeManagement.lifecycles.expired')}</option>
              <option value="draft">{t('noticeManagement.lifecycles.draft')}</option>
              <option value="archived">{t('noticeManagement.lifecycles.archived')}</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(event) => { setCategoryFilter(event.target.value); setPage(1); }}
              aria-label={t('noticeManagement.fieldCategory')}
            >
              <option value="all">{t('noticeManagement.allCategories')}</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{t(`noticeManagement.categories.${cat}`)}</option>
              ))}
            </select>
            <select
              value={priorityFilter}
              onChange={(event) => { setPriorityFilter(event.target.value); setPage(1); }}
              aria-label={t('noticeManagement.fieldPriority')}
            >
              <option value="all">{t('noticeManagement.allPriorities')}</option>
              {PRIORITIES.map((prio) => (
                <option key={prio} value={prio}>{t(`noticeManagement.priorities.${prio}`)}</option>
              ))}
            </select>
            {hasActiveFilters && (
              <button type="button" className="nm-secondary-btn" onClick={resetFilters}>
                {t('noticeManagement.clearFilters')}
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="nm-skeleton-rows" aria-label={t('noticeManagement.loadingList')}>
              {[1, 2, 3, 4].map((row) => (
                <div key={row} className="nm-skeleton-row"></div>
              ))}
            </div>
          ) : isError ? (
            <div className="nm-empty-state is-error" role="alert">
              <i className="fas fa-circle-exclamation" aria-hidden="true"></i>
              <strong>{t('noticeManagement.loadError')}</strong>
              <button type="button" className="nm-secondary-btn" onClick={() => refetch()}>
                {t('noticeManagement.retry')}
              </button>
            </div>
          ) : filteredNotices.length === 0 ? (
            <div className="nm-empty-state">
              <i className="far fa-bell-slash" aria-hidden="true"></i>
              <strong>{t('noticeManagement.emptyTitle')}</strong>
              <span>{hasActiveFilters ? t('noticeManagement.emptyFilteredHint') : t('noticeManagement.emptyFreshHint')}</span>
              {!hasActiveFilters && (
                <button type="button" className="nm-primary-btn" onClick={openCreateForm}>
                  <i className="fas fa-plus" aria-hidden="true"></i>
                  {t('noticeManagement.createBtn')}
                </button>
              )}
            </div>
          ) : (
            <div className="nm-table-wrap">
              <table className="nm-table">
                <thead>
                  <tr>
                    <th>{t('noticeManagement.colNotice')}</th>
                    <th>{t('noticeManagement.colAudience')}</th>
                    <th>{t('noticeManagement.colSchedule')}</th>
                    <th>{t('noticeManagement.colPriority')}</th>
                    <th>{t('noticeManagement.colLifecycle')}</th>
                    <th>{t('noticeManagement.colActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedNotices.map((notice) => {
                    const audience = resolveAudienceDisplay(notice);
                    const rawStatus = notice.status || (notice.is_active ? 'published' : 'draft');
                    const canDelete = rawStatus === 'draft' || rawStatus === 'archived';
                    return (
                      <tr key={notice.id}>
                        <td>
                          <div className="nm-notice-title">
                            {notice.is_pinned && (
                              <i
                                className="fas fa-thumbtack"
                                title={t('noticeManagement.pinLabel')}
                                aria-label={t('noticeManagement.pinLabel')}
                              ></i>
                            )}
                            <strong>{notice.title}</strong>
                          </div>
                          <div className="nm-meta-line">
                            <span className="nm-mono">{notice.reference_no || `Notice #${notice.id}`}</span>
                            <span className="nm-meta-sep" aria-hidden="true">·</span>
                            <span>{t(`noticeManagement.categories.${notice.category || 'general'}`)}</span>
                            {notice.created_by_name && (
                              <>
                                <span className="nm-meta-sep" aria-hidden="true">·</span>
                                <span>{notice.created_by_name}</span>
                              </>
                            )}
                            {notice.show_popup && (
                              <>
                                <span className="nm-meta-sep" aria-hidden="true">·</span>
                                <span>
                                  <i className="fas fa-window-restore" aria-hidden="true"></i>{' '}
                                  {t('noticeManagement.popupBadge')}
                                </span>
                              </>
                            )}
                            {(notice.show_popup || notice.is_pinned || Number(notice.read_count) > 0) && (
                              <>
                                <span className="nm-meta-sep" aria-hidden="true">·</span>
                                <span className="nm-tabular">
                                  <i className="far fa-eye" aria-hidden="true"></i>{' '}
                                  {t('noticeManagement.readCount').replace('{count}', String(Number(notice.read_count) || 0))}
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td>
                          <div className="nm-audience-summary" title={audience.names.join(', ')}>
                            <span className="nm-audience-kind">{audience.kind}</span>
                            {audience.preview && <span className="nm-audience-names">{audience.preview}</span>}
                          </div>
                        </td>
                        <td>
                          <div className="nm-schedule-cell">
                            <span>
                              <strong>{t('noticeManagement.effectivePrefix')}</strong>{' '}
                              {formatDisplayDate(notice.effective_date)}
                            </span>
                            {notice.publish_at && (
                              <span>
                                <strong>{t('noticeManagement.publishAtPrefix')}</strong>{' '}
                                {formatDisplayDateTime(notice.publish_at)}
                              </span>
                            )}
                            {notice.expires_at && (
                              <span>
                                <strong>{t('noticeManagement.expiresPrefix')}</strong>{' '}
                                {formatDisplayDate(notice.expires_at)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className={`nm-priority-badge priority-${notice.priority || 'normal'}`}>
                            {t(`noticeManagement.priorities.${notice.priority || 'normal'}`)}
                          </span>
                        </td>
                        <td>
                          <span className={`nm-status-badge lifecycle-${notice._lifecycle}`}>
                            {t(`noticeManagement.lifecycles.${notice._lifecycle}`)}
                          </span>
                        </td>
                        <td>
                          <div className="nm-row-actions">
                            <button
                              type="button"
                              className="nm-icon-btn"
                              title={t('noticeManagement.actionPreview')}
                              aria-label={`${t('noticeManagement.actionPreview')}: ${notice.title}`}
                              onClick={() => setPreviewNotice(notice)}
                            >
                              <i className="fas fa-eye" aria-hidden="true"></i>
                            </button>
                            <button
                              type="button"
                              className={`nm-icon-btn ${notice.is_pinned ? 'is-active' : ''}`}
                              title={notice.is_pinned ? t('noticeManagement.actionUnpin') : t('noticeManagement.actionPin')}
                              aria-label={`${notice.is_pinned ? t('noticeManagement.actionUnpin') : t('noticeManagement.actionPin')}: ${notice.title}`}
                              disabled={anyRowBusy}
                              onClick={() => pinMutation.mutate({ id: notice.id, is_pinned: !notice.is_pinned })}
                            >
                              <i className="fas fa-thumbtack" aria-hidden="true"></i>
                            </button>
                            <button
                              type="button"
                              className="nm-icon-btn"
                              title={t('noticeManagement.actionEdit')}
                              aria-label={`${t('noticeManagement.actionEdit')}: ${notice.title}`}
                              onClick={() => openEditForm(notice)}
                            >
                              <i className="fas fa-pen" aria-hidden="true"></i>
                            </button>
                            <button
                              type="button"
                              className="nm-icon-btn"
                              title={t('noticeManagement.actionDuplicate')}
                              aria-label={`${t('noticeManagement.actionDuplicate')}: ${notice.title}`}
                              onClick={() => openDuplicateForm(notice)}
                            >
                              <i className="fas fa-copy" aria-hidden="true"></i>
                            </button>
                            {rawStatus === 'published' ? (
                              <button
                                type="button"
                                className="nm-icon-btn"
                                title={t('noticeManagement.actionUnpublish')}
                                aria-label={`${t('noticeManagement.actionUnpublish')}: ${notice.title}`}
                                disabled={anyRowBusy}
                                onClick={() => handleStatus(notice, 'draft')}
                              >
                                <i className="fas fa-eye-slash" aria-hidden="true"></i>
                              </button>
                            ) : rawStatus !== 'archived' ? (
                              <button
                                type="button"
                                className="nm-icon-btn is-publish"
                                title={t('noticeManagement.actionPublish')}
                                aria-label={`${t('noticeManagement.actionPublish')}: ${notice.title}`}
                                disabled={anyRowBusy}
                                onClick={() => handleStatus(notice, 'published')}
                              >
                                <i className="fas fa-bullhorn" aria-hidden="true"></i>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="nm-icon-btn is-publish"
                                title={t('noticeManagement.actionRestore')}
                                aria-label={`${t('noticeManagement.actionRestore')}: ${notice.title}`}
                                disabled={anyRowBusy}
                                onClick={() => handleStatus(notice, 'draft')}
                              >
                                <i className="fas fa-rotate-left" aria-hidden="true"></i>
                              </button>
                            )}
                            {rawStatus !== 'archived' && (
                              <button
                                type="button"
                                className="nm-icon-btn"
                                title={t('noticeManagement.actionArchive')}
                                aria-label={`${t('noticeManagement.actionArchive')}: ${notice.title}`}
                                disabled={anyRowBusy}
                                onClick={() => handleStatus(notice, 'archived')}
                              >
                                <i className="fas fa-box-archive" aria-hidden="true"></i>
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                className="nm-icon-btn is-danger"
                                title={t('noticeManagement.actionDelete')}
                                aria-label={`${t('noticeManagement.actionDelete')}: ${notice.title}`}
                                disabled={anyRowBusy}
                                onClick={() => setDeleteTarget(notice)}
                              >
                                <i className="fas fa-trash" aria-hidden="true"></i>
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

          {filteredNotices.length > 0 && (
            <div className="nm-list-footer">
              <span>
                {t('noticeManagement.showingRange', {
                  from: (safePage - 1) * pageSize + 1,
                  to: Math.min(safePage * pageSize, filteredNotices.length),
                  total: filteredNotices.length,
                })}
              </span>
              <div className="nm-pagination-controls">
                <label className="nm-pagination-size">
                  <span>{t('noticeManagement.perPage')}</span>
                  <select
                    value={pageSize}
                    onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="nm-secondary-btn"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {t('noticeManagement.prevPage')}
                </button>
                <span className="nm-tabular">{safePage} / {totalPages}</span>
                <button
                  type="button"
                  className="nm-secondary-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  {t('noticeManagement.nextPage')}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Preview Modal */}
      {previewNotice && (
        <div className="nm-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="nm-preview-title">
          <div className="nm-modal">
            <div className="nm-modal-header">
              <h3 id="nm-preview-title">{t('noticeManagement.previewModalTitle')}</h3>
              <button
                type="button"
                className="nm-close-btn"
                onClick={() => setPreviewNotice(null)}
                aria-label={t('noticeManagement.close')}
              >
                <i className="fas fa-times" aria-hidden="true"></i>
              </button>
            </div>

            <div className="nm-preview-card">
              <div className="nm-meta-line">
                <span className={`nm-priority-badge priority-${previewNotice.priority || 'normal'}`}>
                  {t(`noticeManagement.priorities.${previewNotice.priority || 'normal'}`)}
                </span>
                <span className={`nm-status-badge lifecycle-${previewNotice._lifecycle}`}>
                  {t(`noticeManagement.lifecycles.${previewNotice._lifecycle}`)}
                </span>
                {previewNotice.is_pinned && (
                  <>
                    <span className="nm-meta-sep" aria-hidden="true">·</span>
                    <span><i className="fas fa-thumbtack" aria-hidden="true"></i> {t('noticeManagement.pinLabel')}</span>
                  </>
                )}
                {previewNotice.show_popup && (
                  <>
                    <span className="nm-meta-sep" aria-hidden="true">·</span>
                    <span><i className="fas fa-window-restore" aria-hidden="true"></i> {t('noticeManagement.popupBadge')}</span>
                  </>
                )}
                <span className="nm-meta-sep" aria-hidden="true">·</span>
                <span>{t(`noticeManagement.categories.${previewNotice.category || 'general'}`)}</span>
                <span className="nm-meta-sep" aria-hidden="true">·</span>
                <span className="nm-mono">{previewNotice.reference_no || `Notice #${previewNotice.id}`}</span>
                {(previewNotice.show_popup || previewNotice.is_pinned || Number(previewNotice.read_count) > 0) && (
                  <>
                    <span className="nm-meta-sep" aria-hidden="true">·</span>
                    <span className="nm-tabular">
                      <i className="far fa-eye" aria-hidden="true"></i>{' '}
                      {t('noticeManagement.readCount').replace('{count}', String(Number(previewNotice.read_count) || 0))}
                    </span>
                  </>
                )}
              </div>

              <h4>{previewNotice.title}</h4>
              <p className="nm-preview-body">{previewNotice.content}</p>

              <div className="nm-preview-details">
                <div>
                  <span>{t('noticeManagement.previewMetaAuthor')}</span>
                  <strong>{previewNotice.created_by_name || '—'}</strong>
                </div>
                <div>
                  <span>{t('noticeManagement.previewMetaUpdated')}</span>
                  <strong>
                    {formatDisplayDateTime(previewNotice.updated_at)}
                    {previewNotice.updated_by_name ? ` (${previewNotice.updated_by_name})` : ''}
                  </strong>
                </div>
                <div>
                  <span>{t('noticeManagement.fieldEffective')}</span>
                  <strong className="nm-tabular">{formatDisplayDate(previewNotice.effective_date)}</strong>
                </div>
                <div>
                  <span>{t('noticeManagement.fieldExpires')}</span>
                  <strong className="nm-tabular">
                    {previewNotice.expires_at ? formatDisplayDate(previewNotice.expires_at) : '—'}
                  </strong>
                </div>
                <div className="nm-preview-targets">
                  <span>{t('noticeManagement.previewMetaTargets')}</span>
                  <strong>
                    {(() => {
                      const aud = resolveAudienceDisplay(previewNotice);
                      return aud.names.length > 0 ? `${aud.kind}: ${aud.names.join(', ')}` : aud.kind;
                    })()}
                  </strong>
                </div>
              </div>
            </div>

            <div className="nm-modal-footer">
              <button
                type="button"
                className="nm-secondary-btn"
                onClick={() => {
                  const target = previewNotice;
                  setPreviewNotice(null);
                  openEditForm(target);
                }}
              >
                <i className="fas fa-pen" aria-hidden="true"></i>
                {t('noticeManagement.actionEdit')}
              </button>
              <button type="button" className="nm-primary-btn" onClick={() => setPreviewNotice(null)}>
                {t('noticeManagement.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Confirm Modal */}
      {deleteTarget && (
        <div className="nm-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="nm-delete-title">
          <div className="nm-modal nm-modal-sm">
            <div className="nm-modal-header">
              <h3 id="nm-delete-title">{t('noticeManagement.deleteModalTitle')}</h3>
              <button
                type="button"
                className="nm-close-btn"
                onClick={() => setDeleteTarget(null)}
                aria-label={t('noticeManagement.close')}
              >
                <i className="fas fa-times" aria-hidden="true"></i>
              </button>
            </div>
            <p className="nm-preview-body">
              {t('noticeManagement.deleteModalBody', { title: deleteTarget.title })}
            </p>
            <div className="nm-modal-footer">
              <button
                type="button"
                className="nm-secondary-btn"
                disabled={deleteMutation.isPending}
                onClick={() => setDeleteTarget(null)}
              >
                {t('noticeManagement.cancel')}
              </button>
              <button
                type="button"
                className="nm-danger-btn"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleteTarget.id)}
              >
                <i className={`fas fa-${deleteMutation.isPending ? 'spinner fa-spin' : 'trash'}`} aria-hidden="true"></i>
                {t('noticeManagement.confirmDelete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default NoticeManagement;
