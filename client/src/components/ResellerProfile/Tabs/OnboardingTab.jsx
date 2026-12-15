import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getPartnerOnboardings } from '../../../services/partnerOnboardingService';

const STATUS_TONE = {
  converted: 'success',
  approved: 'info',
  rejected: 'danger',
};

const OnboardingTab = ({ resellerId }) => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await getPartnerOnboardings({
          reseller_id: resellerId,
          limit: 20,
        });
        if (!cancelled) setRows(Array.isArray(data?.rows) ? data.rows : Array.isArray(data) ? data : []);
      } catch (e) {
        if (!cancelled) {
          setError(
            e?.response?.data?.message || e.message || 'অনবোর্ডিং তথ্য লোড করা যায়নি',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    if (resellerId) load();
    return () => {
      cancelled = true;
    };
  }, [resellerId]);

  if (loading) {
    return (
      <div className="rp-loading-page">
        <div className="spinner-border text-primary" role="status" aria-hidden="true" />
        <span>অনবোর্ডিং তথ্য লোড হচ্ছে...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rp-tab-body">
        <div className="rp-warning-banner rp-warning-banner--danger" role="alert">
          <i className="fas fa-exclamation-circle" aria-hidden="true" />
          <span>{error}</span>
        </div>
      </div>
    );
  }

  if (!rows.length) {
    return (
      <div className="rp-tab-body">
        <div className="rp-empty-panel">
          <i className="fas fa-file-alt rp-empty-icon" aria-hidden="true" />
          <div className="rp-empty-title">কোনো অনবোর্ডিং ফর্ম পাওয়া যায়নি</div>
          <div className="rp-empty-sub">
            এই পার্টনারের জন্য এখনো কোনো অনবোর্ডিং ফর্ম তৈরি করা হয়নি।
          </div>
          <Link
            to={`/partner-onboarding-form?reseller_id=${resellerId}`}
            className="rp-btn rp-btn-primary mt-2"
          >
            <i className="fas fa-plus" aria-hidden="true" />
            <span>নতুন অনবোর্ডিং ফর্ম</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rp-tab-body">
      <div className="rp-section-head">
        <div>
          <h2 className="rp-section-title">অনবোর্ডিং ইতিহাস</h2>
          <p className="rp-section-sub">এই পার্টনারের সংশ্লিষ্ট অনবোর্ডিং ফর্মসমূহ</p>
        </div>
        <Link
          to={`/partner-onboarding-form?reseller_id=${resellerId}`}
          className="rp-btn rp-btn-ghost"
        >
          <i className="fas fa-plus" aria-hidden="true" />
          <span>নতুন ফর্ম</span>
        </Link>
      </div>

      <div className="rp-info-panel">
        <div className="rp-table-scroll">
          <table className="rp-table">
            <thead>
              <tr>
                <th>রেফারেন্স</th>
                <th>নাম</th>
                <th>ধরন</th>
                <th>স্ট্যাটাস</th>
                <th>তারিখ</th>
                <th className="rp-num-col">অ্যাকশন</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const tone = STATUS_TONE[String(row.status || '').toLowerCase()] || 'muted';
                const dateVal = row.onboarding_date || row.created_at;
                return (
                  <tr key={row.id}>
                    <td className="rp-mono rp-bold-cell">{row.ref_number || '—'}</td>
                    <td>{row.partner_name || '—'}</td>
                    <td>
                      <span className="rp-code-tag">{row.partner_type || '—'}</span>
                    </td>
                    <td>
                      <span className={`rp-tag rp-tag--${tone}`}>
                        {row.status || '—'}
                      </span>
                    </td>
                    <td className="rp-tabular rp-muted-cell">
                      {dateVal ? new Date(dateVal).toLocaleDateString('en-GB') : '—'}
                    </td>
                    <td className="rp-num-col">
                      <Link
                        to={`/partner-onboarding-form?onboarding_id=${row.id}`}
                        className="rp-btn rp-btn-ghost rp-btn-xs"
                      >
                        <i className="fas fa-eye" aria-hidden="true" />
                        <span>দেখুন</span>
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default OnboardingTab;
