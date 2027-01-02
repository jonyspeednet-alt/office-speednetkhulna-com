import React, { useEffect, useRef, useState } from 'react';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const getDhakaCurrentYm = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  return y && m ? `${y}-${m}` : '2027-01';
};

const shiftYm = (ym, deltaMonths) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(ym || ''))) return getDhakaCurrentYm();
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const d = new Date(y, m - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const formatLabel = (ym) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(ym || ''))) return 'Select Month';
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return `${FULL_MONTHS[m - 1]} ${y}`;
};

const MonthYearPicker = ({ value, onChange, disabled = false, ariaLabel = 'Billing month' }) => {
  const [open, setOpen] = useState(false);
  const currentYm = getDhakaCurrentYm();
  const prevYm = shiftYm(currentYm, -1);

  const selectedValid = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ''));
  const selectedYear = selectedValid ? Number(value.slice(0, 4)) : Number(currentYm.slice(0, 4));
  const selectedMonth = selectedValid ? Number(value.slice(5, 7)) : Number(currentYm.slice(5, 7));

  const [viewYear, setViewYear] = useState(selectedYear);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (open) setViewYear(selectedYear);
  }, [open, selectedYear]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const emit = (ym) => {
    if (disabled || !ym || ym === value) {
      setOpen(false);
      return;
    }
    onChange(ym);
    setOpen(false);
  };

  return (
    <div
      ref={wrapRef}
      className="inv-month-picker position-relative d-inline-flex align-items-stretch"
      aria-label={ariaLabel}
      style={{
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        background: '#fff',
        height: '34px',
        userSelect: 'none',
      }}
    >
      <button
        type="button"
        disabled={disabled}
        title="Previous month"
        aria-label="Previous month"
        onClick={() => emit(shiftYm(value || currentYm, -1))}
        style={{
          border: 'none',
          background: 'transparent',
          padding: '0 10px',
          color: disabled ? '#94a3b8' : '#334155',
          cursor: disabled ? 'not-allowed' : 'pointer',
          borderRight: '1px solid #e2e8f0',
          borderRadius: '7px 0 0 7px',
        }}
      >
        <i className="fas fa-chevron-left" style={{ fontSize: '11px' }} />
      </button>

      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => !disabled && setOpen((o) => !o)}
        style={{
          border: 'none',
          background: open ? '#f1f5f9' : 'transparent',
          padding: '0 12px',
          minWidth: '148px',
          fontSize: '13px',
          fontWeight: 600,
          color: '#0f172a',
          cursor: disabled ? 'not-allowed' : 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '7px',
        }}
      >
        <i className="far fa-calendar-alt text-primary" style={{ fontSize: '12px' }} />
        <span>{formatLabel(value)}</span>
      </button>

      <button
        type="button"
        disabled={disabled}
        title="Next month"
        aria-label="Next month"
        onClick={() => emit(shiftYm(value || currentYm, 1))}
        style={{
          border: 'none',
          background: 'transparent',
          padding: '0 10px',
          color: disabled ? '#94a3b8' : '#334155',
          cursor: disabled ? 'not-allowed' : 'pointer',
          borderLeft: '1px solid #e2e8f0',
          borderRadius: '0 7px 7px 0',
        }}
      >
        <i className="fas fa-chevron-right" style={{ fontSize: '11px' }} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose billing month and year"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            zIndex: 1050,
            width: '268px',
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            boxShadow: '0 12px 28px rgba(15, 23, 42, 0.14)',
            padding: '12px',
          }}
        >
          <div className="d-flex align-items-center justify-content-between mb-2">
            <button
              type="button"
              aria-label="Previous year"
              className="btn btn-sm btn-light"
              onClick={() => setViewYear((y) => y - 1)}
              style={{ width: '30px', height: '28px', padding: 0 }}
            >
              <i className="fas fa-chevron-left" style={{ fontSize: '11px' }} />
            </button>
            <span style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>{viewYear}</span>
            <button
              type="button"
              aria-label="Next year"
              className="btn btn-sm btn-light"
              onClick={() => setViewYear((y) => y + 1)}
              style={{ width: '30px', height: '28px', padding: 0 }}
            >
              <i className="fas fa-chevron-right" style={{ fontSize: '11px' }} />
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: '6px',
              marginBottom: '10px',
            }}
          >
            {SHORT_MONTHS.map((label, idx) => {
              const mNum = idx + 1;
              const ym = `${viewYear}-${String(mNum).padStart(2, '0')}`;
              const isSelected = viewYear === selectedYear && mNum === selectedMonth;
              const isCurrent = ym === currentYm;
              return (
                <button
                  key={ym}
                  type="button"
                  onClick={() => emit(ym)}
                  style={{
                    border: isSelected
                      ? '1px solid #2563eb'
                      : isCurrent
                        ? '1px solid #93c5fd'
                        : '1px solid #e2e8f0',
                    background: isSelected ? '#2563eb' : isCurrent ? '#eff6ff' : '#fff',
                    color: isSelected ? '#fff' : isCurrent ? '#1d4ed8' : '#334155',
                    borderRadius: '6px',
                    padding: '6px 0',
                    fontSize: '12px',
                    fontWeight: isSelected || isCurrent ? 700 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div
            className="d-flex gap-2 pt-2"
            style={{ borderTop: '1px solid #e2e8f0' }}
          >
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary flex-fill"
              style={{ fontSize: '11px', padding: '4px 6px' }}
              onClick={() => emit(prevYm)}
            >
              গত মাস ({SHORT_MONTHS[Number(prevYm.slice(5, 7)) - 1]})
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-primary flex-fill"
              style={{ fontSize: '11px', padding: '4px 6px' }}
              onClick={() => emit(currentYm)}
            >
              চলতি মাস ({SHORT_MONTHS[Number(currentYm.slice(5, 7)) - 1]})
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MonthYearPicker;
