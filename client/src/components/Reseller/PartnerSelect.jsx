import React, { useEffect, useMemo, useRef, useState } from 'react';
import '../../styles/PartnerSelect.css';

export const PARTNER_TYPE_META = {
  distribution_partner: {
    key: 'distribution_partner',
    label: 'Distribution',
    short: 'DIST',
    tone: 'dist',
  },
  channel_partner: {
    key: 'channel_partner',
    label: 'Channel',
    short: 'CH',
    tone: 'channel',
  },
  mac_partner: {
    key: 'mac_partner',
    label: 'MAC',
    short: 'MAC',
    tone: 'mac',
  },
};

export const normalizePartnerTypeKey = (raw) => {
  const s = String(raw || '').toLowerCase().trim();
  if (s.includes('channel')) return 'channel_partner';
  if (s.includes('mac')) return 'mac_partner';
  return 'distribution_partner';
};

export const getPartnerTypeMeta = (raw) =>
  PARTNER_TYPE_META[normalizePartnerTypeKey(raw)] || PARTNER_TYPE_META.distribution_partner;

const getDisplayName = (partner) =>
  partner?.name || partner?.reseller_name || partner?.company_name || `Partner #${partner?.id ?? ''}`;

const TYPE_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'distribution_partner', label: 'Distribution' },
  { key: 'channel_partner', label: 'Channel' },
  { key: 'mac_partner', label: 'MAC' },
];

/**
 * Searchable, type-aware partner selector dropdown.
 * Shows Distribution / Channel / MAC type labels, live search, and type filter chips.
 */
const PartnerSelect = ({
  id,
  ariaLabel = 'Partner',
  partners = [],
  value = '',
  onChange,
  placeholder = 'Select partner...',
  allowEmpty = false,
  emptyLabel = 'All partners',
  fallbackName = '',
  fallbackType = '',
  disabled = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [activeIndex, setActiveIndex] = useState(-1);

  const rootRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  const normalizedValue = value === null || value === undefined ? '' : String(value);

  const counts = useMemo(() => {
    const c = { all: 0, distribution_partner: 0, channel_partner: 0, mac_partner: 0 };
    (Array.isArray(partners) ? partners : []).forEach((p) => {
      c.all += 1;
      const key = normalizePartnerTypeKey(p?.partner_type);
      c[key] = (c[key] || 0) + 1;
    });
    return c;
  }, [partners]);

  const selectedPartner = useMemo(() => {
    if (!normalizedValue) return null;
    const found = (Array.isArray(partners) ? partners : []).find(
      (p) => String(p?.id) === normalizedValue,
    );
    if (found) return found;
    if (fallbackName) {
      return { id: normalizedValue, name: fallbackName, partner_type: fallbackType || '' };
    }
    return null;
  }, [partners, normalizedValue, fallbackName, fallbackType]);

  const filteredPartners = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (Array.isArray(partners) ? partners : []).filter((p) => {
      const tKey = normalizePartnerTypeKey(p?.partner_type);
      if (typeFilter !== 'all' && tKey !== typeFilter) return false;
      if (!q) return true;
      const meta = PARTNER_TYPE_META[tKey];
      const hay = [
        p?.name,
        p?.reseller_name,
        p?.company_name,
        p?.reseller_code,
        p?.pop_location,
        p?.phone,
        meta?.label,
        meta?.short,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [partners, search, typeFilter]);

  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => searchInputRef.current?.focus(), 20);
    const onOutsideClick = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', onOutsideClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setSearch('');
      setActiveIndex(-1);
    }
  }, [open]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-ps-idx="${activeIndex}"]`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open]);

  const handleSelect = (nextValue) => {
    setOpen(false);
    if (onChange) onChange(nextValue === null || nextValue === undefined ? '' : String(nextValue));
  };

  const handleListKeyDown = (e) => {
    const total = filteredPartners.length + (allowEmpty ? 1 : 0);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (total > 0) setActiveIndex((prev) => (prev + 1) % total);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (total > 0) setActiveIndex((prev) => (prev <= 0 ? total - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      if (allowEmpty && activeIndex === 0) {
        handleSelect('');
      } else {
        const idx = allowEmpty ? activeIndex - 1 : activeIndex;
        const item = filteredPartners[idx];
        if (item) handleSelect(item.id);
      }
    }
  };

  const selectedMeta = selectedPartner?.partner_type
    ? getPartnerTypeMeta(selectedPartner.partner_type)
    : null;

  return (
    <div ref={rootRef} className={`ps-root ${open ? 'is-open' : ''} ${className}`}>
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        className="ps-trigger"
        onClick={() => !disabled && setOpen((prev) => !prev)}
      >
        <span className="ps-trigger-main">
          {selectedPartner ? (
            <>
              <span className="ps-trigger-name">{getDisplayName(selectedPartner)}</span>
              {selectedMeta && (
                <span className={`ps-type-tag ps-type-tag--${selectedMeta.tone}`}>
                  {selectedMeta.short}
                </span>
              )}
            </>
          ) : (
            <span className="ps-placeholder">{allowEmpty ? emptyLabel : placeholder}</span>
          )}
        </span>
        <i className={`fas fa-chevron-${open ? 'up' : 'down'} ps-caret`} aria-hidden="true" />
      </button>

      {open && (
        <div className="ps-popover" role="dialog" aria-label="Search and filter partners">
          <div className="ps-search-row">
            <i className="fas fa-search ps-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              className="ps-search-input"
              placeholder="Search name, code, company, POP, phone..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleListKeyDown}
            />
            {search && (
              <button
                type="button"
                className="ps-clear-btn"
                aria-label="Clear search"
                onClick={() => {
                  setSearch('');
                  searchInputRef.current?.focus();
                }}
              >
                <i className="fas fa-times" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="ps-filter-row" role="group" aria-label="Filter by partner type">
            {TYPE_FILTERS.map((tf) => (
              <button
                key={tf.key}
                type="button"
                className={`ps-filter-btn ${typeFilter === tf.key ? 'is-active' : ''}`}
                onClick={() => {
                  setTypeFilter(tf.key);
                  setActiveIndex(-1);
                  searchInputRef.current?.focus();
                }}
              >
                <span>{tf.label}</span>
                <span className="ps-filter-count">{counts[tf.key] || 0}</span>
              </button>
            ))}
          </div>

          <div ref={listRef} className="ps-list" role="listbox" aria-label={ariaLabel}>
            {allowEmpty && (
              <button
                type="button"
                role="option"
                aria-selected={normalizedValue === ''}
                data-ps-idx={0}
                className={`ps-option ${normalizedValue === '' ? 'is-selected' : ''} ${activeIndex === 0 ? 'is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(0)}
                onClick={() => handleSelect('')}
              >
                <span className="ps-option-title">{emptyLabel}</span>
              </button>
            )}

            {filteredPartners.length === 0 ? (
              <div className="ps-empty">No matching partners found</div>
            ) : (
              filteredPartners.map((p, i) => {
                const optionIdx = allowEmpty ? i + 1 : i;
                const isSelected = String(p.id) === normalizedValue;
                const meta = getPartnerTypeMeta(p.partner_type);
                const subParts = [
                  p.reseller_code ? `#${p.reseller_code}` : null,
                  p.company_name &&
                  p.company_name.trim().toLowerCase() !== getDisplayName(p).trim().toLowerCase()
                    ? p.company_name.trim()
                    : null,
                  p.pop_location || null,
                ].filter(Boolean);

                return (
                  <button
                    key={p.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-ps-idx={optionIdx}
                    className={`ps-option ${isSelected ? 'is-selected' : ''} ${activeIndex === optionIdx ? 'is-active' : ''}`}
                    onMouseEnter={() => setActiveIndex(optionIdx)}
                    onClick={() => handleSelect(p.id)}
                  >
                    <div className="ps-option-top">
                      <span className="ps-option-title">{getDisplayName(p)}</span>
                      <span className={`ps-type-tag ps-type-tag--${meta.tone}`}>{meta.label}</span>
                    </div>
                    {subParts.length > 0 && (
                      <div className="ps-option-sub">{subParts.join(' · ')}</div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PartnerSelect;
