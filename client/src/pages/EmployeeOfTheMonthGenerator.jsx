import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const EmployeeOfTheMonthGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    refNo: 'SNKHL/HR/EOM/' + moment().year() + '/01',
    date: moment().format('DD/MM/YYYY'),
    employeeName: '',
    employeeId: '',
    designation: '',
    department: '',
    monthYear: moment().locale('bn').format('MMMM, YYYY'),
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
      refNo: 'SNKHL/HR/EOM/' + moment().year() + '/01',
      date: moment().format('DD/MM/YYYY'),
      employeeName: '',
      employeeId: '',
      designation: '',
      department: '',
      monthYear: moment().locale('bn').format('MMMM, YYYY'),
      signerName: user?.full_name || 'ম্যানেজিং ডিরেক্টর',
      signerDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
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

        .admin-sidebar-form input {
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
          padding: 16mm;
          box-sizing: border-box;
          font-family: 'Hind Siliguri', 'Inter', sans-serif;
          color: #1e293b;
          position: relative;
          display: flex;
          flex-direction: column;
        }

        .cert-border {
          border: 4px double #d97706;
          padding: 20px;
          height: 100%;
          display: flex;
          flex-direction: column;
          position: relative;
          box-sizing: border-box;
        }

        .award-icon-badge {
          width: 70px;
          height: 70px;
          borderRadius: 50%;
          background: linear-gradient(135deg, #f59e0b, #d97706);
          color: #ffffff;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 32px;
          margin: 0 auto 12px;
          box-shadow: 0 8px 20px rgba(217, 119, 6, 0.3);
        }

        .cert-title {
          text-align: center;
          font-size: 28px;
          font-weight: 800;
          color: #92400e;
          letter-spacing: 1px;
        }

        .cert-subtitle {
          text-align: center;
          font-size: 14px;
          font-weight: 700;
          color: #d97706;
          text-transform: uppercase;
          letter-spacing: 2px;
          margin-bottom: 20px;
        }

        .recipient-box {
          text-align: center;
          margin: 20px 0;
          padding: 16px;
          background: #fffbeb;
          border-radius: 12px;
          border: 1px solid #fef3c7;
        }

        .recipient-name {
          font-size: 26px;
          font-weight: 800;
          color: #1e293b;
          margin-bottom: 4px;
        }

        .signature-section {
          display: flex;
          justify-content: space-between;
          margin-top: auto;
          padding-top: 30px;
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
            padding: 8mm !important;
          }
          @page { size: A4 portrait; margin: 10mm 12mm; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      {/* Form Sidebar */}
      <div className="admin-sidebar-form no-print">
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #78350f 0%, #451a03 100%)', borderRadius: '8px', border: '1px solid #b45309' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-award text-warning me-2"></i>মাসের সেরা কর্মী সনদ
          </h5>
        </div>

        <button className="btn btn-warning w-100 fw-bold mb-2 text-dark shadow-sm" onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>সনদ প্রিন্ট / PDF সেভ
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>রিসেট করুন
        </button>

        <div className="sec">
          <div className="sec-title">সনদপত্রের তথ্য</div>
          <div className="sec-body">
            <label>রেফারেন্স নং (Ref No)</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />

            <label>তারিখ (Date)</label>
            <input name="date" value={formData.date} onChange={handleChange} />

            <label>মাসের নাম ও বছর (Month & Year)</label>
            <input name="monthYear" value={formData.monthYear} onChange={handleChange} placeholder="জুলাই 2026" />

            <label>কর্মী আইডি (Employee ID)</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} placeholder="SN-1004" />

            <label>কর্মচারীর নাম (Employee Name)</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} placeholder="জনাব ..." />

            <label>পদবী (Designation)</label>
            <input name="designation" value={formData.designation} onChange={handleChange} placeholder="Executive Network Operations" />

            <label>বিভাগ (Department)</label>
            <input name="department" value={formData.department} onChange={handleChange} placeholder="Technical Support" />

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
          <div className="cert-border">
            {/* Watermark */}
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

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <BrandLogo alt="Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
              <div style={{ textAlign: 'right', fontSize: '12px', color: '#78350f' }}>
                <div><strong>স্মারক নং:</strong> {formData.refNo}</div>
                <div><strong>তারিখ:</strong> {formatBanglaDate(formData.date)}</div>
              </div>
            </div>

            <div className="award-icon-badge">
              <i className="fa-solid fa-award"></i>
            </div>

            <div className="cert-title">মাসের সেরা কর্মী সম্মাননা পত্র</div>
            <div className="cert-subtitle">EMPLOYEE OF THE MONTH AWARD</div>

            <div style={{ textAlign: 'center', fontSize: '15px', color: '#475569', margin: '10px 0 4px' }}>
              গর্বের সাথে প্রত্যয়ন করা যাচ্ছে যে,
            </div>

            <div className="recipient-box">
              <div className="recipient-name">{formData.employeeName || 'জনাব/জনাবা [কর্মচারীর নাম]'}</div>
              <div style={{ fontSize: '14px', color: '#b45309', fontWeight: 600 }}>
                {formData.designation || '[পদবী]'} | {formData.department || '[বিভাগ]'} (আইডি: {formData.employeeId || 'SN-XXXX'})
              </div>
            </div>

            <div style={{ fontSize: '15px', lineHeight: 1.8, textAlign: 'center', color: '#334155', margin: '16px 20px' }}>
              <strong>স্পিড নেট খুলনা (Speed Net Khulna)</strong> পরিবারের পক্ষ থেকে <strong>{formData.monthYear}</strong> মাসে তাঁর অসামান্য কর্মদক্ষতা, নিষ্ঠা, কঠোর পরিশ্রম এবং অর্পিত দায়িত্ব সফলভাবে পালনের জন্য এই বিশেষ সম্মাননা প্রদান করা হলো।
              <br /><br />
              আমরা তাঁর উজ্জ্বল সাফল্য ও ধারাবাহিক অগ্রগতি কামনা করি।
            </div>

            <div className="signature-section">
              <div style={{ textTransform: 'uppercase', fontSize: '11px', color: '#64748b' }}>
                অফিসিয়াল সিল ও অনুমোদন
              </div>
              <div style={{ textAlign: 'center', width: '220px' }}>
                <div style={{ borderBottom: '1.5px solid #0f172a', marginBottom: '6px' }}></div>
                <div style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>{formData.signerName}</div>
                <div style={{ fontSize: '12px', color: '#475569' }}>{formData.signerDesignation}</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>স্পিড নেট খুলনা</div>
              </div>
            </div>

            <div style={{ marginTop: '20px', textAlign: 'center', fontSize: '11px', color: '#94a3b8', borderTop: '1px solid #fef3c7', paddingTop: '10px' }}>
              Speed Net Khulna | Excellence & Recognition Award Certificate
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EmployeeOfTheMonthGenerator;
