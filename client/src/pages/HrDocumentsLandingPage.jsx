import React from 'react';
import { Link } from 'react-router-dom';

const documentCards = [
  { title: 'Appointment Letter', path: '/appointment-generator', icon: 'fa-file-signature', description: 'Official appointment and joining documentation.' },
  { title: 'NOC Letter', path: '/noc-generator', icon: 'fa-file-circle-check', description: 'No objection and service clearance letters.' },
  { title: 'Termination Letter', path: '/termination-generator', icon: 'fa-file-circle-xmark', description: 'Termination and separation documentation.' },
  { title: 'Department Change', path: '/department-change-generator', icon: 'fa-people-arrows', description: 'Internal transfer and department update letters.' },
  { title: 'Device Handover', path: '/device-handover-form', icon: 'fa-mobile-screen-button', description: 'IT equipment handover and acknowledgment form.' },
  { title: 'Employee of the Month', path: '/employee-of-the-month-generator', icon: 'fa-award', description: 'Award recognition for outstanding employees.' },
  { title: 'Employee of the Year', path: '/employee-of-the-year-generator', icon: 'fa-crown', description: 'Annual recognition and award letter.' },
  { title: 'Issue & Suggestion', path: '/employee-issue-suggestion-form', icon: 'fa-clipboard-question', description: 'Employee feedback and suggestion form.' },
  { title: 'Experience Certificate', path: '/experience-certificate-generator', icon: 'fa-certificate', description: 'Experience and service certificate.' },
  { title: 'Monthly Meeting', path: '/monthly-all-employee-meeting-form', icon: 'fa-user-group', description: 'Monthly all-employee meeting notice and form.' },
  { title: 'No Dues Certificate', path: '/no-dues-certificate-generator', icon: 'fa-file-contract', description: 'Clearance and no-dues confirmation certificate.' },
  { title: 'Salary Increment Letter', path: '/salary-increment-letter-generator', icon: 'fa-money-check-dollar', description: 'Salary review and increment approval letter.' },
  { title: 'Promotion Letter', path: '/promotion-letter-generator', icon: 'fa-user-tie', description: 'Employee promotion and role change notice.' },
  { title: 'Performance Improvement Plan', path: '/performance-improvement-plan-generator', icon: 'fa-chart-line', description: 'PIP tracking, review, and corrective action plan.' },
  { title: 'Punishment Letter', path: '/punishment-letter-generator', icon: 'fa-triangle-exclamation', description: 'Disciplinary notice and corrective action letter.' },
];

const HrDocumentsLandingPage = () => {
  return (
    <div style={{ padding: '24px', background: '#f4f6f9', minHeight: '100%' }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        <div style={{ marginBottom: '20px' }}>
          <h2 style={{ margin: 0, color: '#0d1f3c', fontWeight: 800 }}>HR Documents</h2>
          <p style={{ margin: '8px 0 0', color: '#475569' }}>
            Create and manage all employee, management, and HR-related official documents from one place.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '18px' }}>
          {documentCards.map((doc) => (
            <Link
              key={doc.path}
              to={doc.path}
              style={{
                display: 'block',
                background: '#fff',
                border: '1px solid #e2e8f0',
                borderRadius: '14px',
                padding: '20px 18px',
                textDecoration: 'none',
                boxShadow: '0 6px 18px rgba(15, 23, 42, 0.05)',
                transition: 'transform 0.18s ease, box-shadow 0.18s ease',
                color: '#0f172a',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 10px 24px rgba(15, 23, 42, 0.08)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = '0 6px 18px rgba(15, 23, 42, 0.05)';
              }}
            >
              <div style={{ marginBottom: '12px' }}>
                <div
                  style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '12px',
                    background: 'linear-gradient(135deg, #1d4ed8, #2563eb)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '18px',
                  }}
                >
                  <i className={`fa-solid ${doc.icon}`}></i>
                </div>
              </div>
              <h3 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 700 }}>{doc.title}</h3>
              <p style={{ margin: 0, color: '#475569', lineHeight: 1.6, fontSize: '13px' }}>{doc.description}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
};

export default HrDocumentsLandingPage;
