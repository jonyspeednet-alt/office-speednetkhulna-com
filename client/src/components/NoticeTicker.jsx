import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getNotice } from '../services/noticeService';
import { t } from '../i18n';
import '../styles/NoticeTicker.css';

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
};

const normalizePriority = (raw) => {
  const p = String(raw || '').trim().toLowerCase();
  if (p === 'urgent') return 'urgent';
  if (p === 'important') return 'important';
  return 'normal';
};

const priorityLabel = (priority) => {
  if (priority === 'urgent') return t('noticeBar.priorityUrgent');
  if (priority === 'important') return t('noticeBar.priorityImportant');
  return t('noticeBar.priorityNormal');
};

const priorityIcon = (priority) => {
  if (priority === 'urgent') return 'fa-triangle-exclamation';
  if (priority === 'important') return 'fa-circle-exclamation';
  return 'fa-bullhorn';
};

const formatCategory = (raw) => String(raw || 'general').replace(/_/g, ' ');

const sortNotices = (list) =>
  [...list].sort((a, b) => {
    const pinDiff = Number(Boolean(b?.is_pinned)) - Number(Boolean(a?.is_pinned));
    if (pinDiff !== 0) return pinDiff;
    const rank = { urgent: 0, important: 1, normal: 2 };
    const prioDiff = (rank[normalizePriority(a?.priority)] ?? 2) - (rank[normalizePriority(b?.priority)] ?? 2);
    if (prioDiff !== 0) return prioDiff;
    const timeA = new Date(a?.effective_date || a?.created_at || 0).getTime() || 0;
    const timeB = new Date(b?.effective_date || b?.created_at || 0).getTime() || 0;
    return timeB - timeA;
  });

const NoticeTicker = () => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedNoticeId, setSelectedNoticeId] = useState(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['activeNotices'],
    queryFn: getNotice,
    staleTime: 1000 * 60,
    refetchInterval: 1000 * 60 * 2,
    retry: 1,
  });

  const notices = useMemo(() => {
    const raw = Array.isArray(data?.notices) ? data.notices : [];
    return sortNotices(raw);
  }, [data?.notices]);

  const safeIndex = notices.length > 0 ? activeIndex % notices.length : 0;
  const currentNotice = notices[safeIndex] || null;
  const selectedNotice = selectedNoticeId
    ? notices.find((item) => item.id === selectedNoticeId) || null
    : null;

  useEffect(() => {
    if (notices.length <= 1 || paused || modalOpen) return undefined;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % notices.length);
    }, 7000);
    return () => clearInterval(timer);
  }, [notices.length, paused, modalOpen]);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  if (isLoading || error || notices.length === 0 || !currentNotice) return null;

  const currentPriority = normalizePriority(currentNotice.priority);

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + notices.length) % notices.length);
  };

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % notices.length);
  };

  const openNoticeDetail = (notice) => {
    setSelectedNoticeId(notice?.id ?? null);
    setModalOpen(true);
  };

  const openAllNotices = () => {
    setSelectedNoticeId(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
  };

  return (
    <>
      <section
        className={`nt-bar is-${currentPriority}`}
        aria-label={t('noticeBar.ariaLabel')}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
      >
        <div className="nt-lead">
          <span className={`nt-badge is-${currentPriority}`}>
            <i className={`fas ${priorityIcon(currentPriority)}`} aria-hidden="true" />
            <span>{priorityLabel(currentPriority)}</span>
          </span>
          {currentNotice.is_pinned && (
            <span className="nt-pin" title={t('noticeBar.pinned')} aria-label={t('noticeBar.pinned')}>
              <i className="fas fa-thumbtack" aria-hidden="true" />
            </span>
          )}
        </div>

        <button
          type="button"
          className="nt-headline"
          onClick={() => openNoticeDetail(currentNotice)}
          title={currentNotice.title}
        >
          <span className="nt-title">{currentNotice.title}</span>
          {formatDate(currentNotice.effective_date || currentNotice.created_at) && (
            <span className="nt-date nt-tabular">
              {formatDate(currentNotice.effective_date || currentNotice.created_at)}
            </span>
          )}
        </button>

        <div className="nt-controls">
          {notices.length > 1 && (
            <div className="nt-pager">
              <button
                type="button"
                className="nt-icon-btn"
                onClick={handlePrev}
                aria-label={t('noticeBar.prevNotice')}
              >
                <i className="fas fa-chevron-left" aria-hidden="true" />
              </button>
              <span className="nt-counter nt-tabular">
                {safeIndex + 1}/{notices.length}
              </span>
              <button
                type="button"
                className="nt-icon-btn"
                onClick={handleNext}
                aria-label={t('noticeBar.nextNotice')}
              >
                <i className="fas fa-chevron-right" aria-hidden="true" />
              </button>
            </div>
          )}

          <button
            type="button"
            className="nt-all-btn"
            onClick={openAllNotices}
          >
            <span>{t('noticeBar.viewAll')}</span>
            {notices.length > 1 && <span className="nt-all-count nt-tabular">({notices.length})</span>}
          </button>
        </div>
      </section>

      {modalOpen && (
        <div
          className="nt-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nt-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="nt-modal">
            <header className="nt-modal-head">
              <div className="nt-modal-head-left">
                {selectedNotice && notices.length > 1 && (
                  <button
                    type="button"
                    className="nt-back-btn"
                    onClick={() => setSelectedNoticeId(null)}
                    aria-label={t('noticeBar.backToList')}
                  >
                    <i className="fas fa-arrow-left" aria-hidden="true" />
                    <span>{t('noticeBar.backToList')}</span>
                  </button>
                )}
                {!selectedNotice && (
                  <div className="nt-modal-title-wrap">
                    <i className="fas fa-bullhorn nt-modal-icon" aria-hidden="true" />
                    <div>
                      <h3 id="nt-modal-title">{t('noticeBar.modalTitle')}</h3>
                      <span className="nt-modal-sub nt-tabular">
                        {t('noticeBar.activeCount').replace('{count}', String(notices.length))}
                      </span>
                    </div>
                  </div>
                )}
                {selectedNotice && notices.length <= 1 && (
                  <h3 id="nt-modal-title">{t('noticeBar.modalTitle')}</h3>
                )}
              </div>

              <button
                type="button"
                className="nt-close-btn"
                onClick={closeModal}
                aria-label={t('noticeBar.close')}
              >
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            </header>

            <div className="nt-modal-body">
              {selectedNotice ? (
                <article className={`nt-detail is-${normalizePriority(selectedNotice.priority)}`}>
                  <div className="nt-detail-meta">
                    <span className={`nt-badge is-${normalizePriority(selectedNotice.priority)}`}>
                      <i className={`fas ${priorityIcon(normalizePriority(selectedNotice.priority))}`} aria-hidden="true" />
                      <span>{priorityLabel(normalizePriority(selectedNotice.priority))}</span>
                    </span>
                    {selectedNotice.is_pinned && (
                      <span className="nt-meta-pin">
                        <i className="fas fa-thumbtack" aria-hidden="true" /> {t('noticeBar.pinned')}
                      </span>
                    )}
                    <span className="nt-meta-cat">{formatCategory(selectedNotice.category)}</span>
                    {selectedNotice.reference_no && (
                      <span className="nt-meta-ref nt-mono">
                        {t('noticeBar.referenceLabel')}: {selectedNotice.reference_no}
                      </span>
                    )}
                    <time className="nt-meta-date nt-tabular">
                      {formatDate(selectedNotice.effective_date || selectedNotice.created_at)}
                    </time>
                  </div>
                  <h4 id={notices.length > 1 ? 'nt-modal-title' : undefined} className="nt-detail-title">
                    {selectedNotice.title}
                  </h4>
                  <p className="nt-detail-content">{selectedNotice.content}</p>
                </article>
              ) : notices.length === 0 ? (
                <p className="nt-empty">{t('noticeBar.empty')}</p>
              ) : (
                <div className="nt-list">
                  {notices.map((notice) => {
                    const prio = normalizePriority(notice.priority);
                    return (
                      <button
                        type="button"
                        key={notice.id}
                        className={`nt-list-item is-${prio}`}
                        onClick={() => setSelectedNoticeId(notice.id)}
                      >
                        <div className="nt-list-top">
                          <div className="nt-list-meta">
                            <span className={`nt-badge is-${prio}`}>
                              {priorityLabel(prio)}
                            </span>
                            {notice.is_pinned && (
                              <span className="nt-meta-pin">
                                <i className="fas fa-thumbtack" aria-hidden="true" /> {t('noticeBar.pinned')}
                              </span>
                            )}
                            <span className="nt-meta-cat">{formatCategory(notice.category)}</span>
                            {notice.reference_no && (
                              <span className="nt-meta-ref nt-mono">{notice.reference_no}</span>
                            )}
                          </div>
                          <time className="nt-meta-date nt-tabular">
                            {formatDate(notice.effective_date || notice.created_at)}
                          </time>
                        </div>
                        <div className="nt-list-title-row">
                          <strong>{notice.title}</strong>
                          <i className="fas fa-chevron-right nt-list-arrow" aria-hidden="true" />
                        </div>
                        <p className="nt-list-excerpt">{notice.content}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <footer className="nt-modal-foot">
              <button type="button" className="nt-foot-btn" onClick={closeModal}>
                {t('noticeBar.close')}
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
};

export default NoticeTicker;
