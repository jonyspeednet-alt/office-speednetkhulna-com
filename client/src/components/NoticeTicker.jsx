import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getNotice } from '../services/noticeService';
import { getLatestMonthlyAward } from '../services/employeeOfTheMonthService';
import '../styles/NoticeTicker.css';

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
};

const priorityLabel = (priority) => {
  if (priority === 'urgent') return 'Urgent';
  if (priority === 'important') return 'Important';
  return 'Notice';
};

const NoticeTicker = () => {
  const [expandedIds, setExpandedIds] = useState([]);
  const { data, isLoading, error } = useQuery({
    queryKey: ['activeNotices'],
    queryFn: getNotice,
    staleTime: 1000 * 60,
    refetchInterval: 1000 * 60 * 2,
    retry: 1,
  });

  const { data: latestAward } = useQuery({
    queryKey: ['latestEmployeeOfTheMonth'],
    queryFn: getLatestMonthlyAward,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const notices = Array.isArray(data?.notices) ? data.notices : [];
  const awardMonth = latestAward?.award_month
    ? new Date(`${latestAward.award_month}-01T00:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : '';

  if (isLoading && !latestAward) return null;
  if (error && !latestAward && notices.length === 0) return null;
  if (notices.length === 0 && !latestAward) return null;

  const toggleExpanded = (id) => {
    setExpandedIds((current) => (current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]));
  };

  return (
    <section className="notice-board" aria-label="Latest notices and updates">
      <div className="notice-board-heading">
        <div className="notice-board-icon"><i className="fas fa-bullhorn" aria-hidden="true"></i></div>
        <div>
          <p className="notice-board-eyebrow">Office Communication</p>
          <h2>Notice Board</h2>
        </div>
        {notices.length > 0 && <span className="notice-board-count">{notices.length} active</span>}
      </div>

      {latestAward && (
        <div className="notice-award-row" role="status">
          <i className="fas fa-award" aria-hidden="true"></i>
          <span><strong>Employee of the Month</strong> — {latestAward.employee_name}{awardMonth ? `, ${awardMonth}` : ''}</span>
        </div>
      )}

      {notices.length > 0 ? (
        <div className="notice-board-list">
          {notices.map((notice) => {
            const expanded = expandedIds.includes(notice.id);
            return (
              <article
                className={`notice-board-card priority-${notice.priority || 'normal'}`}
                key={notice.id}
              >
                <div className="notice-board-card-top">
                  <div className="notice-board-meta">
                    <span className={`notice-priority-tag priority-label-${notice.priority || 'normal'}`}>
                      {priorityLabel(notice.priority)}
                    </span>
                    {notice.is_pinned && (
                      <>
                        <span className="notice-meta-sep" aria-hidden="true">·</span>
                        <span className="notice-pinned-text">
                          <i className="fas fa-thumbtack" aria-hidden="true"></i> Pinned
                        </span>
                      </>
                    )}
                    <span className="notice-meta-sep" aria-hidden="true">·</span>
                    <span className="notice-category-text">
                      {String(notice.category || 'general').replace(/_/g, ' ')}
                    </span>
                    {notice.reference_no && (
                      <>
                        <span className="notice-meta-sep" aria-hidden="true">·</span>
                        <span className="notice-ref-mono">{notice.reference_no}</span>
                      </>
                    )}
                  </div>
                  <time>{formatDate(notice.effective_date || notice.created_at)}</time>
                </div>
                <h3>{notice.title}</h3>
                <p className={expanded ? 'notice-board-content expanded' : 'notice-board-content'}>
                  {notice.content}
                </p>
                {String(notice.content || '').length > 180 && (
                  <button
                    type="button"
                    className="notice-read-more"
                    onClick={() => toggleExpanded(notice.id)}
                    aria-expanded={expanded}
                  >
                    {expanded ? 'Show less' : 'Read full notice'}
                    <i className={`fas fa-chevron-${expanded ? 'up' : 'down'}`} aria-hidden="true"></i>
                  </button>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <p className="notice-board-empty">There are no active notices right now.</p>
      )}
    </section>
  );
};

export default NoticeTicker;
