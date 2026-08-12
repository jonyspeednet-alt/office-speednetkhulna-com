import React, { useState, useMemo } from 'react';
import moment from 'moment';

const NoDuesCertificateGenerator = () => {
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
    certificateNo: '',
    certificateDate: '',
    employeeName: '',
    designation: '',
    employeeId: '',
    clearanceDate: '',
    authName: '',
    authDesignation: '',
    authDate: moment().format('DD/MM/YYYY'),
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      refNo: 'SN/HR/INC/2026/042',
      issueDate: moment().format('DD/MM/YYYY'),
      certificateNo: '',
      certificateDate: '',
      employeeName: '',
      designation: '',
      employeeId: '',
      clearanceDate: '',
      authName: '',
      authDesignation: '',
      authDate: moment().format('DD/MM/YYYY'),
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
          min-height: 1200px;
          margin: 0 auto;
          background: #fff;
          color: #111;
          box-shadow: 0 12px 40px rgba(15, 23, 42, 0.12);
          padding: 28px 38px 32px;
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
        .title-main {
          text-align: center;
          font-size: 24px;
          font-weight: 800;
          margin-top: 10px;
          margin-bottom: 10px;
        }
        .title-sub {
          text-align: center;
          font-size: 14px;
          font-weight: 700;
          margin-bottom: 14px;
        }
        .ref-bar {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          font-size: 12px;
          border-top: 1px solid #dfe7f0;
          border-bottom: 1px solid #dfe7f0;
          padding: 8px 0;
          margin-bottom: 12px;
        }
        .content {
          font-size: 12px;
          line-height: 1.9;
          text-align: justify;
        }
        .department-box {
          margin-top: 18px;
          border: 1px solid #111;
          width: 100%;
          border-collapse: collapse;
          font-size: 12px;
        }
        .department-box th, .department-box td {
          border: 1px solid #111;
          padding: 8px 10px;
          text-align: center;
        }
        .signature-box {
          margin-top: 24px;
          width: 280px;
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
          padding-top: 10px;
          border-top: 1px solid #dfe7f0;
          font-size: 11px;
          line-height: 1.7;
          color: #334155;
          text-align: center;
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
          <div className="sec-title">No Dues Certificate</div>
          <div className="sec-body">
            <label>Reference No</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />

            <label>Issue Date</label>
            <input name="issueDate" value={formData.issueDate} onChange={handleChange} />

            <label>Certificate No</label>
            <input name="certificateNo" value={formData.certificateNo} onChange={handleChange} />

            <label>Certificate Date</label>
            <input name="certificateDate" value={formData.certificateDate} onChange={handleChange} placeholder="DD/MM/YYYY" />

            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />

            <label>Employee ID</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} />

            <label>Clearance Date</label>
            <input name="clearanceDate" value={formData.clearanceDate} onChange={handleChange} placeholder="DD/MM/YYYY" />

            <label>Authorized Person Name</label>
            <input name="authName" value={formData.authName} onChange={handleChange} />

            <label>Authorized Person Designation</label>
            <input name="authDesignation" value={formData.authDesignation} onChange={handleChange} />

            <label>Auth Date</label>
            <input name="authDate" value={formData.authDate} onChange={handleChange} placeholder="DD/MM/YYYY" />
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
          <div className="address">
            ৮৩/৩, গগন বাবু রোড, খুলনা। প্রথম ও দ্বিতীয় তলা। | ইমেইল: info@speednetkhulna.com | ওয়েব: www.speednetkhulna.com
          </div>

          <div className="title-main">কোনো বকেয়া নেই সনদপত্র</div>
          <div className="title-sub">(No Dues Certificate)</div>

          <div className="ref-bar">
            <div><strong>রেফারেন্স নং:</strong> {formData.refNo || 'SN/HR/INC/2026/042'}</div>
            <div><strong>তারিখ:</strong> {formatBanglaDate(formData.issueDate)}</div>
          </div>

          <div className="content">
            <div style={{ marginBottom: '8px', fontWeight: 700 }}><strong>সনদ নং:</strong> {formData.certificateNo || '__________________'}</div>
            <div style={{ marginBottom: '16px', fontWeight: 700 }}><strong>তারিখ:</strong> {formData.certificateDate || '____ / ____ / ______'}</div>

            <p style={{ margin: '0 0 10px' }}>
              এতদ্বারা প্রত্যয়ন করা যাচ্ছে যে, <strong>জনাব/জনাবা {formData.employeeName || '__________________________________'}</strong>,
              পদবী: <strong>{formData.designation || '____________________________'}</strong>,
              কর্মী আইডি: <strong>{formData.employeeId || '________________'}</strong>,
              যিনি স্পিড নেট-এ কর্মরত ছিলেন, তিনি প্রতিষ্ঠানের চাকরি হতে অব্যাহতি/পদত্যাগ/চাকরির মেয়াদ সমাপ্তির প্রেক্ষিতে প্রতিষ্ঠানের নির্ধারিত সকল হস্তান্তর (Handover) ও ক্লিয়ারেন্স কার্যক্রম যথাযথভাবে সম্পন্ন করেছেন।
            </p>

            <p style={{ margin: '0 0 10px' }}>
              <strong>প্রতিষ্ঠানের সংশ্লিষ্ট বিভাগসমূহের রেকর্ড অনুযায়ী তিনি—</strong>
            </p>

            <ul style={{ margin: '0 0 10px 24px', padding: 0 }}>
              <li>প্রতিষ্ঠানের প্রদত্ত সকল সম্পদ (যেমন: ID Card, ল্যাপটপ/পিসি, নেটওয়ার্ক যন্ত্রপাতি, চাবি ও নথিপত্র) ফেরত প্রদান করেছেন, জিমেইল ও হোয়াটসঅ্যাপসহ পিসির পাসওয়ার্ড জমা দিয়েছেন এবং ব্যক্তিগত তথ্য ব্যতীত অফিসিয়াল কোনো ফাইল মুছে না ফেলার শর্ত পূর্ণ করেছেন।</li>
              <li>প্রতিষ্ঠানের নিকট তার কোনো আর্থিক বকেয়া, অগ্রিম, ঋণ বা অন্য কোনো দায়-দেনা অবশিষ্ট নেই।</li>
              <li>দায়িত্ব ও কাজের যথাযথ হস্তান্তর সম্পন্ন করেছেন।</li>
              <li>সংশ্লিষ্ট সকল বিভাগ হতে প্রয়োজনীয় ক্লিয়ারেন্স গ্রহণ করেছেন।</li>
            </ul>

            <p style={{ margin: '0 0 10px' }}>
              অতএব, <strong>{formData.clearanceDate || '//________'}</strong> তারিখ পর্যন্ত স্পিড নেট-এর নিকট উপরোক্ত কর্মীর <strong>কোনো প্রকার বকেয়া, দায় বা আর্থিক/প্রশাসনিক দায়বদ্ধতা অবশিষ্ট নেই</strong> মর্মে এই সনদপত্র প্রদান করা হলো।
            </p>

            <p style={{ margin: '0 0 12px' }}>
              তার প্রয়োজন অনুসারে এই সনদপত্র প্রদান করা হলো।
            </p>
          </div>

          <div style={{ marginTop: '18px', fontWeight: 700, fontSize: '12px' }}><strong>বিভাগীয় ক্লিয়ারেন্স</strong></div>
          <table className="department-box">
            <thead>
              <tr>
                <th style={{ width: '26%' }}>বিভাগ</th>
                <th style={{ width: '26%' }}>অবস্থা</th>
                <th style={{ width: '48%' }}>স্বাক্ষর</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>রিপোর্টিং ম্যানেজার</td><td>ক্লিয়ার</td><td></td></tr>
              <tr><td>মানবসম্পদ (HR) বিভাগ</td><td>ক্লিয়ার</td><td></td></tr>
              <tr><td>হিসাব ও অর্থ বিভাগ</td><td>ক্লিয়ার</td><td></td></tr>
              <tr><td>আইটি বিভাগ</td><td>ক্লিয়ার</td><td></td></tr>
              <tr><td>নেটওয়ার্ক অপারেশন (NOC)</td><td>ক্লিয়ার</td><td></td></tr>
              <tr><td>প্রশাসন বিভাগ</td><td>ক্লিয়ার</td><td></td></tr>
              <tr><td>স্টোর/ইনভেন্টরি</td><td>ক্লিয়ার</td><td></td></tr>
            </tbody>
          </table>

          <div className="signature-box">
            <div className="sig-line"></div>
            <div style={{ fontWeight: 700 }}>অনুমোদিত কর্তৃপক্ষের স্বাক্ষর</div>
            <div style={{ fontStyle: 'italic', fontWeight: 600, marginTop: '4px' }}>Authorized Signatory</div>
            <div style={{ marginTop: '18px', fontWeight: 700 }}>কোম্পানির সিল</div>
            <div style={{ fontStyle: 'italic', fontWeight: 600, marginTop: '4px' }}>Company Seal</div>
            <div style={{ marginTop: '18px', fontWeight: 700 }}>নাম: {formData.authName || '[Authorized Person Name]'}</div>
            <div style={{ marginTop: '6px', fontWeight: 700 }}>পদবী: {formData.authDesignation || '[Authorized Person Designation]'}</div>
            <div style={{ marginTop: '6px', fontWeight: 700 }}>প্রতিষ্ঠান: স্পিড নেট, খুলনা</div>
            <div style={{ marginTop: '6px', fontWeight: 700 }}>তারিখ: {formData.authDate || '____ / ____ / ______'}</div>
          </div>

          <div className="bottom-text">
            Speed Net | 83/3 গগন বাবু রোড, খুলনা | info@speednetkhulna.com | SN-HR-NOC-v1.0
          </div>
        </div>
      </div>
    </div>
  );
};

export default NoDuesCertificateGenerator;
