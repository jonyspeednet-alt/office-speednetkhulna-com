import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import Swal from 'sweetalert2';
import { saveWeekendDutyNoticeMeta } from '../services/attendanceService';
import {
  DEFAULT_NOTICE_SIGNATORIES,
  DEFAULT_NOTICE_SUBTITLE,
  DEFAULT_NOTICE_TITLE,
  formatDateDotBn,
  formatDateOnlyDhakaBn,
  getDisplayMemberName,
  toBnDigits,
} from '../utils/weekendDutyUtils';
import '../styles/WeekendDutyNoticeModal.css';

const DutyNameList = ({ names = [] }) => {
  if (!names.length) return <span className="wdn-empty-name" aria-label="নির্ধারিত হয়নি">—</span>;
  return (
    <ul className="wdn-member-list" aria-label="নির্ধারিত কর্মীরা">
      {names.map((name, idx) => (
        <li key={`${name}-${idx}`}>{name}</li>
      ))}
    </ul>
  );
};

const WeekendDutyNoticeModal = ({
  open,
  onClose,
  month,
  monthSchedule = [],
  noticeMeta,
  canEditRoster = false,
  onMetaSaved,
}) => {
  const sheetRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [showRevision, setShowRevision] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);

  const [title, setTitle] = useState(DEFAULT_NOTICE_TITLE);
  const [subtitle, setSubtitle] = useState(DEFAULT_NOTICE_SUBTITLE);
  const [signatories, setSignatories] = useState(DEFAULT_NOTICE_SIGNATORIES);
  const [lastUpdatedNote, setLastUpdatedNote] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(noticeMeta?.title || DEFAULT_NOTICE_TITLE);
    setSubtitle(noticeMeta?.subtitle || DEFAULT_NOTICE_SUBTITLE);
    const sigs =
      Array.isArray(noticeMeta?.signatories) && noticeMeta.signatories.length > 0
        ? noticeMeta.signatories
        : DEFAULT_NOTICE_SIGNATORIES;
    setSignatories(sigs);
    setLastUpdatedNote(noticeMeta?.lastUpdatedNote || '');
    setShowRevision(Number(noticeMeta?.revisionNo || 1) > 1);
    setEditingMeta(false);
  }, [open, noticeMeta]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const rows = useMemo(() => {
    return (monthSchedule || []).map((day) => {
      const entries = day.entries || [];
      const daySupport = [];
      const nightSupport = [];
      const technicians = [];
      const unassigned = [];

      for (const e of entries) {
        const name = getDisplayMemberName(e);
        if (e.duty_group === 'day_support') daySupport.push(name);
        else if (e.duty_group === 'night_support') nightSupport.push(name);
        else if (e.duty_group === 'technician') technicians.push(name);
        else unassigned.push(name);
      }

      return {
        date: day.date,
        dateBn: formatDateDotBn(day.date),
        daySupport,
        nightSupport,
        technicians,
        unassigned,
        hasUnassigned: unassigned.length > 0,
      };
    });
  }, [monthSchedule]);

  const hasAnyUnassigned = useMemo(() => rows.some((r) => r.hasUnassigned), [rows]);
  const revisionNo = Number(noticeMeta?.revisionNo || 1);
  const updatedDateBn = formatDateOnlyDhakaBn(noticeMeta?.updatedAt);

  if (!open) return null;

  const handleDownloadPng = async () => {
    const el = sheetRef.current;
    if (!el || downloading) return;
    setDownloading(true);
    let exportSheet = null;
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      exportSheet = el.cloneNode(true);
      exportSheet.removeAttribute('id');
      exportSheet.style.position = 'absolute';
      exportSheet.style.left = '-10000px';
      exportSheet.style.top = '0';
      exportSheet.style.transform = 'none';
      exportSheet.style.zoom = '1';
      exportSheet.style.width = '960px';
      exportSheet.style.minWidth = '960px';
      exportSheet.style.height = 'auto';
      exportSheet.style.boxShadow = 'none';
      document.body.appendChild(exportSheet);

      const canvas = await html2canvas(exportSheet, {
        scale: 2.5,
        width: 960,
        height: exportSheet.scrollHeight,
        windowWidth: 960,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });
      const link = document.createElement('a');
      const revSuffix = revisionNo > 1 ? `_v${revisionNo}` : '';
      link.download = `Shukrabar_Duty_Notice_${month}${revSuffix}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      console.error('[WeekendDutyNotice] PNG download failed:', err);
      Swal.fire('ত্রুটি', 'নোটিশের ছবি ডাউনলোড করা যায়নি। অনুগ্রহ করে প্রিন্ট/PDF ব্যবহার করুন।', 'error');
    } finally {
      if (exportSheet?.parentNode) exportSheet.parentNode.removeChild(exportSheet);
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    document.body.classList.add('wdn-printing');
    const cleanup = () => {
      document.body.classList.remove('wdn-printing');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1200);
  };

  const handleSignatoryChange = (index, val) => {
    setSignatories((prev) => prev.map((s, i) => (i === index ? val : s)));
  };

  const handleSaveMeta = async () => {
    if (!canEditRoster || savingMeta) return;
    setSavingMeta(true);
    try {
      const cleanSigs = signatories.map((s) => s.trim()).filter(Boolean);
      const res = await saveWeekendDutyNoticeMeta({
        month,
        title: title.trim() || DEFAULT_NOTICE_TITLE,
        subtitle: subtitle.trim() || DEFAULT_NOTICE_SUBTITLE,
        signatories: cleanSigs.length > 0 ? cleanSigs : DEFAULT_NOTICE_SIGNATORIES,
        lastUpdatedNote: lastUpdatedNote.trim() || null,
      });
      if (res?.noticeMeta) {
        onMetaSaved?.(res.noticeMeta);
      }
      setEditingMeta(false);
      Swal.fire({
        icon: 'success',
        title: 'সংরক্ষিত হয়েছে',
        text: 'নোটিশের লেখা আপডেট হয়েছে।',
        timer: 1400,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire('ত্রুটি', err?.response?.data?.message || 'নোটিশের লেখা সেভ করা যায়নি।', 'error');
    } finally {
      setSavingMeta(false);
    }
  };

  return (
    <div
      className="wdn-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wdn-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="wdn-dialog">
        <div className="wdn-dialog-head wdn-no-print">
          <div className="wdn-dialog-title-wrap">
            <h2 id="wdn-modal-title" className="wdn-dialog-title">
              ডিউটি নোটিশ প্রিভিউ ও ডাউনলোড
            </h2>
            <span className="wdn-dialog-sub">
              সংস্করণ {toBnDigits(revisionNo)}
              {updatedDateBn ? ` · সর্বশেষ আপডেট ${updatedDateBn}` : ''}
            </span>
          </div>

          <button
            type="button"
            className="wdn-close-btn"
            onClick={onClose}
            aria-label="বন্ধ করুন"
          >
            <i className="fas fa-xmark" aria-hidden="true" />
          </button>
        </div>

        <div className="wdn-toolbar wdn-no-print">
          <label className="wdn-check-label">
            <input
              type="checkbox"
              checked={showRevision}
              onChange={(e) => setShowRevision(e.target.checked)}
            />
            <span>সংস্করণ ও আপডেট তারিখ দেখাও</span>
          </label>

          <div className="wdn-toolbar-actions">
            {canEditRoster && (
              <button
                type="button"
                className={`wdr-btn ${editingMeta ? 'is-soft-active' : ''}`}
                onClick={() => setEditingMeta((v) => !v)}
              >
                <i className="fas fa-pen" aria-hidden="true" />
                <span>{editingMeta ? 'সম্পাদনা বন্ধ' : 'লেখা পরিবর্তন'}</span>
              </button>
            )}
            <button type="button" className="wdr-btn" onClick={handlePrint}>
              <i className="fas fa-print" aria-hidden="true" />
              <span>প্রিন্ট / PDF</span>
            </button>
            <button
              type="button"
              className="wdr-btn is-primary"
              onClick={handleDownloadPng}
              disabled={downloading}
            >
              <i className={`fas ${downloading ? 'fa-spinner fa-spin' : 'fa-download'}`} aria-hidden="true" />
              <span>{downloading ? 'তৈরি হচ্ছে...' : 'ছবি ডাউনলোড (PNG)'}</span>
            </button>
          </div>
        </div>

        {canEditRoster && editingMeta && (
          <div className="wdn-editor wdn-no-print">
            <div className="wdn-editor-grid">
              <label className="wdn-field">
                <span>শিরোনাম</span>
                <input
                  type="text"
                  className="wdr-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={140}
                />
              </label>

              <label className="wdn-field">
                <span>আপডেট নোট (ঐচ্ছিক)</span>
                <input
                  type="text"
                  className="wdr-input"
                  placeholder="যেমন: ১৮ তারিখের টেকনিশিয়ান পরিবর্তন করা হয়েছে"
                  value={lastUpdatedNote}
                  onChange={(e) => setLastUpdatedNote(e.target.value)}
                  maxLength={300}
                />
              </label>
            </div>

            <label className="wdn-field">
              <span>নির্দেশনা / সাবটাইটেল</span>
              <input
                type="text"
                className="wdr-input"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                maxLength={400}
              />
            </label>

            <div className="wdn-sig-editor">
              <span className="wdn-sig-editor-label">নিচের স্বাক্ষর পদবি (আদেশক্রমে)</span>
              <div className="wdn-sig-inputs">
                {signatories.map((sig, idx) => (
                  <input
                    key={idx}
                    type="text"
                    className="wdr-input"
                    value={sig}
                    onChange={(e) => handleSignatoryChange(idx, e.target.value)}
                    placeholder={`পদবি ${idx + 1}`}
                    maxLength={80}
                  />
                ))}
              </div>
            </div>

            <div className="wdn-editor-foot">
              <button
                type="button"
                className="wdr-btn"
                onClick={() => setEditingMeta(false)}
                disabled={savingMeta}
              >
                বাতিল
              </button>
              <button
                type="button"
                className="wdr-btn is-primary"
                onClick={handleSaveMeta}
                disabled={savingMeta}
              >
                <i className={`fas ${savingMeta ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true" />
                <span>{savingMeta ? 'সেভ হচ্ছে...' : 'লেখা সেভ করুন'}</span>
              </button>
            </div>
          </div>
        )}

        <div className="wdn-preview-scroll">
          <div className="wdn-sheet-frame">
            <div ref={sheetRef} className="wdn-sheet">
              {showRevision && (
                <div className="wdn-revision-line">
                  <span>
                    {revisionNo > 1
                      ? `সংশোধিত সংস্করণ: ${toBnDigits(revisionNo)}`
                      : `সংস্করণ: ${toBnDigits(revisionNo)}`}
                  </span>
                  {updatedDateBn && <span>আপডেট: {updatedDateBn}</span>}
                </div>
              )}

              <h1 className="wdn-notice-title">{title || DEFAULT_NOTICE_TITLE}</h1>
              <p className="wdn-notice-subtitle">{subtitle || DEFAULT_NOTICE_SUBTITLE}</p>

              {showRevision && lastUpdatedNote.trim() && (
                <p className="wdn-revision-note">সংশোধন নোট: {lastUpdatedNote.trim()}</p>
              )}

              <table className={`wdn-table${hasAnyUnassigned ? ' has-unassigned' : ''}`}>
                <thead>
                  <tr>
                    <th className="col-date">তারিখ</th>
                    <th className="col-support">দিনে সাপোর্ট</th>
                    <th className="col-support">রাতে সাপোর্ট</th>
                    <th className="col-tech">টেকনিশিয়ান</th>
                    {hasAnyUnassigned && <th className="col-other">অন্যান্য</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={hasAnyUnassigned ? 5 : 4} className="wdn-empty-cell">
                        এই মাসের কোনো শুক্রবারের তালিকা পাওয়া যায়নি
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr key={r.date}>
                        <td className="col-date">{r.dateBn}</td>
                        <td className="col-support">
                          <DutyNameList names={r.daySupport} />
                        </td>
                        <td className="col-support">
                          <DutyNameList names={r.nightSupport} />
                        </td>
                        <td className="col-tech">
                          <DutyNameList names={r.technicians} />
                        </td>
                        {hasAnyUnassigned && (
                          <td className="col-other">
                            <DutyNameList names={r.unassigned} />
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              <div className="wdn-order-by">
                <span>আদেশক্রমে</span>
              </div>

              <div className="wdn-signatories">
                {signatories
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .map((sig, idx) => (
                    <div key={idx} className="wdn-sig-item">
                      <span>{sig}</span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WeekendDutyNoticeModal;
