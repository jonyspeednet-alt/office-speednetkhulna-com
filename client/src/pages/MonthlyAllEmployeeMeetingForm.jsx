import React, { useState, useMemo } from 'react';
import moment from 'moment';
import BrandLogo from '../components/BrandLogo';

const MonthlyAllEmployeeMeetingForm = () => {
  const [formData, setFormData] = useState({
    meetingDate: moment().format('DD/MM/YYYY'),
    meetingTime: '10:30 AM',
    venue: 'স্পিড নেট অফিস, সম্মেলন কক্ষ',
    chairperson: 'ব্যবস্থাপনা পরিচালক / HR প্রধান',
    agenda: '',
    perfSummary: '',
    challenges: '',
    nextPlan: '',
    recognition: '',
    qna: '',
    nextMeeting: '',
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleReset = () => {
    setFormData({
      meetingDate: moment().format('DD/MM/YYYY'),
      meetingTime: '10:30 AM',
      venue: 'স্পিড নেট অফিস, সম্মেলন কক্ষ',
      chairperson: 'ব্যবস্থাপনা পরিচালক / HR প্রধান',
      agenda: '',
      perfSummary: '',
      challenges: '',
      nextPlan: '',
      recognition: '',
      qna: '',
      nextMeeting: '',
    });
  };

  const Section = ({ num, title, content, placeholder }) => (
    <div style={{ marginTop: '18px' }}>
      <div style={{ fontWeight: 800, fontSize: '14px', color: '#1e293b', marginBottom: '8px', borderLeft: '3px solid #3b82f6', paddingLeft: '10px' }}>
        {num}. {title}
      </div>
      <div style={{ border: '1px solid #e2e8f0', minHeight: '80px', padding: '10px 12px', fontSize: '14px', lineHeight: 1.85, whiteSpace: 'pre-wrap', color: '#334155', borderRadius: '4px' }}>
        {content || placeholder}
      </div>
    </div>
  );

  return (
    <div className="appointment-generator-wrapper d-flex" style={{ minHeight: 'calc(100vh - 70px)', background: '#f4f6f9' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');
        .admin-sidebar-form {
          width: 380px; min-width: 320px; background: #0d1f3c; color: #e0e8f5;
          padding: 16px; overflow-y: auto; max-height: calc(100vh - 70px);
          border-right: 3px solid #3b82f6;
        }
        .admin-sidebar-form .sec { background: rgba(22,45,80,0.6); border: 1px solid #2a4a7a; border-radius: 8px; margin-bottom: 14px; overflow: hidden; }
        .admin-sidebar-form .sec-title { background: #162d50; padding: 8px 12px; font-size: 11px; font-weight: 700; color: #60a5fa; text-transform: uppercase; border-bottom: 1px solid #2a4a7a; }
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
        <div className="text-center mb-3 py-2" style={{ background: 'linear-gradient(135deg, #1e3a8a 0%, #172554 100%)', borderRadius: '8px', border: '1px solid #3b82f6' }}>
          <h5 className="text-white fw-bold m-0" style={{ fontSize: '13px' }}>
            <i className="fas fa-users text-primary me-2"></i>মাসিক মিটিং ফর্ম
          </h5>
        </div>
        <button className="btn btn-primary w-100 fw-bold mb-2 shadow-sm" onClick={() => window.print()}>
          <i className="fas fa-print me-2"></i>প্রিন্ট / PDF সেভ করুন
        </button>
        <button className="btn btn-outline-light w-100 fw-bold mb-3 shadow-sm" onClick={handleReset} style={{ fontSize: '12px' }}>
          <i className="fas fa-undo me-2"></i>রিসেট
        </button>
        <div className="sec">
          <div className="sec-title">মিটিং তথ্য</div>
          <div className="sec-body">
            <label>মিটিংয়ের তারিখ</label>
            <input name="meetingDate" value={formData.meetingDate} onChange={handleChange} />
            <label>সময়</label>
            <input name="meetingTime" value={formData.meetingTime} onChange={handleChange} />
            <label>স্থান / ভেন্যু</label>
            <input name="venue" value={formData.venue} onChange={handleChange} />
            <label>সভাপতি / Chairperson</label>
            <input name="chairperson" value={formData.chairperson} onChange={handleChange} />
            <label>১. উদ্বোধন ও আলোচ্যসূচি</label>
            <textarea name="agenda" value={formData.agenda} onChange={handleChange} rows={4} placeholder="উদ্বোধনী বার্তা, নতুন কর্মীদের পরিচয়..." />
            <label>২. বিভাগীয় পারফরম্যান্স আপডেট</label>
            <textarea name="perfSummary" value={formData.perfSummary} onChange={handleChange} rows={4} placeholder="সেলস, NOC, অ্যাকাউন্টস আপডেট..." />
            <label>৩. সমস্যা ও চ্যালেঞ্জ</label>
            <textarea name="challenges" value={formData.challenges} onChange={handleChange} rows={4} />
            <label>৪. পরবর্তী মাসের পরিকল্পনা</label>
            <textarea name="nextPlan" value={formData.nextPlan} onChange={handleChange} rows={4} />
            <label>৫. স্বীকৃতি ও পুরস্কার</label>
            <textarea name="recognition" value={formData.recognition} onChange={handleChange} rows={3} />
            <label>৬. প্রশ্নোত্তর ও পরামর্শ</label>
            <textarea name="qna" value={formData.qna} onChange={handleChange} rows={3} />
            <label>পরবর্তী মিটিং</label>
            <input name="nextMeeting" value={formData.nextMeeting} onChange={handleChange} placeholder="তারিখ ও সময়" />
          </div>
        </div>
      </div>

      {/* Preview */}
      <div className="preview-pane">
        <div className="letter-page">
          <BrandLogo alt="watermark" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: '420px', opacity: '0.04', zIndex: 0, pointerEvents: 'none' }} />
          <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #3b82f6', paddingBottom: '14px', marginBottom: '14px' }}>
              <BrandLogo alt="Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
              <div style={{ textAlign: 'right', fontSize: '13px', color: '#475569', lineHeight: 1.8 }}>
                <div><strong>স্পিড নেট খুলনা</strong></div>
                <div>ইন্টারনেট সার্ভিস প্রোভাইডার</div>
              </div>
            </div>

            <div style={{ textAlign: 'center', fontSize: '24px', fontWeight: 800, color: '#1e293b' }}>মাসিক সর্বকর্মী সভা</div>
            <div style={{ textAlign: 'center', fontSize: '12px', fontWeight: 700, color: '#3b82f6', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: '14px' }}>
              Monthly All-Employee Meeting — Team Coordination & Performance Review
            </div>

            {/* Meta */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 20px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 14px', fontSize: '14px', marginBottom: '8px' }}>
              <div><strong>তারিখ:</strong> {formData.meetingDate}</div>
              <div><strong>সময়:</strong> {formData.meetingTime}</div>
              <div><strong>স্থান:</strong> {formData.venue}</div>
              <div><strong>সভাপতি:</strong> {formData.chairperson}</div>
            </div>

            {/* Sections */}
            <Section num="১" title="উদ্বোধন ও আলোচ্যসূচি (৫–১০ মিনিট)" content={formData.agenda}
              placeholder={'• উদ্বোধনী বার্তা ও শুভেচ্ছা\n• নতুন কর্মীদের পরিচয়\n• মিটিংয়ের মূল বার্তা ও আলোচ্যসূচি সংক্ষেপ'} />
            <Section num="২" title="বিভাগীয় পারফরম্যান্স আপডেট (২০–২৫ মিনিট)" content={formData.perfSummary}
              placeholder={'• Sales/BDM: নতুন ক্লায়েন্ট, লক্ষ্য বনাম অর্জন\n• NOC: নেটওয়ার্ক স্ট্যাটাস, ডাউনটাইম\n• Accounts: বিলিং, কালেকশন\n• HR/Admin: নীতিমালা আপডেট'} />
            <Section num="৩" title="সমস্যা ও চ্যালেঞ্জ (১৫–২০ মিনিট)" content={formData.challenges}
              placeholder={'• কর্মীদের সমস্যা পর্যালোচনা\n• সমাধানের দায়িত্ব নির্ধারণ'} />
            <Section num="৪" title="পরবর্তী মাসের পরিকল্পনা (১০ মিনিট)" content={formData.nextPlan}
              placeholder={'• আগামী মাসের KPI ও লক্ষ্য\n• নতুন প্রকল্প বা নির্দেশনা'} />
            <Section num="৫" title="স্বীকৃতি ও পুরস্কার (১০ মিনিট)" content={formData.recognition}
              placeholder={'• মাসের সেরা কর্মী\n• বিশেষ অর্জন স্বীকৃতি'} />
            <Section num="৬" title="প্রশ্নোত্তর ও সমাপনী (১০ মিনিট)" content={formData.qna}
              placeholder={'• কর্মীদের প্রশ্ন ও পরামর্শ\n• সমাপনী বক্তব্য'} />

            <div style={{ marginTop: '16px', fontSize: '14px', fontWeight: 700 }}>
              <strong>পরবর্তী মিটিং:</strong> {formData.nextMeeting || '________________'}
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

export default MonthlyAllEmployeeMeetingForm;
