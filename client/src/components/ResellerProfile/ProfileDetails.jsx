import React from 'react';
import { fmtDate, money, partnerTypeLabel } from '../../utils/formatters';

const parseSafeHttpUrl = (raw) => {
  const trimmed = String(raw || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return null;
  const hasProtocol = /^https?:\/\//i.test(trimmed);
  if (!hasProtocol && !/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(hasProtocol ? trimmed : `https://${trimmed}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
};

const isValidCoordinate = (val, min, max) => {
  if (val === null || val === undefined || String(val).trim() === '') return false;
  const n = Number(val);
  return Number.isFinite(n) && n >= min && n <= max;
};

const DetailRow = ({ label, children }) => (
  <div className="rp-detail-row">
    <span className="rp-detail-label">{label}</span>
    <span className="rp-detail-val">{children}</span>
  </div>
);

const ProfileDetails = ({ reseller, partners = [], can, onEditClick }) => {
  const isChannel = reseller.partner_type === 'channel_partner';
  const isMac = reseller.partner_type === 'mac_partner';
  const hasMultiplePartners = partners.length > 1;
  const safeNttnUrl = parseSafeHttpUrl(reseller.nttn_link);
  const hasCoords =
    isValidCoordinate(reseller.latitude, -90, 90) &&
    isValidCoordinate(reseller.longitude, -180, 180);

  const statusKey = String(reseller.status || 'active').toLowerCase();
  const statusText =
    statusKey === 'active'
      ? 'সক্রিয়'
      : statusKey === 'suspended'
        ? 'সাসপেন্ডেড'
        : 'নিষ্ক্রিয়';

  const showFinancialExtras =
    can.can_view_financials &&
    (Number(reseller.security_deposit || 0) > 0 ||
      Number(reseller.otc_charge || 0) > 0 ||
      Number(reseller.real_ip_count || 0) > 0);

  return (
    <div className="rp-tab-body">
      <div className="rp-section-head">
        <div>
          <h2 className="rp-section-title">প্রোফাইল বিবরণ</h2>
          <p className="rp-section-sub">
            পার্টনারের সাধারণ তথ্য, যোগাযোগ এবং কানেকশন কনফিগারেশন
          </p>
        </div>
        {can.can_edit_profile && (
          <button
            type="button"
            className="rp-btn rp-btn-ghost"
            onClick={onEditClick}
          >
            <i className="fas fa-edit" aria-hidden="true" />
            <span>এডিট করুন</span>
          </button>
        )}
      </div>

      {hasMultiplePartners && (
        <div className="rp-info-panel mb-3">
          <div className="rp-panel-label">পার্টনার তালিকা ({partners.length})</div>
          <div className="rp-table-scroll">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>নাম</th>
                  <th>যোগাযোগ নম্বর</th>
                </tr>
              </thead>
              <tbody>
                {partners.map((p, i) => (
                  <tr key={p.id || i}>
                    <td className="rp-muted-cell">{i + 1}</td>
                    <td className="rp-bold-cell">{p.partner_name || '—'}</td>
                    <td>
                      {p.contact_no ? (
                        <a href={`tel:${p.contact_no}`} className="rp-link">
                          <i className="fas fa-phone me-1" aria-hidden="true" />
                          {p.contact_no}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="rp-details-two-col">
        <div className="rp-info-panel">
          <div className="rp-panel-label">সাধারণ তথ্য</div>
          <div className="rp-details-grid">
            <DetailRow label="কোম্পানি">{reseller.company_name || '—'}</DetailRow>
            <DetailRow label="ফোন">
              {reseller.phone ? (
                <a href={`tel:${reseller.phone}`} className="rp-link rp-tabular">
                  {reseller.phone}
                </a>
              ) : (
                '—'
              )}
            </DetailRow>
            <DetailRow label="ইউজার আইডি">
              <span className="rp-mono">{reseller.reseller_code || '—'}</span>
            </DetailRow>
            <DetailRow label="পার্টনার ধরন">
              {partnerTypeLabel(reseller.partner_type)}
            </DetailRow>
            <DetailRow label="স্ট্যাটাস">
              <span className={`rp-inline-status rp-inline-status--${statusKey}`}>
                <span className="rp-status-dot" aria-hidden="true" />
                {statusText}
              </span>
            </DetailRow>
          </div>
        </div>

        <div className="rp-info-panel">
          <div className="rp-panel-label">ঠিকানা ও কানেকশন</div>
          <div className="rp-details-grid">
            {!isChannel && (
              <DetailRow label="কানেকশন">
                {[reseller.nttn_type, reseller.connection_type]
                  .filter(Boolean)
                  .join(', ') || '—'}
              </DetailRow>
            )}
            {isChannel && (
              <>
                <DetailRow label="মোট ইউজার">
                  <span className="rp-tabular">
                    {Number(reseller.channel_user_count || 0).toLocaleString('en-US')}
                  </span>
                </DetailRow>
                <DetailRow label="সক্রিয় ইউজার">
                  <span className="rp-tabular">
                    {Number(
                      reseller.channel_active_user_count ??
                        reseller.channel_user_count ??
                        0,
                    ).toLocaleString('en-US')}
                  </span>
                </DetailRow>
              </>
            )}
            {!isChannel && (
              <DetailRow label="NTTN লিংক">
                {reseller.nttn_link ? (
                  safeNttnUrl ? (
                    <a
                      href={safeNttnUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rp-link"
                    >
                      <i className="fas fa-external-link-alt me-1" aria-hidden="true" />
                      {reseller.nttn_link}
                    </a>
                  ) : (
                    <span>{reseller.nttn_link}</span>
                  )
                ) : (
                  '—'
                )}
              </DetailRow>
            )}
            <DetailRow label="যোগদানের তারিখ">
              <span className="rp-tabular">{fmtDate(reseller.joining_date)}</span>
            </DetailRow>
            <DetailRow label="POP লোকেশন">{reseller.pop_location || '—'}</DetailRow>
            {hasCoords && (
              <DetailRow label="ম্যাপ অবস্থান">
                <a
                  href={`https://www.google.com/maps?q=${encodeURIComponent(
                    `${reseller.latitude},${reseller.longitude}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rp-link"
                >
                  <i className="fas fa-map-marker-alt me-1" aria-hidden="true" />
                  ম্যাপে দেখুন
                </a>
              </DetailRow>
            )}
            {(isChannel || isMac) && (
              <DetailRow label="প্রফিট শেয়ার">
                <span className="rp-tabular rp-text-success">
                  {Number(reseller.profit_share_percentage || 0)}%
                </span>
              </DetailRow>
            )}
          </div>
        </div>
      </div>

      {showFinancialExtras && (
        <div className="rp-info-panel mt-3">
          <div className="rp-panel-label">আর্থিক ও রিয়েল আইপি তথ্য</div>
          <div className="rp-details-grid rp-details-2col">
            {Number(reseller.security_deposit || 0) > 0 && (
              <DetailRow label="সিকিউরিটি ডিপোজিট">
                <span className="rp-tabular">{money(reseller.security_deposit)}</span>
              </DetailRow>
            )}
            {Number(reseller.otc_charge || 0) > 0 && (
              <DetailRow label="OTC চার্জ">
                <span className="rp-tabular">{money(reseller.otc_charge)}</span>
              </DetailRow>
            )}
            {Number(reseller.real_ip_count || 0) > 0 && (
              <DetailRow label="Real IP">
                <span className="rp-tabular">
                  {Number(reseller.real_ip_count)} টি ×{' '}
                  {money(reseller.real_ip_price)}
                </span>
              </DetailRow>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfileDetails;
