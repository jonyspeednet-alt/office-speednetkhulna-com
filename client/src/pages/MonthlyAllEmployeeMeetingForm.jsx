import React, { useState, useMemo } from 'react';
import moment from 'moment';

const MonthlyAllEmployeeMeetingForm = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState({
    meetingDate: moment().format('DD/MM/YYYY'),
    meetingTime: '10:30 AM',
    venue: 'Speed Net Office Conference Room',
    chairperson: 'Managing Director / CEO / HR Head',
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
      venue: 'Speed Net Office Conference Room',
      chairperson: 'Managing Director / CEO / HR Head',
      agenda: '',
      perfSummary: '',
      challenges: '',
      nextPlan: '',
      recognition: '',
      qna: '',
      nextMeeting: '',
    });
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
          max-width: 900px;
          min-height: 1200px;
          margin: 0 auto;
          background: #fff;
          color: #111;
          box-shadow: 0 12px 40px rgba(15, 23, 42, 0.12);
          padding: 30px 36px 28px;
          border: 1px solid #dfe7f0;
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }
        .brand {
          text-align: center;
          font-size: 18px;
          font-weight: 800;
          line-height: 1.3;
          margin-bottom: 10px;
        }
        .title-main {
          text-align: center;
          font-size: 24px;
          font-weight: 800;
          margin: 16px 0 8px;
        }
        .title-sub {
          text-align: center;
          font-size: 13px;
          font-weight: 700;
          margin-bottom: 16px;
        }
        .meta {
          font-size: 12px;
          line-height: 1.9;
          margin-bottom: 18px;
          display: grid;
          grid-template-columns: repeat(2, minmax(220px, 1fr));
          gap: 6px 18px;
        }
        .objective-box {
          margin-top: 12px;
          padding: 12px 14px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 8px;
        }
        .section {
          margin-top: 18px;
        }
        .section h3 {
          font-size: 13px;
          font-weight: 800;
          margin: 0 0 8px;
          color: #0f172a;
        }
        .list-box {
          border: 1px solid #111;
          min-height: 80px;
          padding: 8px 10px;
          font-size: 12px;
          line-height: 1.8;
          white-space: pre-wrap;
        }
        .summary-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(220px, 1fr));
          gap: 14px 20px;
          margin-top: 8px;
        }
        .small-note {
          margin-top: 16px;
          font-size: 11px;
          color: #334155;
          font-weight: 600;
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
          <div className="sec-title">Monthly All-Employee Meeting</div>
          <div className="sec-body">
            <label>Meeting Date</label>
            <input name="meetingDate" value={formData.meetingDate} onChange={handleChange} />

            <label>Meeting Time</label>
            <input name="meetingTime" value={formData.meetingTime} onChange={handleChange} />

            <label>Venue</label>
            <input name="venue" value={formData.venue} onChange={handleChange} />

            <label>Chairperson</label>
            <input name="chairperson" value={formData.chairperson} onChange={handleChange} />

            <label>Meeting Agenda</label>
            <textarea name="agenda" value={formData.agenda} onChange={handleChange} rows={5} />

            <label>Performance Summary</label>
            <textarea name="perfSummary" value={formData.perfSummary} onChange={handleChange} rows={5} />

            <label>Challenges / Issues</label>
            <textarea name="challenges" value={formData.challenges} onChange={handleChange} rows={5} />

            <label>Next Month Plan</label>
            <textarea name="nextPlan" value={formData.nextPlan} onChange={handleChange} rows={5} />

            <label>Recognition / Appreciation</label>
            <textarea name="recognition" value={formData.recognition} onChange={handleChange} rows={5} />

            <label>Questions / Suggestions</label>
            <textarea name="qna" value={formData.qna} onChange={handleChange} rows={5} />

            <label>Next Meeting</label>
            <input name="nextMeeting" value={formData.nextMeeting} onChange={handleChange} />
          </div>
        </div>

        <div className="d-flex gap-2 mt-2 save-controls">
          <button className="btn btn-primary btn-sm flex-fill" onClick={() => window.print()}>Print / Save PDF</button>
          <button className="btn btn-outline-light btn-sm flex-fill" onClick={handleReset}>Reset</button>
        </div>
      </div>

      <div className="preview-pane">
        <div className="letter-page">
          <div className="brand">Speed Net ISP | Khulna</div>
          <div className="title-main">Monthly All-Employee Meeting</div>
          <div className="title-sub">(Professional Monthly Team Coordination &amp; Performance Review Meeting)</div>

          <div className="meta">
            <div><strong>Meeting Date:</strong> {formData.meetingDate || '________________'}</div>
            <div><strong>Time:</strong> {formData.meetingTime || '________________'}</div>
            <div><strong>Venue:</strong> {formData.venue || '________________'}</div>
            <div><strong>Chairperson:</strong> {formData.chairperson || '________________'}</div>
          </div>

          <div className="objective-box">
            <strong>Objectives:</strong>
            <div style={{ marginTop: '8px', lineHeight: 1.8, fontSize: '12px' }}>
              1. Improve communication and inter-department coordination.<br />
              2. Review previous month performance and set next month targets.<br />
              3. Identify challenges and ensure solution ownership.<br />
              4. Recognize employee efforts and improve team morale.
            </div>
          </div>

          <div className="section">
            <h3>1. Intro &amp; Greeting (5–10 minutes)</h3>
            <div className="list-box">{formData.agenda || '• Warm welcome and opening remarks\n• Introduction of new employees\n• Brief agenda and key message of the meeting'}</div>
          </div>

          <div className="section">
            <h3>2. Departmental &amp; Performance Update (20–25 minutes)</h3>
            <div className="list-box">{formData.perfSummary || '• Sales, BDM & Marketing: new client updates, sales target vs achievement, campaign status\n• NOC / Technical Support: network status, downtime history, maintenance updates\n• Accounts & Billing: billing status, collection summary, budget updates\n• Admin & HR: office management, inventory, new policies\n• Customer Care: complaints, issue resolution, CSAT score'}</div>
          </div>

          <div className="section">
            <h3>3. Problem &amp; Challenge Discussion (15–20 minutes)</h3>
            <div className="list-box">{formData.challenges || '• Issue / suggestion papers collected from employees\n• Open discussion on key problems\n• Define solutions and assign ownership where required'}</div>
          </div>

          <div className="section">
            <h3>4. New Plan &amp; Instructions (10 minutes)</h3>
            <div className="list-box">{formData.nextPlan || '• Define upcoming month business and operational KPI\n• Announce new projects, campaigns, or policy decisions'}</div>
          </div>

          <div className="section">
            <h3>5. Recognition &amp; Appreciation (10 minutes)</h3>
            <div className="list-box">{formData.recognition || '• Best Employee of the Month\n• Best Team Performance\n• Certificates, crests, or gifts for recognition\n• Appreciation for extra efforts and achievements'}</div>
          </div>

          <div className="section">
            <h3>6. Q&amp;A / Suggestion Box &amp; Closing (10 minutes)</h3>
            <div className="list-box">{formData.qna || '• Answer remaining questions and selected suggestions\n• Closing remarks from management\n• Announce next meeting date and time'}</div>
          </div>

          <div className="small-note">
            <strong>Next Meeting:</strong> {formData.nextMeeting || '________________'}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MonthlyAllEmployeeMeetingForm;
