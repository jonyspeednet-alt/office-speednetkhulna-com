import React from 'react';
import { Link } from 'react-router-dom';
import ModalWrap from '../ModalWrap';

const fmtMoney = (v) =>
  Number(v || 0).toLocaleString('en-BD', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const BillHistoryModal = ({ billHistory = [], onClose }) => {
  return (
    <ModalWrap title="গত ৫ মাসের বিল ও বকেয়ার ইতিহাস" size="lg" onClose={onClose}>
      <div className="rp-table-scroll">
        <table className="rp-table">
          <thead>
            <tr>
              <th>মাস</th>
              <th className="rp-num-col">পূর্বের বকেয়া</th>
              <th className="rp-num-col">বিল (+)</th>
              <th className="rp-num-col">পরিশোধ (-)</th>
              <th className="rp-num-col">মাস-শেষ বকেয়া</th>
              <th className="rp-num-col">ইনভয়েস</th>
            </tr>
          </thead>
          <tbody>
            {billHistory.length === 0 ? (
              <tr>
                <td colSpan="6" className="rp-empty-inline">
                  কোনো বিলের ইতিহাস পাওয়া যায়নি।
                </td>
              </tr>
            ) : (
              billHistory.map((b) => (
                <tr key={b.id}>
                  <td>
                    <div className="rp-bold-cell">
                      {new Date(b.bill_month).toLocaleDateString('en-US', {
                        month: 'short',
                        year: 'numeric',
                      })}
                    </div>
                    <div className="rp-sub-cell">
                      {new Date(b.created_at).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </div>
                  </td>
                  <td className="rp-num-col rp-muted-cell">
                    {fmtMoney(b.previous_due)}
                  </td>
                  <td className="rp-num-col">
                    <div className="rp-bold-cell">{fmtMoney(b.final_amount)}</div>
                    {Number(b.adjustment || 0) !== 0 ? (
                      <div
                        className={`rp-delta ${
                          Number(b.adjustment) < 0
                            ? 'rp-text-success'
                            : 'rp-text-danger'
                        }`}
                      >
                        অ্যাডজাস্টমেন্ট: {fmtMoney(b.adjustment)}
                      </div>
                    ) : null}
                  </td>
                  <td className="rp-num-col rp-text-success">
                    {fmtMoney(b.paid)}
                  </td>
                  <td
                    className={`rp-num-col rp-bold-cell ${
                      Number(b.closing_due || 0) > 0
                        ? 'rp-text-danger'
                        : 'rp-text-success'
                    }`}
                  >
                    {fmtMoney(b.closing_due)}
                  </td>
                  <td className="rp-num-col">
                    <Link
                      to={`/view-static-invoice?id=${b.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rp-btn rp-btn-ghost rp-btn-xs"
                      title="স্ট্যাটিক ইনভয়েস দেখুন"
                    >
                      <i className="fas fa-file-invoice" aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </ModalWrap>
  );
};

export default BillHistoryModal;
