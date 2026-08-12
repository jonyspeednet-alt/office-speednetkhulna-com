import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const ExperienceCertificateGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    refNo: 'SNKHL/HR/EC/' + moment().year() + '/042',
    date: moment().format('DD/MM/YYYY'),
    certificateNo: 'SN/HR/EC/' + moment().format('YYMM') + '/01',
    certificateDate: moment().format('DD/MM/YYYY'),
    employeeName: '',
    employeeId: '',
    joiningDate: '',
    lastWorkingDay: '',
    designation: '',
    department: '',
    signerName: user?.full_name || 'ম্যানেজিং ডিরেক্টর',
    signerDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
    signerDate: moment().format('DD/MM/YYYY'),
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      refNo: 'SNKHL/HR/EC/' + moment().year() + '/042',
      date: moment().format('DD/MM/YYYY'),
      certificateNo: 'SN/HR/EC/' + moment().format('YYMM') + '/01',
      certificateDate: moment().format('DD/MM/YYYY'),
      employeeName: '',
      employeeId: '',
      joiningDate: '',
      lastWorkingDay: '',
      designation: '',
      department: '',
      signerName: user?.full_name || 'ম্যানেজিং ডিরেক্টর',
      signerDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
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
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');

        .admin-sidebar-form {
          width: 380px;
          min-width: 320px;
          background: #0d1f3c;
          color: #e0e8f5;
          padding: 16px;
          overflow-y: auto;
          max-height: calc(100vh - 70px);
          border-right: 3px solid #2563eb;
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
          color: #60a5fa;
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

        .admin-sidebar-form input, .admin-sidebar-form select {
          width: 100%;
          background: #162d50;
          border: 1px solid #2a4a7a;
          border-radius: 4px;
          color: #fff;
          padding: 6px 10px;
          font-size: 12px;
          margin-bottom: 8px;
        }

        .preview-pane {
          flex: 1;
          padding: 24px;
          overflow-y: auto;
          background: #e2e8f0;
        }

        .letter-page {
          width: 210mm;
          min-height: 297mm;
          margin: 0 auto;
          background: #ffffff;
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.1);
          padding: 20mm;
          box-sizing: border-box;
          font-family: 'Hind Siliguri', 'Inter', sans-serif;
          color: #1e293b;
          position: relative;
          display: flex;
          flex-direction: column;
        }

        .header-bar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding-bottom: 16px;
          border-bottom: 2px solid #2563eb;
          margin-bottom: 24px;
        }

        .title-main {
          text-align: center;
          font-size: 26px;
          font-weight: 800;
          color: #1e293b;
          margin-top: 10px;
          margin-bottom: 2px;
          letter-spacing: 1px;
        }

        .title-sub {
          text-align: center;
          font-size: 13px;
          font-weight: 700;
          color: #2563eb;
          text-transform: uppercase;
          letter-spacing: 1.5px;
          margin-bottom: 20px;
        }

        .content {
          font-size: 15px;
          line-height: 1.85;
          text-align: justify;
          margin-top: 16px;
          color: #334155;
        }

        .signature-box {
          width: 240px;
          margin-top: auto;
          margin-left: auto;
          text-align: center;
          position: relative;
        }

        .sig-line {
          border-bottom: 1.5px solid #0f172a;
          margin-bottom: 8px;
        }

        .bottom-text {
          margin-top: 24px;
          padding-top: 12px;
          border-top: 1px solid #e2e8f0;
          font-size: 11px;
          text-align: center;
          color: #64748b;
        }

        @media print {
          body { background: white !important; padding: 0 !important; }
          .admin-sidebar-form, .no-print { display: none !important; }
          .preview-pane { padding: 0 !important; background: transparent !important; }
          .letter-page {
            box-shadow: none !important;
            border: none !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 12mm 15mm !important;
          }
          @page { size: A4 portrait; margin: 10mm 12mm; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      {/* Form Sidebar */}
      <div className="admin-sidebar-form no-print">
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)', borderRadius: '8px', border: '1px solid #334155' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-certificate text-primary me-2"></i>অভিজ্ঞতা সনদপত্র জেনারেটর
          </h5>
        </div>

        <button className="btn btn-primary w-100 fw-bold mb-2 shadow-sm" onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>প্রিন্ট / PDF সেভ করুন
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>রিসেট করুন
        </button>

        <div className="sec">
          <div className="sec-title">সনদপত্র তথ্য (Certificate Info)</div>
          <div className="sec-body">
            <label>রেফারেন্স নং (Ref No)</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />

            <label>ইস্যুর তারিখ (Date)</label>
            <input name="date" value={formData.date} onChange={handleChange} />

            <label>সনদ নং (Certificate No)</label>
            <input name="certificateNo" value={formData.certificateNo} onChange={handleChange} />

            <label>সনদের তারিখ (Certificate Date)</label>
            <input name="certificateDate" value={formData.certificateDate} onChange={handleChange} placeholder="DD/MM/YYYY" />

            <label>কর্মী আইডি (Employee ID)</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} placeholder="SN-1004" />

            <label>কর্মচারীর নাম (Employee Name)</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} placeholder="জনাব ..." />

            <label>পদবী (Designation)</label>
            <input name="designation" value={formData.designation} onChange={handleChange} placeholder="Senior Network Engineer" />

            <label>বিভাগ (Department)</label>
            <input name="department" value={formData.department} onChange={handleChange} placeholder="Network Operations" />

            <label>যোগদানের তারিখ (Joining Date)</label>
            <input name="joiningDate" value={formData.joiningDate} onChange={handleChange} placeholder="01/01/2022" />

            <label>শেষ কর্মদিবস (Last Working Day)</label>
            <input name="lastWorkingDay" value={formData.lastWorkingDay} onChange={handleChange} placeholder="31/12/2024" />

            <label>স্বাক্ষরকারীর নাম (Signer Name)</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />

            <label>স্বাক্ষরকারীর পদবী (Signer Designation)</label>
            <input name="signerDesignation" value={formData.signerDesignation} onChange={handleChange} />
          </div>
        </div>
      </div>

      {/* Preview Pane */}
      <div className="preview-pane">
        <div className="letter-page">
          {/* Watermark Logo */}
          <BrandLogo
            alt="watermark"
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: '450px',
              opacity: '0.04',
              zIndex: 0,
              pointerEvents: 'none',
            }}
          />

          <div className="header-bar">
            <div>
              <BrandLogo alt="Speed Net Logo" style={{ height: '70px', width: 'auto', objectFit: 'contain' }} />
              <div style={{ fontWeight: 800, fontSize: '20px', color: '#1e293b', marginTop: '4px' }}>স্পিড নেট খুলনা</div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b' }}>ইন্টারনেট সার্ভিস প্রোভাইডার</div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '13px', color: '#475569', lineHeight: 1.8 }}>
              <div><strong>সূত্র:</strong> {formData.refNo}</div>
              <div><strong>তারিখ:</strong> {formatBanglaDate(formData.date)}</div>
            </div>
          </div>

          <div className="title-main">অভিজ্ঞতা সনদপত্র</div>
          <div className="title-sub">EXPERIENCE CERTIFICATE</div>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '12px', padding: '10px 14px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '13px' }}>
            <div><strong>সনদ নং:</strong> {formData.certificateNo}</div>
            <div><strong>তারিখ:</strong> {formatBanglaDate(formData.certificateDate)}</div>
          </div>

          <div className="content">
            <p>
              এতদ্বারা প্রত্যয়ন করা যাচ্ছে যে, <strong>{formData.employeeName || 'জনাব/জনাবা [কর্মচারীর নাম]'}</strong>, কর্মী আইডি{' '}
              <strong>{formData.employeeId || '[Employee ID]'}</strong>, গত{' '}
              <strong>{formData.joiningDate || '[যোগদানের তারিখ]'}</strong> হতে{' '}
              <strong>{formData.lastWorkingDay || '[শেষ কর্মদিবস]'}</strong> তারিখ পর্যন্ত{' '}
              <strong>স্পিড নেট খুলনা (Speed Net Khulna)</strong>-এ{' '}
              <strong>{formData.designation || '[পদবী]'}</strong> হিসেবে{' '}
              <strong>{formData.department || '[বিভাগের নাম]'}</strong> বিভাগে সততা, নিষ্ঠা ও পেশাদারিত্বের সঙ্গে সফলভাবে কর্মরত ছিলেন।
            </p>

            <p>
              কর্মকালীন সময়ে তিনি প্রতিষ্ঠানের নীতিমালা ও নির্দেশিকা যথাযথভাবে অনুসরণ করে অর্পিত দায়িত্ব অত্যন্ত দক্ষতা ও আন্তরিকতার সঙ্গে পালন করেছেন। সহকর্মীদের সঙ্গে সমন্বয়, সময়ানুবর্তিতা এবং কর্মদক্ষতার মাধ্যমে তিনি প্রতিষ্ঠানের অগ্রযাত্রায় ইতিবাচক অবদান রেখেছেন।
            </p>

            <p>
              চাকরি শেষে তিনি প্রতিষ্ঠানের নির্ধারিত সকল দায়িত্ব যথাযথভাবে হস্তান্তর করেছেন এবং সংশ্লিষ্ট বিভাগসমূহ থেকে প্রয়োজনীয় ক্লিয়ারেন্স গ্রহণ করেছেন। প্রতিষ্ঠানের রেকর্ড অনুযায়ী তার নিকট কোনো প্রকার আর্থিক বা প্রশাসনিক বকেয়া পাওনা নেই।
            </p>

            <p>
              আমরা তাঁর কর্মদক্ষতা ও অবদানের জন্য আন্তরিক ধন্যবাদ জানাচ্ছি এবং তাঁর ভবিষ্যৎ কর্মজীবনের সর্বাঙ্গীণ সাফল্য ও সমৃদ্ধি কামনা করছি।
            </p>
          </div>

          <div className="signature-box">
            <div className="sig-line"></div>
            <div style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>{formData.signerName}</div>
            <div style={{ fontSize: '12px', color: '#475569' }}>{formData.signerDesignation}</div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>স্পিড নেট খুলনা</div>
          </div>

          <div className="bottom-text">
            Speed Net Khulna | Head Office: Notun Bazar, Khulna | Email: info@speednetkhulna.com | Web: www.speednetkhulna.com
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExperienceCertificateGenerator;
