import React from 'react';
import { money } from '../../../utils/formatters';

const RealIPTab = ({ reseller, can, inline = false }) => {
  const realIpCount = Number(reseller?.real_ip_count || 0);
  const realIpPrice = Number(reseller?.real_ip_price || 0);
  const realIpMonthly = realIpCount * realIpPrice;

  return (
    <section className={inline ? 'cp-inline-section' : 'rp-tab-body'}>
      <div className="rp-section-head">
        <div>
          <h3 className="rp-section-title">Real IP কনফিগারেশন</h3>
          <p className="rp-section-sub">
            এই পার্টনারের বরাদ্দকৃত Real IP সংখ্যা ও মাসিক চার্জ
          </p>
        </div>
        <span className="rp-tag rp-tag--muted rp-tabular">
          {realIpCount > 0 ? `${realIpCount.toLocaleString('en-US')} টি সক্রিয়` : 'বরাদ্দ নেই'}
        </span>
      </div>

      {realIpCount === 0 ? (
        <div className="rp-info-panel cp-empty-inline">
          <i className="fas fa-network-wired" aria-hidden="true" />
          <span>এই পার্টনারের জন্য কোনো Real IP কনফিগার করা নেই।</span>
        </div>
      ) : (
        <div className="cp-kpi-strip cp-kpi-strip--3">
          <div className="cp-kpi-box">
            <span className="cp-kpi-label">Real IP সংখ্যা</span>
            <span className="cp-kpi-val rp-tabular">
              {realIpCount.toLocaleString('en-US')}
            </span>
          </div>
          <div className="cp-kpi-box">
            <span className="cp-kpi-label">প্রতি IP মাসিক রেট</span>
            <span className="cp-kpi-val rp-tabular">
              {can?.can_view_financials ? money(realIpPrice) : '—'}
            </span>
          </div>
          <div className="cp-kpi-box">
            <span className="cp-kpi-label">মোট মাসিক চার্জ</span>
            <span className="cp-kpi-val cp-kpi-val--brand rp-tabular">
              {can?.can_view_financials ? money(realIpMonthly) : '—'}
            </span>
          </div>
        </div>
      )}
    </section>
  );
};

export default RealIPTab;
