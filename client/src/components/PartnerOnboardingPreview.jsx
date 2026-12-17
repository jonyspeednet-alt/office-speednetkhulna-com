import React from 'react';

const PARTNER_TYPE_LABELS = {
  mac: 'MAC Partner',
  distribution: 'Distribution Partner',
  channel: 'Channel Partner',
};

const PartnerOnboardingPreview = ({ formData = {} }) => {
  const owners = Array.isArray(formData.owners) ? formData.owners.filter((o) => o?.name || o?.mobile) : [];
  const approvals = Array.isArray(formData.approvals) ? formData.approvals : [];

  return (
    <div className="po-preview-sheet">
      <div className="po-preview-header">
        <div>
          <h2 className="po-preview-title">Partner Onboarding Form</h2>
          <p className="po-preview-subtitle">
            Ref: <strong>{formData.refNumber || '—'}</strong> · Type:{' '}
            <strong>{PARTNER_TYPE_LABELS[formData.partnerType] || formData.partnerType || 'MAC Partner'}</strong>
          </p>
        </div>
        {formData.partnerPhoto ? (
          <img
            src={formData.partnerPhoto}
            alt="Partner"
            className="po-preview-photo"
            referrerPolicy="no-referrer"
          />
        ) : null}
      </div>

      <div className="po-preview-section">
        <h3>Partner Details</h3>
        <table className="po-preview-table">
          <tbody>
            <tr>
              <th>Partner Name</th>
              <td>{formData.partnerName || '—'}</td>
              <th>User ID</th>
              <td>{formData.partnerUserId || 'Auto'}</td>
            </tr>
            <tr>
              <th>Contact</th>
              <td>{formData.contactNumber || '—'}</td>
              <th>Onboarding Date</th>
              <td>{formData.onboardingDate || '—'}</td>
            </tr>
            <tr>
              <th>Address</th>
              <td colSpan={3}>{formData.address || '—'}</td>
            </tr>
            {(formData.latitude || formData.longitude) && (
              <tr>
                <th>Coordinates</th>
                <td colSpan={3}>
                  {formData.latitude || '—'}, {formData.longitude || '—'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {owners.length > 0 && (
        <div className="po-preview-section">
          <h3>Proprietor / Owners</h3>
          <table className="po-preview-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Mobile</th>
                <th>NID</th>
                <th>Share %</th>
              </tr>
            </thead>
            <tbody>
              {owners.map((o, i) => (
                <tr key={i}>
                  <td>{o.name || '—'}</td>
                  <td>{o.mobile || '—'}</td>
                  <td>{o.nid || '—'}</td>
                  <td>{o.sharePct ? `${o.sharePct}%` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {formData.partnerType === 'distribution' && (
        <div className="po-preview-section">
          <h3>Distribution Bandwidth & NTTN</h3>
          <table className="po-preview-table">
            <tbody>
              <tr>
                <th>IIG</th>
                <td>{formData.distIig || '0'} Mbps</td>
                <th>GGC</th>
                <td>{formData.distGgc || '0'} Mbps</td>
              </tr>
              <tr>
                <th>FNA</th>
                <td>{formData.distFna || '0'} Mbps</td>
                <th>BDIX</th>
                <td>{formData.distBdix || '0'} Mbps</td>
              </tr>
              <tr>
                <th>CDN</th>
                <td>{formData.distCdn || '0'} Mbps</td>
                <th>Total Capacity</th>
                <td>{formData.distTotalCapacity || '0'} Mbps</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <div className="po-preview-section">
        <h3>Approvals</h3>
        <table className="po-preview-table">
          <thead>
            <tr>
              <th>Stage</th>
              <th>Reviewer</th>
              <th>Status</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            {approvals.map((a, idx) => (
              <tr key={idx}>
                <td>{a.stage}</td>
                <td>{a.name || '—'}</td>
                <td style={{ textTransform: 'capitalize' }}>{a.status || 'pending'}</td>
                <td>{a.signDate || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default PartnerOnboardingPreview;
