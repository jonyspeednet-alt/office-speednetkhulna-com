import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { acknowledgeNotice, getNotice } from '../services/noticeService';
import { t } from '../i18n';
import '../styles/NoticeTicker.css';

export const LOGIN_POPUP_FLAG = 'notice_login_popup_pending';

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

const readLoginPopupFlag = () => {
  try {
    return sessionStorage.getItem(LOGIN_POPUP_FLAG) === '1';
  } catch {
    return false;
  }
};

const clearLoginPopupFlag = () => {
  try {
    sessionStorage.removeItem(LOGIN_POPUP_FLAG);
  } catch {
    /* ignore storage errors */
  }
};

const NoticePopupModal = () => {
  const queryClient = useQueryClient();
  const [queue, setQueue] = useState([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  // Notices dismissed during the current mounted tab session.
  const dismissedIdsRef = useRef(new Set());
  // Tracks whether the post-login popup check has already run for this session.
  const loginCheckDoneRef = useRef(false);

  const { data, isSuccess } = useQuery({
    queryKey: ['activeNotices'],
    queryFn: getNotice,
    staleTime: 15 * 1000,
    refetchInterval: 30 * 1000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  const sortedNotices = useMemo(() => {
    const raw = Array.isArray(data?.notices) ? data.notices : [];
    return sortNotices(raw);
  }, [data?.notices]);

  useEffect(() => {
    if (!isSuccess || data === undefined) return;

    const isTrue = (v) => v === true || v === 1 || v === 'true' || v === 't';

    const isFreshLogin = !loginCheckDoneRef.current && readLoginPopupFlag();
    if (isFreshLogin) {
      loginCheckDoneRef.current = true;
      clearLoginPopupFlag();

      // On every fresh login, show all active pinned, popup, and urgent notices
      // even if they were already acknowledged in a previous session.
      const loginQueue = sortedNotices.filter((notice) => {
        const isPinned = isTrue(notice?.is_pinned);
        const isPopup = isTrue(notice?.show_popup);
        const isUrgent = normalizePriority(notice?.priority) === 'urgent';
        return (isPinned || isPopup || isUrgent) && !dismissedIdsRef.current.has(notice.id);
      });

      if (loginQueue.length > 0) {
        setQueue(loginQueue);
        setActiveIdx(0);
      }
      return;
    }

    if (!loginCheckDoneRef.current) {
      loginCheckDoneRef.current = true;
    }

    // Live auto-popup while logged in: only newly published unread notices.
    const newlyUnread = sortedNotices.filter((notice) => {
      const isUrgent = normalizePriority(notice?.priority) === 'urgent';
      const shouldPopup = isTrue(notice?.is_pinned) || isTrue(notice?.show_popup) || isUrgent;
      const isRead = isTrue(notice?.is_acknowledged);
      return shouldPopup && !isRead && !dismissedIdsRef.current.has(notice.id);
    });

    if (newlyUnread.length === 0) return;

    setQueue((prev) => {
      const existingIds = new Set(prev.map((item) => item.id));
      const additions = newlyUnread.filter((item) => !existingIds.has(item.id));
      if (additions.length === 0) return prev;
      return sortNotices([...prev, ...additions]);
    });
  }, [data, isSuccess, sortedNotices]);

  const isOpen = queue.length > 0;
  const safeIdx = isOpen ? Math.min(activeIdx, queue.length - 1) : 0;
  const currentNotice = isOpen ? queue[safeIdx] : null;

  const closeForSession = useCallback(() => {
    queue.forEach((item) => {
      if (item?.id != null) dismissedIdsRef.current.add(item.id);
    });
    setQueue([]);
    setActiveIdx(0);
  }, [queue]);

  const handleGotIt = useCallback(async () => {
    if (!currentNotice || submitting) return;
    setSubmitting(true);
    const id = currentNotice.id;
    const needsAck = !currentNotice.is_acknowledged;
    dismissedIdsRef.current.add(id);

    try {
      if (needsAck) {
        await acknowledgeNotice(id);
        queryClient.invalidateQueries({ queryKey: ['activeNotices'] });
      }
    } catch {
      // Do not trap the user behind a popup if acknowledgment request fails.
    } finally {
      setSubmitting(false);
      setQueue((prev) => {
        const remaining = prev.filter((item) => item.id !== id);
        setActiveIdx((prevIdx) => (remaining.length === 0 ? 0 : Math.min(prevIdx, remaining.length - 1)));
        return remaining;
      });
    }
  }, [currentNotice, queryClient, submitting]);

  const handleDismissAll = useCallback(async () => {
    if (!isOpen || submitting) return;
    setSubmitting(true);
    const unreadIds = queue.filter((item) => !item.is_acknowledged).map((item) => item.id);
    queue.forEach((item) => {
      if (item?.id != null) dismissedIdsRef.current.add(item.id);
    });

    try {
      if (unreadIds.length > 0) {
        await Promise.allSettled(unreadIds.map((id) => acknowledgeNotice(id)));
        queryClient.invalidateQueries({ queryKey: ['activeNotices'] });
      }
    } finally {
      setSubmitting(false);
      setQueue([]);
      setActiveIdx(0);
    }
  }, [isOpen, queryClient, queue, submitting]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        closeForSession();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeForSession, isOpen]);

  if (!isOpen || !currentNotice) return null;

  const prio = normalizePriority(currentNotice.priority);
  const displayDate = formatDate(currentNotice.effective_date || currentNotice.created_at);

  return (
    <div
      className="nt-modal-backdrop nt-popup-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nt-popup-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeForSession();
      }}
    >
      <div className={`nt-modal nt-popup-modal is-${prio}`}>
        <header className="nt-modal-head">
          <div className="nt-modal-head-left">
            <div className="nt-modal-title-wrap">
              <span className={`nt-modal-icon nt-popup-icon is-${prio}`} aria-hidden="true">
                <i className={`fas ${priorityIcon(prio)}`} />
              </span>
              <div>
                <h3 id="nt-popup-title">{t('noticeBar.popupHeading')}</h3>
                {queue.length > 1 ? (
                  <span className="nt-modal-sub nt-tabular">
                    {t('noticeBar.popupCounter')
                      .replace('{current}', String(safeIdx + 1))
                      .replace('{total}', String(queue.length))}
                  </span>
                ) : (currentNotice.is_pinned || currentNotice.show_popup || prio === 'urgent') ? (
                  <span className="nt-modal-sub">{t('noticeBar.popupPinnedNote')}</span>
                ) : null}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="nt-close-btn"
            onClick={closeForSession}
            aria-label={t('noticeBar.close')}
          >
            <i className="fas fa-xmark" aria-hidden="true" />
          </button>
        </header>

        <div className="nt-modal-body">
          <article className={`nt-detail is-${prio}`}>
            <div className="nt-detail-meta">
              <span className={`nt-badge is-${prio}`}>
                <i className={`fas ${priorityIcon(prio)}`} aria-hidden="true" />
                <span>{priorityLabel(prio)}</span>
              </span>
              {currentNotice.is_pinned && (
                <span className="nt-meta-pin">
                  <i className="fas fa-thumbtack" aria-hidden="true" /> {t('noticeBar.pinned')}
                </span>
              )}
              <span className="nt-meta-cat">{formatCategory(currentNotice.category)}</span>
              {currentNotice.reference_no && (
                <span className="nt-meta-ref nt-mono">
                  {t('noticeBar.referenceLabel')}: {currentNotice.reference_no}
                </span>
              )}
              {displayDate && (
                <time className="nt-meta-date nt-tabular">{displayDate}</time>
              )}
            </div>
            <h4 className="nt-detail-title">{currentNotice.title}</h4>
            <p className="nt-detail-content">{currentNotice.content}</p>
          </article>
        </div>

        <footer className="nt-modal-foot nt-popup-foot">
          <div className="nt-popup-foot-left">
            {queue.length > 1 && (
              <>
                <button
                  type="button"
                  className="nt-foot-btn"
                  disabled={safeIdx === 0 || submitting}
                  onClick={() => setActiveIdx((prev) => Math.max(0, prev - 1))}
                >
                  <i className="fas fa-chevron-left" aria-hidden="true" />
                  <span>{t('noticeBar.popupPrev')}</span>
                </button>
                <button
                  type="button"
                  className="nt-foot-btn"
                  disabled={safeIdx >= queue.length - 1 || submitting}
                  onClick={() => setActiveIdx((prev) => Math.min(queue.length - 1, prev + 1))}
                >
                  <span>{t('noticeBar.popupNext')}</span>
                  <i className="fas fa-chevron-right" aria-hidden="true" />
                </button>
              </>
            )}
          </div>

          <div className="nt-popup-foot-right">
            {queue.length > 1 && (
              <button
                type="button"
                className="nt-foot-btn"
                disabled={submitting}
                onClick={handleDismissAll}
              >
                {t('noticeBar.popupDismissAll')}
              </button>
            )}
            <button
              type="button"
              className="nt-primary-btn"
              disabled={submitting}
              onClick={handleGotIt}
            >
              <i className="fas fa-check" aria-hidden="true" />
              <span>{t('noticeBar.popupGotIt')}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};

export default NoticePopupModal;
