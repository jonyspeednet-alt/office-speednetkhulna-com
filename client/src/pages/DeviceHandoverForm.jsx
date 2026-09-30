import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const DeviceHandoverForm = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    companyName: 'স্পিড নেট খুলনা (Speed Net Khulna)',
    employeeName: '',
    employeeId: '',
    designation: '',
    date: moment().format('DD/MM/YYYY'),
    deviceType: 'mobile',
    model: '',
    serialNumber: '',
    condition: 'ভালো (Good)',
    accessories: { charger: false, cable: false, cover: false, others: '' },
    signerName: user?.full_name || '',
    signerDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
  });

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (name.startsWith('accessory_')) {
      const key = name.replace('accessory_', '');
      setFormData((prev) => ({ ...prev, accessories: { ...prev.accessories, [key]: type === 'checkbox' ? checked : value } }));
      return;
    }
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      companyName: 'স্পিড নেট খুলনা (Speed Net Khulna)',
      employeeName: '', employeeId: '', designation: '',
      date: moment().format('DD/MM/YYYY'),
      deviceType: 'mobile', model: '', serialNumber: '',
      condition: 'ভালো (Good)',
      accessories: { charger: false, cable: false, cover: false, others: '' },
      signerName: user?.full_name || '',
      signerDesignation: user?.role || 'ব্যবস্থাপনা কর্তৃপক্ষ',
    });
  };

  const accessoryList = [
    { key: 'charger', label: 'চার্জার / Charger' },
    { key: 'cable', label: 'ক্যাবল / Cable' },
    { key: 'cover', label: 'কভার / Cover' },
  ];

  const deviceLabel = formData.deviceType === 'mobile' ? 'মোবাইল ফোন' : 'ল্যাপটপ / কম্পিউটার';

  const FieldRow = ({ label, value }) => (
    <div style={{ display: 'flex', alignItems: 'baseline', marginBottom: '10px', fontSize: '14px', lineHeight: 1.7 }}>
      <span style={{ fontWeight: 700, minWidth: '200px', color: '#1e293b' }}>{label}</span>
      <span style={{ borderBottom: '1px solid #94a3b8', flex: 1, paddingBottom: '2px', color: '#334155', minHeight: '20px' }}>
        {value}
      </span>
    </div>
  );

  return (
    <div className="appointment-generator-wrapper d-flex" style={{ minHeight: 'calc(100vh - 70px)', background: '#f4f6f9' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');
        .admin-sidebar-form {
          width: 380px; min-width: 320px; background: #0d1f3c; color: #e0e8f5;
          padding: 16px; overflow-y: auto; max-height: calc(100vh - 70px);
          border-right: 3px solid #0891b2;
        }
        .admin-sidebar-form .sec { background: rgba(22,45,80,0.6); border: 1px solid #2a4a7a; border-radius: 8px; margin-bottom: 14px; overflow: hidden; }
        .admin-sidebar-form .sec-title { background: #162d50; padding: 8px 12px; font-size: 11px; font-weight: 700; color: #22d3ee; text-transform: uppercase; border-bottom: 1px solid #2a4a7a; }
        .admin-sidebar-form .sec-body { padding: 10px; }
        .admin-sidebar-form label { font-size: 10px; color: #8ab0d8; text-transform: uppercase; font-weight: 600; margin-bottom: 4px; display: block; }
        .admin-sidebar-form input, .admin-sidebar-form select { width: 100%; background: #162d50; border: 1px solid #2a4a7a; border-radius: 4px; color: #fff; padding: 6px 10px; font-size: 12px; margin-bottom: 8px; }
        .preview-pane { flex: 1; padding: 24px; overflow-y: auto; background: #e2e8f0; }
        .letter-page {
          width: 210mm; min-height: 297mm; margin: 0 auto; background: #ffffff;
          box-shadow: 0 10px 30px rgba(0,0,0,0.1); padding: 16mm 20mm; box-sizing: border-box;
          font-family: 'Hind Siliguri', 'Inter', sans-serif; color: #1e293b;
          position: relative; display: flex; flex-direction: column;
        }
        .section-heading {
          font-weight: 800; font-size: '15px'; color: #0e7490;
          border-left: 3px solid #0891b2; padding-left: 10px;
          margin: 18px 0 12px; text-transform: uppercase; font-size: 13px; letter-spacing: 0.5px;
        }
        .rules-list { padding-left: 22px; margin: 0; font-size: 14px; line-height: 2; color: #334155; }
        .signature-row { display: grid; grid-template-columns: 1fr 1fr; gap: 30px; margin-top: 28px; }
        .sig-box { text-align: center; font-size: 13px; }
        .sig-line { border-bottom: 1.5px solid #1e293b; height: 50px; width: 100%; margin-bottom: 8px; }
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
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #164e63 0%, #083344 100%)', borderRadius: '8px', border: '1px solid #0891b2' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-tablet-alt me-2" style={{ color: '#22d3ee' }}></i>Device Handover Form
          </h5>
        </div>
        <button className="btn w-100 fw-bold mb-2 shadow-sm" style={{ background: '#0891b2', color: '#fff' }} onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>Print / Save as PDF
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>Reset
        </button>
        <div className="sec">
          <div className="sec-title">Employee Info</div>
          <div className="sec-body">
            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />
            <label>Employee ID</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} placeholder="SN-1004" />
            <label>Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />
            <label>Date</label>
            <input name="date" value={formData.date} onChange={handleChange} />
          </div>
        </div>
        <div className="sec">
          <div className="sec-title">Device Info</div>
          <div className="sec-body">
            <label>Device Type</label>
            <select name="deviceType" value={formData.deviceType} onChange={handleChange}>
              <option value="mobile">Mobile Phone</option>
              <option value="laptop">Laptop / Computer</option>
              <option value="router">Router / Network Device</option>
              <option value="tablet">Tablet</option>
            </select>
            <label>Model</label>
            <input name="model" value={formData.model} onChange={handleChange} placeholder="e.g. Samsung Galaxy A54" />
            <label>Serial / IMEI Number</label>
            <input name="serialNumber" value={formData.serialNumber} onChange={handleChange} />
            <label>Device Condition</label>
            <select name="condition" value={formData.condition} onChange={handleChange}>
              <option value="ভালো (Good)">ভালো (Good)</option>
              <option value="গড় (Average)">গড় (Average)</option>
              <option value="মেরামত প্রয়োজন">মেরামত প্রয়োজন</option>
            </select>
            <label>Accessories</label>
            {accessoryList.map((item) => (
              <div key={item.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', fontSize: '12px', color: '#e0e8f5' }}>
                <input type="checkbox" name={`accessory_${item.key}`} checked={Boolean(formData.accessories[item.key])} onChange={handleChange} style={{ width: '14px', height: '14px', margin: 0 }} />
                <span>{item.label}</span>
              </div>
            ))}
            <input name="accessory_others" value={formData.accessories.others} onChange={handleChange} placeholder="Other accessories" />
          </div>
        </div>
        <div className="sec">
          <div className="sec-title">Authorizer</div>
          <div className="sec-body">
            <label>Authorizer Name</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />
            <label>Designation</label>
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #0891b2', paddingBottom: '14px', marginBottom: '16px' }}>
              <BrandLogo alt="Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
              <div style={{ textAlign: 'right', fontSize: '13px', color: '#475569', lineHeight: 1.8 }}>
                <div><strong>তারিখ:</strong> {formData.date}</div>
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>Device Handover Record</div>
              </div>
            </div>

            <div style={{ textAlign: 'center', fontSize: '24px', fontWeight: 800, color: '#1e293b' }}>প্রাতিষ্ঠানিক ডিভাইস হস্তান্তর ফর্ম</div>
            <div style={{ textAlign: 'center', fontSize: '12px', fontWeight: 700, color: '#0891b2', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: '16px' }}>
              Corporate Device Handover & Acceptance Form
            </div>

            {/* Section 1 */}
            <div className="section-heading">১. সাধারণ তথ্য / General Information</div>
            <FieldRow label="প্রতিষ্ঠানের নাম:" value={formData.companyName} />
            <FieldRow label="কর্মীর নাম:" value={formData.employeeName || '____________________________________________'} />
            <FieldRow label="কর্মী আইডি:" value={formData.employeeId || '______________'} />
            <FieldRow label="পদবী:" value={formData.designation || '____________________________________________'} />
            <FieldRow label="হস্তান্তরের তারিখ:" value={formData.date} />

            {/* Section 2 */}
            <div className="section-heading">২. ডিভাইসের বিবরণ / Device Details</div>
            <FieldRow label="ডিভাইসের ধরন:" value={deviceLabel} />
            <FieldRow label="মডেল:" value={formData.model || '____________________________________________'} />
            <FieldRow label="সিরিয়াল / IMEI নম্বর:" value={formData.serialNumber || '____________________________________________'} />
            <FieldRow label="ডিভাইসের অবস্থা:" value={formData.condition} />
            <FieldRow label="সাথে প্রাপ্ত এক্সেসরিজ:" value={[
              formData.accessories.charger ? 'চার্জার' : '',
              formData.accessories.cable ? 'ক্যাবল' : '',
              formData.accessories.cover ? 'কভার' : '',
              formData.accessories.others || '',
            ].filter(Boolean).join(' | ') || '________________________'} />

            {/* Section 3 */}
            <div className="section-heading">৩. নিয়মাবলি ও শর্তাবলী / Terms & Conditions</div>
            <ul className="rules-list">
              <li>ডিভাইসটি শুধুমাত্র অফিসিয়াল কাজের জন্য ব্যবহৃত হবে।</li>
              <li>রক্ষণাবেক্ষণের সম্পূর্ণ দায়িত্ব গ্রহণকারী কর্মীর।</li>
              <li>অবহেলায় ডিভাইস নষ্ট বা হারিয়ে গেলে নির্ধারিত ক্ষতিপূরণ দিতে হবে।</li>
              <li>চাকরি ছাড়ার সময় বা কর্তৃপক্ষের চাহিদামতে ডিভাইস ফেরত দিতে হবে।</li>
            </ul>

            {/* Section 4 — Signatures */}
            <div className="section-heading" style={{ marginTop: '20px' }}>৪. স্বাক্ষর / Signatures</div>
            <div className="signature-row">
              <div className="sig-box">
                <div className="sig-line"></div>
                <div style={{ fontWeight: 700 }}>{formData.employeeName || 'কর্মীর নাম'}</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>ডিভাইস গ্রহণকারী কর্মীর স্বাক্ষর</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>তারিখ: {formData.date}</div>
              </div>
              <div className="sig-box">
                <div className="sig-line"></div>
                <div style={{ fontWeight: 700 }}>{formData.signerName || '__________________'}</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>{formData.signerDesignation}</div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>স্পিড নেট খুলনা</div>
              </div>
            </div>

            <div style={{ marginTop: 'auto', paddingTop: '16px', textAlign: 'center', fontSize: '11px', color: '#94a3b8', borderTop: '1px solid #e2e8f0' }}>
              Speed Net Khulna | info@speednetkhulna.com | www.speednetkhulna.com
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DeviceHandoverForm;
