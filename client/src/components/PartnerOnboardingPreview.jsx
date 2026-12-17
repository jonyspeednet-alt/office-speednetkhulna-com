import React from 'react';
import BrandLogo from './BrandLogo';
import { banglaNum } from '../utils/partnerOnboardingFormUtils';

const FieldRow = ({ label, value }) => (
  <div style={{ display: 'flex', alignItems: 'baseline', marginBottom: '8px', fontSize: '13px', lineHeight: 1.7 }}>
    <span style={{ fontWeight: 700, minWidth: '220px', color: '#1e293b', flexShrink: 0 }}>{label}</span>
    <span style={{ borderBottom: '1px solid #94a3b8', flex: 1, paddingBottom: '2px', color: '#334155', minHeight: '18px' }}>
      {value}
    </span>
  </div>
);

const PartnerOnboardingPreview = ({ formData }) => {
  const isMac = formData.partnerType === 'mac';
  const isDist = formData.partnerType === 'distribution';
  const isChannel = formData.partnerType === 'channel';

  const ownerRows = (() => {
    const list = Array.isArray(formData.owners) ? [...formData.owners] : [];
    while (list.length < 3) list.push({ name: '', mobile: '', comment: '' });
    return list;
  })();

  let pNum = 0;
  const P = (label) => {
    pNum += 1;
    return `${banglaNum(pNum)}. ${label}`;
  };

  return (
    <div className="letter-page">
      <BrandLogo
        alt="watermark"
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: '400px',
          opacity: '0.04',
          zIndex: 0,
          pointerEvents: 'none',
        }}
      />
      <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>
        {/* Header — Official Letterhead */}
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <tbody>
            <tr>
              <td className="po-hdr-left">
                <img
                  src="/speednet_logo.webp?v=20260912"
                  alt="Speed Net"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = 'block';
                  }}
                  style={{ height: '62px', maxWidth: '100%', objectFit: 'contain', filter: 'brightness(0) invert(1)' }}
                />
                <div style={{ display: 'none', color: '#fff', fontWeight: 800, fontSize: '15px', lineHeight: 1.2 }}>
                  Speed Net
                  <br />
                  <span style={{ fontSize: '10px', fontWeight: 600, opacity: 0.85 }}>Khulna</span>
                </div>
              </td>
              <td className="po-hdr-center">
                <span className="po-hdr-co-bn">স্পিড নেট - ইন্টারনেট সার্ভিস প্রোভাইডার</span>
                <span className="po-hdr-co-addr">৮৩/৩, গগন বাবু রোড, খুলনা। প্রথম ও দ্বিতীয় তলা।</span>
                <span className="po-hdr-co-addr">info@speednetkhulna.com | www.speednetkhulna.com</span>
              </td>
              <td className="po-hdr-right">
                <span className="po-hdr-title">পার্টনার অনবোর্ডিং</span>
                <span className="po-hdr-title-en">PARTNER</span>
                <span className="po-hdr-title-en">ONBOARDING FORM</span>
              </td>
            </tr>
          </tbody>
        </table>
        <hr className="po-hdr-rule" />

        {/* Ref bar */}
        <table className="po-ref-bar" style={{ width: '100%' }}>
          <tbody>
            <tr>
              <td>Partner ID: {formData.partnerUserId || '______________'}</td>
              <td style={{ textAlign: 'right' }}>তারিখ: {formData.onboardingDate}</td>
            </tr>
          </tbody>
        </table>

        {/* Title */}
        <div style={{ textAlign: 'center', fontSize: '18px', fontWeight: 800, color: '#1e293b' }}>
          পার্টনার অনবোর্ডিং ফর্ম
        </div>
        <div
          style={{
            textAlign: 'center',
            fontSize: '11px',
            fontWeight: 700,
            color: '#c0392b',
            textTransform: 'uppercase',
            letterSpacing: '1.5px',
            marginBottom: '10px',
          }}
        >
          (MAC Partner, Distribution Partner &amp; Channel Partner)
        </div>

        {/* 1. General */}
        <div className="section-heading">{P('পার্টনার সম্পর্কিত সাধারণ তথ্য')}</div>
        <div style={{ display: 'flex', gap: '18px', alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <FieldRow label="পার্টনার আইডি (User ID):" value={formData.partnerUserId || '____________________________________________'} />
            <FieldRow label="পার্টনার নাম:" value={formData.partnerName || '____________________________________________'} />
            <FieldRow label="ঠিকানা:" value={formData.address || '____________________________________________'} />
            <FieldRow label="কন্টাক্ট নম্বর:" value={formData.contactNumber || '____________________________________________'} />
            <FieldRow label="অনবোর্ডিং তারিখ:" value={formData.onboardingDate} />
            <FieldRow
              label="Latitude / Longitude:"
              value={formData.latitude || formData.longitude ? `${formData.latitude} / ${formData.longitude}` : '____________________________________________'}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
            <div className="passport-photo-box">
              {formData.partnerPhoto ? (
                <img src={formData.partnerPhoto} alt="Partner" referrerPolicy="no-referrer" />
              ) : (
                <div className="placeholder">
                  <i className="fas fa-user" style={{ fontSize: '20px', display: 'block', marginBottom: '3px' }} />
                  পাসপোর্ট
                  <br />
                  সাইজ ছবি
                  <br />
                  (৩৫×৪৫ মিমি)
                </div>
              )}
            </div>
            <div style={{ fontSize: '9px', color: '#64748b', textAlign: 'center' }}>অনবোর্ডকৃত পার্টনারের ছবি</div>
          </div>
        </div>

        {/* 2. Owners */}
        <div className="section-heading">{P('পার্টনার / মালিকানা তথ্য')}</div>
        <table className="data-table">
          <thead>
            <tr>
              <th>পার্টনারের নাম</th>
              <th>মোবাইল নম্বর</th>
              <th>মন্তব্য</th>
            </tr>
          </thead>
          <tbody>
            {ownerRows.map((o, i) => (
              <tr key={i}>
                <td>{o.name || '________________________'}</td>
                <td>{o.mobile || '________________________'}</td>
                <td>{o.comment || '________________________'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* 3. Partner Type */}
        <div className="section-heading">{P('পার্টনারের ধরন')}</div>
        <div style={{ fontSize: '13px', marginBottom: '6px' }}>
          <span style={{ fontWeight: 700 }}>নির্বাচিত:</span>{' '}
          {isMac && '☑ MAC Partner      ☐ Distribution Partner      ☐ Channel Partner'}
          {isDist && '☐ MAC Partner      ☑ Distribution Partner      ☐ Channel Partner'}
          {isChannel && '☐ MAC Partner      ☐ Distribution Partner      ☑ Channel Partner'}
        </div>

        {/* 4. Revenue Sharing */}
        <div className="section-heading">{P('Revenue / Package Price Sharing')}</div>
        {!isDist && (
          <div style={{ fontSize: '13px', marginBottom: '6px' }}>
            <span style={{ fontWeight: 700 }}>Revenue / Package Price Sharing (Speed Net : Partner):</span>{' '}
            {formData.revenueSharing === '50:50' && '☑ 50:50     ☐ 45:55     ☐ 40:60     ☐ 35:65'}
            {formData.revenueSharing === '45:55' && '☐ 50:50     ☑ 45:55     ☐ 40:60     ☐ 35:65'}
            {formData.revenueSharing === '40:60' && '☐ 50:50     ☐ 45:55     ☑ 40:60     ☐ 35:65'}
            {formData.revenueSharing === '35:65' && '☐ 50:50     ☐ 45:55     ☐ 40:60     ☑ 35:65'}
          </div>
        )}
        <div style={{ fontSize: '13px', marginBottom: '6px' }}>
          <span style={{ fontWeight: 700 }}>Agent Commission:</span>{' '}
          {formData.agentCommissionPct ? `${formData.agentCommissionPct} %` : '_____ %'}
        </div>

        {/* MAC-specific */}
        {isMac && (
          <>
            <div className="section-heading">{P('MAC Partner-এর জন্য প্রযোজ্য')}</div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>বিষয়</th>
                  <th>Yes</th>
                  <th>No</th>
                  <th>মন্তব্য</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Speed Net Software Portal প্রদান করা হয়েছে</td>
                  <td style={{ textAlign: 'center' }}>{formData.macSoftwarePortal ? '☑' : '☐'}</td>
                  <td style={{ textAlign: 'center' }}>{!formData.macSoftwarePortal ? '☑' : '☐'}</td>
                  <td></td>
                </tr>
                <tr>
                  <td>Portal Login Credential হস্তান্তর করা হয়েছে</td>
                  <td style={{ textAlign: 'center' }}>{formData.macLoginCredential ? '☑' : '☐'}</td>
                  <td style={{ textAlign: 'center' }}>{!formData.macLoginCredential ? '☑' : '☐'}</td>
                  <td></td>
                </tr>
                <tr>
                  <td>Speed Net Payment Gateway ব্যবহার করবে</td>
                  <td style={{ textAlign: 'center' }}>{formData.macPaymentGateway ? '☑' : '☐'}</td>
                  <td style={{ textAlign: 'center' }}>{!formData.macPaymentGateway ? '☑' : '☐'}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>

            <div style={{ fontSize: '12px', fontWeight: 700, color: '#1a3a6b', marginTop: '8px', marginBottom: '4px' }}>
              MAC Partner Payment Policy
            </div>
            <ul style={{ fontSize: '12px', paddingLeft: '18px', margin: '0 0 6px', lineHeight: 1.8, color: '#334155' }}>
              <li>Speed Net Payment Gateway ব্যবহার করলে নির্ধারিত Settlement Policy প্রযোজ্য হবে।</li>
              <li>Payment Gateway ব্যবহার না করলে মাসিক বিল প্রতি মাসের ১৫ তারিখের মধ্যে পরিশোধ করতে হবে।</li>
              <li>২০/২৫ তারিখে Payment সুবিধা চাইলে নিচের যেকোনো একটি শর্ত পূরণ করতে হবে:</li>
            </ul>
            <div style={{ fontSize: '12px', paddingLeft: '12px', color: '#334155', marginBottom: '6px' }}>
              {formData.macAdvancePayment === 'advance' ? '☑' : '☐'} এক মাসের মোট Customer Bill-এর সমপরিমাণ Advance Payment
              <span style={{ margin: '0 8px' }}>অথবা</span>
              {formData.macAdvancePayment === 'cheque' ? '☑' : '☐'} Security Cheque
            </div>
            <FieldRow
              label="Advance Payment Amount (যদি প্রযোজ্য):"
              value={formData.macAdvancePaymentAmount ? `Tk. ${formData.macAdvancePaymentAmount}` : '______________________________________'}
            />
            <div style={{ fontSize: '12px', marginBottom: '4px' }}>
              Security Cheque Received:{' '}
              <strong>
                {formData.macSecurityCheque === 'yes' || formData.macSecurityCheque === true
                  ? '☑ Yes     ☐ Not Applicable'
                  : formData.macSecurityCheque === 'not_applicable'
                  ? '☐ Yes     ☑ Not Applicable'
                  : '☐ Yes     ☑ Not Applicable'}
              </strong>
            </div>
            <FieldRow label="Cheque No.:" value={formData.macChequeNo || '______________________'} />
            <FieldRow label="Bank Name:" value={formData.macBankName || '______________________'} />
            <FieldRow label="Branch:" value={formData.macBranch || '______________________'} />
            <FieldRow label="Account Holder Name:" value={formData.macAccountHolder || '______________________'} />
            <FieldRow label="Cheque Amount (if applicable):" value={formData.macChequeAmount || '______________________'} />
            <div style={{ fontSize: '10px', color: '#64748b', fontStyle: 'italic', marginTop: '4px' }}>
              Note: Security/Blank Cheque গ্রহণ করা হলে এর উদ্দেশ্য ও ব্যবহারের শর্ত পৃথক লিখিত Authorization/Agreement Clause-এ উল্লেখ থাকতে হবে।
            </div>
            <div style={{ fontSize: '12px', marginTop: '8px', marginBottom: '4px' }}>
              Cheque Verification Status:{' '}
              <strong>
                {formData.macChequeVerification === 'verified'
                  ? '☑ Verified (Yes)     ☐ Not Verified (No)'
                  : formData.macChequeVerification === 'not_verified'
                  ? '☐ Verified (Yes)     ☑ Not Verified (No)'
                  : '☐ Verified (Yes)     ☐ Not Verified (No)'}
              </strong>
            </div>
            <FieldRow label="Verified By:" value={formData.macChequeVerifiedBy || '______________________'} />
            <FieldRow label="Verification Date:" value={formData.macChequeVerificationDate || '______________________'} />
          </>
        )}

        {/* Channel Partner: Mandatory Payment Security */}
        {isChannel && (
          <>
            <div className="section-heading">{P('Mandatory Payment Security')}</div>
            <div style={{ fontSize: '12px', marginBottom: '6px' }}>
              Security Cheque Received:{' '}
              <strong>
                {formData.macSecurityCheque === 'yes'
                  ? '☑ Yes     ☐ Pending'
                  : formData.macSecurityCheque === 'pending'
                  ? '☐ Yes     ☑ Pending'
                  : '☐ Yes     ☐ Pending'}
              </strong>
              <span style={{ color: '#64748b', fontSize: '11px' }}>
                {' '}(Security Cheque গ্রহণ না হওয়া পর্যন্ত Onboarding/Service Activation সম্পন্ন হবে না)
              </span>
            </div>
            <FieldRow label="Cheque No.:" value={formData.macChequeNo || '______________________'} />
            <FieldRow label="Bank Name:" value={formData.macBankName || '______________________'} />
            <FieldRow label="Branch:" value={formData.macBranch || '______________________'} />
            <FieldRow label="Account Holder Name:" value={formData.macAccountHolder || '______________________'} />
            <FieldRow label="Cheque Amount (if applicable):" value={formData.macChequeAmount || '______________________'} />
            <div style={{ fontSize: '12px', marginTop: '8px', marginBottom: '4px' }}>
              Cheque Verification Status:{' '}
              <strong>
                {formData.macChequeVerification === 'verified'
                  ? '☑ Verified (Yes)     ☐ Not Verified (No)'
                  : formData.macChequeVerification === 'not_verified'
                  ? '☐ Verified (Yes)     ☑ Not Verified (No)'
                  : '☐ Verified (Yes)     ☐ Not Verified (No)'}
              </strong>
            </div>
            <FieldRow label="Verified By:" value={formData.macChequeVerifiedBy || '______________________'} />
            <FieldRow label="Verification Date:" value={formData.macChequeVerificationDate || '______________________'} />
          </>
        )}

        {/* Distribution-specific */}
        {isDist && (
          <>
            <div className="section-heading">{P('Distribution Partner-এর Bandwidth Price')}</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#1a3a6b', marginBottom: '4px' }}>
              ৪.১ Distribution Requirement Details
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Distribution Type</th>
                  <th>Required (Mbps)</th>
                  <th>Rate</th>
                  <th>New Rate</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>IIG</td><td>{formData.distIig || '________'}</td><td>{formData.distReqRate || '________'}</td><td>{formData.distNewRate || '________'}</td></tr>
                <tr><td>GGC</td><td>{formData.distGgc || '________'}</td><td>{formData.distReqRate ? '' : '________'}</td><td>{formData.distNewRate ? '' : '________'}</td></tr>
                <tr><td>FNA</td><td>{formData.distFna || '________'}</td><td></td><td></td></tr>
                <tr><td>BDIX</td><td>{formData.distBdix || '________'}</td><td></td><td></td></tr>
                <tr><td>CDN</td><td>{formData.distCdn || '________'}</td><td></td><td></td></tr>
                <tr><td>NTTN</td><td>{formData.distNttn || '________'}</td><td></td><td></td></tr>
                <tr style={{ fontWeight: 700 }}>
                  <td>Total Required Capacity &amp; Amount</td>
                  <td>{formData.distTotalCapacity ? `${formData.distTotalCapacity} Mbps` : '________ Mbps'}</td>
                  <td>{formData.distReqRate ? `${formData.distReqRate} Taka` : 'Taka'}</td>
                  <td>
                    {formData.distNewRate
                      ? `${formData.distNewRate} Taka`
                      : formData.distTotalAmount
                      ? `${formData.distTotalAmount} Taka`
                      : 'Taka'}
                  </td>
                </tr>
              </tbody>
            </table>

            <div style={{ fontSize: '12px', fontWeight: 700, color: '#1a3a6b', marginTop: '8px', marginBottom: '4px' }}>
              ৪.২ NTTN Information
            </div>
            <FieldRow label="NTTN Provider Name:" value={formData.distNttnProvider || '____________________________________'} />
            <FieldRow label="NTTN Link ID / Circuit ID:" value={formData.distNttnLinkId || '____________________________________'} />
            <FieldRow label="FID / Feasibility ID:" value={formData.distNttnFid || '____________________________________'} />
            <FieldRow label="NTTN Capacity (Mbps):" value={formData.distNttnCapacity || '____________________________________'} />
            <FieldRow label="NTTN Cost (Monthly, VAT Included):" value={formData.distNttnCost ? `Tk. ${formData.distNttnCost}` : 'Tk. ____________________________________'} />
            <FieldRow label="NTTN POP / Endpoint Location:" value={formData.distNttnPop || '____________________________________'} />
            <FieldRow
              label="NTTN Type:"
              value={`${formData.distNttnType === 'metro' ? '☑' : '☐'} Metro  ${formData.distNttnType === 'd2d' ? '☑' : '☐'} D2D  ${formData.distNttnType === 'longhaul' ? '☑' : '☐'} Longhaul`}
            />
            <FieldRow
              label="Installation Status:"
              value={`${formData.distInstallStatus === 'feasibility' ? '☑' : '☐'} Feasibility Received     ${formData.distInstallStatus === 'work-order' ? '☑' : '☐'} Work Order Issued     ${formData.distInstallStatus === 'installed' ? '☑' : '☐'} Installed     ${formData.distInstallStatus === 'activated' ? '☑' : '☐'} Activated     ${formData.distInstallStatus === 'pending' ? '☑' : '☐'} Pending`}
            />
            <FieldRow
              label="NTTN Cost Sharing (Speed Net : Partner):"
              value={`${formData.distNttnCostSharing === '50:50' ? '☑' : '☐'} 50:50     ${formData.distNttnCostSharing === 'partner' ? '☑' : '☐'} Partner Bear     ${formData.distNttnCostSharing === 'speednet' ? '☑' : '☐'} Speed Net Bear     ${formData.distNttnCostSharing === 'other' ? '☑' : '☐'} Other: ${formData.distNttnCostSharing === 'other' ? (formData.distNttnCostSharingOther || '__________') : '__________'}`}
            />
            <FieldRow label="Installation / Activation Date:" value={formData.distInstallDate || '____________________________________'} />

            <div style={{ fontSize: '12px', fontWeight: 700, color: '#1a3a6b', marginTop: '8px', marginBottom: '4px' }}>
              ৪.৩ Mandatory Payment Security
            </div>
            <FieldRow
              label="Advance Payment Amount:"
              value={formData.distAdvancePaymentAmount ? `Tk. ${formData.distAdvancePaymentAmount}` : '____________________________________'}
            />
            <div style={{ fontSize: '12px', color: '#334155', marginBottom: '4px' }}>
              Distribution partner-এর ক্ষেত্রে Security Cheque গ্রহণ বাধ্যতামূলক।
            </div>
            <div style={{ fontSize: '12px', marginBottom: '4px' }}>
              Security Cheque Received:{' '}
              <strong>
                {formData.distSecurityCheque === 'yes' || formData.distSecurityCheque === true
                  ? '☑ Yes     ☐ Pending'
                  : formData.distSecurityCheque === 'pending'
                  ? '☐ Yes     ☑ Pending'
                  : '☐ Yes     ☐ Pending'}
              </strong>
              <span style={{ color: '#64748b', fontSize: '11px' }}>
                {' '}(Security Cheque গ্রহণ না হওয়া পর্যন্ত Onboarding/Service Activation সম্পন্ন হবে না)
              </span>
            </div>
            <FieldRow label="Cheque No.:" value={formData.distChequeNo || '____________________________________'} />
            <FieldRow label="Bank Name:" value={formData.distBankName || '____________________________________'} />
            <FieldRow label="Branch:" value={formData.distBranch || '____________________________________'} />
            <FieldRow label="Account Holder Name:" value={formData.distAccountHolder || '____________________________________'} />
            <FieldRow label="Cheque Amount (if applicable):" value={formData.distChequeAmount || '____________________________________'} />
            <div style={{ fontSize: '12px', marginTop: '8px', marginBottom: '4px' }}>
              Cheque Verification Status:{' '}
              <strong>
                {formData.distChequeVerification === 'verified'
                  ? '☑ Verified (Yes)     ☐ Not Verified (No)'
                  : formData.distChequeVerification === 'not_verified'
                  ? '☐ Verified (Yes)     ☑ Not Verified (No)'
                  : '☐ Verified (Yes)     ☐ Not Verified (No)'}
              </strong>
            </div>
            <FieldRow label="Verified By:" value={formData.distChequeVerifiedBy || '____________________________________'} />
            <FieldRow label="Verification Date:" value={formData.distChequeVerificationDate || '____________________________________'} />
          </>
        )}

        {/* Staff & Office/POP — hidden for Channel Partner */}
        {!isChannel && (
          <>
            <div className="section-heading">{P('পার্টনার কর্মী / জনবল তথ্য')}</div>
            <FieldRow label="মোট কর্মী সংখ্যা:" value={formData.totalStaff || '___________________________________________'} />
            <FieldRow label="মোট ID Card ইস্যু:" value={formData.totalIdCard || '___________________________________________'} />
            <table className="data-table">
              <thead>
                <tr>
                  <th>বিষয়</th>
                  <th>Yes</th>
                  <th>No</th>
                  <th>মন্তব্য</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>কর্মীদের তালিকা সংগ্রহ করা হয়েছে</td>
                  <td style={{ textAlign: 'center' }}>{formData.staffListCollected ? '☑' : '☐'}</td>
                  <td style={{ textAlign: 'center' }}>{!formData.staffListCollected ? '☑' : '☐'}</td>
                  <td rowSpan={4}>{formData.staffComment || ''}</td>
                </tr>
                <tr>
                  <td>প্রয়োজনীয় ID Card তৈরি/ইস্যু করা হয়েছে</td>
                  <td style={{ textAlign: 'center' }}>{formData.idCardIssued ? '☑' : '☐'}</td>
                  <td style={{ textAlign: 'center' }}>{!formData.idCardIssued ? '☑' : '☐'}</td>
                </tr>
                <tr>
                  <td>কর্মীদের NID-এর কপি সংগ্রহ করা হয়েছে</td>
                  <td style={{ textAlign: 'center' }}>{formData.nidCopyCollected ? '☑' : '☐'}</td>
                  <td style={{ textAlign: 'center' }}>{!formData.nidCopyCollected ? '☑' : '☐'}</td>
                </tr>
                <tr>
                  <td>কর্মীদের Passport Size ছবি সংগ্রহ করা হয়েছে</td>
                  <td style={{ textAlign: 'center' }}>{formData.passportPhotoCollected ? '☑' : '☐'}</td>
                  <td style={{ textAlign: 'center' }}>{!formData.passportPhotoCollected ? '☑' : '☐'}</td>
                </tr>
              </tbody>
            </table>

            {(isDist || formData.staffMembers.some((m) => m.name || m.nid || m.mobile || m.designation)) && (
              <>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#1a3a6b', marginTop: '8px', marginBottom: '4px' }}>
                  কর্মীদের বিস্তারিত তথ্য
                </div>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: '6%' }}>#</th>
                      <th>নাম</th>
                      <th>NID নম্বর</th>
                      <th>মোবাইল</th>
                      <th>পদবী</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(isDist
                      ? formData.staffMembers.some((m) => m.name || m.nid || m.mobile || m.designation)
                        ? formData.staffMembers
                        : [{ name: '', nid: '', mobile: '', designation: '' }, { name: '', nid: '', mobile: '', designation: '' }, { name: '', nid: '', mobile: '', designation: '' }]
                      : formData.staffMembers.filter((m) => m.name || m.nid || m.mobile || m.designation)
                    ).map((m, i) => (
                      <tr key={i}>
                        <td style={{ textAlign: 'center' }}>{banglaNum(i + 1)}</td>
                        <td>{m.name || '________________________'}</td>
                        <td>{m.nid || '________________________'}</td>
                        <td>{m.mobile || '________________________'}</td>
                        <td>{m.designation || '________________________'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            <div className="section-heading">{P('পার্টনার অফিস / POP ডিক্লারেশন')}</div>
            <div style={{ fontSize: '13px', marginBottom: '4px' }}>
              পার্টনার অফিস / POP ডিক্লারেশন সম্পন্ন হয়েছে কি?{' '}
              <strong>{formData.popDeclared ? '☑ Yes     ☐ No' : '☐ Yes     ☑ No'}</strong>
            </div>
            <FieldRow label="অফিস / POP ঠিকানা:" value={formData.popAddress || '______________________________________________'} />
            <FieldRow
              label="POP Type:"
              value={
                formData.popType === 'office'
                  ? '☑ Office POP     ☐ Distribution POP     ☐ Both'
                  : formData.popType === 'distribution'
                  ? '☐ Office POP     ☑ Distribution POP     ☐ Both'
                  : '☐ Office POP     ☐ Distribution POP     ☑ Both'
              }
            />
          </>
        )}

        {/* Agreement */}
        <div className="section-heading">{P('চুক্তিপত্র (Agreement Checklist & Validity)')}</div>
        <table className="data-table">
          <thead>
            <tr>
              <th>চুক্তির ধরন</th>
              <th>Done</th>
              <th>Not Done</th>
              <th>মন্তব্য</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Speed Net-এর সাথে চুক্তিপত্র</td>
              <td style={{ textAlign: 'center' }}>{formData.agreementSpeedNet ? '☑' : '☐'}</td>
              <td style={{ textAlign: 'center' }}>{!formData.agreementSpeedNet ? '☑' : '☐'}</td>
              <td>{formData.agreementComment || ''}</td>
            </tr>
            {!isChannel && (
              <tr>
                <td>পার্টনার অফিস/বাড়িওয়ালার সাথে চুক্তিপত্র</td>
                <td style={{ textAlign: 'center' }}>{formData.agreementPartner ? '☑' : '☐'}</td>
                <td style={{ textAlign: 'center' }}>{!formData.agreementPartner ? '☑' : '☐'}</td>
                <td></td>
              </tr>
            )}
          </tbody>
        </table>
        <FieldRow label="Agreement Duration:" value={formData.agreementDuration ? `${formData.agreementDuration} Years` : '____________________ Years'} />
        <FieldRow label="চুক্তি শুরুর তারিখ:" value={formData.agreementStartDate || '________________________________________'} />
        <FieldRow label="চুক্তি Expiry তারিখ:" value={formData.agreementExpiryDate || '________________________________________'} />

        {/* Customer History */}
        {!isChannel && (
          <>
            <div className="section-heading">{P('কাস্টমার ও পূর্ববর্তী হিস্ট্রি')}</div>
            <FieldRow label="বর্তমান মোট কাস্টমার সংখ্যা:" value={formData.currentCustomers || '______________________________________'} />
            <FieldRow label="পূর্বে যে কোম্পানি/ISP-এর সাথে যুক্ত ছিল:" value={formData.previousIsp || '______________________________________'} />
            <FieldRow
              label="Previous ISP/Provider Clearance/NOC:"
              value={
                formData.previousNoc === 'received'
                  ? '☑ Received     ☐ Not Received     ☐ N/A'
                  : formData.previousNoc === 'na'
                  ? '☐ Received     ☐ Not Received     ☑ N/A'
                  : '☐ Received     ☑ Not Received     ☐ N/A'
              }
            />
            <FieldRow label="কোনো বকেয়া (Due) আছে কি?" value={formData.hasDue ? '☑ Yes     ☐ No' : '☐ Yes     ☑ No'} />
            {formData.hasDue && (
              <>
                <FieldRow label="বকেয়ার পরিমাণ (যদি প্রযোজ্য):" value={formData.dueAmount || '_________________________________'} />
                <FieldRow label="পরিশোধের সময়সীমা (দিন):" value={formData.duePaymentDays || '____________________________________'} />
                <FieldRow label="পরিশোধ পদ্ধতি / শর্ত:" value={formData.duePaymentTerms || '________________________________________'} />
              </>
            )}
          </>
        )}

        {/* Extra notes */}
        <div className="section-heading">{P('অতিরিক্ত তথ্য / বিশেষ নোট')}</div>
        <div style={{ minHeight: '40px', borderBottom: '1px solid #94a3b8', padding: '4px 0', fontSize: '13px', color: '#334155', whiteSpace: 'pre-wrap' }}>
          {formData.extraNotes || '\n\n'}
        </div>

        {/* Declaration & Signatures */}
        <div className="section-heading">{P('ঘোষণা ও স্বাক্ষর (Declaration)')}</div>
        <div style={{ fontSize: '12px', lineHeight: 2, color: '#334155', textAlign: 'justify', marginBottom: '10px' }}>
          আমি/আমরা নিশ্চিত করছি যে উপরে প্রদত্ত সকল তথ্য ও জমাকৃত ডকুমেন্ট সঠিক ও সত্য। Speed Net প্রয়োজন অনুযায়ী প্রদত্ত তথ্য ও ডকুমেন্ট যাচাই করতে পারবে। আমি/আমরা Speed Net-এর প্রযোজ্য Agreement, SOP, Payment Policy, Revenue/Package Price Sharing এবং NTTN Cost Sharing Policy মেনে চলতে সম্মত। কোনো তথ্য অসত্য, অসম্পূর্ণ বা অসঙ্গত প্রমাণিত হলে Speed Net Onboarding/Service Activation স্থগিত বা বাতিল করতে পারবে।
        </div>

        <div className="signature-row">
          <div className="sig-box">
            <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '8px', color: '#1e293b', borderBottom: '1px solid #cbd5e1', paddingBottom: '4px' }}>
              পার্টনার
            </div>
            <div style={{ fontSize: '11px', color: '#334155', textAlign: 'left', lineHeight: 2 }}>
              <div>স্বাক্ষর: <span style={{ borderBottom: '1px solid #94a3b8', display: 'inline-block', width: '160px', height: '14px' }}></span></div>
              <div>নাম: <strong>{formData.partnerSignName || '__________________'}</strong></div>
              <div>তারিখ: {formData.signDate || '__________________'}</div>
            </div>
          </div>
          <div className="sig-box">
            <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '8px', color: '#1e293b', borderBottom: '1px solid #cbd5e1', paddingBottom: '4px' }}>
              Speed Net প্রতিনিধি
            </div>
            <div style={{ fontSize: '11px', color: '#334155', textAlign: 'left', lineHeight: 2 }}>
              <div>স্বাক্ষর: <span style={{ borderBottom: '1px solid #94a3b8', display: 'inline-block', width: '160px', height: '14px' }}></span></div>
              <div>নাম: <strong>{formData.speednetSignName || '__________________'}</strong></div>
              <div>তারিখ: {formData.signDate || '__________________'}</div>
            </div>
          </div>
        </div>

        {/* Internal Verification & Approval */}
        <div className="section-heading">{P('Internal Verification & Approval')}</div>
        <table className="approval-table">
          <thead>
            <tr>
              <th>Approval Stage</th>
              <th>নাম / পদবি</th>
              <th>স্বাক্ষর ও তারিখ</th>
              <th>Status / মন্তব্য</th>
            </tr>
          </thead>
          <tbody>
            {formData.approvals.map((a, i) => {
              const fallbackNames = ['মোঃ সাব্বির হোসেন', 'পূর্ণিমা মিস্ত্রী', 'এস কে রাফাত উদ্দিন', 'শেখ আজমল হোসেন'];
              return (
                <tr key={i}>
                  <td style={{ fontSize: '11px', fontWeight: 600 }}>{a.stage}</td>
                  <td>{a.name || fallbackNames[i] || '________________'}</td>
                  <td>{a.signDate || '________________'}</td>
                  <td style={{ fontSize: '11px' }}>
                    {a.status === 'approved' && '☑ Approved  ☐ Pending  ☐ Rejected'}
                    {a.status === 'pending' && '☐ Approved  ☑ Pending  ☐ Rejected'}
                    {a.status === 'rejected' && '☐ Approved  ☐ Pending  ☑ Rejected'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Audit note */}
        <div className="audit-note">
          <div style={{ fontWeight: 700, marginBottom: '4px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Official Record / Audit Note
          </div>
          <ul>
            <li>এই ফর্ম Speed Net-এর অফিসিয়াল Partner Onboarding Record হিসেবে গণ্য হবে।</li>
            <li>অসম্পূর্ণ, ভুল বা যাচাইবিহীন তথ্য থাকলে Onboarding/Service Activation স্থগিত বা বাতিলযোগ্য।</li>
            <li>Finance, Technical/NOC, Audit, Compliance ও Management প্রয়োজনে এই ডকুমেন্ট রেফারেন্স হিসেবে ব্যবহার করবে।</li>
          </ul>
        </div>

        <div style={{ marginTop: 'auto', paddingTop: '12px', textAlign: 'center', fontSize: '10px', color: '#94a3b8', borderTop: '1px solid #e2e8f0' }}>
          Speed Net Khulna | info@speednetkhulna.com | www.speednetkhulna.com
        </div>
      </div>
    </div>
  );
};

export default PartnerOnboardingPreview;
