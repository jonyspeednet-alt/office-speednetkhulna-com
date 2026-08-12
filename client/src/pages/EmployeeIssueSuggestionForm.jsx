import React, { useState, useMemo } from 'react';
import moment from 'moment';

const EmployeeIssueSuggestionForm = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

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
      setFormData((prev) => ({
        ...prev,
        categories: {
          ...prev.categories,
          [key]: checked,
        },
      }));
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
  };

  const selectedCategories = Object.entries(formData.categories)
    .filter(([, value]) => value)
    .map(([key]) => key);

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
          max-width: 800px;
          min-height: 1100px;
          margin: 0 auto;
          background: #fff;
          color: #111;
          box-shadow: 0 12px 40px rgba(15, 23, 42, 0.12);
          padding: 34px 42px 28px;
          border: 1px solid #dfe7f0;
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }
        .brand {
          text-align: center;
          font-size: 22px;
          font-weight: 800;
          line-height: 1.3;
          margin-bottom: 8px;
        }
        .title-main {
          text-align: center;
          font-size: 20px;
          font-weight: 800;
          margin: 18px 0 16px;
        }
        .sub-title {
          text-align: center;
          font-size: 13px;
          font-weight: 700;
          font-style: italic;
          margin-bottom: 18px;
        }
        .meta {
          font-size: 12px;
          line-height: 1.9;
          margin-bottom: 18px;
        }
        .meta .row {
          display: flex;
          gap: 12px;
          margin-bottom: 6px;
          flex-wrap: wrap;
        }
        .meta strong {
          min-width: 120px;
          display: inline-block;
        }
        .section {
          margin-top: 16px;
        }
        .section h3 {
          font-size: 13px;
          font-weight: 800;
          margin: 0 0 8px;
        }
        .option-row {
          display: flex;
          flex-wrap: wrap;
          gap: 18px 26px;
          margin-top: 8px;
          font-size: 12px;
        }
        .option-item {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 200px;
        }
        .option-item input {
          width: 14px;
          height: 14px;
          margin: 0;
          accent-color: #0d1f3c;
        }
        .answer-box {
          border: 1px solid #111;
          min-height: 92px;
          padding: 8px;
          font-size: 12px;
          line-height: 1.8;
          margin-top: 8px;
          white-space: pre-wrap;
        }
        .note {
          margin-top: 18px;
          font-size: 11px;
          font-weight: 700;
          color: #212529;
          font-style: italic;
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
          <div className="sec-title">Issue & Suggestion Form</div>
          <div className="sec-body">
            <label>Date</label>
            <input name="date" value={formData.date} onChange={handleChange} />

            <label>Department</label>
            <input name="department" value={formData.department} onChange={handleChange} />

            <label>Name (Optional)</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />

            <label>Category</label>
            <div className="option-row" style={{ display: 'grid', gap: '8px' }}>
              <label className="option-item"><input type="checkbox" name="category_technical" checked={formData.categories.technical} onChange={handleChange} /> কাজের সমস্যা / টেকনিক্যাল বাধা</label>
              <label className="option-item"><input type="checkbox" name="category_interDept" checked={formData.categories.interDept} onChange={handleChange} /> আন্তঃবিভাগীয় সমন্বয় (Inter-dept)</label>
              <label className="option-item"><input type="checkbox" name="category_officeEnv" checked={formData.categories.officeEnv} onChange={handleChange} /> অফিস পরিবেশ / অ্যাডমিন</label>
              <label className="option-item"><input type="checkbox" name="category_clientService" checked={formData.categories.clientService} onChange={handleChange} /> ক্লায়েন্ট / সার্ভিস ইস্যু</label>
              <label className="option-item"><input type="checkbox" name="category_policy" checked={formData.categories.policy} onChange={handleChange} /> পলিসি বা প্রাতিষ্ঠানিক পরামর্শ</label>
              <label className="option-item"><input type="checkbox" name="category_other" checked={formData.categories.other} onChange={handleChange} /> অন্যান্য (Others)</label>
            </div>

            <label>Issue Description</label>
            <textarea name="issueDescription" value={formData.issueDescription} onChange={handleChange} rows={6} />

            <label>Proposed Solution</label>
            <textarea name="suggestion" value={formData.suggestion} onChange={handleChange} rows={6} />
          </div>
        </div>

        <div className="d-flex gap-2 mt-2 save-controls">
          <button className="btn btn-primary btn-sm flex-fill" onClick={() => window.print()}>Print / Save PDF</button>
          <button className="btn btn-outline-light btn-sm flex-fill" onClick={handleReset}>Reset</button>
        </div>
      </div>

      <div className="preview-pane">
        <div className="letter-page">
          <div className="brand">স্পিড নেট - ইন্টারনেট সার্ভিস প্রোভাইডার</div>
          <div className="title-main">কর্মীদের সমস্যা ও পরামর্শ ফর্ম</div>
          <div className="sub-title">(Employee Issue &amp; Suggestion Form)</div>

          <div className="meta">
            <div className="row"><strong>তারিখ (Date):</strong> <span>{formData.date || '__________________'}</span></div>
            <div className="row"><strong>বিভাগ (Department):</strong> <span>{formData.department || '__________________'}</span></div>
            <div className="row"><strong>নাম (অপশনাল):</strong> <span>{formData.employeeName || '__________________'}</span></div>
            <div className="row"><strong>পদবী (Designation):</strong> <span>{formData.designation || '__________________'}</span></div>
          </div>

          <div className="section">
            <h3>১. আপনার বিষয়ধরনের ধরন চিহ্নিত করুন (Select Category):</h3>
            <div className="option-row">
              {[
                { key: 'technical', label: 'কাজের সমস্যা / টেকনিক্যাল বাধা' },
                { key: 'interDept', label: 'আন্তঃবিভাগীয় সমন্বয় (Inter-dept)' },
                { key: 'officeEnv', label: 'অফিস পরিবেশ / অ্যাডমিন' },
                { key: 'clientService', label: 'ক্লায়েন্ট / সার্ভিস ইস্যু' },
                { key: 'policy', label: 'পলিসি বা প্রাতিষ্ঠানিক পরামর্শ' },
                { key: 'other', label: 'অন্যান্য (Others)' },
              ].map((item) => (
                <div className="option-item" key={item.key}>
                  <input type="checkbox" checked={Boolean(formData.categories[item.key])} readOnly />
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="section">
            <h3>২. আপনি বর্তমানে কী ধরনের সমস্যা বা চ্যালেঞ্জ ফেস করছেন? (Describe Issue/Problem):</h3>
            <div className="answer-box">{formData.issueDescription || 'বিবরণ লিখুন:'}</div>
          </div>

          <div className="section">
            <h3>৩. এই সমস্যা সমাধানের জন্য আপনার প্রস্তাবিত উপায় বা পরামর্শ (Proposed Solution/Suggestion):</h3>
            <div className="answer-box">{formData.suggestion || 'আপনার পরামর্শ লিখুন:'}</div>
          </div>

          <div className="note">
            💡 নোট: এটি একটি নামবিহীন/উন্মুক্ত মতামত ফর্ম। মিটিং শুরুর আগেই এটি পূরণ করে নির্ধারিত বক্সে জমা দিন।
          </div>
        </div>
      </div>
    </div>
  );
};

export default EmployeeIssueSuggestionForm;
