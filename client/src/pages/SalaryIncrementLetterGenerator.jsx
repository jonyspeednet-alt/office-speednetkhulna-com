import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const SalaryIncrementLetterGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    refNo: 'SNKHL/HR/SIL/' + moment().year() + '/01',
    date: moment().format('DD/MM/YYYY'),
    employeeName: '',
    designation: '',
    department: '',
    employeeId: '',
    reportingManager: '',
    workLocation: 'স্পিড নেট খুলনা, প্রধান কার্যালয়',
    effectiveDate: '01/' + (moment().month() + 2).toString().padStart(2, '0') + '/' + moment().year(),
    basicSalaryPrev: '',
    basicSalaryNew: '',
    overtime: 'বাংলাদেশ শ্রম আইন ও কোম্পানির নীতিমালা অনুযায়ী',
    grossPrev: '',
    grossNew: '',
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
      refNo: 'SNKHL/HR/SIL/' + moment().year() + '/01',
      date: moment().format('DD/MM/YYYY'),
      employeeName: '', designation: '', department: '', employeeId: '',
      reportingManager: '', workLocation: 'স্পিড নেট খুলনা, প্রধান কার্যালয়',
      effectiveDate: '01/' + (moment().month() + 2).toString().padStart(2, '0') + '/' + moment().year(),
      basicSalaryPrev: '', basicSalaryNew: '',
      overtime: 'বাংলাদেশ শ্রম আইন ও কোম্পানির নীতিমালা অনুযায়ী',
      grossPrev: '', grossNew: '',
      signerName: user?.full_name || '',
      signerDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
      signerDate: moment().format('DD/MM/YYYY'),
    });
  };

  const formatBanglaDate = (value) => {
    if (!value) return '________________';
    const parsed = moment(value, ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
    if (!parsed.isValid()) return String(value);
    return parsed.locale('bn').format('D MMMM, YYYY [ইং]');
  };

  const SalaryRow = ({ label, prev, next, isTotal }) => (
    <tr style={{ background: isTotal ? '#f0fdf4' : undefined }}>
      <td style={{ padding: '10px 14px', border: '1px solid #e2e8f0', fontWeight: isTotal ? 800 : 500, fontSize: '14px' }}>{label}</td>
      <td style={{ padding: '10px 14px', border: '1px solid #e2e8f0', textAlign: 'center', fontSize: '14px', color: '#ef4444', fontWeight: isTotal ? 800 : 500 }}>{prev}</td>
      <td style={{ padding: '10px 14px', border: '1px solid #e2e8f0', textAlign: 'center', fontSize: '14px', color: '#16a34a', fontWeight: isTotal ? 800 : 500 }}>{next}</td>
    </tr>
  );

  return (
    <div className="appointment-generator-wrapper d-flex" style={{ minHeight: 'calc(100vh - 70px)', background: '#f4f6f9' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');
        .admin-sidebar-form {
          width: 380px; min-width: 320px; background: #0d1f3c; color: #e0e8f5;
          padding: 16px; overflow-y: auto; max-height: calc(100vh - 70px);
          border-right: 3px solid #16a34a;
        }
        .admin-sidebar-form .sec { background: rgba(22,45,80,0.6); border: 1px solid #2a4a7a; border-radius: 8px; margin-bottom: 14px; overflow: hidden; }
        .admin-sidebar-form .sec-title { background: #162d50; padding: 8px 12px; font-size: 11px; font-weight: 700; color: #4ade80; text-transform: uppercase; border-bottom: 1px solid #2a4a7a; }
        .admin-sidebar-form .sec-body { padding: 10px; }
        .admin-sidebar-form label { font-size: 10px; color: #8ab0d8; text-transform: uppercase; font-weight: 600; margin-bottom: 4px; display: block; }
        .admin-sidebar-form input { width: 100%; background: #162d50; border: 1px solid #2a4a7a; border-radius: 4px; color: #fff; padding: 6px 10px; font-size: 12px; margin-bottom: 8px; }
        .preview-pane { flex: 1; padding: 24px; overflow-y: auto; background: #e2e8f0; }
        .letter-page {
          width: 210mm; min-height: 297mm; margin: 0 auto; background: #ffffff;
          box-shadow: 0 10px 30px rgba(0,0,0,0.1); padding: 16mm 20mm; box-sizing: border-box;
          font-family: 'Hind Siliguri', 'Inter', sans-serif; color: #1e293b;
          position: relative; display: flex; flex-direction: column;
        }
        .salary-table { width: 100%; border-collapse: collapse; margin: 12px 0; }
        .salary-table thead tr {
          background: linear-gradient(90deg, #15803d, #16a34a);
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .salary-table thead th { padding: 10px 14px; color: #fff; font-weight: 700; font-size: 14px; }
        .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 12px 0; }
        .info-cell { background: #f0fdf4; border: 1px solid #bbf7d0; padding: 8px 12px; border-radius: 6px; font-size: 13px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .info-cell strong { display: block; font-size: 10px; color: #15803d; text-transform: uppercase; margin-bottom: 2px; font-weight: 700; }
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
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #14532d 0%, #052e16 100%)', borderRadius: '8px', border: '1px solid #16a34a' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-chart-line me-2" style={{ color: '#4ade80' }}></i>Salary Increment Letter
          </h5>
        </div>
        <button className="btn w-100 fw-bold mb-2 shadow-sm" style={{ background: '#16a34a', color: '#fff' }} onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>Print / Save as PDF
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>Reset
        </button>
        <div className="sec">
          <div className="sec-title">Employee Info</div>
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
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} placeholder="SN-1004" />
            <label>Reporting Manager</label>
            <input name="reportingManager" value={formData.reportingManager} onChange={handleChange} />
            <label>Effective Date</label>
            <input name="effectiveDate" value={formData.effectiveDate} onChange={handleChange} />
          </div>
        </div>
        <div className="sec">
          <div className="sec-title">Salary Info</div>
          <div className="sec-body">
            <label>Previous Basic Salary</label>
            <input name="basicSalaryPrev" value={formData.basicSalaryPrev} onChange={handleChange} placeholder="8,000/-" />
            <label>New Basic Salary</label>
            <input name="basicSalaryNew" value={formData.basicSalaryNew} onChange={handleChange} placeholder="10,000/-" />
            <label>Previous Gross Salary</label>
            <input name="grossPrev" value={formData.grossPrev} onChange={handleChange} placeholder="12,000/-" />
            <label>New Gross Salary</label>
            <input name="grossNew" value={formData.grossNew} onChange={handleChange} placeholder="15,000/-" />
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #16a34a', paddingBottom: '14px', marginBottom: '16px' }}>
              <BrandLogo alt="Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
              <div style={{ textAlign: 'right', fontSize: '13px', color: '#475569', lineHeight: 1.8 }}>
                <div><strong>সূত্র:</strong> {formData.refNo}</div>
                <div><strong>তারিখ:</strong> {formatBanglaDate(formData.date)}</div>
              </div>
            </div>

            <div style={{ textAlign: 'center', fontSize: '26px', fontWeight: 800, color: '#1e293b' }}>বেতন বৃদ্ধি পত্র</div>
            <div style={{ textAlign: 'center', fontSize: '12px', fontWeight: 700, color: '#16a34a', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: '16px' }}>
              SALARY INCREMENT LETTER
            </div>

            {/* Employee Info Grid */}
            <div className="info-grid">
              <div className="info-cell"><strong>কর্মীর নাম</strong>{formData.employeeName || '[Employee Name]'}</div>
              <div className="info-cell"><strong>পদবী</strong>{formData.designation || '[Designation]'}</div>
              <div className="info-cell"><strong>বিভাগ</strong>{formData.department || '[Department]'}</div>
              <div className="info-cell"><strong>কর্মী আইডি</strong>{formData.employeeId || '[ID]'}</div>
              <div className="info-cell"><strong>রিপোর্টিং ম্যানেজার</strong>{formData.reportingManager || '[Manager]'}</div>
              <div className="info-cell"><strong>কার্যকর তারিখ</strong>{formatBanglaDate(formData.effectiveDate)}</div>
            </div>

            {/* Body */}
            <div style={{ fontSize: '15px', lineHeight: 1.85, textAlign: 'justify', color: '#334155', marginTop: '8px' }}>
              আস-সালামু আলাইকুম। স্পিড নেট খুলনা (Speed Net Khulna) কর্তৃপক্ষের পক্ষ থেকে আন্তরিক শুভেচ্ছা। প্রতিষ্ঠানে আপনার কর্মদক্ষতা, নিষ্ঠা, সততা এবং দায়িত্বশীলতার স্বীকৃতিস্বরূপ ব্যবস্থাপনা কর্তৃপক্ষ আপনার মাসিক বেতন বৃদ্ধি করার সিদ্ধান্ত গ্রহণ করেছে। নিম্নে সংশোধিত বেতন কাঠামো প্রদান করা হলো, যা <strong>{formatBanglaDate(formData.effectiveDate)}</strong> হতে কার্যকর হবে।
            </div>

            {/* Salary Table */}
            <table className="salary-table">
              <thead>
                <tr>
                  <th style={{ width: '45%', textAlign: 'left' }}>বেতনের খাত</th>
                  <th style={{ width: '27.5%' }}>পূর্ববর্তী (টাকা)</th>
                  <th style={{ width: '27.5%' }}>নতুন (টাকা)</th>
                </tr>
              </thead>
              <tbody>
                <SalaryRow label="মূল বেতন (Basic Salary)" prev={formData.basicSalaryPrev || '—'} next={formData.basicSalaryNew || '—'} />
                <SalaryRow label="ওভারটাইম" prev={formData.overtime} next={formData.overtime} />
                <SalaryRow label="মোট মাসিক বেতন (Gross Salary)" prev={formData.grossPrev || '—'} next={formData.grossNew || '—'} isTotal={true} />
              </tbody>
            </table>

            {/* Terms */}
            <div style={{ fontWeight: 800, fontSize: '14px', color: '#1e293b', marginBottom: '8px', marginTop: '4px' }}>শর্তাবলী:</div>
            <ol style={{ paddingLeft: '20px', margin: '0', fontSize: '15px', lineHeight: 1.85, color: '#334155' }}>
              <li>এই বেতন বৃদ্ধি {formatBanglaDate(formData.effectiveDate)} থেকে কার্যকর হবে।</li>
              <li>পূর্ববর্তী নিয়োগপত্রের অন্যান্য সকল শর্ত ও নীতিমালা অপরিবর্তিত থাকবে।</li>
              <li>বেতন ও আর্থিক তথ্য গোপনীয় — কর্তৃপক্ষের অনুমতি ব্যতীত প্রকাশ করা যাবে না।</li>
            </ol>

            <div style={{ fontSize: '15px', lineHeight: 1.85, marginTop: '12px', textAlign: 'justify', color: '#334155' }}>
              আমরা আশা করি, ভবিষ্যতেও আপনি একই নিষ্ঠা ও পেশাদারিত্বের সাথে দায়িত্ব পালন করবেন।
            </div>

            {/* Dual Signature */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '32px', marginTop: 'auto', paddingTop: '24px' }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ borderBottom: '1.5px solid #0f172a', marginBottom: '8px', height: '44px' }}></div>
                <div style={{ fontWeight: 700, fontSize: '14px' }}>{formData.signerName || '__________________'}</div>
                <div style={{ fontSize: '12px', color: '#475569' }}>{formData.signerDesignation}</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>স্পিড নেট খুলনা</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>তারিখ: {formatBanglaDate(formData.signerDate)}</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ borderBottom: '1.5px solid #0f172a', marginBottom: '8px', height: '44px' }}></div>
                <div style={{ fontWeight: 700, fontSize: '14px' }}>{formData.employeeName || '__________________'}</div>
                <div style={{ fontSize: '12px', color: '#475569' }}>কর্মীর স্বাক্ষর</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>তারিখ: _______________</div>
              </div>
            </div>

            <div style={{ marginTop: '14px', textAlign: 'center', fontSize: '11px', color: '#94a3b8', borderTop: '1px solid #e2e8f0', paddingTop: '8px' }}>
              Speed Net Khulna | info@speednetkhulna.com | www.speednetkhulna.com
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SalaryIncrementLetterGenerator;
