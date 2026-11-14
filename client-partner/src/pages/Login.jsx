import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';

// Bundled copy (client-partner/public) so the login screen does not depend on
// the marketing site being reachable.
const LOGO = `${import.meta.env.BASE_URL}logo-b.png`;

const iconProps = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

const UserIcon = (props) => (
  <svg {...iconProps} {...props}>
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
);

const LockIcon = (props) => (
  <svg {...iconProps} {...props}>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

const EyeIcon = (props) => (
  <svg {...iconProps} {...props}>
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EyeOffIcon = (props) => (
  <svg {...iconProps} {...props}>
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </svg>
);

const AlertIcon = (props) => (
  <svg {...iconProps} {...props}>
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="8" x2="12" y2="12" />
    <line x1="12" y1="16" x2="12.01" y2="16" />
  </svg>
);

const ArrowIcon = (props) => (
  <svg {...iconProps} {...props}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export default function Login() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const trackCapsLock = (e) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err?.response?.data?.message || 'লগইন ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const clearError = () => {
    if (error) setError('');
  };

  return (
    <div className="pl-page">
      <div className="pl-shell">
        <aside className="pl-brand" aria-label="Speed Net Khulna partner portal">
          <div className="pl-brand-orbit pl-brand-orbit-one" aria-hidden="true" />
          <div className="pl-brand-orbit pl-brand-orbit-two" aria-hidden="true" />
          <svg className="pl-wave" viewBox="0 0 480 240" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="plWaveFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#5eead4" stopOpacity="0.2" />
                <stop offset="1" stopColor="#5eead4" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d="M0 150 C50 118 90 188 150 148 S250 70 310 112 S420 172 480 104 V240 H0 Z" fill="url(#plWaveFill)" />
            <path d="M0 150 C50 118 90 188 150 148 S250 70 310 112 S420 172 480 104" fill="none" stroke="#99f6e4" strokeOpacity="0.55" strokeWidth="1.5" />
            <path d="M0 182 C60 160 110 214 170 184 S270 120 330 156 S430 206 480 150" fill="none" stroke="#ccfbf1" strokeOpacity="0.22" strokeWidth="1.5" />
          </svg>

          <div className="pl-brand-top">
            <div className="pl-brand-logo-wrap">
              <img className="pl-brand-logo" src={LOGO} alt="Speed Net" />
            </div>
            <span className="pl-brand-kicker">SPEED NET KHULNA · PARTNER NETWORK</span>
            <h2 className="pl-brand-title">আপনার ব্যবসার সংযোগ, আরও সহজ ও গতিময়।</h2>
            <p className="pl-brand-text">
              ব্যান্ডউইথ রিকোয়েস্ট, পেমেন্ট ও কমিশনের হিসাব—প্রয়োজনীয় সবকিছু এক জায়গায়, আপনার সুবিধামতো।
            </p>
          </div>

          <div className="pl-benefits">
            <div className="pl-benefit">
              <span className="pl-benefit-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 19V5m0 14h16M8 15l3-4 3 2 5-7" /><path d="M16 6h3v3" /></svg></span>
              <span><strong>ব্যান্ডউইথ ব্যবস্থাপনা</strong><small>রিকোয়েস্ট ও আপডেট সহজে দেখুন</small></span>
            </div>
            <div className="pl-benefit">
              <span className="pl-benefit-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3 10h18M7 15h3" /></svg></span>
              <span><strong>পেমেন্টের তথ্য</strong><small>লেনদেনের অবস্থা এক নজরে রাখুন</small></span>
            </div>
            <div className="pl-benefit">
              <span className="pl-benefit-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M15 9.5c-.5-.8-1.4-1.2-2.6-1.2-1.3 0-2.4.7-2.4 1.8 0 2.8 5.5 1 5.5 4 0 1.2-1.1 2.2-2.8 2.2-1.2 0-2.2-.4-2.9-1.3M12 6v12" /></svg></span>
              <span><strong>কমিশন ও হিসাব</strong><small>আপনার প্রয়োজনীয় তথ্য গুছিয়ে রাখুন</small></span>
            </div>
          </div>

          <div className="pl-brand-foot">
            <span>Speed Net Khulna</span>
            <span>Growing together</span>
          </div>
        </aside>

        <main className="pl-form-panel">
          <img className="pl-mobile-logo" src={LOGO} alt="Speed Net" />
          <div className="pl-access-pill"><span className="pl-status-dot" /> SECURE PARTNER ACCESS</div>

          <div className="pl-form-head">
            <h1>স্বাগতম!</h1>
            <p>আপনার পার্টনার অ্যাকাউন্টে প্রবেশ করতে লগইন করুন।</p>
          </div>

          {error && (
            <div className="pl-alert" role="alert">
              <AlertIcon className="pl-alert-icon" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={submit} noValidate>
            <div className="pl-field">
              <label htmlFor="pl-username" className="pl-label">ইউজারনেম / কন্টাক্ট নাম্বার</label>
              <div className="pl-input-wrap">
                <UserIcon className="pl-input-icon" />
                <input
                  id="pl-username"
                  name="username"
                  type="text"
                  className="pl-input"
                  placeholder="আপনার আইডি বা নাম্বার লিখুন"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    clearError();
                  }}
                  disabled={busy}
                  required
                />
              </div>
            </div>

            <div className="pl-field">
              <label htmlFor="pl-password" className="pl-label">পাসওয়ার্ড</label>
              <div className="pl-input-wrap">
                <LockIcon className="pl-input-icon" />
                <input
                  id="pl-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  className="pl-input pl-input-password"
                  placeholder="আপনার পাসওয়ার্ড লিখুন"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    clearError();
                  }}
                  onKeyDown={trackCapsLock}
                  onKeyUp={trackCapsLock}
                  disabled={busy}
                  required
                />
                <button
                  type="button"
                  className="pl-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখান'}
                  title={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখান'}
                >
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
              {capsLockOn && <div className="pl-caps" role="status">Caps Lock চালু আছে</div>}
            </div>

            <button type="submit" className="pl-submit" disabled={busy || !username.trim() || !password}>
              {busy ? <span className="pl-spinner" aria-label="লগইন হচ্ছে" /> : <>লগইন করুন <ArrowIcon /></>}
            </button>
          </form>

          <div className="pl-help">
            <span className="pl-help-icon" aria-hidden="true">?</span>
            <span>লগইন করতে সমস্যা হচ্ছে? সাপোর্টের জন্য যোগাযোগ করুন।</span>
          </div>
        </main>
      </div>
    </div>
  );
}
