import React, { useState, useMemo, useEffect } from 'react';
import moment from 'moment';
import { useLocation } from 'react-router-dom';
import { getEmployees } from '../services/employeeService';
import { saveAppointmentLetter, getMyAppointmentLetters, getAppointmentLetterById, updateAppointmentLetter, deleteAppointmentLetter } from '../services/appointmentLetterService';
import html2canvas from 'html2canvas';

const isSuperAdminRole = (role) => {
  const r = String(role || '').trim().toLowerCase();
  return r === 'super admin' || r === 'superadmin';
};

const bnDate = (v) => {
  if (!v) return '';
  const m = moment(v, 'DD/MM/YYYY', true);
  if (!m.isValid()) return String(v);
  const parts = m.toDate().toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' }).split(' ');
  return parts.length === 3 ? `${parts[0]} ${parts[1]}, ${parts[2]}` : parts.join(' ');
};

const NocGenerator = () => {
  const location = useLocation();
  const initialData = location.state || {};

  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const isSuperAdmin = isSuperAdminRole(user?.role);
  const hasPermission = (perm) => {
    if (isSuperAdmin) return true;
    return Boolean(
      user?.all_access ||
      user?.permissions?.all_access ||
      user?.permissions?.[perm] ||
      user?.[perm]
    );
  };
  const canAccess = hasPermission('appointment_letters.generate') || hasPermission('p_appointment_letter');

  const [formData, setFormData] = useState({
    refno: initialData.refno || '042',
    year: moment().year().toString(),
    date: moment().format('DD/MM/YYYY'),
    name: initialData.full_name || initialData.name || '',
    gender: '',
    empid: initialData.employee_id || '',
    designation: initialData.designation || '',
    joining: initialData.joining_date ? moment(initialData.joining_date).format('DD/MM/YYYY') : '',
    signername: '',
    signerdesignation: '',
    signerdate: moment().format('DD/MM/YYYY'),
  });

  const [employees, setEmployees] = useState([]);
  const [selectedEmployeeSearch, setSelectedEmployeeSearch] = useState('');
  const [savedLetters, setSavedLetters] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');

  useEffect(() => {
    const loadEmployees = async () => {
      try {
        const data = await getEmployees();
        setEmployees(data);
      } catch {
        // silent fallback
      }
    };
    loadEmployees();
  }, []);

  if (!canAccess) {
    return (
      <div className="container-fluid p-3">
        <div className="alert alert-danger mb-0">NOC জেনারেট করতে অনুমতি নেই। (Permission: appointment_letters.generate)</div>
      </div>
    );
  }

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const genderPrefix = formData.gender === 'পুরুষ' ? 'জনাব' : formData.gender === 'মহিলা' ? 'জনাবা' : 'জনাব/জনাবা';

  const handleReset = () => {
    setFormData({
      refno: '042',
      year: moment().year().toString(),
      date: moment().format('DD/MM/YYYY'),
      name: '',
      gender: '',
      empid: '',
      designation: '',
      joining: '',
      signername: '',
      signerdesignation: '',
      signerdate: moment().format('DD/MM/YYYY'),
    });
  };

  const handleSave = async () => {
    const previewEl = document.querySelector('.preview-pane .letter-page');
    if (!previewEl) return;
    try {
      const canvas = await html2canvas(previewEl, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
      const link = document.createElement('a');
      link.download = `noc-${formData.name || 'letter'}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      console.error('Save failed:', err);
    }
  };

  const handleSaveToServer = async () => {
    try {
      const payload = {
        employee_name: formData.name,
        employee_id: formData.empid,
        letter_type: 'noc',
        form_data: formData,
      };
      if (editingId) {
        await updateAppointmentLetter(editingId, payload);
        setSaveMsg('আপডেট সফল হয়েছে!');
      } else {
        await saveAppointmentLetter(payload);
        setSaveMsg('সেভ সফল হয়েছে!');
      }
      setTimeout(() => setSaveMsg(''), 3000);
    } catch (err) {
      console.error('Save to server failed:', err);
      setSaveMsg('সেভ ব্যর্থ হয়েছে!');
      setTimeout(() => setSaveMsg(''), 3000);
    }
  };

  const loadMyLetters = async () => {
    try {
      const data = await getMyAppointmentLetters();
      setSavedLetters((data || []).filter((l) => l.letter_type === 'noc'));
      setShowEditModal(true);
    } catch (err) {
      console.error('Load NOC letters failed:', err);
    }
  };

  const handleLoadLetter = async (id) => {
    try {
      const letter = await getAppointmentLetterById(id);
      if (letter?.form_data) {
        setFormData(letter.form_data);
        setEditingId(letter.id);
        setShowEditModal(false);
        setSaveMsg('লেটার লোড হয়েছে — এডিট মোডে');
        setTimeout(() => setSaveMsg(''), 3000);
      }
    } catch (err) {
      console.error('Load NOC letter failed:', err);
    }
  };

  const handleDeleteLetter = async (id) => {
    if (!window.confirm('আপনি কি এই লেটারটি ডিলিট করতে চান?')) return;
    try {
      await deleteAppointmentLetter(id);
      setSavedLetters(prev => prev.filter(l => l.id !== id));
      if (editingId === id) setEditingId(null);
    } catch (err) {
      console.error('Delete NOC letter failed:', err);
    }
  };

  const handleNewLetter = () => {
    setEditingId(null);
    handleReset();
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

        .admin-sidebar-form select option {
          background: #162d50;
        }

        .preview-pane {
          flex: 1;
          padding: 24px;
          overflow-y: auto;
          max-height: calc(100vh - 70px);
          background: #b8b8b8;
        }

        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;700&family=Noto+Serif+Bengali:wght@400;700&display=swap');

        .letter-page {
          width: 210mm;
          min-height: 297mm;
          margin: 0 auto;
          background: #fff;
          padding: 0.45in 0.45in 0.55in;
          font-family: 'Kalpurush', 'Noto Serif Bengali', 'Hind Siliguri', 'Noto Sans Bengali', 'SolaimanLipi', 'Vrinda', serif;
          font-size: 11pt;
          line-height: 1.7;
          color: #000;
          box-shadow: 0 0 15px rgba(0,0,0,0.2);
        }

        .dyn-val {
          color: #c0392b;
          font-weight: 700;
        }

        .hdr-left { background: #1a3a6b; width: 19%; padding: 8px 10px; vertical-align: middle; }
        .hdr-center { background: #1a3a6b; padding: 8px 6px; vertical-align: middle; text-align: center; }
        .hdr-right { background: #c0392b; width: 19%; padding: 8px 10px; vertical-align: middle; text-align: center; }
        .hdr-brand { font-size: 15pt; font-weight: 700; color: #fff; display: block; line-height: 1.2; }
        .hdr-brand-sub { font-size: 9pt; color: #fff; display: block; line-height: 1.2; }
        .hdr-co-bn { font-size: 13pt; font-weight: 700; color: #fff; display: block; line-height: 1.3; }
        .hdr-co-addr { font-size: 9pt; color: #fff; display: block; line-height: 1.4; }
        .hdr-noc { font-size: 12.5pt; font-weight: 700; color: #fff; display: block; line-height: 1.3; }
        .hdr-noc-en { font-size: 8pt; color: #fff; display: block; line-height: 1.4; }
        .hdr-rule { height: 0; border: 0; border-top: 5px solid #c0392b; margin: 0 0 5px; }

        .info-bar td { font-size: 9pt; color: #555; padding: 2px 0; }
        .ref-bar { background: #d6e4f7; margin: 5px 0 4px; }
        .ref-bar td { padding: 4px 10px; font-size: 10pt; }

        .noc-title {
          text-align: center;
          margin: 14px 0 6px;
          font-size: 15pt;
          font-weight: 700;
          color: #1a3a6b;
          line-height: 1.4;
        }
        .noc-subtitle {
          text-align: center;
          margin: 0 0 10px;
          font-size: 10.5pt;
          font-weight: 600;
          color: #444;
        }
        .for-whom {
          margin: 10px 0 4px;
          font-weight: 700;
          font-size: 11pt;
        }
        .noc-body p {
          text-align: justify;
          margin: 8px 0;
        }

        .sig-block { margin-top: 30px; }
        .sig-title { font-weight: 700; font-size: 11pt; color: #1a3a6b; margin: 0 0 4px; }
        .sig-en { font-size: 9.5pt; color: #555; margin: 0 0 14px; }
        .sig-line { border-top: 1.5px solid #000; width: 200px; margin: 30px 0 8px; }

        .footer { margin-top: 14px; border-top: 2px solid #c0392b; padding-top: 5px; font-size: 9pt; color: #555; display: flex; justify-content: space-between; }

        @media print {
          html, body {
            background: #fff !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            color-adjust: exact !important;
          }

          .admin-sidebar-form, .no-print, nav, header, button, .app-sidebar, .sidebar, .sidebar-toggle, .btn-hamburger, .hamburger, .navbar, [class*="sidebar"], [class*="toggle"], [class*="navbar"] {
            display: none !important;
            visibility: hidden !important;
          }

          .preview-pane {
            padding: 0 !important;
            margin: 0 !important;
            background: #fff !important;
            overflow: visible !important;
            max-height: none !important;
            height: auto !important;
          }

          .letter-page {
            box-shadow: none !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            background: #fff !important;
          }

          .ref-bar, .noc-title, .noc-subtitle, p, table {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }

          @page {
            size: A4 portrait;
            margin: 10mm 12mm;
          }
        }
      `}</style>

      {/* Form Sidebar */}
      <div className="admin-sidebar-form no-print">
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #1a3a6b 0%, #0d1f3c 100%)', borderRadius: '8px', border: '1px solid #2a4a7a' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px', letterSpacing: '0.5px' }}>
            <i className="fas fa-file-circle-check text-danger me-2"></i>অনাপত্তি সনদ (NOC) জেনারেটর
          </h5>
        </div>

        <button className="btn btn-danger w-100 fw-bold mb-3 shadow-sm" onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>প্রিন্ট
        </button>
        <button className="btn btn-success w-100 fw-bold mb-3 shadow-sm" onClick={handleSave}>
          <i className="fas fa-download me-2"></i>Save as Image
        </button>

        <div className="d-flex gap-2 mb-3">
          <button className="btn btn-primary fw-bold shadow-sm flex-fill" onClick={handleSaveToServer}>
            <i className="fas fa-save me-1"></i>{editingId ? 'আপডেট' : 'সেভ'}
          </button>
          <button className="btn btn-warning fw-bold shadow-sm flex-fill" onClick={loadMyLetters}>
            <i className="fas fa-edit me-1"></i>এডিট
          </button>
        </div>
        {editingId && (
          <button className="btn btn-outline-light w-100 mb-3 shadow-sm" onClick={handleNewLetter} style={{ fontSize: '12px' }}>
            <i className="fas fa-plus me-1"></i>নতুন লেটার
          </button>
        )}
        {saveMsg && <div className="alert alert-info py-1 px-2 mb-2" style={{ fontSize: '12px' }}>{saveMsg}</div>}

        {/* Reference */}
        <div className="sec">
          <div className="sec-title"><i className="fas fa-calendar-alt me-1"></i> Reference &amp; Date</div>
          <div className="sec-body">
            <div className="row g-2">
              <div className="col-6">
                <label>Ref No</label>
                <input type="text" name="refno" value={formData.refno} onChange={handleChange} placeholder="042" />
              </div>
              <div className="col-6">
                <label>Year</label>
                <input type="text" name="year" value={formData.year} onChange={handleChange} placeholder="2026" />
              </div>
            </div>
            <label>Issue Date</label>
            <input type="text" name="date" value={formData.date} onChange={handleChange} placeholder="DD/MM/YYYY" />
          </div>
        </div>

        {/* Employee Details */}
        <div className="sec">
          <div className="sec-title"><i className="fas fa-user me-1"></i> Employee Information</div>
          <div className="sec-body">
            <label>কর্মী নির্বাচন করুন</label>
            <input
              type="text"
              list="emp-list-noc"
              placeholder="নাম বা ID দিয়ে সার্চ করুন..."
              value={selectedEmployeeSearch}
              onChange={(e) => {
                setSelectedEmployeeSearch(e.target.value);
                const found = employees.find(
                  emp => emp.full_name === e.target.value || emp.employee_id === e.target.value
                );
                if (found) {
                  setFormData(prev => ({
                    ...prev,
                    name: found.full_name || '',
                    empid: found.employee_id || '',
                    designation: found.designation || '',
                    joining: found.joining_date ? moment(found.joining_date).format('DD/MM/YYYY') : prev.joining,
                  }));
                  setSelectedEmployeeSearch('');
                }
              }}
            />
            <datalist id="emp-list-noc">
              {employees.map(emp => (
                <option key={emp.id} value={emp.full_name}>{emp.employee_id}</option>
              ))}
            </datalist>
            <label>কর্মীর নাম (Name)</label>
            <input type="text" name="name" value={formData.name} onChange={handleChange} placeholder="নাম লিখুন" />
            <label>লিঙ্গ (Gender)</label>
            <select name="gender" value={formData.gender} onChange={handleChange}>
              <option value="">জনাব/জনাবা</option>
              <option value="পুরুষ">পুরুষ (জনাব)</option>
              <option value="মহিলা">মহিলা (জনাবা)</option>
            </select>
            <div className="row g-2">
              <div className="col-6">
                <label>Employee ID</label>
                <input type="text" name="empid" value={formData.empid} onChange={handleChange} placeholder="SN-2024-001" />
              </div>
              <div className="col-6">
                <label>Joining Date</label>
                <input type="text" name="joining" value={formData.joining} onChange={handleChange} placeholder="DD/MM/YYYY" />
              </div>
            </div>
            <label>Designation</label>
            <input type="text" name="designation" value={formData.designation} onChange={handleChange} placeholder="পদবী" />
          </div>
        </div>

        {/* Signatory */}
        <div className="sec">
          <div className="sec-title"><i className="fas fa-pen-nib me-1"></i> Authorized Signatory</div>
          <div className="sec-body">
            <label>নাম (Name)</label>
            <input type="text" name="signername" value={formData.signername} onChange={handleChange} placeholder="স্বাক্ষরকারীর নাম" />
            <label>পদবী (Designation)</label>
            <input type="text" name="signerdesignation" value={formData.signerdesignation} onChange={handleChange} placeholder="পদবী" />
            <label>তারিখ (Date)</label>
            <input type="text" name="signerdate" value={formData.signerdate} onChange={handleChange} placeholder="DD/MM/YYYY" />
          </div>
        </div>

        <button className="btn btn-outline-secondary w-100 btn-sm text-light mb-3" onClick={handleReset}>
          <i className="fas fa-undo me-1"></i> Form Reset
        </button>
      </div>

      {showEditModal && (
        <div className="no-print" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: '12px', width: '90%', maxWidth: '600px', maxHeight: '80vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div className="d-flex justify-content-between align-items-center p-3" style={{ background: '#0d1f3c', color: '#fff' }}>
              <h6 className="m-0 fw-bold"><i className="fas fa-edit me-2"></i>আমার সেভ করা NOC</h6>
              <button className="btn btn-sm btn-outline-light" onClick={() => setShowEditModal(false)}><i className="fas fa-times"></i></button>
            </div>
            <div style={{ overflowY: 'auto', padding: '12px' }}>
              {savedLetters.length === 0 ? (
                <p className="text-muted text-center py-4">কোনো সেভ করা NOC নেই।</p>
              ) : (
                <table className="table table-hover table-sm mb-0" style={{ fontSize: '12px' }}>
                  <thead>
                    <tr><th>নাম</th><th>কর্মী আইডি</th><th>তারিখ</th><th>অ্যাকশন</th></tr>
                  </thead>
                  <tbody>
                    {savedLetters.map(letter => (
                      <tr key={letter.id} style={{ cursor: 'pointer' }} onClick={() => handleLoadLetter(letter.id)}>
                        <td>{letter.employee_name || '-'}</td>
                        <td>{letter.employee_id || '-'}</td>
                        <td>{letter.updated_at ? new Date(letter.updated_at).toLocaleDateString('bn-BD') : '-'}</td>
                        <td>
                          <button className="btn btn-sm btn-outline-primary me-1 py-0" onClick={(e) => { e.stopPropagation(); handleLoadLetter(letter.id); }}><i className="fas fa-edit"></i></button>
                          <button className="btn btn-sm btn-outline-danger py-0" onClick={(e) => { e.stopPropagation(); handleDeleteLetter(letter.id); }}><i className="fas fa-trash"></i></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Preview Pane */}
      <div className="preview-pane">
        <div className="letter-page">
          {/* Header */}
          <table style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td className="hdr-left" style={{ verticalAlign: 'middle', textAlign: 'center', width: '22%' }}>
                  <img src="/speednet_logo.png" alt="Speed Net" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'block'; }} style={{ height: '70px', maxWidth: '100%', objectFit: 'contain', background: 'transparent', filter: 'brightness(0) invert(1)' }} />
                  <div style={{ display: 'none', color: '#fff', fontWeight: 800, fontSize: '15px', lineHeight: 1.2 }}>
                    Speed Net<br/><span style={{ fontSize: '10px', fontWeight: 600, opacity: 0.85 }}>Khulna</span>
                  </div>
                </td>
                <td className="hdr-center">
                  <span className="hdr-co-bn">স্পিড নেট - ইন্টারনেট সার্ভিস প্রোভাইডার</span>
                  <span className="hdr-co-addr">83/3, গগন বাবু রোড, খুলনা। প্রথম ও দ্বিতীয় তলা।</span>
                </td>
                <td className="hdr-right">
                  <span className="hdr-noc">অনাপত্তি সনদ</span>
                  <span className="hdr-noc-en">NO OBJECTION</span>
                  <span className="hdr-noc-en">CERTIFICATE (NOC)</span>
                </td>
              </tr>
            </tbody>
          </table>
          <hr className="hdr-rule" />

          {/* Info bar */}
          <table className="info-bar" style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td>ঠিকানা: খুলনা, বাংলাদেশ</td>
                <td style={{ textAlign: 'right' }}>ইমেইল: info@speednetkhulna.com | www.speednetkhulna.com</td>
              </tr>
            </tbody>
          </table>

          {/* Reference */}
          <table className="ref-bar" style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td><strong>রেফারেন্স নং: </strong><span className="dyn-val">SN/HR/NOC/{formData.year || '2026'}/{formData.refno || '042'}</span></td>
                <td style={{ textAlign: 'right' }}><strong>তারিখ: </strong><span className="dyn-val">{bnDate(formData.date)}{formData.date ? ' ইং' : ''}</span></td>
              </tr>
            </tbody>
          </table>

          <div className="noc-title">অনাপত্তি সনদ</div>
          <div className="noc-subtitle">(No Objection Certificate - NOC)</div>

          <div className="for-whom">যাহার জন্য প্রযোজ্য</div>

          <div className="noc-body">
            <p>
              এই মর্মে প্রত্যয়ন করা যাচ্ছে যে, <span className="dyn-val">{genderPrefix}</span> <span className="dyn-val">{formData.name || '______________________'}</span>, কর্মী নং <span className="dyn-val">{formData.empid || '________________'}</span>, স্পিড নেট -এ <span className="dyn-val">{formData.designation || '________________'}</span> পদে <span className="dyn-val">{bnDate(formData.joining)}{formData.joining ? ' তারিখ হতে' : ' ______________'}</span> নিয়োজিত আছেন এবং বর্তমানে তিনি অত্র প্রতিষ্ঠানে সুনামের সঙ্গে কর্মরত রয়েছেন।
            </p>
            <p>
              কর্মীর আবেদনের পরিপ্রেক্ষিতে এই অনাপত্তি সনদ প্রদান করা হলো, যা তিনি যেকোনো বৈধ ও প্রয়োজনীয় কাজে সংশ্লিষ্ট কর্তৃপক্ষের নিকট দাখিল করতে পারবেন। স্পিড নেট কর্তৃপক্ষের পক্ষ থেকে এই সনদ ব্যবহার করে ভিসা আবেদন, পাসপোর্ট সংক্রান্ত কার্যক্রম, উচ্চশিক্ষা গ্রহণ, চাকরির আবেদন, বিদেশ ভ্রমণ, অভিবাসন সংক্রান্ত কার্যক্রম, ব্যাংকিং কার্যক্রম অথবা অন্য কোনো বৈধ প্রাতিষ্ঠানিক কাজে অংশগ্রহণের বিষয়ে কোনো আপত্তি নেই।
            </p>
            <p>
              আমাদের জ্ঞান ও বিশ্বাস অনুযায়ী, উক্ত কর্মী অত্র প্রতিষ্ঠানে তাঁর উপর অর্পিত দায়িত্ব সততা, নিষ্ঠা ও পেশাদারিত্বের সঙ্গে পালন করে আসছেন। তাঁর চাকরিকালীন সময়ে তাঁর বিরুদ্ধে কোনো ধরনের অসদাচরণ, শৃঙ্খলাভঙ্গ বা অনৈতিক কর্মকাণ্ডের অভিযোগ আমাদের জানা নেই।
            </p>
            <p>
              এই অনাপত্তি সনদ শুধুমাত্র উল্লিখিত উদ্দেশ্যে প্রদান করা হলো। এই সনদের মাধ্যমে স্পিড নেট কর্তৃপক্ষ কোনো প্রকার আর্থিক দায়বদ্ধতা, জামিনদারি, পৃষ্ঠপোষকতা বা অন্য কোনো নিশ্চয়তা প্রদান করছে না।
            </p>
            <p>
              এই সনদ সংক্রান্ত কোনো তথ্যের সত্যতা যাচাই বা অতিরিক্ত তথ্যের প্রয়োজন হলে, নিম্নস্বাক্ষরকারীর সঙ্গে যোগাযোগ করার জন্য অনুরোধ করা হলো।
            </p>
          </div>

          {/* Signature */}
          <div className="sig-block">
            <p className="sig-title">ধন্যবাদান্তে,</p>
            <p className="sig-title">কর্তৃপক্ষের স্বাক্ষর ও সিল</p>
            <p className="sig-en">Authorized Signatory &amp; Company Seal</p>
            <div className="sig-line"></div>
            <p style={{ margin: '2px 0', fontWeight: 700 }}>নাম: <span className="dyn-val">{formData.signername || '________________________'}</span></p>
            <p style={{ margin: '2px 0', fontWeight: 700 }}>পদবী: <span className="dyn-val">{formData.signerdesignation || '________________________'}</span></p>
            <p style={{ margin: '2px 0', fontWeight: 700 }}>তারিখ: <span className="dyn-val">{bnDate(formData.signerdate)}{formData.signerdate ? ' ইং' : '________________'}</span></p>
          </div>

          <div className="footer">
            <span>Speed Net</span>
            <span>info@speednetkhulna.com | www.speednetkhulna.com</span>
            <span>HR-NOC v1.0</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default NocGenerator;
