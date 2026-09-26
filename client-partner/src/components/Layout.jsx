import { useState } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const distributionLinks = [
  { to: '/', icon: 'fa-th-large', label: 'ড্যাশবোর্ড', end: true },
  { to: '/request/new', icon: 'fa-plus-circle', label: 'রিকোয়েস্ট ব্যান্ডউইথ' },
  { to: '/history', icon: 'fa-history', label: 'রিকোয়েস্ট হিস্ট্রি' },
  { to: '/payments', icon: 'fa-wallet', label: 'পেমেন্ট হিস্ট্রি' },
  { to: '/settings', icon: 'fa-cog', label: 'সেটিংস' },
];

const commissionLinks = [
  { to: '/', icon: 'fa-chart-pie', label: 'কমিশন ড্যাশবোর্ড', end: true },
  { to: '/payments', icon: 'fa-wallet', label: 'কমিশন পেমেন্ট হিস্ট্রি' },
  { to: '/settings', icon: 'fa-cog', label: 'সেটিংস' },
];

const LOGO = 'https://speednetkhulna.com/assets/img/logo-b.png';

export default function Layout() {
  const [open, setOpen] = useState(false);
  const { logout, reseller } = useAuth();
  const isCommissionPartner = ['channel_partner', 'mac_partner'].includes(reseller?.partner_type);
  const visibleLinks = isCommissionPartner ? commissionLinks : distributionLinks;
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <>
      <div className={`sidebar${open ? ' active' : ''}`} id="sidebar">
        <div className="brand-logo">
          <img src={LOGO} alt="Speed Net" style={{ height: 40 }} />
        </div>
        <ul className="nav flex-column flex-grow-1">
          {visibleLinks.map((l) => (
            <li className="nav-item" key={l.to}>
              <NavLink
                to={l.to}
                end={l.end}
                className={({ isActive }) => `nav-link-p${isActive ? ' active' : ''}`}
                onClick={() => setOpen(false)}
              >
                <i className={`fas ${l.icon}`} /> {l.label}
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="nav-link-p text-danger" onClick={handleLogout}>
          <i className="fas fa-sign-out-alt" /> লগআউট
        </div>
      </div>

      {open && <div className="sidebar-backdrop" onClick={() => setOpen(false)} />}

      <div className="main-content">
        <i
          className="fas fa-bars mobile-toggle mb-3"
          onClick={() => setOpen((v) => !v)}
        />
        <Outlet />
      </div>
    </>
  );
}
