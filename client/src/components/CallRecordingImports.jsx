import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import api from '../config/axiosConfig';

const endpoint = '/api/call-recordings/imports';
const zipLimit = 10 * 1024 ** 3;
const audioLimit = 2 * 1024 ** 3;
const audioName = /\.(mp3|m4a|wav|ogg|webm|flac|aac)$/i;

const statusLabels = {
  uploading: 'আপলোড হচ্ছে',
  queued: 'কিউতে আছে',
  processing: 'প্রসেস হচ্ছে',
  complete: 'সম্পন্ন',
  failed: 'ব্যর্থ',
  cancelled: 'বাতিল',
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

function assertCryptoSubtle() {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw Error('বাল্ক আপলোডের জন্য HTTPS (নিরাপদ সংযোগ) বা localhost প্রয়োজন।');
  }
}

function handleStorage(account, mode, work) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('call-recording-import-handles', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handles');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('handles', mode);
      const request = work(tx.objectStore('handles'), account);
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

const loadHandle = (account) => handleStorage(account, 'readonly', (store, key) => store.get(key));
const saveHandle = (account, item) => handleStorage(account, 'readwrite', (store, key) => store.put(item, key));
const clearHandle = (account) => handleStorage(account, 'readwrite', (store, key) => store.delete(key));
const toHex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

function loadDismissed(account) {
  try {
    const raw = localStorage.getItem(`cr-dismissed-imports-${account || 'anon'}`);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveDismissed(account, ids) {
  try {
    localStorage.setItem(`cr-dismissed-imports-${account || 'anon'}`, JSON.stringify(ids.slice(-200)));
  } catch {
    // ignore storage quota errors
  }
}

async function fingerprint(file) {
  assertCryptoSubtle();
  const sample = 128 * 1024;
  const fingerprintBytes = await new Blob([
    JSON.stringify([file.name, file.size, file.lastModified]),
    file.slice(0, sample),
    file.slice(Math.max(0, file.size - sample)),
  ]).arrayBuffer();
  return toHex(await crypto.subtle.digest('SHA-256', fingerprintBytes));
}

async function folderFiles(directory, prefix = '') {
  const files = [];
  for await (const [name, entry] of directory.entries()) {
    const relative = prefix + name;
    if (entry.kind === 'directory') files.push(...await folderFiles(entry, `${relative}/`));
    else if (audioName.test(name)) files.push({ relative, entry });
    if (files.length > 10000) throw Error('এই ফোল্ডারে ১০,০০০টির বেশি সমর্থিত অডিও ফাইল রয়েছে।');
  }
  return files.sort((a, b) => (a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0));
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const abort = () => {
    clearTimeout(timer);
    reject(signal.reason);
  };
  const done = () => {
    signal.removeEventListener('abort', abort);
    resolve();
  };
  const timer = setTimeout(done, ms);
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
});

async function retryTransfer(run, signal) {
  for (let attempt = 0; ; attempt += 1) {
    signal.throwIfAborted();
    try {
      return await run();
    } catch (error) {
      const status = error.response?.status;
      if (signal.aborted || (status && status < 500 && status !== 408 && status !== 429) || attempt === 5) throw error;
      await sleep(Math.min(15000, 1000 * 2 ** attempt), signal);
    }
  }
}

export default function CallRecordingImports({ pickerRef, onSaved }) {
  const [jobs, setJobs] = useState([]);
  const [audioPending, setAudioPending] = useState(0);
  const [message, setMessage] = useState('');
  const [pollError, setPollError] = useState('');
  const [active, setActive] = useState(false);
  const [snapshot, setSnapshot] = useState(null);
  const [resumeAvailable, setResumeAvailable] = useState(false);
  const [account] = useState(() => {
    try { return String(JSON.parse(localStorage.getItem('user'))?.id || ''); }
    catch { return ''; }
  });
  const [dismissedIds, setDismissedIds] = useState(() => loadDismissed(account));
  const inputRef = useRef(null);
  const folderRef = useRef(null);
  const transfer = useRef(null);
  const lastProgressAt = useRef(0);
  const recentCompleted = useRef(new Set());
  const recentAudioComplete = useRef(null);
  const refresh = useRef(onSaved);
  refresh.current = onSaved;

  useEffect(() => {
    if (!active) return undefined;
    function warnBeforeLeave(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => window.removeEventListener('beforeunload', warnBeforeLeave);
  }, [active]);

  function dismissJob(id) {
    setDismissedIds((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id];
      saveDismissed(account, next);
      return next;
    });
  }

  function updateSnapshot(next, force = false) {
    const now = Date.now();
    if (!force && now - lastProgressAt.current < 120) return;
    lastProgressAt.current = now;
    setSnapshot(next);
  }

  async function refreshJobs(signal) {
    const { data } = await api.get(endpoint, { signal });
    const jobList = Array.isArray(data?.jobs) ? data.jobs : [];
    setJobs(jobList);
    setAudioPending(Number(data?.audioPending) || 0);
    setPollError('');
    const complete = new Set(jobList.filter((job) => job.status === 'complete' && job.saved).map((job) => job.id));
    if (
      [...complete].some((id) => !recentCompleted.current.has(id))
      || (recentAudioComplete.current !== null && recentAudioComplete.current !== data.audioComplete)
    ) {
      refresh.current?.();
    }
    recentCompleted.current = complete;
    recentAudioComplete.current = data.audioComplete;
    return jobList;
  }

  async function upload(file, kind, id, signal, prefix = '') {
    if (file.size < 1 || file.size > (kind === 'zip' ? zipLimit : audioLimit)) {
      throw Error(kind === 'zip' ? 'সর্বোচ্চ 10 GiB পর্যন্ত ZIP ফাইল নির্বাচন করুন।' : 'অডিও ফাইল 1 byte থেকে 2 GiB-এর মধ্যে হতে হবে।');
    }
    const stamp = await fingerprint(file);
    const name = file.name;
    if (name.length > 240) throw Error('ফাইলের নাম ২৪০ অক্ষরের বেশি হতে পারবে না।');
    const known = id
      ? null
      : (await refreshJobs(signal)).find(
        (job) => job.status === 'uploading' && job.fingerprint === stamp && job.kind === kind && job.name === name,
      );
    const uploadId = id || known?.id || generateId();
    const path = `${endpoint}/${uploadId}`;
    const { data } = await retryTransfer(() => api.post(path, {
      name, kind, fingerprint: stamp, bytes: file.size,
    }, { signal }), signal);
    if (data.status !== 'uploading') {
      if (kind === 'zip') {
        setMessage('এই ZIP ফাইলটি আগেই কিউতে যোগ বা ইম্পোর্ট করা হয়েছে।');
      }
      return false;
    }
    const received = new Set(data.received || []);
    const total = Math.ceil(file.size / data.partBytes);
    for (let part = 1; part <= total; part += 1) {
      if (received.has(part)) continue;
      signal.throwIfAborted();
      const offset = (part - 1) * data.partBytes;
      const body = file.slice(offset, offset + data.partBytes);
      await retryTransfer(() => api.put(`${path}/parts/${part}`, body, {
        signal,
        timeout: 0,
        headers: { 'Content-Type': 'application/octet-stream' },
        onUploadProgress: ({ loaded }) => updateSnapshot({ name: prefix + name, done: offset + loaded, size: file.size }),
      }), signal);
      updateSnapshot({ name: prefix + name, done: offset + body.size, size: file.size }, true);
    }
    await retryTransfer(() => api.post(`${path}/complete`, {}, { signal, timeout: 0 }), signal);
    return true;
  }

  async function run(source, handles = {}) {
    if (transfer.current) return;
    const controller = new AbortController();
    transfer.current = controller;
    setActive(true);
    setMessage('');
    const execute = async () => {
      const { signal } = controller;
      let batch;
      let uploaded = false;
      if (source.kind === 'zip') {
        uploaded = await upload(source.file || await source.handle.getFile(), 'zip', undefined, signal);
      } else {
        assertCryptoSubtle();
        batch = source.files || await folderFiles(source.handle);
        if (!batch.length) throw Error('কোনো সমর্থিত অডিও ফাইল পাওয়া যায়নি।');
        const paths = batch.map((item) => item.relative).join('\n');
        const folderStamp = toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(paths)));
        if (source.folderStamp !== folderStamp) source.cursor = 0;
        source.folderStamp = folderStamp;
        source.id ||= folderStamp;
        let failed = 0;
        for (let index = source.cursor || 0; index < batch.length; index += 1) {
          signal.throwIfAborted();
          const item = batch[index];
          const idHash = toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${source.id}:${item.relative}`)));
          const id = `${idHash.slice(0, 8)}-${idHash.slice(8, 12)}-4${idHash.slice(13, 16)}-a${idHash.slice(17, 20)}-${idHash.slice(20, 32)}`;
          try {
            await upload(item.file || await item.entry.getFile(), 'audio', id, signal, `${index + 1}/${batch.length} · `);
          } catch (error) {
            if (signal.aborted) throw error;
            const status = error.response?.status;
            if ((!status && error.isAxiosError) || [401, 403, 408, 429].includes(status) || status >= 500) throw error;
            failed += 1;
          }
          if (source.handle && account) await saveHandle(account, { ...source, cursor: index + 1 }).catch(() => {});
        }
        if (failed) {
          setMessage(`${failed}টি ফোল্ডার ফাইল কিউ করা যায়নি। ফাইল সাইজ যাচাই করে আলাদাভাবে চেষ্টা করুন।`);
        } else {
          setMessage('ফোল্ডারের সব ফাইল ইম্পোর্ট কিউতে যোগ হয়েছে।');
        }
      }
      if (source.handle && account) await clearHandle(account).catch(() => {});
      setResumeAvailable(false);
      await refreshJobs(signal);
      if (!batch && uploaded) setMessage('ZIP গ্রহণ করা হয়েছে। সার্ভার ইম্পোর্ট চলাকালে এই পেজ বন্ধ করলেও সমস্যা নেই।');
    };
    try {
      if (source.handle && account && !handles.restoring) {
        try { await saveHandle(account, source); }
        catch { setMessage('ব্রাউজার এই ফাইলটি মনে রাখতে পারেনি। রিফ্রেশের পর আবার নির্বাচন করুন।'); }
      }
      if (navigator.locks) {
        await navigator.locks.request(`recording-import-${account}`, { signal: controller.signal }, execute);
      } else {
        await execute();
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage(error.response?.data?.message || error.message || 'আপলোড থেমে গেছে। চালিয়ে যেতে ফাইলটি আবার নির্বাচন করুন।');
        setResumeAvailable(Boolean(source.handle));
      } else if (source.handle) {
        setResumeAvailable(true);
      }
    } finally {
      transfer.current = null;
      setActive(false);
      setSnapshot(null);
    }
  }

  async function pick(kind) {
    if (transfer.current) return;
    try {
      if (kind === 'zip' && window.showOpenFilePicker) {
        const [handle] = await window.showOpenFilePicker({
          types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }],
        });
        await run({ kind, handle });
      } else if (kind === 'folder' && window.showDirectoryPicker) {
        const handle = await window.showDirectoryPicker({ mode: 'read' });
        const previous = account ? await loadHandle(account).catch(() => null) : null;
        const same = previous?.kind === 'folder' && await handle.isSameEntry(previous.handle);
        await run({ kind, handle, id: same ? previous.id : generateId(), cursor: same ? previous.cursor : 0 });
      } else {
        (kind === 'zip' ? inputRef : folderRef).current?.click();
      }
    } catch (error) {
      if (error.name === 'SecurityError' || error.name === 'NotAllowedError') {
        (kind === 'zip' ? inputRef : folderRef).current?.click();
      } else if (error.name !== 'AbortError') {
        setMessage(error.message);
      }
    }
  }

  useImperativeHandle(pickerRef, () => ({ pick }));

  async function resume(prompt) {
    if (!account || transfer.current) return;
    const source = await loadHandle(account);
    if (!source?.handle) return;
    const permission = prompt
      ? await source.handle.requestPermission({ mode: 'read' })
      : await source.handle.queryPermission({ mode: 'read' });
    setResumeAvailable(permission !== 'granted');
    if (permission === 'granted') await run(source, { restoring: true });
  }

  useEffect(() => {
    const controller = new AbortController();
    const poll = () => refreshJobs(controller.signal).catch((error) => {
      if (controller.signal.aborted) return;
      const status = error.response?.status;
      setPollError(
        status === 403
          ? 'ইম্পোর্ট স্ট্যাটাস দেখার অনুমতি নেই।'
          : status === 503
            ? 'ইম্পোর্ট সার্ভিস এখন পাওয়া যাচ্ছে না।'
            : 'ইম্পোর্ট স্ট্যাটাস আপডেট হয়নি।',
      );
    });
    poll();
    const timer = setInterval(poll, 5000);
    const onConnection = () => resume(false).catch(() => {});
    onConnection();
    window.addEventListener('online', onConnection);
    return () => {
      window.removeEventListener('online', onConnection);
      clearInterval(timer);
      controller.abort();
      transfer.current?.abort();
    };
  }, [account]);

  async function cancel(job) {
    try {
      await api.delete(`${endpoint}/${job.id}`);
      await refreshJobs();
      setMessage('আপলোড বাতিল করা হয়েছে।');
    } catch (error) {
      setMessage(error.response?.status === 409 ? 'এই ব্যাচটি ইতোমধ্যে প্রসেস হচ্ছে।' : 'বাতিল করা যায়নি। আবার চেষ্টা করুন।');
    }
  }

  const dismissedSet = new Set(dismissedIds);
  const visible = jobs.filter(
    (job) => !dismissedSet.has(job.id) && (job.kind === 'zip' || ['uploading', 'failed'].includes(job.status)),
  );
  const shouldShow = active || visible.length > 0 || audioPending > 0 || message || pollError || resumeAvailable;

  return (
    <>
      <input
        hidden
        ref={inputRef}
        type="file"
        accept=".zip"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) run({ kind: 'zip', file });
        }}
      />
      <input
        hidden
        ref={folderRef}
        type="file"
        webkitdirectory=""
        multiple
        onChange={(event) => {
          const files = [...(event.target.files || [])]
            .filter((file) => audioName.test(file.name))
            .map((file) => ({
              relative: file.webkitRelativePath || file.name,
              file,
            }))
            .sort((a, b) => (a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0));
          event.target.value = '';
          if (files.length) run({ kind: 'folder', files });
          else setMessage('নির্বাচিত ফোল্ডারে কোনো সমর্থিত অডিও ফাইল পাওয়া যায়নি।');
        }}
      />
      {shouldShow && (
        <section className="cr-panel cr-zip-progress-panel" aria-label="Recording imports">
          <div className="cr-queue-heading">
            <strong>Recording imports</strong>
            <div className="cr-import-actions">
              {active && (
                <button type="button" className="cr-secondary-button" onClick={() => transfer.current?.abort()}>
                  বিরতি দিন
                </button>
              )}
              {resumeAvailable && !active && (
                <button
                  type="button"
                  className="cr-secondary-button"
                  onClick={() => resume(true).catch((error) => setMessage(error.message))}
                >
                  আবার শুরু করুন
                </button>
              )}
            </div>
          </div>
          {pollError && <p className="cr-import-error" role="alert">{pollError}</p>}
          {message && <p className="cr-zip-status-text" role="status">{message}</p>}
          {snapshot && (
            <div className="cr-overall-progress">
              <div className="cr-overall-heading">
                <strong>{snapshot.name}</strong>
                <span>{formatBytes(snapshot.done)} / {formatBytes(snapshot.size)} ({Math.min(100, Math.floor((snapshot.done * 100) / snapshot.size))}%)</span>
              </div>
              <div
                className="cr-progress-track"
                role="progressbar"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={Math.min(100, Math.floor((snapshot.done * 100) / snapshot.size))}
              >
                <span style={{ width: `${Math.min(100, Math.floor((snapshot.done * 100) / snapshot.size))}%` }} />
              </div>
            </div>
          )}
          {audioPending > 0 && <p className="cr-zip-status-text">{audioPending}টি অডিও ফাইল ইম্পোর্টের অপেক্ষায় আছে</p>}
          {visible.map((job) => {
            const totalParts = Math.max(1, Math.ceil(job.bytes / job.partBytes));
            const receivedCount = (job.received || []).length;
            const canDismiss = ['complete', 'failed', 'cancelled'].includes(job.status);
            return (
              <div key={job.id} className="cr-import-job">
                <div className="cr-overall-heading">
                  <strong>{job.name}</strong>
                  <span className={`cr-import-badge is-${job.status}`}>{statusLabels[job.status] || job.status}</span>
                </div>
                {job.status === 'uploading' ? (
                  <p className="cr-import-job-meta">
                    {receivedCount} / {totalParts} পার্ট গৃহীত ({formatBytes(job.bytes)})
                    {!active && (
                      <span className="cr-import-actions">
                        <button type="button" className="cr-text-button" onClick={() => pick(job.kind === 'zip' ? 'zip' : 'folder')}>
                          আবার নির্বাচন করুন
                        </button>
                        <button type="button" className="cr-text-button is-archive" onClick={() => cancel(job)}>
                          বাতিল
                        </button>
                      </span>
                    )}
                  </p>
                ) : (
                  <div className="cr-import-job-meta">
                    <span>
                      {job.entries > 0 ? `${job.next_entry} / ${job.entries} যাচাই · ` : ''}
                      {job.saved} সংরক্ষিত · {job.duplicates} ডুপ্লিকেট · {job.skipped} বাদ · {job.failed} ব্যর্থ
                    </span>
                    <span className="cr-import-actions">
                      {job.status === 'failed' && !active && (
                        <button type="button" className="cr-text-button" onClick={() => pick(job.kind === 'zip' ? 'zip' : 'folder')}>
                          আবার চেষ্টা করুন
                        </button>
                      )}
                      {canDismiss && (
                        <button type="button" className="cr-text-button" onClick={() => dismissJob(job.id)}>
                          সরান
                        </button>
                      )}
                    </span>
                  </div>
                )}
                {job.error && <p className="cr-import-error">{job.error}</p>}
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
