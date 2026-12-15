import React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { partnerTypeLabel } from '../../utils/formatters';

const STATUS_LABELS = {
  active: { text: 'সক্রিয়', tone: 'active' },
  suspended: { text: 'সাসপেন্ডেড', tone: 'suspended' },
  inactive: { text: 'নিষ্ক্রিয়', tone: 'inactive' },
};

const ProfileHeader = ({
  reseller,
  can,
  isChannel,
  refreshing,
  onRefresh,
  onPaymentClick,
  onDiscountClick,
  onProductChargeClick,
  onCommissionPayClick,
}) => {
  const navigate = useNavigate();
  const location = useLocation();

  const prefetchInvoice = () => {
    import('../../pages/Invoice').catch(() => {});
  };

  const handleBack = () => {
    const fromPath = location.state?.from;
    if (typeof fromPath === 'string' && fromPath.startsWith('/')) {
      navigate(fromPath);
      return;
    }
    if (window.history.length > 1 && location.key !== 'default') {
      navigate(-1);
      return;
    }
    const fallbackTab = reseller?.partner_type || 'distribution_partner';
    navigate(`/reseller-list?tab=${fallbackTab}`);
  };

  const statusKey = String(reseller?.status || 'active').toLowerCase();
  const statusInfo = STATUS_LABELS[statusKey] || STATUS_LABELS.active;
  const canProductCharge = Boolean(
    can?.can_add_product_charge ?? can?.can_add_payment,
  );

  return (
    <header className="rp-profile-header">
      <div className="rp-title-block">
        <button
          type="button"
          onClick={handleBack}
          className="rp-icon-btn"
          aria-label="পার্টনার তালিকায় ফিরুন"
          title="ফিরুন"
        >
          <i className="fas fa-arrow-left" aria-hidden="true" />
        </button>

        <div className="rp-title-text">
          <h1 className="rp-partner-heading">
            {reseller.name || reseller.company_name || `Partner #${reseller.id}`}
          </h1>
          <div className="rp-meta-line">
            <span className="rp-meta-code">#{reseller.reseller_code || reseller.id}</span>
            <span aria-hidden="true">·</span>
            <span>{partnerTypeLabel(reseller.partner_type)}</span>
            <span aria-hidden="true">·</span>
            <span className={`rp-inline-status rp-inline-status--${statusInfo.tone}`}>
              <span className="rp-status-dot" aria-hidden="true" />
              {statusInfo.text}
            </span>
          </div>
        </div>
      </div>

      <div className="rp-actions">
        {onRefresh && (
          <button
            type="button"
            className="rp-btn rp-btn-ghost"
            onClick={onRefresh}
            disabled={refreshing}
            title="তথ্য রিফ্রেশ করুন"
          >
            <i
              className={`fas fa-sync-alt ${refreshing ? 'rp-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="d-none d-md-inline">রিফ্রেশ</span>
          </button>
        )}

        {isChannel && can.can_view_financials && onCommissionPayClick && (
          <button
            type="button"
            className="rp-btn rp-btn-success"
            onClick={onCommissionPayClick}
          >
            <i className="fas fa-money-bill" aria-hidden="true" />
            <span>কমিশন পেমেন্ট</span>
          </button>
        )}

        {!isChannel && can.can_add_payment && (
          <button
            type="button"
            className="rp-btn rp-btn-warn"
            onClick={onPaymentClick}
          >
            <i className="fas fa-hand-holding-usd" aria-hidden="true" />
            <span>পেমেন্ট</span>
          </button>
        )}

        {!isChannel && canProductCharge && onProductChargeClick && (
          <button
            type="button"
            className="rp-btn rp-btn-danger-outline"
            onClick={onProductChargeClick}
          >
            <i className="fas fa-box-open" aria-hidden="true" />
            <span>প্রোডাক্ট চার্জ</span>
          </button>
        )}

        {!isChannel && can.can_add_discount && (
          <button
            type="button"
            className="rp-btn rp-btn-ghost"
            onClick={onDiscountClick}
          >
            <i className="fas fa-percent" aria-hidden="true" />
            <span>ডিসকাউন্ট</span>
          </button>
        )}

        {((!isChannel && can.can_view_invoice) ||
          (isChannel && can.can_view_financials)) && (
          <Link
            to={`/invoice?resellerId=${reseller.id}`}
            className="rp-btn rp-btn-primary"
            onMouseEnter={prefetchInvoice}
            onFocus={prefetchInvoice}
          >
            <i className="fas fa-file-invoice" aria-hidden="true" />
            <span>ইনভয়েস</span>
          </Link>
        )}
      </div>
    </header>
  );
};

export default ProfileHeader;
