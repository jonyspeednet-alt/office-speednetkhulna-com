import React, { useState } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const PerformanceImprovementPlanGenerator = () => {
  const [formData, setFormData] = useState({
    companyName: '',
    department: '',
    employeeName: '',
    supervisor: '',
    employeeId: '',
    pipStartDate: '',
    designation: '',
    pipEndDate: '',
    reasonLateArrival: false,
    reasonMissedDeadline: false,
    reasonQualityIssue: false,
    reasonPolicyViolation: false,
    reasonInstructionFailure: false,
    reasonOther: '',
    review1Date: '',
    review1Comment: '',
    review2Date: '',
    review2Comment: '',
    finalReviewDate: '',
    finalReviewComment: '',
    employeeComment: '',
    employeeSignatureName: '',
    employeeSignature: '',
    employeeSignatureDate: '',
    supervisorSignatureName: '',
    supervisorSignature: '',
    supervisorSignatureDate: '',
    hrSignatureName: '',
    hrSignature: '',
    hrSignatureDate: '',
    finalDecision: '',
    finalDecisionComment: '',
    approverName: '',
    approvalDate: '',
  });

  const handleChange = (e) => {
    const { name, type, value, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

  const handleReset = () => {
    setFormData({
      companyName: '',
      department: '',
      employeeName: '',
      supervisor: '',
      employeeId: '',
      pipStartDate: '',
      designation: '',
      pipEndDate: '',
      reasonLateArrival: false,
      reasonMissedDeadline: false,
      reasonQualityIssue: false,
      reasonPolicyViolation: false,
      reasonInstructionFailure: false,
      reasonOther: '',
      review1Date: '',
      review1Comment: '',
      review2Date: '',
      review2Comment: '',
      finalReviewDate: '',
      finalReviewComment: '',
      employeeComment: '',
      employeeSignatureName: '',
      employeeSignature: '',
      employeeSignatureDate: '',
      supervisorSignatureName: '',
      supervisorSignature: '',
      supervisorSignatureDate: '',
      hrSignatureName: '',
      hrSignature: '',
      hrSignatureDate: '',
      finalDecision: '',
      finalDecisionComment: '',
      approverName: '',
      approvalDate: '',
    });
  };

  const formatBanglaDate = (value) => {
    if (!value) return 'DD / MM / YYYY';
    const parsed = moment(value, ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
    if (!parsed.isValid()) return value;
    return parsed.locale('bn').format('D MMMM, YYYY [ইং]');
  };

  const getCheckedReasons = () => {
    const reasons = [];
    if (formData.reasonLateArrival) reasons.push('নিয়মিত দেরিতে অফিসে উপস্থিত হওয়া');
    if (formData.reasonMissedDeadline) reasons.push('নির্ধারিত সময়ে কাজ সম্পন্ন না করা');
    if (formData.reasonQualityIssue) reasons.push('কাজের মান প্রতিষ্ঠানের প্রত্যাশা অনুযায়ী না হওয়া');
    if (formData.reasonPolicyViolation) reasons.push('অফিসের নীতিমালা ও নির্দেশনা যথাযথভাবে অনুসরণ না করা');
    if (formData.reasonInstructionFailure) reasons.push('ঊর্ধ্বতন কর্মকর্তার নির্দেশনা যথাযথভাবে পালন না করা');
    if (formData.reasonOther) reasons.push(formData.reasonOther);
    return reasons.length ? reasons : ['—'];
  };

  return (
    <div className="appointment-generator-wrapper d-flex" style={{ minHeight: 'calc(100vh - 70px)', background: '#f4f6f9' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');
        .admin-sidebar-form {
          width: 400px;
          min-width: 340px;
          background: #0d1f3c;
          color: #e0e8f5;
          padding: 16px;
          overflow-y: auto;
          max-height: calc(100vh - 70px);
          border-right: 3px solid #dc2626;
        }
        .admin-sidebar-form .sec {
          background: rgba(22, 45, 80, 0.6);
          border: 1px solid #2a4a7a;
          border-radius: 8px;
          margin-bottom: 14px;
          overflow: hidden;
        }
        .admin-sidebar-form .sec-title {
          background: #162d50;
          padding: 8px 12px;
          font-size: 11px;
          font-weight: 700;
          color: #f87171;
          text-transform: uppercase;
          border-bottom: 1px solid #2a4a7a;
        }
        .admin-sidebar-form .sec-body {
          padding: 10px;
        }
        .admin-sidebar-form label {
          font-size: 10px;
          color: #8ab0d8;
          text-transform: uppercase;
          font-weight: 600;
          margin-bottom: 4px;
          display: block;
        }
        .admin-sidebar-form input, .admin-sidebar-form textarea, .admin-sidebar-form select {
          width: 100%;
          background: #162d50;
          border: 1px solid #2a4a7a;
          border-radius: 4px;
          color: #fff;
          padding: 6px 10px;
          font-size: 12px;
          margin-bottom: 8px;
        }
        .admin-sidebar-form input:focus, .admin-sidebar-form textarea:focus, .admin-sidebar-form select:focus {
          border-color: #3498db;
          outline: none;
        }
        .admin-sidebar-form .checkbox-row {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 6px 0;
          color: #dfeafc;
          font-size: 12px;
        }
        .admin-sidebar-form input[type='checkbox'] {
          width: auto;
          margin: 0;
        }
        .preview-pane {
          flex: 1;
          padding: 24px;
          overflow: auto;
        }
        .letter-page {
          width: 210mm; min-height: 297mm; margin: 0 auto;
          background: #fff; color: #1e293b;
          box-shadow: 0 10px 30px rgba(0,0,0,0.1);
          padding: 16mm 20mm; box-sizing: border-box;
          font-family: 'Hind Siliguri', 'Inter', sans-serif;
          position: relative; display: flex; flex-direction: column;
        }
        .pip-title {
          text-align: center;
          font-size: 22px;
          font-weight: 800;
          margin: 20px 0 12px;
        }
        .info-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px 16px;
          margin: 10px 0 18px;
        }
        .info-box {
          display: flex;
          flex-direction: column;
          gap: 4px;
          border: 1px solid #dfe7f0;
          background: #f8fafc;
          padding: 8px 10px;
          min-height: 60px;
        }
        .info-box strong {
          font-size: 11px;
          color: #334155;
          text-transform: uppercase;
        }
        .section-header {
          font-size: 18px;
          font-weight: 800;
          margin: 20px 0 8px;
          color: #0f172a;
        }
        .reasons-list {
          font-size: 12px;
          line-height: 1.9;
          margin: 10px 0 16px;
          padding-left: 18px;
        }
        .table-main {
          width: 100%;
          border-collapse: collapse;
          margin-top: 10px;
          margin-bottom: 16px;
        }
        .table-main th, .table-main td {
          border: 1px solid #111827;
          padding: 8px 10px;
          font-size: 11px;
          vertical-align: top;
          text-align: left;
        }
        .table-main th {
          background: #f1f5f9;
          font-weight: 800;
        }
        .list-steps {
          padding-left: 18px;
          font-size: 12px;
          line-height: 1.9;
          margin: 0 0 12px;
        }
        .review-table {
          width: 100%;
          border-collapse: collapse;
          margin: 10px 0 16px;
        }
        .review-table th, .review-table td {
          border: 1px solid #111827;
          padding: 8px 10px;
          font-size: 11px;
          vertical-align: top;
          text-align: left;
        }
        .signature-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 18px;
          margin-top: 18px;
        }
        .signature-box {
          text-align: center;
          font-size: 11px;
        }
        .sig-line {
          border-bottom: 1.5px solid #111;
          height: 40px;
          margin-bottom: 6px;
        }
        .small-note {
          font-size: 11px;
          line-height: 1.7;
          color: #334155;
        }
        @media print {
          body { background: white !important; padding: 0 !important; }
          .admin-sidebar-form, .no-print { display: none !important; }
          .preview-pane { padding: 0 !important; background: transparent !important; }
          .letter-page { box-shadow: none !important; border: none !important; width: 100% !important; margin: 0 !important; padding: 10mm 14mm !important; }
          @page { size: A4 portrait; margin: 8mm; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      <div className="admin-sidebar-form no-print">
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #7f1d1d 0%, #450a0a 100%)', borderRadius: '8px', border: '1px solid #dc2626' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-chart-bar me-2" style={{ color: '#f87171' }}></i>PIP জেনারেটর
          </h5>
        </div>
        <button className="btn w-100 fw-bold mb-2 shadow-sm" style={{ background: '#dc2626', color: '#fff' }} onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>প্রিন্ট / PDF সেভ করুন
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>রিসেট
        </button>
        <div className="sec">
          <div className="sec-title">PIP Generator</div>
          <div className="sec-body">
            <label>Company Name</label>
            <input name="companyName" value={formData.companyName} onChange={handleChange} />

            <label>Department</label>
            <input name="department" value={formData.department} onChange={handleChange} />

            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Supervisor</label>
            <input name="supervisor" value={formData.supervisor} onChange={handleChange} />

            <label>Employee ID</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} />

            <label>PIP Start Date</label>
            <input name="pipStartDate" value={formData.pipStartDate} onChange={handleChange} placeholder="DD/MM/YYYY" />

            <label>Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />

            <label>PIP End Date</label>
            <input name="pipEndDate" value={formData.pipEndDate} onChange={handleChange} placeholder="DD/MM/YYYY" />

            <label>Reasons for PIP</label>
            <div className="checkbox-row"><input type="checkbox" name="reasonLateArrival" checked={formData.reasonLateArrival} onChange={handleChange} /> নিয়মিত দেরিতে অফিসে উপস্থিত হওয়া</div>
            <div className="checkbox-row"><input type="checkbox" name="reasonMissedDeadline" checked={formData.reasonMissedDeadline} onChange={handleChange} /> নির্ধারিত সময়ে কাজ সম্পন্ন না করা</div>
            <div className="checkbox-row"><input type="checkbox" name="reasonQualityIssue" checked={formData.reasonQualityIssue} onChange={handleChange} /> কাজের মান প্রতিষ্ঠানের প্রত্যাশা অনুযায়ী না হওয়া</div>
            <div className="checkbox-row"><input type="checkbox" name="reasonPolicyViolation" checked={formData.reasonPolicyViolation} onChange={handleChange} /> অফিসের নীতিমালা ও নির্দেশনা যথাযথভাবে অনুসরণ না করা</div>
            <div className="checkbox-row"><input type="checkbox" name="reasonInstructionFailure" checked={formData.reasonInstructionFailure} onChange={handleChange} /> ঊর্ধ্বতন কর্মকর্তার নির্দেশনা যথাযথভাবে পালন না করা</div>
            <input name="reasonOther" value={formData.reasonOther} onChange={handleChange} placeholder="Other" />

            <label>Review 1 Date</label>
            <input name="review1Date" value={formData.review1Date} onChange={handleChange} />
            <label>Review 1 Comment</label>
            <textarea name="review1Comment" value={formData.review1Comment} onChange={handleChange} rows={2} />

            <label>Review 2 Date</label>
            <input name="review2Date" value={formData.review2Date} onChange={handleChange} />
            <label>Review 2 Comment</label>
            <textarea name="review2Comment" value={formData.review2Comment} onChange={handleChange} rows={2} />

            <label>Final Review Date</label>
            <input name="finalReviewDate" value={formData.finalReviewDate} onChange={handleChange} />
            <label>Final Review Comment</label>
            <textarea name="finalReviewComment" value={formData.finalReviewComment} onChange={handleChange} rows={2} />

            <label>Employee Comment</label>
            <textarea name="employeeComment" value={formData.employeeComment} onChange={handleChange} rows={3} />

            <label>Employee Signature Name</label>
            <input name="employeeSignatureName" value={formData.employeeSignatureName} onChange={handleChange} />

            <label>Supervisor Signature Name</label>
            <input name="supervisorSignatureName" value={formData.supervisorSignatureName} onChange={handleChange} />

            <label>HR Signature Name</label>
            <input name="hrSignatureName" value={formData.hrSignatureName} onChange={handleChange} />

            <label>Final Decision</label>
            <input name="finalDecision" value={formData.finalDecision} onChange={handleChange} />

            <label>Decision Comment</label>
            <textarea name="finalDecisionComment" value={formData.finalDecisionComment} onChange={handleChange} rows={2} />

            <label>Approver Name</label>
            <input name="approverName" value={formData.approverName} onChange={handleChange} />

            <label>Approval Date</label>
            <input name="approvalDate" value={formData.approvalDate} onChange={handleChange} placeholder="DD/MM/YYYY" />
          </div>
        </div>

        </div>
      </div>

      <div className="preview-pane">
        <div className="letter-page">
          <BrandLogo alt="watermark" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: '420px', opacity: '0.04', zIndex: 0, pointerEvents: 'none' }} />
          <div style={{ position: 'relative', zIndex: 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #dc2626', paddingBottom: '14px', marginBottom: '16px' }}>
            <BrandLogo alt="Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
            <div style={{ textAlign: 'right', fontSize: '13px', color: '#475569', lineHeight: 1.8 }}>
              <div><strong>প্রতিষ্ঠান:</strong> {formData.companyName || 'স্পিড নেট খুলনা'}</div>
              <div><strong>বিভাগ:</strong> {formData.department || '—'}</div>
            </div>
          </div>
          <div className="pip-title" style={{ color: '#7f1d1d', fontFamily: "'Hind Siliguri',sans-serif", fontSize: '22px', fontWeight: 800, textAlign: 'center', marginBottom: '14px' }}>কর্মদক্ষতা উন্নয়ন পরিকল্পনা</div>
          <div style={{ textAlign: 'center', fontSize: '12px', fontWeight: 700, color: '#dc2626', letterSpacing: '1.5px', marginBottom: '16px', textTransform: 'uppercase' }}>Performance Improvement Plan (PIP)</div>

          <div className="info-grid">
            <div className="info-box"><strong>প্রতিষ্ঠানের নাম</strong><span>{formData.companyName || '__________________'}</span></div>
            <div className="info-box"><strong>বিভাগ</strong><span>{formData.department || '__________________'}</span></div>
            <div className="info-box"><strong>কর্মীর নাম</strong><span>{formData.employeeName || '__________________'}</span></div>
            <div className="info-box"><strong>সুপারভাইজার</strong><span>{formData.supervisor || '__________________'}</span></div>
            <div className="info-box"><strong>কর্মী আইডি</strong><span>{formData.employeeId || '__________________'}</span></div>
            <div className="info-box"><strong>PIP শুরুর তারিখ</strong><span>{formatBanglaDate(formData.pipStartDate)}</span></div>
            <div className="info-box"><strong>পদবি</strong><span>{formData.designation || '__________________'}</span></div>
            <div className="info-box"><strong>PIP সমাপ্তির তারিখ</strong><span>{formatBanglaDate(formData.pipEndDate)}</span></div>
          </div>

          <div className="section-header">১. PIP প্রদানের কারণ</div>
          <div className="reasons-list">
            {getCheckedReasons().map((reason, index) => (
              <div key={index}>• {reason}</div>
            ))}
          </div>

          <div className="section-header">২. উন্নয়নের ক্ষেত্র</div>
          <table className="table-main">
            <thead>
              <tr>
                <th style={{ width: '8%' }}>ক্রম</th>
                <th style={{ width: '22%' }}>বিষয়</th>
                <th style={{ width: '25%' }}>বর্তমান অবস্থা (সমস্যা)</th>
                <th style={{ width: '25%' }}>প্রত্যাশিত অবস্থা (লক্ষ্যমাত্রা)</th>
                <th style={{ width: '20%' }}>প্রয়োজনীয় সহায়তা/রিসোর্স</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>১</td>
                <td>সময়ানুবর্তিতা</td>
                <td>নিয়মিত দেরি করা</td>
                <td>৯:৩০ AM-এর মধ্যে উপস্থিতি নিশ্চিত করা</td>
                <td>—</td>
              </tr>
              <tr>
                <td>২</td>
                <td>কাজের মান</td>
                <td>ভুলের হার বেশি</td>
                <td>কাজের ভুলের হার ৫%-এর নিচে আনা</td>
                <td>সুপারভাইজার রিভিউ</td>
              </tr>
              <tr>
                <td>৩</td>
                <td>ডেলিভারি</td>
                <td>ডেডলাইন মিস করা</td>
                <td>শতভাগ কাজ নির্ধারিত সময়ে জমা দেওয়া</td>
                <td>কাজের অগ্রাধিকার তালিকা</td>
              </tr>
              <tr>
                <td>৪</td>
                <td>অন্যান্য</td>
                <td>{formData.reasonOther || '__________________'}</td>
                <td>__________________</td>
                <td>__________________</td>
              </tr>
            </tbody>
          </table>

          <div className="section-header">৩. উন্নয়নের জন্য করণীয়</div>
          <ol className="list-steps">
            <li>প্রতিদিন নির্ধারিত সময়ে অফিসে উপস্থিত থাকতে হবে।</li>
            <li>সকল দায়িত্ব নির্ধারিত সময়সীমার মধ্যে সম্পন্ন করতে হবে।</li>
            <li>ঊর্ধ্বতন কর্মকর্তার নির্দেশনা যথাযথভাবে অনুসরণ করতে হবে।</li>
            <li>প্রয়োজন হলে অতিরিক্ত প্রশিক্ষণ গ্রহণ করতে হবে।</li>
            <li>সহকর্মীদের সঙ্গে পেশাদার আচরণ ও কার্যকর যোগাযোগ বজায় রাখতে হবে।</li>
            <li>সুপারভাইজারের সাথে নির্ধারিত সময়ে অগ্রগতি পর্যালোচনা সভায় অংশগ্রহণ করতে হবে।</li>
          </ol>

          <div className="section-header">৪. মূল্যায়নের সময়সূচি</div>
          <table className="review-table">
            <thead>
              <tr>
                <th style={{ width: '25%' }}>মূল্যায়ন</th>
                <th style={{ width: '25%' }}>তারিখ</th>
                <th style={{ width: '50%' }}>মন্তব্য</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>১ম পর্যালোচনা</td>
                <td>{formatBanglaDate(formData.review1Date)}</td>
                <td>{formData.review1Comment || '________________________'}</td>
              </tr>
              <tr>
                <td>২য় পর্যালোচনা</td>
                <td>{formatBanglaDate(formData.review2Date)}</td>
                <td>{formData.review2Comment || '________________________'}</td>
              </tr>
              <tr>
                <td>চূড়ান্ত মূল্যায়ন</td>
                <td>{formatBanglaDate(formData.finalReviewDate)}</td>
                <td>{formData.finalReviewComment || '________________________'}</td>
              </tr>
            </tbody>
          </table>

          <div className="section-header">৫. সম্ভাব্য ফলাফল</div>
          <ol className="list-steps">
            <li>নির্ধারিত সময়ের মধ্যে সন্তোষজনক উন্নতি হলে কর্মী স্বাভাবিক দায়িত্ব পালন অব্যাহত রাখবেন।</li>
            <li>প্রয়োজনীয় উন্নতি না হলে প্রতিষ্ঠানের নীতিমালা এবং বাংলাদেশ শ্রম আইন অনুযায়ী পরবর্তী প্রশাসনিক ব্যবস্থা গ্রহণ করা হতে পারে।</li>
          </ol>

          <div className="section-header">৬. কর্মীর মন্তব্য</div>
          <div className="small-note" style={{ border: '1px solid #dfe7f0', padding: '10px', minHeight: '60px' }}>
            {formData.employeeComment || '________________________________________________________________________________'}
          </div>

          <div className="section-header">৭. ঘোষণা</div>
          <p style={{ fontSize: '12px', lineHeight: '1.9', marginBottom: '18px' }}>
            আমি এই Performance Improvement Plan (PIP)-এর বিষয়বস্তু পড়েছি, বুঝেছি এবং নির্ধারিত উন্নয়ন পরিকল্পনা বাস্তবায়নে সম্মত আছি।
          </p>

          <div className="signature-grid">
            <div className="signature-box">
              <div style={{ fontWeight: 800, marginBottom: '6px' }}>কর্মী</div>
              <div className="sig-line"></div>
              <div>{formData.employeeSignatureName || '__________________'}</div>
              <div>{formData.employeeSignature || '__________________'}</div>
              <div>{formatBanglaDate(formData.employeeSignatureDate)}</div>
            </div>

            <div className="signature-box">
              <div style={{ fontWeight: 800, marginBottom: '6px' }}>সুপারভাইজার</div>
              <div className="sig-line"></div>
              <div>{formData.supervisorSignatureName || '__________________'}</div>
              <div>{formData.supervisorSignature || '__________________'}</div>
              <div>{formatBanglaDate(formData.supervisorSignatureDate)}</div>
            </div>

            <div className="signature-box">
              <div style={{ fontWeight: 800, marginBottom: '6px' }}>HR প্রতিনিধি</div>
              <div className="sig-line"></div>
              <div>{formData.hrSignatureName || '__________________'}</div>
              <div>{formData.hrSignature || '__________________'}</div>
              <div>{formatBanglaDate(formData.hrSignatureDate)}</div>
            </div>
          </div>

          <div className="section-header" style={{ marginTop: '24px' }}>HR ব্যবহারের জন্য (ঐচ্ছিক)</div>
          <div className="small-note">
            <div style={{ fontWeight: 800, marginBottom: '6px' }}>চূড়ান্ত সিদ্ধান্ত:</div>
            <div>{formData.finalDecision || '☐ সন্তোষজনক উন্নতি হয়েছে / ☐ PIP-এর মেয়াদ বৃদ্ধি করা হলো / ☐ পরবর্তী প্রশাসনিক ব্যবস্থা গ্রহণ করা হবে'}</div>
            <div style={{ marginTop: '8px' }}>মন্তব্য: {formData.finalDecisionComment || '________________________'}</div>
            <div style={{ marginTop: '8px' }}><strong>অনুমোদনকারী:</strong> {formData.approverName || '_________________________________'}</div>
            <div style={{ marginTop: '6px' }}><strong>তারিখ:</strong> {formatBanglaDate(formData.approvalDate)}</div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PerformanceImprovementPlanGenerator;
