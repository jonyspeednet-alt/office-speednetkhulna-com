import React, { useState, useMemo } from 'react';
import moment from 'moment';

const EmployeeOfTheYearGenerator = () => {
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
    employeeName: '',
    employeeId: '',
    designation: '',
    department: '',
    year: '2026',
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
      employeeId: '',
      designation: '',
      department: '',
      year: '2026',
      signerName: '',
      signerDesignation: '',
      signerDate: moment().format('DD/MM/YYYY'),
    });
  };

  const formatBanglaDate = (value) => {
    if (!value) return '________________';
    const date = moment(value, ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
    if (!date.isValid()) return value;
    return date.locale('bn').format('D MMMM, YYYY [ইং]');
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
          padding: 32px 40px 28px;
          border: 1px solid #dfe7f0;
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }
        .header-brand {
          text-align: center;
          font-weight: 800;
          font-size: 20px;
          letter-spacing: 0.4px;
        }
        .title-main {
          text-align: center;
          font-size: 20px;
          font-weight: 800;
          margin-top: 20px;
          margin-bottom: 10px;
        }
        .title-sub {
          text-align: center;
          font-size: 14px;
          font-weight: 700;
          margin-bottom: 18px;
        }
        .refbar {
          border-top: 1px solid #d9dee7;
          border-bottom: 1px solid #d9dee7;
          background: #f8fafc;
          padding: 8px 10px;
          font-size: 11px;
          margin-bottom: 18px;
        }
        .recipient {
          font-size: 12px;
          line-height: 1.8;
          margin-bottom: 18px;
        }
        p, li {
          font-size: 12px;
          line-height: 1.8;
          text-align: justify;
        }
        ul {
          padding-left: 20px;
          margin-top: 6px;
        }
        .sig-block {
          width: 270px;
          margin-top: 28px;
          margin-left: auto;
          margin-right: 0;
          text-align: center;
        }
        .sig-line {
          border-bottom: 1.5px solid #111;
          height: 42px;
          margin-bottom: 8px;
        }
        .small-note {
          font-size: 11px;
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
          <div className="sec-title">Employee of the Year</div>
          <div className="sec-body">
            <label>Reference No</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />

            <label>Date</label>
            <input name="date" value={formData.date} onChange={handleChange} />

            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Employee ID</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} />

            <label>Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />

            <label>Department</label>
            <input name="department" value={formData.department} onChange={handleChange} />

            <label>Year</label>
            <input name="year" value={formData.year} onChange={handleChange} />

            <label>Signer Name</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />

            <label>Signer Designation</label>
            <input name="signerDesignation" value={formData.signerDesignation} onChange={handleChange} />

            <label>Signer Date</label>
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
          <div className="header-brand">স্পিড নেট - ইন্টারনেট সার্ভিস প্রোভাইডার</div>
          <div className="title-main">"বর্ষসেরা কর্মী" সম্মাননা পত্র</div>
          <div className="title-sub">(Employee of the Year)</div>

          <div className="refbar">
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span><strong>রেফারেন্স নং:</strong> {formData.refNo || 'SN/HR/INC/2026/042'}</span>
              <span><strong>তারিখ:</strong> {formatBanglaDate(formData.date)}</span>
            </div>
          </div>

          <div className="recipient">
            <div><strong>প্রাপক:</strong></div>
            <div><strong>জনাব/জনাবা:</strong> {formData.employeeName || '[কর্মীর নাম]'}</div>
            <div><strong>কর্মী আইডি:</strong> {formData.employeeId || '[Employee ID]'}</div>
            <div><strong>পদবী:</strong> {formData.designation || '[Designation]'}</div>
            <div><strong>বিভাগ:</strong> {formData.department || '[Department]'}</div>
          </div>

          <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '8px' }}>
            <strong>বিষয়:</strong> “{formData.year || '[YEAR]'}” সালের বর্ষসেরা কর্মী (Employee of the Year)” হিসেবে সম্মাননা প্রদান।
          </div>

          <p><strong>জনাব/জনাবা,</strong></p>

          <p>
            অত্যন্ত আনন্দ ও গর্বের সাথে জানানো যাচ্ছে যে, {formData.year || '[YEAR]'} সালে আপনার অসাধারণ কর্মদক্ষতা, নিষ্ঠা, সততা, নেতৃত্বগুণ, পেশাদারিত্ব এবং প্রতিষ্ঠানের সার্বিক উন্নয়নে অসামান্য অবদানের স্বীকৃতিস্বরূপ আপনাকে “বর্ষসেরা কর্মী (Employee of the Year)” হিসেবে নির্বাচিত করা হয়েছে।
          </p>

          <p>
            সারা বছরের কর্মসম্পাদন, দায়িত্বশীলতা, সময়ানুবর্তিতা, উদ্ভাবনী চিন্তাভাবনা, গ্রাহকসেবায় উৎকর্ষ, দলগত সহযোগিতা এবং প্রতিষ্ঠানের নীতি ও মূল্যবোধের প্রতি আপনার অবিচল অঙ্গীকার আপনাকে এই মর্যাদাপূর্ণ সম্মান অর্জনে বিশেষভাবে যোগ্য করে তুলেছে।
          </p>

          <p>
            <strong>আপনার এই সম্মাননা নিম্নোক্ত বিষয়সমূহের মূল্যায়নের ভিত্তিতে প্রদান করা হয়েছে—</strong>
          </p>

          <ul>
            <li>সারা বছরের ধারাবাহিক উৎকৃষ্ট কর্মদক্ষতা।</li>
            <li>প্রতিষ্ঠানের লক্ষ্য অর্জনে অসামান্য অবদান।</li>
            <li>সততা, নৈতিকতা ও পেশাদার আচরণের উৎকৃষ্ট দৃষ্টান্ত।</li>
            <li>নেতৃত্ব, সমস্যা সমাধান এবং সিদ্ধান্ত গ্রহণে দক্ষতা।</li>
            <li>গ্রাহকসেবায় উৎকর্ষ ও প্রতিষ্ঠানের সুনাম বৃদ্ধিতে বিশেষ ভূমিকা।</li>
            <li>সহকর্মীদের সহযোগিতা, ইতিবাচক মনোভাব এবং দলগত কাজে অনুকরণীয় অবদান।</li>
            <li>প্রতিষ্ঠানের নীতি, শৃঙ্খলা ও মূল্যবোধের প্রতি দৃঢ় অঙ্গীকার।</li>
          </ul>

          <p>
            আপনার এই অর্জন কেবল ব্যক্তিগত সাফল্যের প্রতীক নয়; এটি স্পিড নেট পরিবারের সকল সদস্যের জন্য একটি অনুপ্রেরণা। আমরা বিশ্বাস করি, ভবিষ্যতেও আপনি একই নিষ্ঠা, দক্ষতা ও আন্তরিকতার সাথে প্রতিষ্ঠানের উন্নয়নে গুরুত্বপূর্ণ ভূমিকা পালন করবেন এবং অন্যদের জন্য অনুসরণীয় উদাহরণ হয়ে থাকবেন।
          </p>

          <p>
            স্পিড নেট পরিবারের পক্ষ থেকে আপনাকে আন্তরিক অভিনন্দন, শুভেচ্ছা ও কৃতজ্ঞতা জানাচ্ছি। আপনার সুস্বাস্থ্য, দীর্ঘ কর্মজীবন এবং ভবিষ্যতের আরও সাফল্য কামনা করছি।
          </p>

          <p><strong>আপনার এই গৌরবময় অর্জনের জন্য আন্তরিক অভিনন্দন।</strong></p>

          <p style={{ marginTop: '18px' }}><strong>বিনীত,</strong></p>

          <div className="sig-block">
            <div className="sig-line"></div>
            <div style={{ fontWeight: 700 }}>কর্তৃপক্ষের স্বাক্ষর ও সিল</div>
            <div className="small-note">Authorized Signatory &amp; Company Seal</div>
            <div style={{ marginTop: '8px' }}>নাম: {formData.signerName || '_______________________'}</div>
            <div>পদবী: {formData.signerDesignation || '_____________________'}</div>
            <div>তারিখ: {formatBanglaDate(formData.signerDate)}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EmployeeOfTheYearGenerator;
