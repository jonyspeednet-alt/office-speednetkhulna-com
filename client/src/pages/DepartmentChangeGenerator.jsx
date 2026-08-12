import React, { useState, useMemo } from 'react';
import moment from 'moment';
import html2canvas from 'html2canvas';

const DepartmentChangeGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    refNo: 'SN/HR/DEPT/2026/022',
    date: '27/07/2026',
    employeeName: '',
    employeeId: '',
    currentDesignation: '',
    currentDepartment: '',
    lastName: '',
    newDepartment: '',
    newDesignation: '',
    effectiveDate: '',
    reportingManagerTitle: '',
    handoverDate: '',
    salaryPolicy: 'বর্তমান বেতন কাঠামো ও অন্যান্য দাপ্তরিক সুবিধাদি অপরিবর্তিত থাকবে',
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
      refNo: 'SN/HR/DEPT/2026/022',
      date: moment().format('DD/MM/YYYY'),
      employeeName: '',
      employeeId: '',
      currentDesignation: '',
      currentDepartment: '',
      lastName: '',
      newDepartment: '',
      newDesignation: '',
      effectiveDate: '',
      reportingManagerTitle: '',
      handoverDate: '',
      salaryPolicy: 'বর্তমান বেতন কাঠামো ও অন্যান্য দাপ্তরিক সুবিধাদি অপরিবর্তিত থাকবে',
      signerName: '',
      signerDesignation: '',
      signerDate: moment().format('DD/MM/YYYY'),
    });
  };

  const formatBanglaDate = (dateString) => {
    if (!dateString) return '________________';
    const date = moment(dateString, ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
    if (!date.isValid()) return String(dateString);
    return date.locale('bn').format('D MMMM, YYYY [ইং]');
  };

  const handleSave = async () => {
    const previewEl = document.querySelector('.preview-pane .letter-page');
    if (!previewEl) return;
    try {
      const canvas = await html2canvas(previewEl, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
      const link = document.createElement('a');
      link.download = `department-change-letter-${formData.employeeName || 'letter'}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (error) {
      console.error('Save failed:', error);
    }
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
          max-width: 820px;
          min-height: 1123px;
          margin: 0 auto;
          background: #fff;
          color: #111;
          box-shadow: 0 12px 40px rgba(15, 23, 42, 0.12);
          padding: 36px 40px 30px;
          border: 1px solid #dfe7f0;
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }
        .hdr-left {
          width: 18%;
          text-align: center;
          vertical-align: middle;
        }
        .hdr-center {
          width: 56%;
          text-align: center;
          vertical-align: middle;
          padding: 0 8px;
        }
        .hdr-right {
          width: 26%;
          text-align: center;
          vertical-align: middle;
          padding-left: 8px;
        }
        .hdr-co-bn {
          display: block;
          font-size: 18px;
          font-weight: 800;
          letter-spacing: 0.5px;
          color: #0d1f3c;
        }
        .hdr-co-addr {
          display: block;
          font-size: 10.5px;
          color: #3a4758;
          margin-top: 2px;
        }
        .hdr-rule {
          border: none;
          border-top: 2px solid #0d1f3c;
          margin: 10px 0 12px;
        }
        .info-bar {
          font-size: 11px;
          color: #1f2937;
          margin-bottom: 10px;
          border-top: 1px solid #cbd5e1;
          border-bottom: 1px solid #cbd5e1;
          background: #f8fafc;
        }
        .ref-bar {
          margin-top: 8px;
          font-size: 11px;
          border: 1px solid #dbe3ee;
          background: #f8fafc;
          padding: 6px 10px;
        }
        .letter-page h1 {
          font-size: 20px;
          text-align: center;
          margin: 18px 0 12px;
          font-weight: 800;
          color: #0d1f3c;
        }
        .letter-page .subject {
          text-align: center;
          font-size: 16px;
          font-weight: 700;
          margin: 10px 0 12px;
        }
        .letter-page p, .letter-page li, .letter-page td, .letter-page th {
          font-size: 12px;
          line-height: 1.8;
        }
        .letter-page .small-note {
          font-size: 11px;
          color: #374151;
        }
        .sig-block {
          margin-top: 28px;
          width: 320px;
          text-align: center;
          margin-left: auto;
          margin-right: 0;
        }
        .sig-line {
          border-bottom: 1.5px solid #000;
          height: 55px;
          width: 100%;
          margin: 0 auto 8px;
        }
        .copy-list {
          margin-top: 24px;
          padding-top: 10px;
          border-top: 1px solid #d9e2ee;
        }
        .copy-list ol {
          padding-left: 22px;
          margin: 0;
        }
        .footer {
          display: flex;
          justify-content: space-between;
          border-top: 1px solid #d9e2ee;
          margin-top: 30px;
          padding-top: 8px;
          font-size: 10.5px;
          color: #475569;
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
          <div className="sec-title">Department Change Letter</div>
          <div className="sec-body">
            <label>Reference No</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />

            <label>Date</label>
            <input name="date" value={formData.date} onChange={handleChange} />

            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Employee ID</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} />

            <label>Current Designation</label>
            <input name="currentDesignation" value={formData.currentDesignation} onChange={handleChange} />

            <label>Current Department</label>
            <input name="currentDepartment" value={formData.currentDepartment} onChange={handleChange} />

            <label>Last Name</label>
            <input name="lastName" value={formData.lastName} onChange={handleChange} />

            <label>New Department</label>
            <input name="newDepartment" value={formData.newDepartment} onChange={handleChange} />

            <label>New Designation</label>
            <input name="newDesignation" value={formData.newDesignation} onChange={handleChange} />

            <label>Effective Date</label>
            <input name="effectiveDate" value={formData.effectiveDate} onChange={handleChange} placeholder="01/08/2026" />

            <label>New Manager Title</label>
            <input name="reportingManagerTitle" value={formData.reportingManagerTitle} onChange={handleChange} />

            <label>Handover Date</label>
            <input name="handoverDate" value={formData.handoverDate} onChange={handleChange} placeholder="15/08/2026" />

            <label>Salary Policy</label>
            <textarea name="salaryPolicy" value={formData.salaryPolicy} onChange={handleChange} rows={3} />

            <label>Signer Name</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />

            <label>Signer Designation</label>
            <input name="signerDesignation" value={formData.signerDesignation} onChange={handleChange} />

            <label>Signer Date</label>
            <input name="signerDate" value={formData.signerDate} onChange={handleChange} />
          </div>
        </div>

        <div className="d-flex gap-2 mt-2 save-controls">
          <button className="btn btn-primary btn-sm flex-fill" onClick={handleSave}>Save PNG</button>
          <button className="btn btn-outline-light btn-sm flex-fill" onClick={handleReset}>Reset</button>
        </div>
      </div>

      <div className="preview-pane">
        <div className="letter-page">
          <table style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td className="hdr-left">
                  <img src="/speednet_logo.png" alt="Speed Net" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'block'; }} style={{ height: '70px', maxWidth: '100%', objectFit: 'contain', background: 'transparent', filter: 'brightness(0) invert(1)' }} />
                  <div style={{ display: 'none', color: '#fff', fontWeight: 800, fontSize: '15px', lineHeight: 1.2 }}>
                    Speed Net<br/><span style={{ fontSize: '10px', fontWeight: 600, opacity: 0.85 }}>Khulna</span>
                  </div>
                </td>
                <td className="hdr-center">
                  <span className="hdr-co-bn">স্পিড নেট - ইন্টারনেট সার্ভিস প্রোভাইডার</span>
                  <span className="hdr-co-addr">83/3, গগন বাবু রোড, খুলনা। প্রথম ও দ্বিতীয় তলা।</span>
                  <span className="hdr-co-addr">info@speednetkhulna.com | www.speednetkhulna.com</span>
                </td>
                <td className="hdr-right">
                  <span style={{ display: 'block', fontSize: '14px', fontWeight: 800, color: '#0d1f3c' }}>বিভাগ পরিবর্তন</span>
                  <span style={{ display: 'block', fontSize: '10px', fontWeight: 700, letterSpacing: '0.6px', color: '#0d1f3c' }}>DEPARTMENT CHANGE</span>
                </td>
              </tr>
            </tbody>
          </table>
          <hr className="hdr-rule" />

          <table className="info-bar" style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td>ঠিকানা: খুলনা, বাংলাদেশ</td>
                <td style={{ textAlign: 'right' }}>ইমেইল: info@speednetkhulna.com</td>
              </tr>
            </tbody>
          </table>

          <table className="ref-bar" style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td><strong>রেফারেন্স নং:</strong> {formData.refNo || 'SN/HR/DEPT/2026/022'}</td>
                <td style={{ textAlign: 'right' }}><strong>তারিখ:</strong> {formatBanglaDate(formData.date)}</td>
              </tr>
            </tbody>
          </table>

          <div style={{ marginTop: '18px', fontWeight: 700 }}>প্রাপক:</div>
          <div style={{ marginTop: '6px', lineHeight: 1.9 }}>
            <div>{formData.employeeName || '[কর্মীর নাম]'}</div>
            <div>{formData.employeeId || '[কর্মীর আইডি নম্বর]'}</div>
            <div>{formData.currentDesignation || '[বর্তমান পদবী]'}</div>
            <div>{formData.currentDepartment || '[বর্তমান বিভাগ]'}</div>
          </div>

          <div style={{ marginTop: '18px', fontWeight: 700 }}>স্পিড নেট</div>
          <h1>বিভাগ পরিবর্তন সংক্রান্ত পত্র</h1>

          <p style={{ marginTop: '18px' }}>
            <strong>জনাব/জনাবা {formData.lastName || '[কর্মীর শেষ নাম]'},</strong>
          </p>

          <p style={{ textAlign: 'justify' }}>
            আপনাকে অবগতির সাথে জানানো যাচ্ছে যে, আপনার কাজের দক্ষতা, অভিজ্ঞতা এবং কোম্পানির বর্তমান প্রশাসনিক প্রয়োজন বিবেচনায় করে <strong>স্পিড নেট</strong> ব্যবস্থাপনা কর্তৃপক্ষ আপনাকে <strong>{formData.currentDepartment || '[বর্তমান বিভাগ]'}</strong> থেকে <strong>{formData.newDepartment || '[নতুন বিভাগ]'}</strong>-এ <strong>{formData.newDesignation || '[নতুন পদবী]'}</strong> হিসেবে স্থানান্তরের সিদ্ধান্ত গ্রহণ করেছে।
          </p>

          <p style={{ textAlign: 'justify' }}>
            আপনার এই নতুন বিভাগ পরিবর্তন <strong>{formatBanglaDate(formData.effectiveDate) || '[কার্যকরের তারিখ]'}</strong> তারিখ থেকে কার্যকর হবে।
          </p>

          <p style={{ fontWeight: 700, marginTop: '12px' }}>বিভাগ পরিবর্তনের শর্তাবলী:</p>

          <ol style={{ paddingLeft: '22px', margin: '8px 0' }}>
            <li>
              <strong>দায়িত্ব গ্রহণ:</strong> আপনাকে আগামী <strong>{formatBanglaDate(formData.effectiveDate) || '[নতুন বিভাগে যোগদানের তারিখ]'}</strong> তারিখে <strong>{formData.reportingManagerTitle || '[নতুন বিভাগীয় প্রধানের পদবী]'}</strong>-এর নিকট রিপোর্ট করতে এবং আপনার নতুন দায়িত্ব বুঝে নেওয়ার জন্য নির্দেশ দেওয়া হচ্ছে।
            </li>
            <li>
              <strong>বেতন ও সুবিধাদি:</strong> {formData.salaryPolicy || 'বর্তমান বেতন কাঠামো ও অন্যান্য দাপ্তরিক সুবিধাদি অপরিবর্তিত থাকবে।'}
            </li>
            <li>
              <strong>হস্তান্তর প্রক্রিয়া:</strong> নতুন দায়িত্ব গ্রহণের পূর্বে আপনার বর্তমান বিভাগের সকল বকেয়া কাজ ও প্রদেয় সম্পদসমূহ আগামী <strong>{formatBanglaDate(formData.handoverDate) || '[হ্যান্ডওভার শেষের তারিখ]'}</strong>-এর মধ্যে বর্তমান বিভাগীয় প্রধানের নির্দেশিত ব্যক্তির নিকট সঠিকভাবে বুঝিয়ে দেওয়ার অনুরোধ করা হচ্ছে।
            </li>
          </ol>

          <p style={{ textAlign: 'justify', marginTop: '12px' }}>
            কোম্পানির পূর্ববর্তী বিভাগে আপনার অবদান প্রশংসনীয় ছিল। আমরা বিশ্বাস করি, আপনার নতুন বিভাগে দায়িত্ব পালনের মাধ্যমে আপনি স্পিড নেট-এর অগ্রগতিতে আরও বেশি ভূমিকা রাখতে সক্ষম হবেন।
          </p>

          <p style={{ textAlign: 'justify' }}>
            আপনার পেশাগত জীবনের উত্তরোত্তর সাফল্য কামনা করছি।
          </p>

          <div style={{ marginTop: '30px', textAlign: 'left' }}>
            <div style={{ fontWeight: 700 }}>ধন্যবাদান্তে,</div>
            <div style={{ marginTop: '18px' }}>
              <div className="sig-line" style={{ width: '220px', marginLeft: 0, borderBottom: '1.5px solid #000' }}></div>
              <div style={{ fontWeight: 700 }}>কর্তৃপক্ষের স্বাক্ষর ও সিল</div>
              <div className="small-note">Authorized Signatory &amp; Company Seal</div>
              <div style={{ marginTop: '6px' }}>নাম: {formData.signerName || '_______________________'}</div>
              <div>পদবী: {formData.signerDesignation || '_____________________'}</div>
              <div>তারিখ: {formatBanglaDate(formData.signerDate)}</div>
            </div>
          </div>

          <div className="copy-list">
            <div style={{ fontWeight: 700, marginBottom: '6px' }}>অনুলিপি অবগতি ও প্রয়োজনীয় ব্যবস্থা গ্রহণের জন্য প্রেরিত হলো:</div>
            <ol>
              <li>এইচআর ও অ্যাডমিন বিভাগ, স্পিড নেট</li>
              <li>ফাইন্যান্স ও অ্যাকাউন্টস বিভাগ</li>
              <li>{formData.currentDepartment || '[বর্তমান শাখার বিভাগীয় প্রধান]'}</li>
              <li>{formData.newDepartment || '[নতুন শাখার বিভাগীয় প্রধান]'}</li>
              <li>ব্যক্তিগত নথি</li>
            </ol>
          </div>

          <div className="footer">
            <span>Speed Net</span>
            <span>info@speednetkhulna.com | www.speednetkhulna.com</span>
            <span>HR-DEPT-CHANGE</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DepartmentChangeGenerator;
