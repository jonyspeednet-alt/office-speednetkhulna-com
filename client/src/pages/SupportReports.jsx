import React from 'react';
import { Link } from 'react-router-dom';
import '../styles/SupportReports.css';

const REPORTS = [
  {
    title: 'Technician Support Register',
    subtitle: 'টিকিটের তারিখ, গ্রাহক, সংযোগ, সমস্যা, VLAN ও টেকনিশিয়ান অনুযায়ী বিবরণ',
    description: 'Review solved tickets for the month and trace every record to its customer and supporting technician.',
    scope: ['Solved tickets only', 'PPPoE user ID', 'Connection type', 'Problem category', 'VLAN', 'Technician', 'Excel & Print'],
    path: '/support-reports/technician-register',
    icon: 'fa-clipboard-list',
    tag: 'Available now',
  },
  {
    title: 'Operations & Daily Closing Dashboard',
    subtitle: 'দৈনিক টিম শিডিউল (FD/S/FM), লাইভ টাস্ক ও ১-ক্লিক WhatsApp ক্লোজিং রিপোর্ট',
    description: 'Manage daily branch teams, track active/completed/pending tasks, preview closing summaries, and copy WhatsApp reports.',
    scope: ['FD / S / FM teams', 'Daily roster', 'Slotting & ONU', 'WhatsApp copy', 'Monthly chart', 'Excel & Print'],
    path: '/support-reports/operations-closing',
    icon: 'fa-people-group',
    tag: 'New',
  },
  {
    title: 'Technician Work Performance (Heatmap)',
    subtitle: 'ব্রাঞ্চ ও ক্যাটাগরি ভিত্তিক টেকনিশিয়ান মাসিক হিটম্যাপ ম্যাট্রিক্স',
    description: 'Compare monthly solved tickets per technician across every support category with color intensity and avg resolution time.',
    scope: ['4 branches', 'All categories', 'Primary + Co-tech credit', 'Color heatmap', 'Excel & Print'],
    path: '/support-reports/technician-heatmap',
    icon: 'fa-table-cells',
    tag: 'New',
  },
  {
    title: 'Repeat Support & Recurring Issue Report',
    subtitle: 'একই গ্রাহকের বারবার সমস্যা এবং একই টেকনিশিয়ানের পুনরায় ভিজিট (Same Tech Re-visit Alert)',
    description: 'Identify PPPoE users with 2+ monthly support visits, spot recurring issue categories, and inspect visit timelines.',
    scope: ['2+ monthly visits', 'Same Tech Re-visit Alert', 'Visit timeline', 'Resolution time', 'Excel & Print'],
    path: '/support-reports/repeat-support',
    icon: 'fa-rotate-right',
    tag: 'New',
  },
];

const SupportReports = () => (
  <main className="sr-page">
    <header className="sr-hub-header">
      <div className="sr-hub-mark" aria-hidden="true"><i className="fa-solid fa-chart-column" /></div>
      <div>
        <div className="sr-eyebrow">OPERATIONS · REPORTS</div>
        <h1>Support Reports</h1>
        <p>A focused home for support activity, accountability and service trends.</p>
      </div>
    </header>

    <section className="sr-hub-section" aria-labelledby="sr-available-title">
      <div className="sr-section-heading">
        <div>
          <span className="sr-section-kicker">REPORT LIBRARY</span>
          <h2 id="sr-available-title">Available reports</h2>
        </div>
        <span className="sr-library-count">{String(REPORTS.length).padStart(2, '0')} reports</span>
      </div>

      <div className="sr-report-list">
        {REPORTS.map((report, index) => (
          <Link className="sr-report-entry" to={report.path} key={report.path}>
            <span className="sr-report-index">{String(index + 1).padStart(2, '0')}</span>
            <span className="sr-report-icon" aria-hidden="true"><i className={`fa-solid ${report.icon}`} /></span>
            <span className="sr-report-copy">
              <span className="sr-report-title">{report.title}</span>
              <span className="sr-report-subtitle">{report.subtitle}</span>
              <span className="sr-report-description">{report.description}</span>
              <span className="sr-report-scope" aria-label="Report scope">
                {report.scope.map((dimension, scopeIndex) => (
                  <React.Fragment key={dimension}>
                    {scopeIndex > 0 && <span className="sr-scope-separator" aria-hidden="true">·</span>}
                    <span>{dimension}</span>
                  </React.Fragment>
                ))}
              </span>
            </span>
            <span className="sr-report-status">{report.tag}</span>
            <span className="sr-report-arrow" aria-hidden="true"><i className="fa-solid fa-arrow-right" /></span>
          </Link>
        ))}
      </div>

      <div className="sr-library-note">
        <span className="sr-note-rule" />
        <p>All reports support Asia/Dhaka date boundaries, branch access control, Excel download, and print-ready layouts.</p>
      </div>
    </section>
  </main>
);

export default SupportReports;
