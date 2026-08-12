import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const PunishmentLetterGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    refNo: 'SNKHL/HR/PL/' + moment().year() + '/01',
    issueDate: moment().format('DD/MM/YYYY'),
    employeeName: '',
    designation: '',
    incidentSummary: '',
    punishmentType: 'নির্ধারিত সময়ের ৩০ মিনিট বা তদূর্ধ্ব দেরিতে অফিসে উপস্থিত হওয়ার কারণে ১ (এক) দিনের বেতন কর্তন করা হলো।',
    signerName: user?.full_name || '',
    signerDesignation: user?.role || 'মানবসম্পদ ব্যবস্থাপক',
    signerDate: moment().format('DD/MM/YYYY'),
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      refNo: 'SNKHL/HR/PL/' + moment().year() + '/01',
      issueDate: moment().format('DD/MM/YYYY'),
      employeeName: '',
      designation: '',
      incidentSummary: '',
      punishmentType: 'নির্ধারিত সময়ের ৩০ মিনিট বা তদূর্ধ্ব দেরিতে অফিসে উপস্থিত হওয়ার কারণে ১ (এক) দিনের বেতন কর্তন করা হলো।',
      signerName: user?.full_name || '',
      signerDesignation: user?.role || 'মানবসম্পদ ব্যবস্থাপক',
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
          width: 380px; min-width: 320px; background: #0d1f3c; color: #e0e8f5;
          padding: 16px; overflow-y: auto; max-height: calc(100vh - 70px);
          border-right: 3px solid #dc2626;
        }
        .admin-sidebar-form .sec { background: rgba(22,45,80,0.6); border: 1px solid #2a4a7a; border-radius: 8px; margin-bottom: 14px; overflow: hidden; }
        .admin-sidebar-form .sec-title { background: #162d50; padding: 8px 12px; font-size: 11px; font-weight: 700; color: #f87171; text-transform: uppercase; border-bottom: 1px solid #2a4a7a; }
        .admin-sidebar-form .sec-body { padding: 10px; }
        .admin-sidebar-form label { font-size: 10px; color: #8ab0d8; text-transform: uppercase; font-weight: 600; margin-bottom: 4px; display: block; }
        .admin-sidebar-form input, .admin-sidebar-form textarea { width: 100%; background: #162d50; border: 1px solid #2a4a7a; border-radius: 4px; color: #fff; padding: 6px 10px; font-size: 12px; margin-bottom: 8px; }
        .admin-sidebar-form textarea { resize: vertical; }
        .preview-pane { flex: 1; padding: 24px; overflow-y: auto; background: #e2e8f0; }
        .letter-page {
          width: 210mm; min-height: 297mm; margin: 0 auto; background: #ffffff;
          box-shadow: 0 10px 30px rgba(0,0,0,0.1); padding: 18mm 20mm; box-sizing: border-box;
          font-family: 'Hind Siliguri', 'Inter', sans-serif; color: #1e293b;
          position: relative; display: flex; flex-direction: column;
        }
        .punishment-notice {
          background: #fef2f2; border-left: 4px solid #dc2626;
          padding: 14px 16px; border-radius: 0 8px 8px 0; margin: 14px 0;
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
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #7f1d1d 0%, #450a0a 100%)', borderRadius: '8px', border: '1px solid #dc2626' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-gavel text-danger me-2"></i>শৃঙ্খলামূলক নোটিশ জেনারেটর
          </h5>
        </div>
        <button className="btn btn-danger w-100 fw-bold mb-2 shadow-sm" onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>প্রিন্ট / PDF সেভ করুন
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>রিসেট
        </button>
        <div className="sec">
          <div className="sec-title">পত্রের তথ্য</div>
          <div className="sec-body">
            <label>রেফারেন্স নং</label>
            <input name="refNo" value={formData.refNo} onChange={handleChange} />
            <label>তারিখ</label>
            <input name="issueDate" value={formData.issueDate} onChange={handleChange} />
            <label>কর্মচারীর নাম</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />
            <label>পদবী</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />
            <label>ঘটনার বিবরণ / Incident Details</label>
            <textarea name="incidentSummary" value={formData.incidentSummary} onChange={handleChange} rows={5} placeholder="বিস্তারিত বর্ণনা করুন..." />
            <label>শাস্তির ধরন / Punishment Type</label>
            <textarea name="punishmentType" value={formData.punishmentType} onChange={handleChange} rows={4} />
            <label>স্বাক্ষরকারীর নাম</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />
            <label>স্বাক্ষরকারীর পদবী</label>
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #dc2626', paddingBottom: '14px', marginBottom: '18px' }}>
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
            <div style={{ textAlign: 'center', fontSize: '24px', fontWeight: 800, color: '#991b1b' }}>শৃঙ্খলামূলক ব্যবস্থা গ্রহণের নোটিশ</div>
            <div style={{ textAlign: 'center', fontSize: '13px', fontWeight: 700, color: '#dc2626', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: '20px' }}>DISCIPLINARY NOTICE / PUNISHMENT LETTER</div>

            {/* Recipient */}
            <div style={{ fontSize: '15px', lineHeight: 1.8, marginBottom: '14px', color: '#334155' }}>
              <strong>প্রাপক:</strong> {formData.employeeName || '[কর্মীর নাম]'}<br />
              <strong>পদবী:</strong> {formData.designation || '[পদবি]'}<br />
              <strong>প্রতিষ্ঠান:</strong> স্পিড নেট খুলনা (Speed Net Khulna)
            </div>

            <div style={{ fontSize: '15px', lineHeight: 1.8, marginBottom: '14px', color: '#334155' }}>
              <strong>বিষয়:</strong> কর্তব্যে অবহেলা / প্রতিষ্ঠানের নিয়ম ভঙ্গের জন্য শাস্তিমূলক নোটিশ।
            </div>

            <div style={{ fontSize: '15px', lineHeight: 1.85, color: '#334155' }}>
              প্রিয় <strong>{formData.employeeName || '[কর্মীর নাম]'}</strong>,
            </div>

            <div style={{ fontSize: '15px', lineHeight: 1.85, textAlign: 'justify', marginTop: '10px', color: '#334155' }}>
              আপনাকে জানানো যাচ্ছে যে, আপনার সাম্প্রতিক <strong>{formData.incidentSummary || '[ঘটনার বিবরণ / কর্তব্যে অবহেলা]'}</strong> বিষয়টি প্রতিষ্ঠানের নজরে এসেছে। স্পিড নেট খুলনার একজন কর্মী হিসেবে আপনার কাছ থেকে দায়িত্বশীলতা, পেশাদার আচরণ এবং প্রতিষ্ঠানের নীতিমালা যথাযথভাবে অনুসরণের প্রত্যাশা করা হয়।
            </div>

            {/* Punishment box */}
            <div className="punishment-notice">
              <div style={{ fontWeight: 800, color: '#991b1b', fontSize: '14px', marginBottom: '6px' }}>⚠ গৃহীত শাস্তিমূলক ব্যবস্থা</div>
              <div style={{ fontSize: '15px', lineHeight: 1.8, color: '#7f1d1d' }}>
                {formData.punishmentType}
              </div>
            </div>

            <div style={{ fontSize: '15px', lineHeight: 1.85, textAlign: 'justify', color: '#334155', marginTop: '10px' }}>
              আমরা আশা করি, আপনি এই বিষয়টি গুরুত্বের সাথে বিবেচনা করবেন এবং ভবিষ্যতে আরও দায়িত্বশীল ও পেশাদার আচরণ বজায় রাখবেন। পুনরায় একই ধরনের ঘটনা ঘটলে প্রতিষ্ঠানের নিয়মানুযায়ী আরও কঠোর ব্যবস্থা গ্রহণ করা হতে পারে।
            </div>

            <div style={{ fontSize: '15px', lineHeight: 1.85, marginTop: '14px', color: '#334155' }}>
              <strong>বিনীত,</strong>
            </div>

            {/* Signature */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'auto', paddingTop: '24px' }}>
              <div style={{ textAlign: 'center', width: '230px' }}>
                <div style={{ borderBottom: '1.5px solid #0f172a', marginBottom: '8px', height: '44px' }}></div>
                <div style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>{formData.signerName || '_____________________'}</div>
                <div style={{ fontSize: '12px', color: '#475569' }}>{formData.signerDesignation}</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>স্পিড নেট খুলনা</div>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>তারিখ: {formatBanglaDate(formData.signerDate)}</div>
              </div>
            </div>

            <div style={{ marginTop: '16px', textAlign: 'center', fontSize: '11px', color: '#94a3b8', borderTop: '1px solid #e2e8f0', paddingTop: '8px' }}>
              Speed Net Khulna | info@speednetkhulna.com | www.speednetkhulna.com
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PunishmentLetterGenerator;
