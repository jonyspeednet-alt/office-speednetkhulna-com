import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const NoDuesCertificateGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    refNo: 'SNKHL/HR/NDC/' + moment().year() + '/01',
    issueDate: moment().format('DD/MM/YYYY'),
    certificateNo: 'SN/HR/NDC/' + moment().format('YYMM') + '/01',
    certificateDate: moment().format('DD/MM/YYYY'),
    employeeName: '',
    designation: '',
    employeeId: '',
    clearanceDate: moment().format('DD/MM/YYYY'),
    authName: user?.full_name || '',
    authDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
    authDate: moment().format('DD/MM/YYYY'),
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      refNo: 'SNKHL/HR/NDC/' + moment().year() + '/01',
      issueDate: moment().format('DD/MM/YYYY'),
      certificateNo: 'SN/HR/NDC/' + moment().format('YYMM') + '/01',
      certificateDate: moment().format('DD/MM/YYYY'),
      employeeName: '',
      designation: '',
      employeeId: '',
      clearanceDate: moment().format('DD/MM/YYYY'),
      authName: user?.full_name || '',
      authDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
      authDate: moment().format('DD/MM/YYYY'),
    });
  };

  const formatBanglaDate = (value) => {
    if (!value) return '____ / ____ / ______';
    const parsed = moment(value, ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
    if (!parsed.isValid()) return value;
    return parsed.locale('bn').format('D MMMM, YYYY [ইং]');
  };

  const departments = [
    'রিপোর্টিং ম্যানেজার',
    'মানবসম্পদ (HR) বিভাগ',
    'হিসাব ও অর্থ বিভাগ',
    'আইটি বিভাগ',
    'নেটওয়ার্ক অপারেশন (NOC)',
    'প্রশাসন বিভাগ',
    'স্টোর / ইনভেন্টরি',
  ];

  return (
    <div className="appointment-generator-wrapper d-flex" style={{ minHeight: 'calc(100vh - 70px)', background: '#f4f6f9' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');
        .admin-sidebar-form {
          width: 380px; min-width: 320px; background: #0d1f3c; color: #e0e8f5;
          padding: 16px; overflow-y: auto; max-height: calc(100vh - 70px);
          border-right: 3px solid #059669;
        }
        .admin-sidebar-form .sec { background: rgba(22,45,80,0.6); border: 1px solid #2a4a7a; border-radius: 8px; margin-bottom: 14px; overflow: hidden; }
        .admin-sidebar-form .sec-title { background: #162d50; padding: 8px 12px; font-size: 11px; font-weight: 700; color: #34d399; text-transform: uppercase; border-bottom: 1px solid #2a4a7a; }
        .admin-sidebar-form .sec-body { padding: 10px; }
        .admin-sidebar-form label { font-size: 10px; color: #8ab0d8; text-transform: uppercase; font-weight: 600; margin-bottom: 4px; display: block; }
        .admin-sidebar-form input { width: 100%; background: #162d50; border: 1px solid #2a4a7a; border-radius: 4px; color: #fff; padding: 6px 10px; font-size: 12px; margin-bottom: 8px; }
        .preview-pane { flex: 1; padding: 24px; overflow-y: auto; background: #e2e8f0; }
        .letter-page {
          width: 210mm; min-height: 297mm; margin: 0 auto; background: #ffffff;
          box-shadow: 0 10px 30px rgba(0,0,0,0.1); padding: 18mm 20mm; box-sizing: border-box;
          font-family: 'Hind Siliguri', 'Inter', sans-serif; color: #1e293b;
          position: relative; display: flex; flex-direction: column;
        }
        .clearance-table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 14px; }
        .clearance-table th {
          background: #059669; color: #ffffff; padding: 9px 12px;
          text-align: left; font-weight: 700;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .clearance-table td { padding: 9px 12px; border: 1px solid #d1fae5; vertical-align: middle; }
        .clearance-table tr:nth-child(even) td { background: #f0fdf4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .status-badge {
          display: inline-block; background: #d1fae5; color: #065f46;
          padding: 2px 10px; border-radius: 20px; font-size: 12px; font-weight: 700;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        @media print {
          body { background: white !important; padding: 0 !important; }
          .admin-sidebar-form, .no-print { display: none !important; }
          .preview-pane { padding: 0 !important; background: transparent !important; }
          .letter-page { box-shadow: none !important; border: none !important; width: 100% !important; margin: 0 !important; padding: 10mm 14mm !important; }
          @page { size: A4 portrait; margin: 8mm 10mm; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      {/* Sidebar */}
      <div className="admin-sidebar-form no-print">
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #065f46 0%, #022c22 100%)', borderRadius: '8px', border: '1px solid #059669' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-file-contract text-success me-2"></i>No-Dues Certificate Generator
          </h5>
        </div>
        <button className="btn btn-success w-100 fw-bold mb-2 shadow-sm" onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>Print / Save as PDF
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>Reset
        </button>
        <div className="sec">
          <div className="sec-title">Certificate Info</div>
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
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} placeholder="SN-1004" />
            <label>Clearance Date</label>
            <input name="clearanceDate" value={formData.clearanceDate} onChange={handleChange} placeholder="DD/MM/YYYY" />
            <label>Authorizer Name</label>
            <input name="authName" value={formData.authName} onChange={handleChange} />
            <label>Authorizer Designation</label>
            <input name="authDesignation" value={formData.authDesignation} onChange={handleChange} />
          </div>
        </div>
      </div>

      {/* Preview */}
      <div className="preview-pane">
        <div className="letter-page">
          <BrandLogo alt="watermark" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: '420px', opacity: '0.04', zIndex: 0, pointerEvents: 'none' }} />

          <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #059669', paddingBottom: '14px', marginBottom: '18px' }}>
              <div>
                <BrandLogo alt="Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
                <div style={{ fontWeight: 800, fontSize: '18px', color: '#1e293b', marginTop: '4px' }}>স্পিড নেট খুলনা</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>ইন্টারনেট সার্ভিস প্রোভাইডার</div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '13px', color: '#475569', lineHeight: 1.8 }}>
                <div><strong>সূত্র:</strong> {formData.refNo}</div>
                <div><strong>তারিখ:</strong> {formatBanglaDate(formData.issueDate)}</div>
              </div>
            </div>

            {/* Title */}
            <div style={{ textAlign: 'center', fontSize: '26px', fontWeight: 800, color: '#1e293b' }}>কোনো বকেয়া নেই সনদপত্র</div>
            <div style={{ textAlign: 'center', fontSize: '13px', fontWeight: 700, color: '#059669', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: '16px' }}>NO DUES CERTIFICATE</div>

            {/* Ref bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', background: '#f0fdf4', borderRadius: '8px', border: '1px solid #d1fae5', fontSize: '13px', marginBottom: '16px' }}>
              <div><strong>সনদ নং:</strong> {formData.certificateNo}</div>
              <div><strong>তারিখ:</strong> {formatBanglaDate(formData.certificateDate)}</div>
            </div>

            {/* Content */}
            <div style={{ fontSize: '15px', lineHeight: 1.85, textAlign: 'justify', color: '#334155' }}>
              <p style={{ margin: '0 0 12px' }}>
                এতদ্বারা প্রত্যয়ন করা যাচ্ছে যে, <strong>জনাব/জনাবা {formData.employeeName || '__________________________________'}</strong>, পদবী: <strong>{formData.designation || '____________________________'}</strong>, কর্মী আইডি: <strong>{formData.employeeId || '________________'}</strong>, যিনি <strong>স্পিড নেট খুলনা (Speed Net Khulna)</strong>-এ কর্মরত ছিলেন, তিনি প্রতিষ্ঠানের চাকরি হতে অব্যাহতির প্রেক্ষিতে নির্ধারিত সকল হস্তান্তর (Handover) ও ক্লিয়ারেন্স কার্যক্রম যথাযথভাবে সম্পন্ন করেছেন।
              </p>
              <p style={{ margin: '0 0 12px' }}>
                অতএব, <strong>{formatBanglaDate(formData.clearanceDate)}</strong> তারিখ পর্যন্ত স্পিড নেট খুলনার নিকট উপরোক্ত কর্মীর <strong>কোনো প্রকার আর্থিক বকেয়া, প্রশাসনিক দায় বা সম্পদ সংক্রান্ত অনিষ্পন্ন বিষয় অবশিষ্ট নেই</strong> মর্মে এই সনদপত্র প্রদান করা হলো।
              </p>
            </div>

            {/* Clearance Table */}
            <div style={{ marginTop: '14px', fontWeight: 700, fontSize: '14px', color: '#065f46' }}>বিভাগীয় ক্লিয়ারেন্স তালিকা</div>
            <table className="clearance-table">
              <thead>
                <tr>
                  <th style={{ width: '40%' }}>বিভাগ / Department</th>
                  <th style={{ width: '20%' }}>অবস্থা / Status</th>
                  <th style={{ width: '40%' }}>স্বাক্ষর ও তারিখ / Sign & Date</th>
                </tr>
              </thead>
              <tbody>
                {departments.map((dept) => (
                  <tr key={dept}>
                    <td>{dept}</td>
                    <td><span className="status-badge">✓ ক্লিয়ার</span></td>
                    <td></td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Signature */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'auto', paddingTop: '24px' }}>
              <div style={{ textAlign: 'center', width: '230px' }}>
                <div style={{ borderBottom: '1.5px solid #0f172a', marginBottom: '8px', height: '44px' }}></div>
                <div style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>{formData.authName || '__________________'}</div>
                <div style={{ fontSize: '12px', color: '#475569' }}>{formData.authDesignation}</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>স্পিড নেট খুলনা</div>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>তারিখ: {formatBanglaDate(formData.authDate)}</div>
              </div>
            </div>

            <div style={{ marginTop: '16px', textAlign: 'center', fontSize: '11px', color: '#94a3b8', borderTop: '1px solid #e2e8f0', paddingTop: '8px' }}>
              Speed Net Khulna | Head Office: Notun Bazar, Khulna | info@speednetkhulna.com | www.speednetkhulna.com
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default NoDuesCertificateGenerator;
