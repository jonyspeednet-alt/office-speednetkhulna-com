import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const PromotionLetterGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);
  const [formData, setFormData] = useState({
    refNo: 'SN/HR/PRO/2026/042',
    issueDate: '27/07/2026',
    employeeName: '',
    fatherHusbandName: '',
    nidNumber: '',
    designation: '',
    newDesignation: '',
    department: '',
    employeeId: '',
    reportingManager: '',
    workLocation: '',
    effectiveDate: '01/08/2026',
    previousBasic: '৮,০০০/-',
    previousGross: '১২,০০০/-',
    newBasic: '১০,০০০/-',
    newGross: '১৫,০০০/-',
    overtimePolicy: 'বাংলাদেশ শ্রম আইন অনুযায়ী (দ্বিগুণ)',
    pfPolicy: 'নবনির্ধারিত মূল বেতনের ৫% (পাঁচ শতাংশ)',
    festivalBonus: 'প্রতি বছর দুইটি প্রধান ঈদে নবনির্ধারিত মূল বেতনের ৫০%',
    signerName: '',
    signerDesignation: '',
    signerDate: moment().format('DD/MM/YYYY'),
    agreementDate: '',
    fileNo: '',
    ehrId: '',
    hrApproval: '',
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      refNo: 'SN/HR/PRO/2026/042',
      issueDate: moment().format('DD/MM/YYYY'),
      employeeName: '',
      fatherHusbandName: '',
      nidNumber: '',
      designation: '',
      newDesignation: '',
      department: '',
      employeeId: '',
      reportingManager: '',
      workLocation: '',
      effectiveDate: '01/08/2026',
      previousBasic: '৮,০০০/-',
      previousGross: '১২,০০০/-',
      newBasic: '১০,০০০/-',
      newGross: '১৫,০০০/-',
      overtimePolicy: 'বাংলাদেশ শ্রম আইন অনুযায়ী (দ্বিগুণ)',
      pfPolicy: 'নবনির্ধারিত মূল বেতনের ৫% (পাঁচ শতাংশ)',
      festivalBonus: 'প্রতি বছর দুইটি প্রধান ঈদে নবনির্ধারিত মূল বেতনের ৫০%',
      signerName: '',
      signerDesignation: '',
      signerDate: moment().format('DD/MM/YYYY'),
      agreementDate: '',
      fileNo: '',
      ehrId: '',
      hrApproval: '',
    });
  };

  const formatBanglaDate = (value) => {
    if (!value) return '________________';
    const parsed = moment(value, ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
    if (!parsed.isValid()) return String(value);
    return parsed.locale('bn').format('D MMMM, YYYY [ইং]');
  };

  return (
    <div className="appointment-generator-wrapper d-flex" style={{ minHeight: 'calc(100vh - 70px)', background: '#f4f6f9' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');
        .admin-sidebar-form {
          width: 380px;
          min-width: 320px;
          background: #0d1f3c;
          color: #e0e8f5;
          padding: 16px;
          overflow-y: auto;
          max-height: calc(100vh - 70px);
          border-right: 3px solid #f59e0b;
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
          color: #fbbf24;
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
        .brand {
          text-align: center;
          font-size: 20px;
          font-weight: 800;
          line-height: 1.3;
        }
        .brand-sub {
          text-align: center;
          font-size: 12px;
          font-weight: 700;
          color: #334155;
          margin-top: 4px;
        }
        .address {
          text-align: center;
          font-size: 11px;
          line-height: 1.7;
          color: #334155;
          margin-top: 8px;
        }
        .title-main {
          text-align: center;
          font-size: 23px;
          font-weight: 800;
          margin-top: 18px;
          margin-bottom: 6px;
        }
        .title-sub {
          text-align: center;
          font-size: 13px;
          font-weight: 700;
          margin-bottom: 12px;
        }
        .ref-bar {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          font-size: 12px;
          border-top: 1px solid #dfe7f0;
          border-bottom: 1px solid #dfe7f0;
          padding: 8px 0;
          margin-bottom: 16px;
        }
        .content {
          font-size: 12px;
          line-height: 1.9;
          text-align: justify;
        }
        .section-title {
          font-size: 14px;
          font-weight: 800;
          margin: 18px 0 8px;
        }
        .info-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px 18px;
          margin-top: 8px;
          margin-bottom: 12px;
        }
        .info-box {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 8px 10px;
          border: 1px solid #dfe7f0;
          background: #fffbeb;
        }
        .salary-table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 8px;
          margin-bottom: 10px;
        }
        .salary-table th, .salary-table td {
          border: 1px solid #111827;
          padding: 8px 10px;
          text-align: center;
          font-size: 12px;
          vertical-align: top;
        }
        .signature-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 32px;
          margin-top: 24px;
        }
        .signature-box {
          text-align: center;
        }
        .sig-line {
          border-bottom: 1.5px solid #111;
          height: 42px;
          margin-bottom: 8px;
        }
        .bottom-note {
          margin-top: 18px;
          padding-top: 10px;
          border-top: 1px solid #dfe7f0;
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
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #78350f 0%, #451a03 100%)', borderRadius: '8px', border: '1px solid #f59e0b' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-award me-2" style={{ color: '#fbbf24' }}></i>পদোন্নতি পত্র জেনারেটর
          </h5>
        </div>
        <button className="btn w-100 fw-bold mb-2 shadow-sm" style={{ background: '#f59e0b', color: '#1c1917' }} onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>প্রিন্ট / PDF সেভ করুন
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>রিসেট
        </button>
        <div className="sec">
          <div className="sec-title">Promotion Letter</div>
          <div className="sec-body">
            <label>Reference No</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />

            <label>Issue Date</label>
            <input name="issueDate" value={formData.issueDate} onChange={handleChange} />

            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Father/Husband Name</label>
            <input name="fatherHusbandName" value={formData.fatherHusbandName} onChange={handleChange} />

            <label>NID Number</label>
            <input name="nidNumber" value={formData.nidNumber} onChange={handleChange} />

            <label>Current Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />

            <label>New Designation</label>
            <input name="newDesignation" value={formData.newDesignation} onChange={handleChange} />

            <label>Department</label>
            <input name="department" value={formData.department} onChange={handleChange} />

            <label>Employee ID</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} />

            <label>Reporting Manager</label>
            <input name="reportingManager" value={formData.reportingManager} onChange={handleChange} />

            <label>Work Location</label>
            <input name="workLocation" value={formData.workLocation} onChange={handleChange} />

            <label>Effective Date</label>
            <input name="effectiveDate" value={formData.effectiveDate} onChange={handleChange} />

            <label>Previous Basic Salary</label>
            <input name="previousBasic" value={formData.previousBasic} onChange={handleChange} />

            <label>New Basic Salary</label>
            <input name="newBasic" value={formData.newBasic} onChange={handleChange} />

            <label>Previous Gross Salary</label>
            <input name="previousGross" value={formData.previousGross} onChange={handleChange} />

            <label>New Gross Salary</label>
            <input name="newGross" value={formData.newGross} onChange={handleChange} />

            <label>Authorized Name</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />

            <label>Authorized Designation</label>
            <input name="signerDesignation" value={formData.signerDesignation} onChange={handleChange} />

            <label>Authorized Date</label>
            <input name="signerDate" value={formData.signerDate} onChange={handleChange} />

            <label>Acceptance Date</label>
            <input name="agreementDate" value={formData.agreementDate} onChange={handleChange} />

            <label>File No</label>
            <input name="fileNo" value={formData.fileNo} onChange={handleChange} />

            <label>EHR ID</label>
            <input name="ehrId" value={formData.ehrId} onChange={handleChange} />

            <label>HR Approval</label>
            <input name="hrApproval" value={formData.hrApproval} onChange={handleChange} />
          </div>
        </div>

        </div>
      </div>

      <div className="preview-pane">
        <div className="letter-page">
          <BrandLogo alt="watermark" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: '420px', opacity: '0.04', zIndex: 0, pointerEvents: 'none' }} />
          <div style={{ position: 'relative', zIndex: 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #f59e0b', paddingBottom: '14px', marginBottom: '16px' }}>
            <BrandLogo alt="Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
            <div style={{ textAlign: 'right', fontSize: '13px', color: '#475569', lineHeight: 1.8 }}>
              <div><strong>সূত্র:</strong> {formData.refNo}</div>
              <div><strong>তারিখ:</strong> {formatBanglaDate(formData.issueDate)}</div>
            </div>
          </div>

          <div className="title-main" style={{ color: '#78350f', fontFamily: "'Hind Siliguri',sans-serif" }}>পদোন্নতি পত্র</div>
          <div className="title-sub" style={{ color: '#d97706', letterSpacing: '1px' }}>PROMOTION LETTER</div>

          <div className="content">
            <p style={{ margin: '0 0 10px' }}><strong>বিষয়:</strong> পদোন্নতি সংক্রান্ত অফার লেটার (Promotion Letter) — গোপনীয়</p>
            <p style={{ margin: '0 0 10px' }}><strong>জনাব/জনাবা {formData.employeeName || '[Employee Name]'},</strong></p>
            <p style={{ margin: '0 0 10px' }}>
              আস-সালামু আলাইকুম। স্পিড নেট (Speed Net) কর্তৃপক্ষের পক্ষ থেকে আপনাকে আন্তরিক শুভেচ্ছা ও অভিনন্দন জানানো হচ্ছে।
              প্রতিষ্ঠানে আপনার বিগত কর্মকালের চমৎকার কর্মদক্ষতা, নিষ্ঠা, সততা এবং অসামান্য অবদানের স্বীকৃতিস্বরূপ ব্যবস্থাপনা
              কর্তৃপক্ষ আপনার পদোন্নতি প্রদানের সিদ্ধান্ত গ্রহণ করেছেন। এই সিদ্ধান্তটি স্পিড নেট এইচআর নীতিমালা অনুযায়ী
              সমন্বয় করা হয়েছে।
            </p>

            <div className="section-title">ধারা ১: কর্মী পরিচিতি ও বর্তমান বিবরণ</div>
            <div className="info-grid">
              <div className="info-box"><strong>১. কর্মীর নাম</strong><span>{formData.employeeName || '[Employee Name]'}</span></div>
              <div className="info-box"><strong>২. পিতা/স্বামীর নাম</strong><span>{formData.fatherHusbandName || '[Father/Husband Name]'}</span></div>
              <div className="info-box"><strong>৩. জাতীয় পরিচয়পত্র নং</strong><span>{formData.nidNumber || '[NID Number]'}</span></div>
              <div className="info-box"><strong>৪. পদবী (Designation)</strong><span>{formData.designation || '[Designation]'}</span></div>
              <div className="info-box"><strong>৫. নতুন পদবী</strong><span>{formData.newDesignation || '[New/Promoted Designation]'}</span></div>
              <div className="info-box"><strong>৬. বিভাগ (Department)</strong><span>{formData.department || '[Department]'}</span></div>
              <div className="info-box"><strong>৭. কর্মী আইডি</strong><span>{formData.employeeId || '[Employee ID]'}</span></div>
              <div className="info-box"><strong>৮. রিপোর্টিং কর্মকর্তা</strong><span>{formData.reportingManager || '[Reporting Manager]'}</span></div>
              <div className="info-box"><strong>৯. কর্মস্থল</strong><span>{formData.workLocation || '[Work Location]'}</span></div>
              <div className="info-box" style={{ gridColumn: '1 / -1' }}><strong>১০. কার্যকর হওয়ার তারিখ</strong><span>{formatBanglaDate(formData.effectiveDate)}</span></div>
            </div>

            <div className="section-title">ধারা ২: নতুন দায়িত্ব ও কর্তব্য (Revised Job Responsibilities)</div>
            <p>আপনার নতুন পদবী ও বর্ধিত দায়িত্বের আলোকে নিম্নবর্ণিত দায়িত্বসমূহ অর্পণ করা হলো:</p>
            <ul style={{ paddingLeft: '20px', margin: '0 0 12px' }}>
              <li>পদ সংশ্লিষ্ট উচ্চতর প্রযুক্তিগত ও প্রশাসনিক কার্যক্রম সততা ও পেশাদারিত্বের সাথে পরিচালনা করা।</li>
              <li>টিমের জুনিয়র সদস্যদের তদারকি, দিকনির্দেশনা প্রদান এবং কাজের সার্বিক মান নিশ্চিত করা।</li>
              <li>গ্রাহক সেবার মানোন্নয়ন, জটিল নেটওয়ার্ক সমস্যা দ্রুত সমাধান এবং ক্লায়েন্ট সন্তুষ্টি বৃদ্ধি করা।</li>
              <li>নেটওয়ার্ক ইনফ্রাস্ট্রাকচার আপগ্রেড ও জরুরি রক্ষণাবেক্ষণ কাজে সক্রিয় ভূমিকা পালন করা।</li>
              <li>কোম্পানির সার্বিক লক্ষ্যমাত্রা (KPI) অর্জনে নেতৃত্ব প্রদান এবং উর্ধ্বতন কর্তৃপক্ষের অর্পিত বিশেষ দায়িত্ব পালন করা।</li>
            </ul>

            <div className="section-title">ধারা ৩: সংশোধিত বেতন কাঠামো (Revised Salary & Compensation Structure)</div>
            <p>আপনার বর্ধিত নতুন বেতন কাঠামো নিম্নরূপ নির্ধারণ করা হয়েছে যা {formatBanglaDate(formData.effectiveDate)} হতে কার্যকর হবে:</p>
            <table className="salary-table">
              <thead>
                <tr>
                  <th style={{ width: '40%' }}>বেতনের খাত (Salary Component)</th>
                  <th style={{ width: '30%' }}>পূর্ববর্তী পরিমাণ (টাকা)</th>
                  <th style={{ width: '30%' }}>নবনির্ধারিত পরিমাণ (টাকা)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>মূল বেতন (Basic Salary)</td>
                  <td>{formData.previousBasic || '৮,০০০/-'}</td>
                  <td>{formData.newBasic || '১০,০০০/-'}</td>
                </tr>
                <tr>
                  <td>ওভারটাইম ভাতা (Overtime Rate)</td>
                  <td>{formData.overtimePolicy || 'শ্রম আইন অনুযায়ী'}</td>
                  <td>{formData.overtimePolicy || 'শ্রম আইন অনুযায়ী (দ্বিগুণ)'}</td>
                </tr>
                <tr>
                  <td><strong>মোট মাসিক বেতন (Gross Monthly Salary)</strong></td>
                  <td><strong>{formData.previousGross || '১২,০০০/-'}</strong></td>
                  <td><strong>{formData.newGross || '১৫,০০০/-'}</strong></td>
                </tr>
              </tbody>
            </table>

            <div className="section-title">ধারা ৪: ওভারটাইম ও ভবিষ্যৎ তহবিল (Overtime & Provident Fund Policy)</div>
            <p>৪.১ বাংলাদেশ শ্রম আইন ২০০৬-এর ধারা ১০৮ অনুযায়ী নিয়মিত কর্মঘণ্টার অতিরিক্ত কাজের জন্য সাধারণ মজুরির দ্বিগুণ হারে ওভারটাইম প্রদেয় হবে।</p>
            <p>৪.২ স্থায়ী কর্মী হিসেবে নবনির্ধারিত মূল বেতনের ৫% (পাঁচ শতাংশ) ভবিষ্যৎ তহবিলে জমা হবে এবং কোম্পানি নির্ধারিত অংশ যোগ করবে।</p>

            <div className="section-title">ধারা ৫: উৎসব ভাতা ও ছুটি নীতি (Festival Bonus & Leave Policy)</div>
            <p>৫.১ বাংলাদেশ শ্রম আইন ২০০৬-এর ধারা ১৩২ অনুযায়ী প্রতি বছর দুইটি প্রধান ঈদে নবনির্ধারিত মূল বেতনের ৫০% হারে মোট ১ মাসের মূল বেতনের সমপরিমাণ উৎসব বোনাস প্রদেয় হবে।</p>
            <p>৫.২ সার্ভিস ওরিয়েন্টেড প্রতিষ্ঠান হওয়ায় পূর্বের নিয়ম অনুযায়ী মাসিক নির্ধারিত ছুটি, সরকারি ছুটি ও জরুরি ছুটির নীতি অপরিবর্তিত থাকবে।</p>

            <div className="section-title">ধারা ৬: গোপনীয়তা ও পেশাদার আচরণ (Confidentiality & Code of Conduct)</div>
            <p>৬.১ এই বর্ধিত বেতন কাঠামো সম্পূর্ণ গোপনীয় (Confidential)। অন্য কোনো সহকর্মীর নিকট এই তথ্য প্রকাশ করা শৃঙ্খলাভঙ্গ হিসেবে গণ্য হবে।</p>
            <p>৬.২ কোম্পানির যাবতীয় তথ্য, নেটওয়ার্ক সিকিউরিটি এবং ক্লায়েন্ট ডেটার গোপনীয়তা রক্ষা করা বাধ্যতামূলক।</p>

            <div className="section-title">ধারা ৭: সাধারণ বিধানাবলী (General Provisions)</div>
            <p>৭.১ নিয়োগপত্রের অন্যান্য সমস্ত মৌলিক শর্তাবলী, যা পূর্বের নিয়োগপত্রে (Ref: SN/HR/APPT/...) উল্লেখ ছিল, তা অপরিবর্তিত ও কার্যকর থাকবে।</p>
            <p>৭.২ এই বর্ধিত বেতন চিঠিটি মূল নিয়োগপত্রের একটি অবিচ্ছেদ্য অংশ (Integral Part) হিসেবে গণ্য হবে।</p>

            <div className="section-title">ধারা ৮: গ্রহণ ঘোষণা (Acceptance Declaration)</div>
            <p>আমি, {formData.employeeName || '[Employee Name]'}, এতদ্বারা ঘোষণা করছি যে আমি উপরোক্ত বেতন বৃদ্ধি ও পদোন্নতির শর্তাবলী সম্পূর্ণভাবে পাঠ করেছি, বুঝেছি এবং সজ্ঞান চিত্তে এতে সম্মত হয়েছি।</p>

            <div className="signature-row">
              <div className="signature-box">
                <div style={{ fontWeight: 800, marginBottom: '8px' }}>কর্তৃপক্ষের স্বাক্ষর ও সিল</div>
                <div className="sig-line"></div>
                <div>নাম: {formData.signerName || '_______________________'}</div>
                <div>পদবী: {formData.signerDesignation || '_______________________'}</div>
                <div>তারিখ: {formatBanglaDate(formData.signerDate)}</div>
              </div>

              <div className="signature-box">
                <div style={{ fontWeight: 800, marginBottom: '8px' }}>কর্মীর স্বাক্ষর</div>
                <div className="sig-line"></div>
                <div>নাম: {formData.employeeName || '[Employee Name]'}</div>
                <div>পদবী: {formData.newDesignation || '[New Designation]'}</div>
                <div>তারিখ: {formatBanglaDate(formData.issueDate)}</div>
              </div>
            </div>

            </div>
            <div className="bottom-note">
              <p style={{ margin: '0 0 8px' }}><strong>⚠</strong> এই পদোন্নতি পত্রটি বাংলাদেশ শ্রম আইন ২০০৬ (সংশোধনী ২০১৩, ২০১৮) এবং কোম্পানির এইচআর নীতি অনুযায়ী প্রস্তুতকৃত। উভয় পক্ষের স্বাক্ষর সাপেক্ষে এটি কার্যকর হবে।</p>
              <p style={{ margin: '0 0 4px' }}><strong>✦ গ্রহণের তারিখ:</strong> {formData.agreementDate || '________________'}</p>
              <p style={{ margin: '0 0 4px' }}><strong>✦ ফাইল নং:</strong> {formData.fileNo || '________________'}</p>
              <p style={{ margin: '0 0 4px' }}><strong>✦ ইএইচআর আইডি:</strong> {formData.ehrId || '________________'}</p>
              <p style={{ margin: '0' }}><strong>✦ এইচআর অনুমোদন:</strong> {formData.hrApproval || '________________'}</p>
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PromotionLetterGenerator;
