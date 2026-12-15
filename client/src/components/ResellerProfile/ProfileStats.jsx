import React from 'react';
import { money } from '../../utils/formatters';

const formatMonthLabel = (ym) => {
  if (!ym || !/^\d{4}-\d{2}$/.test(String(ym))) return '';
  const [y, m] = String(ym).split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
};

const StatCard = ({ label, value, sub, tone = '', onClick, actionHint }) => {
  const valueClass = tone ? `rp-stat-value rp-stat-value--${tone}` : 'rp-stat-value';
  if (onClick) {
    return (
      <button
        type="button"
        className="rp-stat-card rp-stat-card--clickable"
        onClick={onClick}
      >
        <div className="rp-stat-top">
          <span className="rp-stat-label">{label}</span>
          {actionHint && (
            <span className="rp-stat-hint">
              {actionHint} <i className="fas fa-chevron-right" aria-hidden="true" />
            </span>
          )}
        </div>
        <div className={valueClass}>{value}</div>
        {sub ? <div className="rp-stat-sub">{sub}</div> : null}
      </button>
    );
  }
  return (
    <div className="rp-stat-card">
      <div className="rp-stat-top">
        <span className="rp-stat-label">{label}</span>
      </div>
      <div className={valueClass}>{value}</div>
      {sub ? <div className="rp-stat-sub">{sub}</div> : null}
    </div>
  );
};

const ProfileStats = ({
  isChannel,
  can,
  stats,
  reseller,
  cpCommission,
  cpLoading,
  onBillHistoryClick,
}) => {
  // Channel partner without financial permission
  if (isChannel && !can.can_view_financials) {
    const totalUsers = Number(reseller.channel_user_count || 0);
    const activeUsers = Number(
      reseller.channel_active_user_count ?? reseller.channel_user_count ?? 0,
    );
    const profitPct = Number(reseller.profit_share_percentage || 0);
    return (
      <section className="rp-stats-grid rp-stats-grid--2" aria-label="Partner overview">
        <StatCard
          label="মোট ইউজার"
          value={totalUsers.toLocaleString('en-US')}
          sub={`${activeUsers.toLocaleString('en-US')} জন সক্রিয়`}
        />
        <StatCard
          label="প্রফিট শেয়ার"
          value={`${profitPct}%`}
          tone="success"
        />
      </section>
    );
  }

  // Channel partner with financial permission
  if (isChannel && can.can_view_financials) {
    if (cpLoading && !cpCommission) {
      return (
        <section className="rp-stats-grid" aria-label="Loading stats">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="rp-stat-card">
              <span className="rp-skeleton-line rp-skeleton-sm" />
              <span className="rp-skeleton-line rp-skeleton-lg" />
            </div>
          ))}
        </section>
      );
    }

    const summary = cpCommission || {};
    const totalUsers = Number(summary.total_users ?? reseller.channel_user_count ?? 0);
    const activeUsers = Number(
      summary.active_users ?? reseller.channel_active_user_count ?? 0,
    );
    const profitPct = Number(
      summary.profit_share_percentage ?? reseller.profit_share_percentage ?? 0,
    );
    const monthLabel = formatMonthLabel(summary.month);
    const closing = Number(summary.closing_balance || 0);
    const prevBal = Number(summary.previous_balance || 0);
    const closingIsPositive = closing >= 0;
    const prevIsPositive = prevBal >= 0;

    return (
      <div className="rp-stats-wrap">
        {monthLabel && (
          <div className="rp-month-note">
            <i className="far fa-calendar-alt" aria-hidden="true" />
            <span>বিলিং মাস: {monthLabel}</span>
          </div>
        )}
        <section className="rp-stats-grid" aria-label="Channel partner financials">
          <StatCard
            label="মোট ইউজার"
            value={totalUsers.toLocaleString('en-US')}
            sub={`${activeUsers.toLocaleString('en-US')} জন সক্রিয়`}
          />
          <StatCard
            label="কালেকশন"
            value={money(summary.total_collected)}
            sub={`${Number(summary.paying_users || 0).toLocaleString('en-US')} জন পরিশোধ করেছে`}
            tone="brand"
          />
          <StatCard
            label={`কমিশন (${profitPct}%)`}
            value={money(summary.gross_commission)}
            sub={`নিট: ${money(summary.net_commission)}`}
            tone="success"
          />
          <StatCard
            label={closingIsPositive ? 'পার্টনার পাওনা' : 'পার্টনারের কাছে পাওনা'}
            value={money(Math.abs(closing))}
            tone={closingIsPositive ? 'success' : 'danger'}
            sub={
              prevBal !== 0
                ? `পরিশোধ: ${money(summary.paid_to_partner)} · পূর্বের জের: ${prevIsPositive ? '+' : '-'}${money(Math.abs(prevBal))}`
                : `পরিশোধ: ${money(summary.paid_to_partner)}`
            }
          />
        </section>
      </div>
    );
  }

  // Non-channel without financial permission
  if (!isChannel && !can.can_view_financials) {
    const totalBw = [
      'iig_bw',
      'bdix_bw',
      'ggc_bw',
      'fna_bw',
      'cdn_bw',
      'bcdn_bw',
      'ncdn_bw',
      'pni_bw',
    ].reduce((acc, k) => acc + Number(reseller[k] || 0), 0);
    const profitPct = Number(reseller.profit_share_percentage || 0);
    return (
      <section
        className={`rp-stats-grid ${profitPct > 0 ? 'rp-stats-grid--3' : 'rp-stats-grid--2'}`}
        aria-label="Partner bandwidth overview"
      >
        <StatCard
          label="মোট ব্যান্ডউইথ"
          value={`${totalBw.toLocaleString('en-US')} Mbps`}
          sub="IIG · BDIX · Cache · PNI"
          tone="brand"
        />
        <StatCard
          label="NTTN ক্যাপাসিটি"
          value={`${Number(reseller.nttn_capacity || 0).toLocaleString('en-US')} Mbps`}
          sub={reseller.nttn_type || 'কনফিগার্ড ক্যাপাসিটি'}
        />
        {profitPct > 0 && (
          <StatCard
            label="প্রফিট শেয়ার"
            value={`${profitPct}%`}
            tone="success"
          />
        )}
      </section>
    );
  }

  // Non-channel with financial permission: balanced 4-card grid
  if (can.can_view_financials && !isChannel) {
    const netDue = Number(stats.net_due || 0);
    const discountAmt = Number(stats.total_discount_current_month || 0);
    const productAmt = Number(stats.total_product_current_month || 0);
    const monthLabel = formatMonthLabel(stats.calculation_month);

    const paidSubs = [];
    if (discountAmt > 0) paidSubs.push(`ডিসকাউন্ট: ${money(discountAmt)}`);
    if (productAmt > 0) paidSubs.push(`প্রোডাক্ট চার্জ: ${money(productAmt)}`);

    return (
      <section className="rp-stats-grid" aria-label="Partner financial summary">
        <StatCard
          label="বর্তমান মোট বকেয়া"
          value={money(netDue)}
          tone={netDue > 0 ? 'danger' : 'success'}
          sub={
            stats.has_current_bill
              ? `${monthLabel || 'চলতি মাস'} চূড়ান্ত বিল অনুযায়ী`
              : `${monthLabel || 'চলতি মাস'} আনুমানিক হিসাব`
          }
        />
        <StatCard
          label="পূর্বের বকেয়া"
          value={money(reseller.previous_month_due)}
          actionHint="বিল হিস্ট্রি"
          sub="গত ৫ মাসের বিলের বিবরণ দেখুন"
          onClick={onBillHistoryClick}
        />
        <StatCard
          label={stats.has_current_bill ? 'চলতি মাসের বিল' : 'প্রজেক্টেড বিল'}
          value={money(reseller.current_projected_bill)}
          sub={monthLabel || 'চলতি বিলিং মাস'}
        />
        <StatCard
          label="চলতি মাসে পরিশোধ"
          value={money(stats.total_paid_current_month)}
          tone="success"
          sub={paidSubs.length > 0 ? paidSubs.join(' · ') : 'ডিসকাউন্ট: ৳0.00'}
        />
      </section>
    );
  }

  return null;
};

export default ProfileStats;
