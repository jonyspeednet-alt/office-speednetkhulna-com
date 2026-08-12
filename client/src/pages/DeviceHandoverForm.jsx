import React, { useState, useMemo } from 'react';
import moment from 'moment';

const DeviceHandoverForm = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    companyName: 'Speed Net',
    employeeName: '',
    employeeId: '',
    designation: '',
    date: moment().format('DD/MM/YYYY'),
    deviceType: 'mobile',
    model: '',
    serialNumber: '',
    accessories: {
      charger: false,
      cable: false,
      cover: false,
      others: '',
    },
    signerName: '',
    signerDesignation: '',
  });

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;

    if (name.startsWith('accessory_')) {
      const key = name.replace('accessory_', '');
      setFormData((prev) => ({
        ...prev,
        accessories: {
          ...prev.accessories,
          [key]: type === 'checkbox' ? checked : value,
        },
      }));
      return;
    }

    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      companyName: 'Speed Net',
      employeeName: '',
      employeeId: '',
      designation: '',
      date: moment().format('DD/MM/YYYY'),
      deviceType: 'mobile',
      model: '',
      serialNumber: '',
      accessories: {
        charger: false,
        cable: false,
        cover: false,
        others: '',
      },
      signerName: '',
      signerDesignation: '',
    });
  };

  const accessoryList = [
    { key: 'charger', label: 'চার্জার' },
    { key: 'cable', label: 'ক্যাবল' },
    { key: 'cover', label: 'কভার' },
  ];

  const formatDate = (value) => {
    if (!value) return '_______ / _______ / ২০২৬ খ্রিঃ';
    const date = moment(value, ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
    if (!date.isValid()) return value;
    return date.locale('bn').format('DD/MM/YYYY');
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
          min-height: 1123px;
          margin: 0 auto;
          background: #fff;
          color: #111;
          box-shadow: 0 12px 40px rgba(15, 23, 42, 0.12);
          padding: 36px 40px 24px;
          border: 1px solid #dfe7f0;
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }
        .brand {
          text-align: center;
          font-size: 28px;
          font-weight: 800;
          letter-spacing: 0.5px;
          margin-bottom: 8px;
          color: #111;
        }
        .subtitle {
          text-align: center;
          font-size: 14px;
          font-weight: 700;
          color: #111;
        }
        .title {
          text-align: center;
          font-size: 20px;
          font-weight: 800;
          margin: 24px 0 18px;
          color: #111;
        }
        .section-title {
          font-size: 16px;
          font-weight: 700;
          margin: 18px 0 10px;
          color: #111;
        }
        .info-row {
          display: flex;
          justify-content: space-between;
          gap: 18px;
          margin-bottom: 14px;
          flex-wrap: wrap;
        }
        .field {
          font-size: 12px;
          line-height: 1.9;
        }
        .field .label {
          font-weight: 700;
          display: inline-block;
          min-width: 160px;
        }
        .field .value {
          font-weight: 500;
          border-bottom: 1px solid #111;
          display: inline-block;
          min-width: 200px;
          padding-bottom: 1px;
        }
        .device-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px 18px;
          margin-top: 12px;
        }
        .checkbox-line {
          font-size: 12px;
          display: flex;
          align-items: center;
          gap: 6px;
          margin: 4px 0;
        }
        .checkbox-line input {
          width: 14px;
          height: 14px;
          accent-color: #0d1f3c;
          margin: 0;
        }
        .signature-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 30px;
          margin-top: 32px;
          align-items: end;
        }
        .signature-box {
          text-align: center;
          font-size: 12px;
        }
        .signature-line {
          border-bottom: 1.5px solid #111;
          height: 50px;
          width: 100%;
          margin-bottom: 8px;
        }
        .copy-note {
          margin-top: 24px;
          font-size: 12px;
          font-weight: 700;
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
          <div className="sec-title">Device Handover Form</div>
          <div className="sec-body">
            <label>Company Name</label>
            <input name="companyName" value={formData.companyName} onChange={handleChange} />

            <label>Employee Name</label>
            <input name="employeeName" value={formData.employeeName} onChange={handleChange} />

            <label>Employee ID</label>
            <input name="employeeId" value={formData.employeeId} onChange={handleChange} />

            <label>Designation</label>
            <input name="designation" value={formData.designation} onChange={handleChange} />

            <label>Date</label>
            <input name="date" value={formData.date} onChange={handleChange} />

            <label>Device Type</label>
            <select name="deviceType" value={formData.deviceType} onChange={handleChange}>
              <option value="mobile">Mobile</option>
              <option value="laptop">Laptop</option>
            </select>

            <label>Model</label>
            <input name="model" value={formData.model} onChange={handleChange} />

            <label>Serial / IMEI</label>
            <input name="serialNumber" value={formData.serialNumber} onChange={handleChange} />

            <label>Accessories</label>
            {accessoryList.map((item) => (
              <div className="checkbox-line" key={item.key}>
                <input
                  type="checkbox"
                  name={`accessory_${item.key}`}
                  checked={Boolean(formData.accessories[item.key])}
                  onChange={handleChange}
                />
                <span>{item.label}</span>
              </div>
            ))}
            <input
              name="accessory_others"
              value={formData.accessories.others}
              onChange={handleChange}
              placeholder="Other accessories"
            />

            <label>Signer Name</label>
            <input name="signerName" value={formData.signerName} onChange={handleChange} />

            <label>Signer Designation</label>
            <input name="signerDesignation" value={formData.signerDesignation} onChange={handleChange} />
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
          <div className="subtitle">প্রাতিষ্ঠানিক ডিভাইস হস্তান্তর ও গ্রহণ ফর্ম</div>

          <div className="title">১. সাধারণ তথ্য</div>

          <div className="info-row">
            <div className="field"><span className="label">প্রতিষ্ঠানের নাম:</span> <span className="value">{formData.companyName || '________________________'}</span></div>
          </div>

          <div className="field" style={{ marginBottom: '10px' }}>
            <span className="label">কর্মীর নাম ও আইডি:</span>
            <span className="value">{formData.employeeName || '___________________'}</span>
            <span style={{ display: 'inline-block', minWidth: '18px', textAlign: 'center' }}> </span>
            <span className="label">পদবি:</span>
            <span className="value">{formData.designation || '____________________________'}</span>
          </div>

          <div className="field" style={{ marginBottom: '10px' }}>
            <span className="label">তারিখ:</span>
            <span className="value">{formatDate(formData.date)}</span>
          </div>

          <div className="title">২. ডিভাইসের বিবরণ</div>

          <div className="device-grid">
            <div className="field">
              <span className="label">ডিভাইসের ধরন:</span>
              <span className="value">{formData.deviceType === 'mobile' ? 'মোবাইল' : 'ল্যাপটপ'}</span>
            </div>
            <div className="field">
              <span className="label">মডেল:</span>
              <span className="value">{formData.model || '_________________'}</span>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <span className="label">সিরিয়াল/IMEI নম্বর:</span>
              <span className="value" style={{ minWidth: '420px' }}>{formData.serialNumber || '____________________________________'}</span>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <span className="label">সাথে প্রাপ্ত এক্সেসরিজ:</span>
              <span className="value" style={{ minWidth: '420px' }}>
                {[
                  formData.accessories.charger ? 'চার্জার' : '',
                  formData.accessories.cable ? 'ক্যাবল' : '',
                  formData.accessories.cover ? 'কভার' : '',
                  formData.accessories.others ? formData.accessories.others : '',
                ].filter(Boolean).join(' | ') || '________________________'}
              </span>
            </div>
          </div>

          <div className="title">৩. নিয়মাবলি ও শর্তাবলী</div>

          <ul style={{ paddingLeft: '22px', margin: '0', fontSize: '12px', lineHeight: 1.9 }}>
            <li>ডিভাইসটি শুধুমাত্র অফিসিয়াল কাজের জন্য ব্যবহৃত হবে।</li>
            <li>এর রক্ষণাবেক্ষণের সম্পূর্ণ দায়িত্ব কর্মীর ওপর বর্তাবে।</li>
            <li>অবহেলায় ডিভাইস নষ্ট বা হারিয়ে গেলে নির্ধারিত ক্ষতিপূরণ দিতে হবে।</li>
            <li>চাকরি ছাড়ার সময় বা কর্তৃপক্ষের চাহিদামতে ডিভাইসটি ফেরত দিতে হবে।</li>
          </ul>

          <div className="title">৪. স্বাক্ষর</div>

          <div className="signature-row">
            <div className="signature-box">
              <div className="signature-line"></div>
              <div>ডিভাইস গ্রহণকারী কর্মীর স্বাক্ষর</div>
            </div>
            <div className="signature-box">
              <div className="signature-line"></div>
              <div>অথরাইজড অফিসিয়ালের স্বাক্ষর ও সিল</div>
            </div>
          </div>

          <div className="copy-note">
            <div>কর্মীর নাম: {formData.employeeName || '_________________'}</div>
            <div>আইডি: {formData.employeeId || '_________________'}</div>
            <div>স্বাক্ষর গ্রহণের তারিখ: {formatDate(formData.date)}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DeviceHandoverForm;
