import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const DepartmentChangeGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    refNo: 'SNKHL/HR/DC/' + moment().year() + '/01',
    date: moment().format('DD/MM/YYYY'),
    employeeName: '',
    employeeId: '',
    currentDesignation: '',
    currentDepartment: '',
    newDepartment: '',
    newDesignation: '',
    effectiveDate: '',
    reportingManagerTitle: '',
    handoverDate: '',
    salaryPolicy: 'বর্তমান বেতন কাঠামো ও অন্যান্য দাপ্তরিক সুবিধাদি অপরিবর্তিত থাকবে।',
    signerName: user?.full_name || '',
    signerDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
    signerDate: moment().format('DD/MM/YYYY'),
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      refNo: 'SNKHL/HR/DC/' + moment().year() + '/01',
      date: moment().format('DD/MM/YYYY'),
      employeeName: '', employeeId: '', currentDesignation: '', currentDepartment: '',
      newDepartment: '', newDesignation: '', effectiveDate: '',
      reportingManagerTitle: '', handoverDate: '',
      salaryPolicy: 'বর্তমান বেতন কাঠামো ও অন্যান্য দাপ্তরিক সুবিধাদি অপরিবর্তিত থাকবে।',
      signerName: user?.full_name || '',
      signerDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
      signerDate: moment().format('DD/MM/YYYY'),
    });
  };

  const formatBanglaDate = (dateString) => {
    if (!dateString) return '________________';
    const date = moment(dateString, ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
    if (!date.isValid()) return String(dateString);
    return date.locale('bn').format('D MMMM, YYYY [ইং]');
  };

  return (
    <div className="appointment-generator-wrapper d-flex" style={{ minHeight: 'calc(100vh - 70px)', background: '#f4f6f9' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');
        .admin-sidebar-form {
          width: 380px; min-width: 320px; background: #0d1f3c; color: #e0e8f5;
          padding: 16px; overflow-y: auto; max-height: calc(100vh - 70px);
          border-right: 3px solid #6366f1;
        }
        .admin-sidebar-form .sec { background: rgba(22,45,80,0.6); border: 1px solid #2a4a7a; border-radius: 8px; margin-bottom: 14px; overflow: hidden; }
        .admin-sidebar-form .sec-title { background: #162d50; padding: 8px 12px; font-size: 11px; font-weight: 700; color: #a5b4fc; text-transform: uppercase; border-bottom: 1px solid #2a4a7a; }
        .admin-sidebar-form .sec-body { padding: 10px; }
        .admin-sidebar-form label { font-size: 10px; color: #8ab0d8; text-transform: uppercase; font-weight: 600; margin-bottom: 4px; display: block; }
        .admin-sidebar-form input, .admin-sidebar-form textarea { width: 100%; background: #162d50; border: 1px solid #2a4a7a; border-radius: 4px; color: #fff; padding: 6px 10px; font-size: 12px; margin-bottom: 8px; resize: vertical; }
        .preview-pane { flex: 1; padding: 24px; overflow-y: auto; background: #e2e8f0; }
        .letter-page {
          width: 210mm; min-height: 297mm; margin: 0 auto; background: #ffffff;
          box-shadow: 0 10px 30px rgba(0,0,0,0.1); padding: 16mm 20mm; box-sizing: border-box;
          font-family: 'Hind Siliguri', 'Inter', sans-serif; color: #1e293b;
          position: relative; display: flex; flex-direction: column;
        }
        .transfer-badge {
          background: linear-gradient(135deg, #4f46e5, #6366f1);
          color: #fff; padding: 4px 14px; border-radius: 20px;
          font-size: 12px; font-weight: 700; display: inline-block;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 12px 0; }
        .info-cell { background: #f8fafc; border: 1px solid #e2e8f0; padding: 8px 12px; border-radius: 6px; font-size: 14px; line-height: 1.6; }
        .info-cell strong { display: block; font-size: 11px; color: #64748b; text-transform: uppercase; margin-bottom: 2px; }
        .arrow-row {
          display: flex; align-items: center; gap: 12px; margin: 14px 0;
          background: #f0f4ff; border: 1px solid #c7d2fe; border-radius: 8px; padding: 12px 16px;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .dept-box { flex: 1; text-align: center; }
        .dept-label { font-size: 11px; color: #6366f1; font-weight: 700; text-transform: uppercase; margin-bottom: 4px; }
        .dept-name { font-size: 16px; font-weight: 800; color: #1e293b; }
        .dept-sub { font-size: 13px; color: #475569; }
        .arrow-icon { font-size: 24px; color: #6366f1; }
        @media print {
          body { background: white !important; padding: 0 !important; }
          .admin-sidebar-form, .no-print { display: none !important; }
          .preview-pane { padding: 0 !important; background: transparent !important; }
          .letter-page { box-shadow: none !important; border: none !important; width: 100% !important; margin: 0 !important; padding: 10mm 14mm !important; }
          @page { size: A4 portrait; margin: 8mm; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      {/* Sidebar */}
      <div className="admin-sidebar-form no-print">
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #312e81 0%, #1e1b4b 100%)', borderRadius: '8px', border: '1px solid #6366f1' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-exchange-alt me-2" style={{ color: '#a5b4fc' }}></i>Department Change Letter
          </h5>
        </div>
        <button className="btn w-100 fw-bold mb-2 shadow-sm" style={{ background: '#6366f1', color: '#fff' }} onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>Print / Save as PDF
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>Reset
        </button>
        <div className="sec">
          <div className="sec-title">Letter Info</div>
          <div className="sec-body">
            <label>Reference No</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />
            <label>Date</label>
            <input name="date" value={formData.date} onChange={handleChange} />
            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />
            <label>Employee ID</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} placeholder="SN-1004" />
            <label>Current Designation</label>
            <input name="currentDesignation" value={formData.currentDesignation} onChange={handleChange} />
            <label>Current Department</label>
            <input name="currentDepartment" value={formData.currentDepartment} onChange={handleChange} />
            <label>New Department</label>
            <input name="newDepartment" value={formData.newDepartment} onChange={handleChange} />
            <label>New Designation</label>
            <input name="newDesignation" value={formData.newDesignation} onChange={handleChange} />
            <label>Effective Date</label>
            <input name="effectiveDate" value={formData.effectiveDate} onChange={handleChange} placeholder="DD/MM/YYYY" />
            <label>New Department Manager Title</label>
            <input name="reportingManagerTitle" value={formData.reportingManagerTitle} onChange={handleChange} />
            <label>Handover Completion Date</label>
            <input name="handoverDate" value={formData.handoverDate} onChange={handleChange} placeholder="DD/MM/YYYY" />
            <label>Salary Policy</label>
            <textarea name="salaryPolicy" value={formData.salaryPolicy} onChange={handleChange} rows={3} />
            <label>Signer Name</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />
            <label>Signer Designation</label>
            <input name="signerDesignation" value={formData.signerDesignation} onChange={handleChange} />
          </div>
        </div>
      </div>

      {/* Preview */}
      <div className="preview-pane">
        <div className="letter-page">
          <BrandLogo alt="watermark" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: '420px', opacity: '0.04', zIndex: 0, pointerEvents: 'none' }} />
          <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #6366f1', paddingBottom: '14px', marginBottom: '18px' }}>
              <BrandLogo alt="Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
              <div style={{ textAlign: 'right', lineHeight: 1.8, fontSize: '13px', color: '#475569' }}>
                <div><strong>সূত্র:</strong> {formData.refNo}</div>
                <div><strong>তারিখ:</strong> {formatBanglaDate(formData.date)}</div>
                <span className="transfer-badge">বিভাগ পরিবর্তন পত্র</span>
              </div>
            </div>

            <div style={{ textAlign: 'center', fontSize: '26px', fontWeight: 800, color: '#1e293b' }}>বিভাগ পরিবর্তন সংক্রান্ত পত্র</div>
            <div style={{ textAlign: 'center', fontSize: '12px', fontWeight: 700, color: '#6366f1', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: '16px' }}>
              DEPARTMENT TRANSFER LETTER
            </div>

            {/* Recipient */}
            <div style={{ fontSize: '15px', lineHeight: 1.8, marginBottom: '14px', color: '#334155' }}>
              <strong>বরাবর,</strong><br />
              {formData.employeeName || '[কর্মীর নাম]'}<br />
              আইডি: {formData.employeeId || '[ID]'} | পদবী: {formData.currentDesignation || '[বর্তমান পদবী]'}<br />
              বিভাগ: {formData.currentDepartment || '[বর্তমান বিভাগ]'}<br />
              <strong>স্পিড নেট খুলনা।</strong>
            </div>

            {/* Department Transfer Visualization */}
            <div className="arrow-row">
              <div className="dept-box">
                <div className="dept-label">বর্তমান বিভাগ</div>
                <div className="dept-name">{formData.currentDepartment || '—'}</div>
                <div className="dept-sub">{formData.currentDesignation || '—'}</div>
              </div>
              <div className="arrow-icon">→</div>
              <div className="dept-box">
                <div className="dept-label" style={{ color: '#059669' }}>নতুন বিভাগ</div>
                <div className="dept-name" style={{ color: '#059669' }}>{formData.newDepartment || '—'}</div>
                <div className="dept-sub">{formData.newDesignation || '—'}</div>
              </div>
            </div>

            {/* Body */}
            <div style={{ fontSize: '15px', lineHeight: 1.85, textAlign: 'justify', color: '#334155' }}>
              আপনাকে অবগতির সাথে জানানো যাচ্ছে যে, আপনার কাজের দক্ষতা, অভিজ্ঞতা এবং কোম্পানির বর্তমান প্রশাসনিক প্রয়োজন বিবেচনায় <strong>স্পিড নেট খুলনা</strong> ব্যবস্থাপনা কর্তৃপক্ষ আপনাকে <strong>{formData.currentDepartment || '[বর্তমান বিভাগ]'}</strong> থেকে <strong>{formData.newDepartment || '[নতুন বিভাগ]'}</strong>-এ <strong>{formData.newDesignation || '[নতুন পদবী]'}</strong> হিসেবে স্থানান্তরের সিদ্ধান্ত গ্রহণ করেছে। এই পরিবর্তন <strong>{formatBanglaDate(formData.effectiveDate)}</strong> তারিখ থেকে কার্যকর হবে।
            </div>

            {/* Terms */}
            <div style={{ fontWeight: 800, fontSize: '14px', color: '#1e293b', marginTop: '16px', marginBottom: '8px' }}>শর্তাবলী:</div>
            <ol style={{ paddingLeft: '20px', margin: '0', fontSize: '15px', lineHeight: 1.85, color: '#334155' }}>
              <li><strong>দায়িত্ব গ্রহণ:</strong> আপনাকে <strong>{formatBanglaDate(formData.effectiveDate)}</strong> তারিখে <strong>{formData.reportingManagerTitle || '[নতুন বিভাগীয় প্রধানের পদবী]'}</strong>-এর নিকট রিপোর্ট করতে হবে।</li>
              <li><strong>বেতন ও সুবিধাদি:</strong> {formData.salaryPolicy}</li>
              <li><strong>হস্তান্তর প্রক্রিয়া:</strong> নতুন দায়িত্ব গ্রহণের পূর্বে <strong>{formatBanglaDate(formData.handoverDate)}</strong>-এর মধ্যে বর্তমান বিভাগের সকল কাজ ও সম্পদ যথাযথভাবে হস্তান্তর করতে হবে।</li>
            </ol>

            <div style={{ fontSize: '15px', lineHeight: 1.85, marginTop: '14px', textAlign: 'justify', color: '#334155' }}>
              কোম্পানির পূর্ববর্তী বিভাগে আপনার অবদান প্রশংসনীয় ছিল। আমরা বিশ্বাস করি, নতুন দায়িত্বে আপনি আরও বেশি ভূমিকা রাখতে সক্ষম হবেন। আপনার পেশাগত জীবনের উত্তরোত্তর সাফল্য কামনা করছি।
            </div>

            {/* Signature */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'auto', paddingTop: '24px' }}>
              <div style={{ textAlign: 'center', width: '230px' }}>
                <div style={{ borderBottom: '1.5px solid #0f172a', marginBottom: '8px', height: '44px' }}></div>
                <div style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>{formData.signerName || '__________________'}</div>
                <div style={{ fontSize: '12px', color: '#475569' }}>{formData.signerDesignation}</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>স্পিড নেট খুলনা</div>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>তারিখ: {formatBanglaDate(formData.signerDate)}</div>
              </div>
            </div>

            {/* CC */}
            <div style={{ marginTop: '16px', paddingTop: '10px', borderTop: '1px solid #e2e8f0', fontSize: '13px', color: '#475569' }}>
              <strong>অনুলিপি:</strong> এইচআর ও অ্যাডমিন বিভাগ | ফাইন্যান্স ও অ্যাকাউন্টস | {formData.currentDepartment || '[বর্তমান বিভাগ]'} | {formData.newDepartment || '[নতুন বিভাগ]'} | ব্যক্তিগত নথি
            </div>

            <div style={{ marginTop: '10px', textAlign: 'center', fontSize: '11px', color: '#94a3b8', borderTop: '1px solid #e2e8f0', paddingTop: '8px' }}>
              Speed Net Khulna | info@speednetkhulna.com | www.speednetkhulna.com
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DepartmentChangeGenerator;
