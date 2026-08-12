import React, { useState } from 'react';
import moment from 'moment';

const SalaryIncrementLetterGenerator = () => {
  const [formData, setFormData] = useState({
    refNo: 'SN/HR/INC/2026/042',
    date: '27/07/2026',
    employeeName: '',
    designation: '',
    department: '',
    employeeId: '',
    reportingManager: '',
    workLocation: '',
    effectiveDate: '01/08/2026',
    basicSalaryPrev: '৮,০০০/-',
    basicSalaryNew: '১০,০০০/-',
    overtime: 'বাংলাদেশ শ্রম আইন ও কোম্পানির নীতিমালা অনুযায়ী',
    grossPrev: '১২,০০০/-',
    grossNew: '১৫,০০০/-',
    signerName: '',
    signerDesignation: '',
    signerDate: moment().format('DD/MM/YYYY'),
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      refNo: 'SN/HR/INC/2026/042',
      date: moment().format('DD/MM/YYYY'),
      employeeName: '',
      designation: '',
      department: '',
      employeeId: '',
      reportingManager: '',
      workLocation: '',
      effectiveDate: '01/08/2026',
      basicSalaryPrev: '৮,০০০/-',
      basicSalaryNew: '১০,০০০/-',
      overtime: 'বাংলাদেশ শ্রম আইন ও কোম্পানির নীতিমালা অনুযায়ী',
      grossPrev: '১২,০০০/-',
      grossNew: '১৫,০০০/-',
      signerName: '',
      signerDesignation: '',
      signerDate: moment().format('DD/MM/YYYY'),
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
        .admin-sidebar-form {
          width: 380px;
          min-width: 320px;
          background: #0d1f3c;
          color: #e0e8f5;
          padding: 16px;
          overflow-y: auto;
          max-height: calc(100vh - 70px);
          border-right: 3px solid #c0392b;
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
          color: #3498db;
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
          width: 100%;
          max-width: 920px;
          min-height: 1150px;
          margin: 0 auto;
          background: #fff;
          color: #111;
          box-shadow: 0 12px 40px rgba(15, 23, 42, 0.12);
          padding: 32px 40px 28px;
          border: 1px solid #dfe7f0;
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }
        .brand {
          text-align: center;
          font-size: 20px;
          font-weight: 800;
          letter-spacing: 0.5px;
          margin-bottom: 4px;
        }
        .brand-sub {
          text-align: center;
          font-size: 12px;
          font-weight: 700;
          color: #334155;
          margin-bottom: 6px;
        }
        .address {
          text-align: center;
          font-size: 11px;
          line-height: 1.7;
          color: #334155;
          margin-bottom: 12px;
        }
        .title-main {
          text-align: center;
          font-size: 24px;
          font-weight: 800;
          margin-top: 18px;
          margin-bottom: 6px;
        }
        .title-sub {
          text-align: center;
          font-size: 14px;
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
          margin-bottom: 18px;
        }
        .content {
          font-size: 12px;
          line-height: 1.9;
          text-align: justify;
        }
        .section-header {
          font-size: 15px;
          font-weight: 800;
          margin: 18px 0 10px;
          color: #0f172a;
        }
        .info-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px 18px;
          margin-top: 10px;
          margin-bottom: 14px;
        }
        .info-box {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 8px 10px;
          border: 1px solid #dfe7f0;
          background: #f8fafc;
        }
        .info-box strong {
          font-size: 11px;
          color: #334155;
        }
        .salary-table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 16px;
          margin-bottom: 16px;
        }
        .salary-table th, .salary-table td {
          border: 1px solid #111827;
          padding: 8px 10px;
          text-align: center;
          font-size: 12px;
          vertical-align: top;
        }
        .salary-table th {
          background: #f1f5f9;
        }
        .signature-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 32px;
          margin-top: 26px;
        }
        .signature-box {
          text-align: center;
        }
        .sig-line {
          border-bottom: 1.5px solid #111;
          height: 40px;
          margin-bottom: 8px;
        }
        @media print {
          body { background: white; }
          .admin-sidebar-form, .btn, .save-controls, .topbar, .layout-shell { display: none !important; }
          .preview-pane { padding: 0; }
          .letter-page {
            box-shadow: none;
            border: none;
            max-width: none;
            min-height: auto;
            margin: 0;
          }
        }
      `}</style>

      <div className="admin-sidebar-form">
        <div className="sec">
          <div className="sec-title">Salary Increment Letter</div>
          <div className="sec-body">
            <label>Reference No</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />

            <label>Date</label>
            <input name="date" value={formData.date} onChange={handleChange} />

            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />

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
            <input name="basicSalaryPrev" value={formData.basicSalaryPrev} onChange={handleChange} />

            <label>New Basic Salary</label>
            <input name="basicSalaryNew" value={formData.basicSalaryNew} onChange={handleChange} />

            <label>Gross Previous Salary</label>
            <input name="grossPrev" value={formData.grossPrev} onChange={handleChange} />

            <label>Gross New Salary</label>
            <input name="grossNew" value={formData.grossNew} onChange={handleChange} />

            <label>Authorized Name</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />

            <label>Authorized Designation</label>
            <input name="signerDesignation" value={formData.signerDesignation} onChange={handleChange} />

            <label>Authorized Date</label>
            <input name="signerDate" value={formData.signerDate} onChange={handleChange} />
          </div>
        </div>

        <div className="d-flex gap-2 mt-2 save-controls">
          <button className="btn btn-primary btn-sm flex-fill" onClick={() => window.print()}>Print / Save PDF</button>
          <button className="btn btn-outline-light btn-sm flex-fill" onClick={handleReset}>Reset</button>
        </div>
      </div>

      <div className="preview-pane">
        <div className="letter-page">
          <div className="brand">Speed Net</div>
          <div className="brand-sub">ISP Khulna | স্পিড নেট - ইন্টারনেট সার্ভিস প্রোভাইডার</div>
          <div className="address">৮৩/৩, গগন বাবু রোড, খুলনা। প্রথম ও দ্বিতীয় তলা। | ইমেইল: info@speednetkhulna.com | ওয়েব: www.speednetkhulna.com</div>

          <div className="title-main">বেতন বৃদ্ধি পত্র</div>
          <div className="title-sub">(SALARY INCREMENT LETTER)</div>

          <div className="ref-bar">
            <div><strong>রেফারেন্স নং:</strong> {formData.refNo}</div>
            <div><strong>তারিখ:</strong> {formatBanglaDate(formData.date)}</div>
          </div>

          <div className="content">
            <p style={{ margin: '0 0 12px' }}><strong>বিষয়:</strong> বেতন বৃদ্ধি সংক্রান্ত পত্র (Salary Increment Letter)</p>

            <p style={{ margin: '0 0 12px' }}><strong>জনাব/জনাবা:</strong> {formData.employeeName || '[Employee Name]'}</p>

            <p style={{ margin: '0 0 12px' }}>
              আস-সালামু আলাইকুম। স্পিড নেট (Speed Net) কর্তৃপক্ষের পক্ষ থেকে আপনাকে আন্তরিক শুভেচ্ছা।
              প্রতিষ্ঠানে আপনার কর্মদক্ষতা, নিষ্ঠা, সততা এবং দায়িত্বশীলতার স্বীকৃতিস্বরূপ ব্যবস্থাপনা কর্তৃপক্ষ
              আপনার মাসিক বেতন বৃদ্ধি করার সিদ্ধান্ত গ্রহণ করেছে।
            </p>

            <p style={{ margin: '0 0 14px' }}>
              নিম্নে আপনার সংশোধিত বেতন কাঠামো প্রদান করা হলো, যা <strong>{formatBanglaDate(formData.effectiveDate)}</strong> হতে কার্যকর হবে।
            </p>

            <div className="section-header">ধারা ১: কর্মী পরিচিতি ও বর্তমান বিবরণ</div>
            <div className="info-grid">
              <div className="info-box"><strong>১. কর্মীর নাম</strong><span>{formData.employeeName || '[Employee Name]'}</span></div>
              <div className="info-box"><strong>২. পদবী (Designation)</strong><span>{formData.designation || '[Designation]'}</span></div>
              <div className="info-box"><strong>৩. বিভাগ (Department)</strong><span>{formData.department || '[Department]'}</span></div>
              <div className="info-box"><strong>৪. কর্মী আইডি</strong><span>{formData.employeeId || '[Employee ID]'}</span></div>
              <div className="info-box"><strong>৫. রিপোর্টিং কর্মকর্তা</strong><span>{formData.reportingManager || '[Reporting Manager]'}</span></div>
              <div className="info-box"><strong>৬. কর্মস্থল</strong><span>{formData.workLocation || '[Work Location]'}</span></div>
              <div className="info-box" style={{ gridColumn: '1 / -1' }}><strong>৭. কার্যকর হওয়ার তারিখ</strong><span>{formatBanglaDate(formData.effectiveDate)}</span></div>
            </div>

            <div className="section-header">সংশোধিত বেতন কাঠামো</div>
            <table className="salary-table">
              <thead>
                <tr>
                  <th style={{ width: '40%' }}>বেতনের খাত</th>
                  <th style={{ width: '30%' }}>পূর্ববর্তী (টাকা)</th>
                  <th style={{ width: '30%' }}>নতুন (টাকা)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>মূল বেতন (Basic Salary)</td>
                  <td>{formData.basicSalaryPrev || '৮,০০০/-'}</td>
                  <td>{formData.basicSalaryNew || '১০,০০০/-'}</td>
                </tr>
                <tr>
                  <td>ওভারটাইম</td>
                  <td>{formData.overtime || 'বাংলাদেশ শ্রম আইন ও কোম্পানির নীতিমালা অনুযায়ী'}</td>
                  <td>{formData.overtime || 'বাংলাদেশ শ্রম আইন ও কোম্পানির নীতিমালা অনুযায়ী'}</td>
                </tr>
                <tr>
                  <td>মোট মাসিক বেতন (Gross Salary)</td>
                  <td>{formData.grossPrev || '১২,০০০/-'}</td>
                  <td>{formData.grossNew || '১৫,০০০/-'}</td>
                </tr>
              </tbody>
            </table>

            <div className="section-header">শর্তাবলী</div>
            <ol style={{ marginTop: '0', paddingLeft: '18px' }}>
              <li>এই বেতন বৃদ্ধি {formatBanglaDate(formData.effectiveDate)} থেকে কার্যকর হবে।</li>
              <li>আপনার পূর্ববর্তী নিয়োগপত্রের অন্যান্য সকল শর্ত ও নীতিমালা অপরিবর্তিত থাকবে।</li>
              <li>কোম্পানির বেতন, ভাতা ও অন্যান্য আর্থিক তথ্য গোপনীয় হিসেবে বিবেচিত হবে এবং কোম্পানির অনুমতি ব্যতীত প্রকাশ করা যাবে না।</li>
              <li>ভবিষ্যৎ তহবিল (যদি প্রযোজ্য হয়), ওভারটাইম, ছুটি এবং অন্যান্য সুবিধা কোম্পানির প্রচলিত নীতিমালা ও বাংলাদেশ শ্রম আইন অনুযায়ী প্রদান করা হবে।</li>
            </ol>

            <p>
              আমরা আশা করি, ভবিষ্যতেও আপনি একই নিষ্ঠা, সততা ও পেশাদারিত্বের সাথে আপনার দায়িত্ব পালন করবেন এবং
              প্রতিষ্ঠানের উন্নয়নে গুরুত্বপূর্ণ ভূমিকা রাখবেন। আপনার উজ্জ্বল ভবিষ্যৎ কামনা করছি।
            </p>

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
                <div>পদবী: {formData.designation || '[Designation]'}</div>
                <div>তারিখ: {formatBanglaDate(formData.date)}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SalaryIncrementLetterGenerator;
