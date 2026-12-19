import React, { useEffect, useRef, useState } from 'react';
import api from '../config/axiosConfig';
import CallRecordingImports from '../components/CallRecordingImports';
import '../styles/CallRecordings.css';

const url = '/api/call-recordings';
const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const mediaUrl = `${apiBase}${url}`;

const mimeByExtension = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  flac: 'audio/flac',
  aac: 'audio/aac',
};

const extensionByMime = {
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/flac': 'flac',
  'audio/aac': 'aac',
};

const acceptedAudioTypes = [
  '.mp3', '.m4a', '.wav', '.ogg', '.webm', '.flac', '.aac',
  'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/aac',
].join(',');

const queueLabels = {
  pending: 'অপেক্ষায়',
  uploading: 'আপলোড হচ্ছে',
  saved: 'সংরক্ষিত',
  failed: 'ব্যর্থ',
  skipped: 'বাদ',
};

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KiB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(2)} MiB`;
  return `${(value / 1024 ** 3).toFixed(2)} GiB`;
}

function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function getDownloadName(row) {
  const base = String(row.title || 'recording')
    .replace(/[<>:"/\\|?*]/g, '_')
    .trim() || 'recording';
  const ext = extensionByMime[String(row.mime || '').toLowerCase()];
  if (!ext) return base;
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

export default function CallRecordings() {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [revision, refresh] = useState(0);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState('info');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);
  const [confirmArchiveId, setConfirmArchiveId] = useState(null);
  const [queue, setQueue] = useState([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [overallProgress, setOverallProgress] = useState(0);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [audioErrors, setAudioErrors] = useState({});
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [showAllQueue, setShowAllQueue] = useState(false);
  const uploadMenuButtonRef = useRef(null);
  const uploadMenuWrapRef = useRef(null);
  const importPicker = useRef(null);
  const audioRefs = useRef(new Map());

  function notify(text, tone = 'info') {
    setMessage(text);
    setMessageTone(tone);
  }

  useEffect(() => {
    const controller = new AbortController();
    setRows([]);
    setMore(false);
    setLoading(true);
    setListError('');
    setAudioErrors({});
    setConfirmArchiveId(null);
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get(url, {
          params: { search, archived, page, dateFrom, dateTo, sort },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setRows(data.recordings || []);
          setMore(Boolean(data.hasMore));
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const status = error.response?.status;
          const detail = status === 403
            ? 'এই তালিকা দেখার অনুমতি নেই।'
            : 'রেকর্ডিং তালিকা লোড হয়নি।';
          setListError(detail);
          notify(detail, 'error');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, archived, page, dateFrom, dateTo, sort, revision]);

  useEffect(() => {
    if (!uploadMenuOpen) return undefined;
    function closeOnEscape(event) {
      if (event.key !== 'Escape') return;
      setUploadMenuOpen(false);
      uploadMenuButtonRef.current?.focus();
    }
    function closeOnOutsideClick(event) {
      if (uploadMenuWrapRef.current && !uploadMenuWrapRef.current.contains(event.target)) {
        setUploadMenuOpen(false);
      }
    }
    document.addEventListener('keydown', closeOnEscape);
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeOnOutsideClick);
    };
  }, [uploadMenuOpen]);

  useEffect(() => {
    if (!batchBusy) return undefined;
    function warnBeforeLeave(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => window.removeEventListener('beforeunload', warnBeforeLeave);
  }, [batchBusy]);

  function handleAudioPlay(id) {
    audioRefs.current.forEach((el, key) => {
      if (key !== id && el && !el.paused) {
        el.pause();
      }
    });
  }

  function retryAudio(id) {
    setAudioErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    const el = audioRefs.current.get(id);
    if (el) {
      el.load();
    }
  }

  async function uploadPending(pending, title) {
    if (!pending.length || batchBusy) return;
    const totalBytes = pending.reduce((sum, item) => sum + item.file.size, 0);
    let completedBytes = 0;
    setBatchBusy(true);
    setOverallProgress(0);
    let saved = 0;
    let duplicates = 0;
    let failed = 0;
    try {
      for (const item of pending) {
        const update = (change) => setQueue((items) => items.map((entry) => (entry.id === item.id ? { ...entry, ...change } : entry)));
        update({ status: 'uploading', progress: 0, error: '' });
        try {
          await api.post(url, item.file, {
            timeout: 0,
            headers: {
              'Content-Type': item.mime,
              'X-Recording-Upload-Id': item.id,
              'X-Recording-Title': encodeURIComponent(Array.from(title || item.file.name).slice(0, 240).join('')),
            },
            onUploadProgress: ({ loaded }) => {
              const itemProgress = Math.min(99, Math.floor((loaded / item.file.size) * 100));
              update({ progress: itemProgress });
              setOverallProgress(Math.min(99, Math.floor(((completedBytes + loaded) / totalBytes) * 100)));
            },
          });
          saved += 1;
          completedBytes += item.file.size;
          update({ status: 'saved', progress: 100 });
          setOverallProgress(Math.floor((completedBytes / totalBytes) * 100));
        } catch (error) {
          const duplicate = error.response?.headers?.['x-recording-duplicate'] === 'true';
          if (duplicate) {
            duplicates += 1;
            completedBytes += item.file.size;
            update({ status: 'skipped', progress: 100, error: 'ডুপ্লিকেট রেকর্ডিং (আগেই সংরক্ষিত)' });
          } else {
            failed += 1;
            const status = error.response?.status;
            const errText = status === 413
              ? 'ফাইল সাইজ সীমার বাইরে (সর্বোচ্চ 256 MiB)'
              : status === 415
                ? 'অসমর্থিত অডিও ফরম্যাট'
                : status === 403
                  ? 'আপলোডের অনুমতি নেই'
                  : status
                    ? `HTTP ${status}`
                    : 'সংযোগ বিচ্ছিন্ন হয়েছে';
            update({ status: 'failed', error: errText });
          }
          setOverallProgress(Math.floor((completedBytes / totalBytes) * 100));
        }
      }
      if (saved) {
        setSearch('');
        setPage(0);
        setArchived(false);
        refresh((v) => v + 1);
      }
      const parts = [`${saved}টি সংরক্ষিত`];
      if (duplicates) parts.push(`${duplicates}টি ডুপ্লিকেট বাদ`);
      if (failed) parts.push(`${failed}টি ব্যর্থ`);
      notify(`${parts.join(', ')}।`, failed ? 'error' : 'success');
    } finally {
      setBatchBusy(false);
    }
  }

  async function upload(event) {
    event.preventDefault();
    const pending = queue.filter((item) => item.status === 'pending' || item.status === 'failed');
    if (!pending.length || batchBusy) return;
    await uploadPending(pending, queue.length === 1 && pending.length === 1 ? customTitle.trim() : '');
  }

  function selectFiles(event) {
    const next = Array.from(event.target.files || [], (file) => {
      const mime = mimeByExtension[file.name.split('.').pop()?.toLowerCase()];
      const error = !mime
        ? 'অসমর্থিত file type'
        : !file.size
          ? 'খালি file'
          : file.size > 256 * 1024 * 1024
            ? '256 MiB-এর বেশি'
            : '';
      return { id: generateId(), file, mime, error, status: error ? 'skipped' : 'pending', progress: 0 };
    });
    if (next.length) {
      setQueue((items) => [...items, ...next]);
      setOverallProgress(0);
    }
    event.target.value = '';
  }

  function selectFilesFromMenu(event) {
    selectFiles(event);
    setUploadMenuOpen(false);
  }

  function retryFile(item) {
    if (batchBusy || item.status !== 'failed') return;
    uploadPending([item], queue.length === 1 ? customTitle.trim() : '');
  }

  function dateInputValue(date) {
    const offset = date.getTimezoneOffset();
    return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 10);
  }

  function setDatePreset(days) {
    const to = new Date();
    const from = new Date(to);
    from.setDate(to.getDate() - days + 1);
    setDateFrom(dateInputValue(from));
    setDateTo(dateInputValue(to));
    setPage(0);
  }

  function clearFilters() {
    setSearch('');
    setArchived(false);
    setDateFrom('');
    setDateTo('');
    setSort('newest');
    setPage(0);
  }

  async function save(row) {
    const trimmedTitle = String(row.title || '').trim();
    if (!trimmedTitle) {
      notify('শিরোনাম খালি রাখা যাবে না।', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.patch(`${url}/${row.id}`, {
        title: trimmedTitle,
        notes: String(row.notes || '').trim(),
        archived: Boolean(row.archived),
      });
      setEdit(null);
      setConfirmArchiveId(null);
      refresh((v) => v + 1);
      notify('পরিবর্তন সংরক্ষিত হয়েছে।', 'success');
    } catch (error) {
      const status = error.response?.status;
      const errText = status === 404
        ? 'রেকর্ডিংটি পাওয়া যায়নি।'
        : status === 403
          ? 'পরিবর্তনের অনুমতি নেই।'
          : status === 400
            ? 'তথ্য সঠিক নয়, আবার যাচাই করুন।'
            : 'পরিবর্তন সংরক্ষণ করা যায়নি।';
      notify(errText, 'error');
    } finally {
      setBusy(false);
    }
  }

  const pendingCount = queue.filter((item) => ['pending', 'failed'].includes(item.status)).length;
  const resultLabel = loading
    ? 'লোড হচ্ছে...'
    : listError
      ? 'লোড হয়নি'
      : more
        ? `এই পেজে ${rows.length}টি (আরো আছে)`
        : `${rows.length}টি ফলাফল`;
  const hasFilters = Boolean(search || archived || dateFrom || dateTo || sort !== 'newest');

  return (
    <main className="call-recordings-page">
      <div className="cr-shell">
        <header className="cr-page-header">
          <div className="cr-title-group">
            <span className="cr-icon-badge" aria-hidden="true">
              <span className="cr-wave-bar" />
              <span className="cr-wave-bar" />
              <span className="cr-wave-bar" />
              <span className="cr-wave-bar" />
            </span>
            <div>
              <h1>Call Recordings</h1>
              <p>কল রেকর্ডিং আপলোড, খোঁজ ও ব্যবস্থাপনা</p>
            </div>
          </div>
          <div className="cr-header-actions">
            <div className="cr-summary" aria-live="polite">
              <span className="cr-summary-dot" />
              <span>{archived ? 'Archived' : 'Active'} · {resultLabel}</span>
            </div>
            <div className="cr-upload-menu-wrap" ref={uploadMenuWrapRef}>
              <button
                ref={uploadMenuButtonRef}
                type="button"
                className="cr-add-recordings-button"
                aria-haspopup="menu"
                aria-expanded={uploadMenuOpen}
                onClick={() => setUploadMenuOpen((open) => !open)}
                disabled={batchBusy}
              >
                <i className="fas fa-plus" aria-hidden="true" />
                <span>Add recordings</span>
                <i className="fas fa-chevron-down cr-menu-chevron" aria-hidden="true" />
              </button>

              {uploadMenuOpen && (
                <div className="cr-upload-menu" role="menu">
                  <label className="cr-upload-menu-option" role="menuitem">
                    <input
                      multiple
                      disabled={batchBusy}
                      onChange={selectFilesFromMenu}
                      type="file"
                      accept={acceptedAudioTypes}
                      aria-label="Select audio files"
                    />
                    <span className="cr-upload-menu-icon" aria-hidden="true">
                      <i className="fas fa-music" />
                    </span>
                    <span>
                      <strong>Audio files</strong>
                      <small>Choose multiple audio files (up to 256 MiB)</small>
                    </span>
                  </label>

                  <button
                    type="button"
                    className="cr-upload-menu-option"
                    role="menuitem"
                    onClick={() => {
                      setUploadMenuOpen(false);
                      importPicker.current?.pick('folder');
                    }}
                  >
                    <span className="cr-upload-menu-icon" aria-hidden="true">
                      <i className="fas fa-folder-open" />
                    </span>
                    <span>
                      <strong>Folder</strong>
                      <small>Queue an entire folder</small>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="cr-upload-menu-option"
                    role="menuitem"
                    onClick={() => {
                      setUploadMenuOpen(false);
                      importPicker.current?.pick('zip');
                    }}
                  >
                    <span className="cr-upload-menu-icon" aria-hidden="true">
                      <i className="fas fa-file-zipper" />
                    </span>
                    <span>
                      <strong>ZIP Archive</strong>
                      <small>Resumable upload up to 10 GiB</small>
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <CallRecordingImports pickerRef={importPicker} onSaved={() => refresh((value) => value + 1)} />

        {queue.length > 0 && (
          <form className="cr-panel cr-upload-queue-panel" onSubmit={upload} aria-labelledby="upload-queue-heading">
            {queue.length === 1 && (
              <label className="cr-title-field">
                <span>কলের শিরোনাম</span>
                <input
                  name="title"
                  maxLength={240}
                  disabled={batchBusy}
                  placeholder="খালি রাখলে ফাইলের নাম ব্যবহার হবে"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                />
              </label>
            )}

            <div className="cr-queue">
              <div className="cr-queue-heading">
                <strong id="upload-queue-heading">Upload queue</strong>
                <span>{queue.length}টি file</span>
              </div>
              <ul className="cr-queue-list">
                {(queue.length > 20 && !showAllQueue
                  ? queue.slice(0, 15)
                  : queue
                ).map((item) => (
                  <li className={`cr-queue-item cr-status-${item.status}`} key={item.id}>
                    <div className="cr-file-name">
                      <span className="cr-file-icon" aria-hidden="true">
                        <i className="fas fa-music" />
                      </span>
                      <span>
                        <strong>{item.file.webkitRelativePath || item.file.name}</strong>
                        <small>{formatBytes(item.file.size)} · {queueLabels[item.status]}</small>
                      </span>
                    </div>
                    <div className="cr-progress-wrap">
                      <div
                        className="cr-progress-track"
                        role="progressbar"
                        aria-label={`${item.file.name} upload progress`}
                        aria-valuemin="0"
                        aria-valuemax="100"
                        aria-valuenow={item.progress}
                      >
                        <span style={{ width: `${item.progress}%` }} />
                      </div>
                      {item.error && <small className="cr-file-error">{item.error}</small>}
                    </div>
                    <div className="cr-file-actions">
                      {item.status === 'failed' && (
                        <button type="button" onClick={() => retryFile(item)} disabled={batchBusy}>Retry</button>
                      )}
                      <button
                        type="button"
                        className="cr-remove-file"
                        onClick={() => setQueue((items) => items.filter((entry) => entry.id !== item.id))}
                        disabled={batchBusy}
                        aria-label={`${item.file.name} queue থেকে remove করুন`}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {queue.length > 20 && (
                <div className="cr-queue-toggle">
                  <button
                    type="button"
                    className="cr-text-button"
                    onClick={() => setShowAllQueue((v) => !v)}
                  >
                    {showAllQueue ? 'কম তালিকা দেখান' : `সবগুলো ${queue.length}টি ফাইলের তালিকা দেখুন`}
                  </button>
                </div>
              )}
            </div>

            <div className="cr-overall-progress">
              <div className="cr-overall-heading">
                <strong>Upload progress</strong>
                <span>{overallProgress}%</span>
              </div>
              <div
                className="cr-progress-track"
                role="progressbar"
                aria-label="Combined upload progress"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={overallProgress}
              >
                <span style={{ width: `${overallProgress}%` }} />
              </div>
            </div>

            <div className="cr-upload-actions">
              <button className="cr-primary-button" disabled={batchBusy || !pendingCount}>
                {batchBusy ? 'Uploading...' : queue.some((item) => item.status === 'failed') ? 'Upload / Retry' : 'Upload recordings'}
              </button>
              <button
                type="button"
                className="cr-secondary-button"
                disabled={batchBusy || !queue.length}
                onClick={() => { setQueue([]); setCustomTitle(''); setOverallProgress(0); }}
              >
                Clear list
              </button>
            </div>
          </form>
        )}

        <p
          className={`cr-status-message${message ? ` is-${messageTone}` : ''}`}
          role="status"
          aria-live="polite"
        >
          {message}
        </p>

        <section className="cr-panel cr-toolbar" aria-labelledby="recordings-heading">
          <div className="cr-toolbar-heading">
            <div>
              <span className="cr-eyebrow">Library</span>
              <h2 id="recordings-heading">Recordings</h2>
            </div>
            <span className="cr-result-count" aria-live="polite">{resultLabel}</span>
          </div>
          <div className="cr-filter-grid">
            <label className="cr-search-field">
              <span>Search recordings</span>
              <span className="cr-search-control">
                <i className="fas fa-magnifying-glass" aria-hidden="true" />
                <input
                  placeholder="শিরোনাম বা নোট খুঁজুন"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(0); }}
                />
                {search && (
                  <button type="button" onClick={() => { setSearch(''); setPage(0); }} aria-label="Clear search">×</button>
                )}
              </span>
            </label>
            <label className="cr-status-filter">
              <span>Recording status</span>
              <select
                value={String(archived)}
                onChange={(e) => { setArchived(e.target.value === 'true'); setPage(0); setEdit(null); setConfirmArchiveId(null); }}
              >
                <option value="false">Active</option>
                <option value="true">Archived</option>
              </select>
            </label>
            <label className="cr-date-filter">
              <span>From date</span>
              <input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => { setDateFrom(e.target.value); setPage(0); }}
              />
            </label>
            <label className="cr-date-filter">
              <span>To date</span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => { setDateTo(e.target.value); setPage(0); }}
              />
            </label>
            <label className="cr-status-filter">
              <span>Sort recordings</span>
              <select value={sort} onChange={(e) => { setSort(e.target.value); setPage(0); }}>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="title">Title A–Z</option>
              </select>
            </label>
          </div>
          <div className="cr-filter-presets">
            <span>Quick date</span>
            <button type="button" onClick={() => setDatePreset(1)}>Today</button>
            <button type="button" onClick={() => setDatePreset(7)}>7 days</button>
            <button type="button" onClick={() => setDatePreset(30)}>30 days</button>
            <button type="button" className="cr-clear-filter" disabled={!hasFilters} onClick={clearFilters}>Clear filters</button>
          </div>
        </section>

        <section className="cr-recording-section" aria-label="Recording results" aria-busy={loading}>
          {loading && (
            <div className="cr-loading-list" aria-label="Loading recordings">
              {[0, 1, 2].map((item) => (
                <div className="cr-skeleton-card" key={item}>
                  <span className="cr-skeleton cr-skeleton-title" />
                  <span className="cr-skeleton cr-skeleton-line" />
                  <span className="cr-skeleton cr-skeleton-player" />
                </div>
              ))}
            </div>
          )}

          {!loading && listError && (
            <div className="cr-state-card cr-error-state" role="alert">
              <span className="cr-state-icon" aria-hidden="true">
                <i className="fas fa-triangle-exclamation" />
              </span>
              <div>
                <strong>তালিকা লোড করা যায়নি</strong>
                <p>{listError}</p>
              </div>
              <button type="button" onClick={() => refresh((v) => v + 1)}>Retry</button>
            </div>
          )}

          {!loading && !listError && rows.length === 0 && (
            <div className="cr-state-card cr-empty-state">
              <span className="cr-state-icon" aria-hidden="true">
                <i className="fas fa-headphones" />
              </span>
              <div>
                <strong>{archived ? 'Archived recording নেই' : 'কোনো recording পাওয়া যায়নি'}</strong>
                <p>{search || dateFrom || dateTo ? 'Search বা filter পরিবর্তন করে আবার চেষ্টা করুন।' : 'নতুন recording upload করলে এখানে দেখা যাবে।'}</p>
              </div>
            </div>
          )}

          {!loading && !listError && rows.map((row) => {
            const audioSrc = `${mediaUrl}/${row.id}/audio`;
            const hasAudioError = Boolean(audioErrors[row.id]);
            const isConfirming = confirmArchiveId === row.id;
            return (
              <article className="cr-recording-card" key={row.id}>
                {edit?.id === row.id ? (
                  <form className="cr-edit-form" onSubmit={(e) => { e.preventDefault(); save(edit); }}>
                    <div className="cr-edit-heading">
                      <span>Recording edit</span>
                      <strong>{row.title}</strong>
                    </div>
                    <label>
                      <span>শিরোনাম</span>
                      <input
                        required
                        maxLength={240}
                        value={edit.title}
                        onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                      />
                    </label>
                    <label>
                      <span>নোট</span>
                      <textarea
                        maxLength={4000}
                        value={edit.notes || ''}
                        onChange={(e) => setEdit({ ...edit, notes: e.target.value })}
                      />
                    </label>
                    <div className="cr-edit-actions">
                      <button className="cr-primary-button" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
                      <button type="button" className="cr-secondary-button" onClick={() => setEdit(null)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="cr-recording-info">
                      <div className="cr-recording-heading">
                        <div>
                          <span className={`cr-status-badge ${row.archived ? 'is-archived' : 'is-active'}`}>
                            {row.archived ? 'Archived' : 'Active'}
                          </span>
                          <h3>{row.title}</h3>
                        </div>
                        <span className="cr-recording-size">{formatBytes(row.bytes)}</span>
                      </div>
                      <p className="cr-recording-meta">
                        <span>{new Date(row.created_at).toLocaleString()}</span>
                        {extensionByMime[String(row.mime || '').toLowerCase()] && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="cr-recording-ext">
                              {extensionByMime[String(row.mime || '').toLowerCase()].toUpperCase()}
                            </span>
                          </>
                        )}
                      </p>
                      {row.notes && <p className="cr-recording-notes">{row.notes}</p>}
                    </div>
                    <div className="cr-player-area">
                      <audio
                        ref={(el) => {
                          if (el) audioRefs.current.set(row.id, el);
                          else audioRefs.current.delete(row.id);
                        }}
                        controls
                        preload="none"
                        src={audioSrc}
                        aria-label={row.title}
                        onPlay={() => handleAudioPlay(row.id)}
                        onError={() => setAudioErrors((prev) => ({
                          ...prev,
                          [row.id]: 'অডিও লোড হয়নি। লগইন সেশন বা সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।',
                        }))}
                      />
                      {hasAudioError && (
                        <div className="cr-audio-error" role="alert">
                          <span>{audioErrors[row.id]}</span>
                          <button type="button" className="cr-text-button" onClick={() => retryAudio(row.id)}>
                            Reload
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="cr-recording-actions">
                      <a
                        className="cr-text-button is-download"
                        href={audioSrc}
                        download={getDownloadName(row)}
                        rel="noopener"
                      >
                        <i className="fas fa-download" aria-hidden="true" /> Download
                      </a>
                      <button
                        type="button"
                        className="cr-text-button"
                        disabled={busy}
                        onClick={() => { setConfirmArchiveId(null); setEdit({ ...row }); }}
                      >
                        Edit
                      </button>
                      {isConfirming ? (
                        <div className="cr-inline-confirm" role="group" aria-label="Confirm status change">
                          <button
                            type="button"
                            className={row.archived ? 'cr-text-button is-restore' : 'cr-text-button is-archive'}
                            disabled={busy}
                            onClick={() => save({ ...row, archived: !row.archived })}
                          >
                            {busy ? '...' : 'নিশ্চিত'}
                          </button>
                          <button
                            type="button"
                            className="cr-text-button"
                            disabled={busy}
                            onClick={() => setConfirmArchiveId(null)}
                          >
                            বাতিল
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={row.archived ? 'cr-text-button is-restore' : 'cr-text-button is-archive'}
                          disabled={busy}
                          onClick={() => setConfirmArchiveId(row.id)}
                        >
                          {row.archived ? 'Restore' : 'Archive'}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </section>

        {!loading && !listError && rows.length > 0 && (
          <nav className="cr-pagination" aria-label="Recording pages">
            <button disabled={!page} onClick={() => setPage((v) => v - 1)}>Previous</button>
            <span aria-live="polite">Page {page + 1}</span>
            <button disabled={!more} onClick={() => setPage((v) => v + 1)}>Next</button>
          </nav>
        )}
      </div>
    </main>
  );
}
