import React, { useState, useMemo } from 'react';
import moment from 'moment';

const PunishmentLetterGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    refNo: 'SN/HR/INC/2026/042',
    issueDate: '27/07/2026',
    employeeName: '',
    designation: '',
    incidentSummary: '',
    punishmentType: 'দেরিতে অফিসে উপস্থিত হলে ১ (এক) দিনের বেতন কর্তন',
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
      issueDate: moment().format('DD/MM/YYYY'),
      employeeName: '',
      designation: '',
      incidentSummary: '',
      punishmentType: 'দেরিতে অফিসে উপস্থিত হলে ১ (এক) দিনের বেতন কর্তন',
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
          padding: 30px 38px 28px;
          border: 1px solid #dfe7f0;
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }
        .brand {
          text-align: center;
          font-size: 19px;
          font-weight: 800;
          line-height: 1.3;
          margin-bottom: 8px;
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
          margin-bottom: 18px;
        }
        .ref-bar {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          font-size: 12px;
          border-top: 1px solid #dfe7f0;
          border-bottom: 1px solid #dfe7f0;
          padding: 8px 0;
          margin-bottom: 14px;
        }
        .title-main {
          text-align: center;
          font-size: 24px;
          font-weight: 800;
          margin-top: 16px;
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
        }
        .signature-box {
          width: 260px;
          margin-top: 28px;
          margin-left: auto;
          text-align: center;
        }
        .sig-line {
          border-bottom: 1.5px solid #111;
          height: 38px;
          margin-bottom: 8px;
        }
        .bottom-text {
          margin-top: 20px;
          padding-top: 12px;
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
          <div className="sec-title">Punishment Letter</div>
          <div className="sec-body">
            <label>Reference No</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />

            <label>Date</label>
            <input name="issueDate" value={formData.issueDate} onChange={handleChange} />

            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />

            <label>Incident Details</label>
            <textarea name="incidentSummary" value={formData.incidentSummary} onChange={handleChange} rows={6} />

            <label>Punishment Type</label>
            <textarea name="punishmentType" value={formData.punishmentType} onChange={handleChange} rows={4} />

            <label>Authorized Name</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />

            <label>Authorized Designation</label>
            <input name="signerDesignation" value={formData.signerDesignation} onChange={handleChange} />

            <label>Authorized Date</label>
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
          <div className="brand">Speed Net</div>
          <div className="brand-sub">ISP Khulna | স্পিড নেট - ইন্টারনেট সার্ভিস প্রোভাইডার</div>
          <div className="address">৮৩/৩, গগন বাবু রোড, খুলনা। প্রথম ও দ্বিতীয় তলা। | ইমেইল: info@speednetkhulna.com | ওয়েব: www.speednetkhulna.com</div>

          <div className="ref-bar">
            <div><strong>রেফারেন্স নং:</strong> {formData.refNo || 'SN/HR/INC/2026/042'}</div>
            <div><strong>তারিখ:</strong> {formatBanglaDate(formData.issueDate)}</div>
          </div>

          <div className="title-main">শৃঙ্খলামূলক ব্যবস্থা গ্রহণের নোটিশ</div>
          <div className="title-sub">(Punishment Letter)</div>

          <div className="content">
            <p style={{ margin: '0 0 10px' }}><strong>প্রাপক:</strong> {formData.employeeName || '[কর্মীর নাম]'}<br />{formData.designation || '[পদবি]'}<br />Speed Net</p>

            <p style={{ margin: '0 0 10px' }}>
              <strong>বিষয়:</strong> কর্তব্যে অবহেলা/প্রতিষ্ঠানের নিয়ম ভঙ্গের জন্য শাস্তিমূলক নোটিশ।
            </p>

            <p style={{ margin: '0 0 10px' }}>
              প্রিয় <strong>{formData.employeeName || '[কর্মীর নাম]'}</strong>,
            </p>

            <p style={{ margin: '0 0 10px' }}>
              আপনাকে জানানো যাচ্ছে যে, আপনার সাম্প্রতিক <strong>{formData.incidentSummary || '[ঘটনার বিবরণ/অসদাচরণ/কর্তব্যে অবহেলা]'}</strong>-এর বিষয়টি প্রতিষ্ঠানের নজরে এসেছে। Speed Net-এর একজন কর্মী হিসেবে আপনার কাছ থেকে দায়িত্বশীলতা, পেশাদার আচরণ এবং প্রতিষ্ঠানের নীতিমালা যথাযথভাবে অনুসরণের প্রত্যাশা করা হয়। কিন্তু উক্ত ঘটনার মাধ্যমে প্রতিষ্ঠানের নিয়ম ও কর্মক্ষেত্রের শৃঙ্খলা ব্যাহত হয়েছে, যা গ্রহণযোগ্য নয়। এ বিষয়ে আপনাকে সতর্ক করা হচ্ছে এবং ভবিষ্যতে এ ধরনের আচরণ বা অবহেলা পুনরায় না করার জন্য নির্দেশ প্রদান করা হলো। আপনার কর্মকাণ্ড বিবেচনা করে প্রতিষ্ঠানের নীতিমালা অনুযায়ী আপনাকে নিম্নলিখিত শাস্তিমূলক ব্যবস্থা গ্রহণ করা হচ্ছে:
            </p>

            <p style={{ margin: '0 0 10px' }}>
              <strong>শাস্তির ধরন:</strong> {formData.punishmentType || 'নির্ধারিত সময়ের ৩০ মিনিট বা তদূর্ধ্ব দেরিতে অফিসে উপস্থিত হলে ১ (এক) দিনের বেতন কর্তনের বিধান রয়েছে। অতএব, উক্ত দিনের জন্য আপনার বেতন থেকে ১ (এক) দিনের বেতন কর্তন করা হবে।'}
            </p>

            <p style={{ margin: '0 0 12px' }}>
              আমরা আশা করি, আপনি এই বিষয়টি গুরুত্বের সাথে বিবেচনা করবেন এবং ভবিষ্যতে আরও দায়িত্বশীল ও পেশাদার আচরণ বজায় রাখবেন। পুনরায় একই ধরনের ঘটনা ঘটলে প্রতিষ্ঠানের নিয়মানুযায়ী আরও কঠোর ব্যবস্থা গ্রহণ করা হতে পারে।
            </p>

            <p style={{ margin: '0 0 10px' }}><strong>বিনীত,</strong></p>
          </div>

          <div className="signature-box">
            <div className="sig-line"></div>
            <div style={{ fontWeight: 700 }}>কর্তৃপক্ষের স্বাক্ষর ও সিল</div>
            <div style={{ fontStyle: 'italic', fontWeight: 600, marginTop: '4px' }}>Authorized Signatory &amp; Company Seal</div>
            <div style={{ marginTop: '18px', fontWeight: 700 }}>নাম: {formData.signerName || '_______________________'}</div>
            <div style={{ marginTop: '6px', fontWeight: 700 }}>পদবী: {formData.signerDesignation || '_____________________'}</div>
            <div style={{ marginTop: '6px', fontWeight: 700 }}>তারিখ: {formData.signerDate || '____ / ____ / ______'}</div>
          </div>

          <div className="bottom-text">
            Speed Net | 83/3 গগন বাবু রোড, খুলনা | info@speednetkhulna.com | SN-HR-NOC-v1.0
          </div>
        </div>
      </div>
    </div>
  );
};

export default PunishmentLetterGenerator;
