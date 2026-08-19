import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const EmployeeIssueSuggestionForm = () => {
  const [formData, setFormData] = useState({
    date: moment().format('DD/MM/YYYY'),
    department: '',
    employeeName: '',
    designation: '',
    categories: {
      technical: false,
      interDept: false,
      officeEnv: false,
      clientService: false,
      policy: false,
      other: false,
    },
    issueDescription: '',
    suggestion: '',
  });

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (name.startsWith('category_')) {
      const key = name.replace('category_', '');
      setFormData((prev) => ({ ...prev, categories: { ...prev.categories, [key]: checked } }));
      return;
    }
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      date: moment().format('DD/MM/YYYY'),
      department: '',
      employeeName: '',
      designation: '',
      categories: { technical: false, interDept: false, officeEnv: false, clientService: false, policy: false, other: false },
      issueDescription: '',
      suggestion: '',
    });
  };

  const categoryOptions = [
    { key: 'technical', label: 'কাজের সমস্যা / টেকনিক্যাল বাধা', icon: '⚙️' },
    { key: 'interDept', label: 'আন্তঃবিভাগীয় সমন্বয়', icon: '🔗' },
    { key: 'officeEnv', label: 'অফিস পরিবেশ / অ্যাডমিন', icon: '🏢' },
    { key: 'clientService', label: 'ক্লায়েন্ট / সার্ভিস ইস্যু', icon: '👤' },
    { key: 'policy', label: 'পলিসি / প্রাতিষ্ঠানিক পরামর্শ', icon: '📋' },
    { key: 'other', label: 'অন্যান্য (Others)', icon: '📌' },
  ];

  return (
    <div className="appointment-generator-wrapper d-flex" style={{ minHeight: 'calc(100vh - 70px)', background: '#f4f6f9' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');
        .admin-sidebar-form {
          width: 380px; min-width: 320px; background: #0d1f3c; color: #e0e8f5;
          padding: 16px; overflow-y: auto; max-height: calc(100vh - 70px);
          border-right: 3px solid #8b5cf6;
        }
        .admin-sidebar-form .sec { background: rgba(22,45,80,0.6); border: 1px solid #2a4a7a; border-radius: 8px; margin-bottom: 14px; overflow: hidden; }
        .admin-sidebar-form .sec-title { background: #162d50; padding: 8px 12px; font-size: 11px; font-weight: 700; color: #a78bfa; text-transform: uppercase; border-bottom: 1px solid #2a4a7a; }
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
        .cat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
        .cat-item {
          display: flex; align-items: center; gap: 10px; font-size: 14px;
          padding: 8px 12px; border: 1px solid #e2e8f0; border-radius: 6px;
          background: #f8fafc;
        }
        .cat-item.checked { background: #ede9fe; border-color: #8b5cf6; }
        .answer-box {
          border: 1px solid #e2e8f0; min-height: 100px; padding: 10px 12px;
          font-size: 14px; line-height: 1.85; margin-top: 8px; white-space: pre-wrap;
          color: #475569; border-radius: 4px;
        }
        @media print {
          body { background: white !important; padding: 0 !important; }
          .admin-sidebar-form, .no-print { display: none !important; }
          .preview-pane { padding: 0 !important; background: transparent !important; }
          .letter-page { box-shadow: none !important; border: none !important; width: 100% !important; margin: 0 !important; padding: 10mm !important; }
          @page { size: A4 portrait; margin: 8mm; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      {/* Sidebar */}
      <div className="admin-sidebar-form no-print">
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #4c1d95 0%, #2e1065 100%)', borderRadius: '8px', border: '1px solid #8b5cf6' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-comment-dots me-2" style={{ color: '#a78bfa' }}></i>সমস্যা ও পরামর্শ ফর্ম
          </h5>
        </div>
        <button className="btn w-100 fw-bold mb-2 shadow-sm" style={{ background: '#7c3aed', color: '#fff' }} onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>প্রিন্ট / PDF সেভ করুন
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>রিসেট
        </button>
        <div className="sec">
          <div className="sec-title">ফর্মের তথ্য</div>
          <div className="sec-body">
            <label>তারিখ</label>
            <input name="date" value={formData.date} onChange={handleChange} />
            <label>বিভাগ / Department</label>
            <input name="department" value={formData.department} onChange={handleChange} />
            <label>নাম (অপশনাল)</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />
            <label>পদবী</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />
            <label>বিষয়ের ধরন (Category)</label>
            {categoryOptions.map((item) => (
              <div key={item.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', fontSize: '12px', color: '#e0e8f5' }}>
                <input type="checkbox" name={`category_${item.key}`} checked={formData.categories[item.key]} onChange={handleChange} style={{ width: '14px', height: '14px', margin: 0 }} />
                <span>{item.icon} {item.label}</span>
              </div>
            ))}
            <label>সমস্যার বিবরণ</label>
            <textarea name="issueDescription" value={formData.issueDescription} onChange={handleChange} rows={5} />
            <label>প্রস্তাবিত সমাধান</label>
            <textarea name="suggestion" value={formData.suggestion} onChange={handleChange} rows={5} />
          </div>
        </div>
      </div>

      {/* Preview */}
      <div className="preview-pane">
        <div className="letter-page">
          <BrandLogo alt="watermark" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: '420px', opacity: '0.04', zIndex: 0, pointerEvents: 'none' }} />
          <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #7c3aed', paddingBottom: '14px', marginBottom: '16px' }}>
              <BrandLogo alt="Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
              <div style={{ textAlign: 'right', fontSize: '13px', color: '#475569', lineHeight: 1.8 }}>
                <div><strong>তারিখ:</strong> {formData.date}</div>
                <div><strong>বিভাগ:</strong> {formData.department || '—'}</div>
              </div>
            </div>

            <div style={{ textAlign: 'center', fontSize: '24px', fontWeight: 800, color: '#1e293b' }}>কর্মীদের সমস্যা ও পরামর্শ ফর্ম</div>
            <div style={{ textAlign: 'center', fontSize: '12px', fontWeight: 700, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: '16px' }}>
              Employee Issue & Suggestion Form
            </div>

            {/* Meta */}
            <div style={{ display: 'flex', gap: '24px', fontSize: '14px', lineHeight: 1.85, marginBottom: '16px', background: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: '8px', padding: '10px 14px' }}>
              <div><strong>নাম:</strong> {formData.employeeName || '(অপশনাল)'}</div>
              <div><strong>পদবী:</strong> {formData.designation || '—'}</div>
            </div>

            {/* Categories */}
            <div style={{ fontWeight: 800, fontSize: '14px', color: '#1e293b', borderLeft: '3px solid #7c3aed', paddingLeft: '10px', marginBottom: '8px' }}>
              ১. বিষয়ের ধরন নির্বাচন করুন (Select Category):
            </div>
            <div className="cat-grid">
              {categoryOptions.map((item) => (
                <div key={item.key} className={`cat-item${formData.categories[item.key] ? ' checked' : ''}`}>
                  <input type="checkbox" checked={Boolean(formData.categories[item.key])} readOnly style={{ width: '16px', height: '16px', margin: 0 }} />
                  <span>{item.icon} {item.label}</span>
                </div>
              ))}
            </div>

            {/* Sections */}
            <div style={{ marginTop: '18px', fontWeight: 800, fontSize: '14px', color: '#1e293b', borderLeft: '3px solid #7c3aed', paddingLeft: '10px', marginBottom: '8px' }}>
              ২. বর্তমান সমস্যা বা চ্যালেঞ্জের বিবরণ (Describe Issue):
            </div>
            <div className="answer-box">{formData.issueDescription || 'এখানে সমস্যার বিস্তারিত বিবরণ লিখুন...'}</div>

            <div style={{ marginTop: '18px', fontWeight: 800, fontSize: '14px', color: '#1e293b', borderLeft: '3px solid #7c3aed', paddingLeft: '10px', marginBottom: '8px' }}>
              ৩. সমস্যা সমাধানের প্রস্তাবিত পরামর্শ (Proposed Solution):
            </div>
            <div className="answer-box">{formData.suggestion || 'এখানে আপনার পরামর্শ লিখুন...'}</div>

            <div style={{ marginTop: '16px', padding: '10px 14px', background: '#faf5ff', borderRadius: '8px', fontSize: '13px', color: '#6d28d9', fontWeight: 600, fontStyle: 'italic' }}>
              💡 নোট: এটি একটি গোপনীয়/উন্মুক্ত মতামত ফর্ম। মিটিং শুরুর আগেই পূরণ করে নির্ধারিত বক্সে জমা দিন।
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

export default EmployeeIssueSuggestionForm;
