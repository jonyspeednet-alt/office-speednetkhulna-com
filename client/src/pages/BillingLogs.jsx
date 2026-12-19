import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getBillingLogs, getResellers } from '../services/resellerService';
import { formatDateTime } from '../utils/formatters';
import { formatMoney, getDhakaMonthYm } from '../constants/partnerConstants';
import { t } from '../i18n';
import PartnerSelect from '../components/Reseller/PartnerSelect';
import '../styles/BandwidthHub.css';

const BillingLogs = ({ embedded = false }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [resellers, setResellers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState(() => ({
    reseller_id: searchParams.get('reseller_id') || '',
    month: searchParams.get('month') || getDhakaMonthYm(),
  }));

  const load = useCallback(async (targetFilters = filters) => {
    setLoading(true);
    setError('');
    try {
      const data = await getBillingLogs(targetFilters.reseller_id);
      const month = targetFilters.month;
      const filtered = (Array.isArray(data) ? data : []).filter(
        (x) => !month || (x.effective_date || x.created_at || '').slice(0, 7) === month,
      );
      setRows(filtered);
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Failed to load billing logs');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    getResellers('', { status: 'all' })
      .then((d) => setResellers(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load(filters);
  }, [load, filters]);

  const updateFilter = (key, value) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      const nextParams = new URLSearchParams();
      if (next.reseller_id) nextParams.set('reseller_id', next.reseller_id);
      if (next.month) nextParams.set('month', next.month);
      setSearchParams(nextParams, { replace: true });
      return next;
    });
  };

  const resetFilters = () => {
    const defaults = { reseller_id: '', month: getDhakaMonthYm() };
    setFilters(defaults);
    setSearchParams({}, { replace: true });
  };

  const bodyContent = (
    <>
      {!embedded && (
        <header className="bw-header">
          <div className="bw-header-title">
            <div className="bw-header-icon" aria-hidden="true">
              <i className="fas fa-file-invoice-dollar" />
            </div>
            <div>
              <p className="bw-eyebrow">{t('partnerHub.eyebrow')}</p>
              <h1 className="bw-title">{t('billingLogs.title')}</h1>
              <p className="bw-subtitle">{t('monthlySummary.autoBillNotice')}</p>
            </div>
          </div>

          <div className="bw-header-actions no-print">
            <Link to="/monthly-summary" className="bw-btn bw-btn-ghost">
              <i className="fas fa-chart-line" aria-hidden="true" />
              <span>Monthly Summary</span>
            </Link>
            <button type="button" onClick={() => window.print()} className="bw-btn bw-btn-primary">
              <i className="fas fa-print" aria-hidden="true" />
              <span>{t('billingLogs.print')}</span>
            </button>
          </div>
        </header>
      )}

      <section className="bw-toolbar no-print">
          <div className="bw-field bw-field--grow">
            <label htmlFor="blReseller" className="bw-field-label">
              {t('billingLogs.resellerSelect')}
            </label>
            <PartnerSelect
              id="blReseller"
              ariaLabel={t('billingLogs.resellerSelect')}
              partners={resellers}
              value={filters.reseller_id}
              allowEmpty
              emptyLabel={t('billingLogs.allResellers')}
              className="ps-root--full"
              onChange={(v) => updateFilter('reseller_id', v)}
            />
          </div>

          <div className="bw-field">
            <label htmlFor="blMonth" className="bw-field-label">
              {t('billingLogs.monthSelect')}
            </label>
            <input
              id="blMonth"
              type="month"
              className="bw-input"
              value={filters.month}
              onChange={(e) => updateFilter('month', e.target.value)}
            />
          </div>

          <div className="bw-toolbar-actions">
            <button type="button" className="bw-btn bw-btn-ghost" onClick={resetFilters}>
              <i className="fas fa-rotate-left" aria-hidden="true" />
              <span>{t('bwHub.resetFilters')}</span>
            </button>
            <button type="button" className="bw-btn bw-btn-primary" onClick={() => load(filters)}>
              <i className="fas fa-filter" aria-hidden="true" />
              <span>{t('billingLogs.filter')}</span>
            </button>
            {embedded && (
              <button type="button" onClick={() => window.print()} className="bw-btn bw-btn-primary bw-btn-sm">
                <i className="fas fa-print" aria-hidden="true" />
                <span>{t('billingLogs.print')}</span>
              </button>
            )}
          </div>
        </section>

        {error && (
          <div className="bw-alert" role="alert">
            {error}
          </div>
        )}

        <section className="bw-card">
          <div className="bw-table-wrap">
            <table className="bw-table">
              <thead>
                <tr>
                  <th>{t('billingLogs.dateTime')}</th>
                  <th>{t('billingLogs.reseller')}</th>
                  <th className="bw-num-col">{t('billingLogs.description')}</th>
                  <th>{t('billingLogs.action')}</th>
                  <th>{t('billingLogs.note')}</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                      <i className="fas fa-spinner fa-spin me-2" aria-hidden="true" />
                      {t('app.loading')}
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: '2.25rem', color: 'var(--text-muted)' }}>
                      {t('billingLogs.noLogs')}
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => {
                    const resellerName =
                      r.reseller_name ||
                      resellers.find((x) => String(x.id) === String(r.reseller_id))?.name ||
                      `#${r.reseller_id || ''}`;
                    const amt = Number(r.amount ?? r.transaction_amount ?? 0);
                    return (
                      <tr key={r.id}>
                        <td className="bw-tabular" style={{ whiteSpace: 'nowrap' }}>
                          {formatDateTime(r.effective_date || r.created_at)}
                        </td>
                        <td>
                          {r.reseller_id ? (
                            <Link to={`/reseller-profile/${r.reseller_id}`} className="fw-semibold text-decoration-none">
                              {resellerName}
                            </Link>
                          ) : (
                            <span className="fw-semibold">{resellerName}</span>
                          )}
                        </td>
                        <td className="bw-num-col fw-semibold">{formatMoney(amt)} ৳</td>
                        <td>
                          <span className="bw-tag bw-tag-neutral">{r.log_type}</span>
                        </td>
                        <td style={{ color: 'var(--text-muted)' }}>{r.note ?? r.change_desc ?? '-'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
    </>
  );

  if (embedded) return <div className="d-flex flex-column gap-3">{bodyContent}</div>;

  return (
    <div className="bw-shell">
      <div className="bw-container">{bodyContent}</div>
    </div>
  );
};

export default BillingLogs;
