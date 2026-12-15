import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';

const PRODUCT_TYPES = new Set(['product', 'product_charge', 'charge']);

const StatementTab = ({ statementItems = [] }) => {
  const statementRows = useMemo(
    () =>
      statementItems.map((x) => {
        const type = String(x.type || '').toLowerCase();
        const isInvoice = type === 'invoice';
        const isDiscount = type === 'discount';
        const isProductCharge = PRODUCT_TYPES.has(type);

        if (isInvoice) {
          return {
            ...x,
            kind: 'invoice',
            typeText: 'বিল (ডেবিট)',
            tagTone: 'danger',
            amountTone: 'danger',
            icon: 'fa-file-invoice-dollar',
          };
        }
        if (isProductCharge) {
          return {
            ...x,
            kind: 'product',
            typeText: 'প্রোডাক্ট চার্জ (ডেবিট)',
            tagTone: 'warn',
            amountTone: 'danger',
            icon: 'fa-box-open',
          };
        }
        if (isDiscount) {
          return {
            ...x,
            kind: 'discount',
            typeText: 'ডিসকাউন্ট (ক্রেডিট)',
            tagTone: 'info',
            amountTone: 'info',
            icon: 'fa-percent',
          };
        }
        return {
          ...x,
          kind: 'payment',
          typeText: 'পেমেন্ট (ক্রেডিট)',
          tagTone: 'success',
          amountTone: 'success',
          icon: 'fa-hand-holding-usd',
        };
      }),
    [statementItems],
  );

  return (
    <div className="rp-tab-body">
      <div className="rp-info-panel">
        <div className="rp-panel-label">লেনদেন স্টেটমেন্ট ({statementRows.length})</div>
        <div className="rp-table-scroll">
          <table className="rp-table">
            <thead>
              <tr>
                <th>তারিখ</th>
                <th>বিবরণ</th>
                <th>ধরন</th>
                <th className="rp-num-col">পরিমাণ (৳)</th>
                <th className="rp-num-col">অ্যাকশন</th>
              </tr>
            </thead>
            <tbody>
              {statementRows.length === 0 ? (
                <tr>
                  <td colSpan="5" className="rp-empty-inline">
                    কোনো লেনদেন পাওয়া যায়নি।
                  </td>
                </tr>
              ) : (
                statementRows.map((item) => (
                  <tr key={`${item.type}-${item.id}`}>
                    <td className="rp-tabular text-nowrap">
                      {item.date
                        ? new Date(item.date).toLocaleDateString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            year: '2-digit',
                          })
                        : '—'}
                    </td>
                    <td>
                      <div className="rp-pkg-label">
                        <i
                          className={`fas ${item.icon} rp-text-${item.tagTone}`}
                          aria-hidden="true"
                        />
                        {item.kind === 'invoice' ? (
                          <span>
                            <strong className="rp-bold-cell">বিল</strong>{' '}
                            <span className="rp-muted-cell">{item.description}</span>
                          </span>
                        ) : (
                          <span>{item.description}</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className={`rp-tag rp-tag--${item.tagTone}`}>
                        {item.typeText}
                      </span>
                    </td>
                    <td
                      className={`rp-num-col rp-bold-cell rp-text-${item.amountTone}`}
                    >
                      {Number(item.amount || 0).toLocaleString('en-BD', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td className="rp-num-col">
                      {item.kind === 'invoice' && item.action_url ? (
                        <Link
                          to={item.action_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rp-btn rp-btn-ghost rp-btn-xs"
                          title="ইনভয়েস দেখুন"
                        >
                          <i className="fas fa-eye" aria-hidden="true" />
                        </Link>
                      ) : (
                        <span className="rp-muted-cell">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default StatementTab;
