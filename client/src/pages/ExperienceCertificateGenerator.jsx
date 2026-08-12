import React, { useState, useMemo } from 'react';
import moment from 'moment';

const ExperienceCertificateGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    refNo: 'SN/HR/INC/2026/042',
    date: '27/07/2026',
    certificateNo: 'SN/HR/EC/_______/20__',
    certificateDate: '',
    employeeName: '',
    employeeId: '',
    joiningDate: '',
    lastWorkingDay: '',
    designation: '',
    department: '',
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
      certificateNo: 'SN/HR/EC/_______/20__',
      certificateDate: '',
      employeeName: '',
      employeeId: '',
      joiningDate: '',
      lastWorkingDay: '',
      designation: '',
      department: '',
      signerName: '',
      signerDesignation: '',
      signerDate: moment().format('DD/MM/YYYY'),
    });
  };

  const formatBanglaDate = (value) => {
    if (!value) return '____ / ____ / ______';
    const parsed = moment(value, ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
    if (!parsed.isValid()) return value;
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
          max-width: 820px;
          min-height: 1100px;
          margin: 0 auto;
          background: #fff;
          color: #111;
          box-shadow: 0 12px 40px rgba(15, 23, 42, 0.12);
          padding: 28px 40px 28px;
          border: 1px solid #dfe7f0;
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }
        .header-bar {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid #d9dee7;
        }
        .brand-box {
          font-weight: 800;
          font-size: 18px;
          line-height: 1.2;
          color: #0f172a;
        }
        .ref-block {
          font-size: 12px;
          line-height: 1.8;
          text-align: right;
        }
        .title-main {
          text-align: center;
          font-size: 22px;
          font-weight: 800;
          margin-top: 22px;
          margin-bottom: 10px;
        }
        .title-sub {
          text-align: center;
          font-size: 14px;
          font-weight: 700;
          margin-bottom: 12px;
        }
        .content {
          font-size: 12px;
          line-height: 1.9;
          text-align: justify;
          margin-top: 8px;
        }
        .signature-box {
          width: 260px;
          margin-top: 34px;
          margin-left: auto;
          text-align: center;
        }
        .sig-line {
          border-bottom: 1.5px solid #111;
          height: 38px;
          margin-bottom: 8px;
        }
        .bottom-text {
          margin-top: 22px;
          padding-top: 10px;
          border-top: 1px solid #dfe7f0;
          font-size: 11px;
          line-height: 1.7;
          color: #334155;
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
          <div className="sec-title">Experience Certificate</div>
          <div className="sec-body">
            <label>Reference No</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />

            <label>Date</label>
            <input name="date" value={formData.date} onChange={handleChange} />

            <label>Certificate No</label>
            <input name="certificateNo" value={formData.certificateNo} onChange={handleChange} />

            <label>Certificate Date</label>
            <input name="certificateDate" value={formData.certificateDate} onChange={handleChange} placeholder="DD/MM/YYYY" />

            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Employee ID</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} />

            <label>Joining Date</label>
            <input name="joiningDate" value={formData.joiningDate} onChange={handleChange} placeholder="DD/MM/YYYY" />

            <label>Last Working Day</label>
            <input name="lastWorkingDay" value={formData.lastWorkingDay} onChange={handleChange} placeholder="DD/MM/YYYY" />

            <label>Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />

            <label>Department</label>
            <input name="department" value={formData.department} onChange={handleChange} />

            <label>Signer Name</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />

            <label>Signer Designation</label>
            <input name="signerDesignation" value={formData.signerDesignation} onChange={handleChange} />

            <label>Signer Date</label>
            <input name="signerDate" value={formData.signerDate} onChange={handleChange} placeholder="DD/MM/YYYY" />
          </div>
        </div>

        <div className="d-flex gap-2 mt-2 save-controls">
          <button className="btn btn-primary btn-sm flex-fill" onClick={() => window.print()}>Print / Save PDF</button>
          <button className="btn btn-outline-light btn-sm flex-fill" onClick={handleReset}>Reset</button>
        </div>
      </div>

      <div className="preview-pane">
        <div className="letter-page">
          <div className="header-bar">
            <div className="brand-box">
              Speed Net<br />
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>Internet Service Provider</span>
            </div>
            <div className="ref-block">
              <strong>রেফারেন্স নং:</strong> {formData.refNo || 'SN/HR/INC/2026/042'}<br />
              <strong>তারিখ:</strong> {formatBanglaDate(formData.date)}
            </div>
          </div>

          <div className="title-main">প্রত্যয়নপত্র</div>
          <div className="title-sub">(Experience Certificate)</div>

          <div style={{ marginTop: '10px', fontWeight: 700, fontSize: '12px' }}>
            <strong>সনদ নং:</strong> {formData.certificateNo || 'SN/HR/EC/_______/20__'}
          </div>
          <div style={{ fontWeight: 700, fontSize: '12px', marginTop: '2px' }}>
            <strong>তারিখ:</strong> {formData.certificateDate || '____ / ____ / ______'}
          </div>

          <div className="content">
            <p>
              এতদ্বারা প্রত্যয়ন করা যাচ্ছে যে, <strong>{formData.employeeName || 'জনাব/জনাবা [কর্মচারীর নাম]'}</strong>, কর্মী আইডি{' '}
              <strong>{formData.employeeId || '[Employee ID]'}</strong>,{' '}
              <strong>{formData.joiningDate || '[যোগদানের তারিখ]'}</strong> থেকে{' '}
              <strong>{formData.lastWorkingDay || '[শেষ কর্মদিবস]'}</strong> পর্যন্ত{' '}
              <strong>স্পিড নেট (Speed Net)</strong>-এ{' '}
              <strong>{formData.designation || '[পদবী]'}</strong> হিসেবে{' '}
              <strong>{formData.department || '[বিভাগের নাম]'}</strong> বিভাগে সততা, নিষ্ঠা ও পেশাদারিত্বের সঙ্গে কর্মরত ছিলেন।
            </p>

            <p>
              কর্মকালীন সময়ে তিনি প্রতিষ্ঠানের নীতিমালা ও বিধি-বিধান যথাযথভাবে অনুসরণ করে অর্পিত দায়িত্ব দক্ষতা ও আন্তরিকতার সঙ্গে পালন করেছেন। সহকর্মীদের সঙ্গে সমন্বয়, দায়িত্বশীলতা, সময়ানুবর্তিতা এবং কর্মদক্ষতার মাধ্যমে তিনি প্রতিষ্ঠানের কার্যক্রমে ইতিবাচক অবদান রেখেছেন।
            </p>

            <p>
              চাকরি শেষে তিনি প্রতিষ্ঠানের নির্ধারিত সকল দায়িত্ব যথাযথভাবে হস্তান্তর করেছেন এবং সংশ্লিষ্ট বিভাগসমূহ থেকে প্রয়োজনীয় ক্লিয়ারেন্স গ্রহণ করেছেন। প্রতিষ্ঠানের রেকর্ড অনুযায়ী তার বিরুদ্ধে কোনো প্রকার আর্থিক, প্রশাসনিক বা অন্যান্য বকেয়া দায় নেই।
            </p>

            <p>
              আমরা তাঁর কর্মদক্ষতা ও অবদানের জন্য আন্তরিক কৃতজ্ঞতা প্রকাশ করছি এবং তাঁর ভবিষ্যৎ কর্মজীবনের সর্বাঙ্গীণ সফলতা, সমৃদ্ধি ও উজ্জ্বল ভবিষ্যৎ কামনা করছি।
            </p>

            <p>
              তার আবেদনের প্রেক্ষিতে এই অভিজ্ঞতা সনদ প্রদান করা হলো।
            </p>
          </div>

          <div className="signature-box">
            <div className="sig-line"></div>
            <div style={{ fontWeight: 700 }}>কর্তৃপক্ষের স্বাক্ষর ও সিল</div>
            <div style={{ fontStyle: 'italic', fontWeight: 600, marginTop: '4px' }}>Authorized Signatory &amp; Company Seal</div>
            <div style={{ marginTop: '18px', fontWeight: 700 }}>নাম: {formData.signerName || '_______________________'}</div>
            <div style={{ marginTop: '6px', fontWeight: 700 }}>পদবী: {formData.signerDesignation || '_____________________'}</div>
            <div style={{ marginTop: '6px', fontWeight: 700 }}>তারিখ: {formatBanglaDate(formData.signerDate)}</div>
          </div>

          <div className="bottom-text">
            বিনীত,<br />
            Speed Net | 83/3 গগন বাবু রোড, খুলনা | info@speednetkhulna.com | SN-HR-NOC-v1.0
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExperienceCertificateGenerator;
