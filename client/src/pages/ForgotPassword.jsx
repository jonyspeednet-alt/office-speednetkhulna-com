import React from "react";
import { Link } from "react-router-dom";
import BrandLogo from "../components/BrandLogo";
import { getLocale } from "../i18n";
import "../styles/Login.css";

const ShieldLockIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <rect x="9" y="10" width="6" height="5" rx="1" />
    <path d="M10 10V8a2 2 0 1 1 4 0v2" />
  </svg>
);

const ForgotPassword = () => {
  const isBn = getLocale() === "bn";

  return (
    <div className="login-container">
      <div className="login-card text-center animate-fade-in-up">
        <BrandLogo variant="mark" className="logo" alt="Speed Net Khulna" />
        <div className="p-4 rounded-3 border mb-3 text-start bg-light">
          <div className="d-flex align-items-center gap-2 mb-2">
            <ShieldLockIcon />
            <h5 className="fw-bold mb-0 text-dark">
              {isBn ? "পাসওয়ার্ড রিসেট সহায়তা" : "Password Reset Assistance"}
            </h5>
          </div>
          <p className="text-muted small mb-2">
            {isBn
              ? "নিরাপত্তাজনিত কারণে অফিস পোর্টালের পাসওয়ার্ড নিজে থেকে রিসেট করা যায় না।"
              : "For security reasons, staff portal passwords cannot be self-reset online."}
          </p>
          <p className="small mb-3 text-dark">
            {isBn ? (
              <>
                আপনার পাসওয়ার্ড পরিবর্তন করতে অনুগ্রহ করে{" "}
                <strong>সিস্টেম অ্যাডমিনিস্ট্রেটর</strong> বা{" "}
                <strong>আইটি ডিপার্টমেন্টের</strong> সাথে যোগাযোগ করুন।
              </>
            ) : (
              <>
                To reset your password, please contact your{" "}
                <strong>System Administrator</strong> or the{" "}
                <strong>Speed Net IT Department</strong>.
              </>
            )}
          </p>
          <div className="small fw-semibold text-primary">
            <i className="fas fa-headset me-2" aria-hidden="true"></i>
            Speed Net IT Department · Khulna
          </div>
        </div>

        <div className="alert alert-info py-2 small rounded-3 text-start mb-3">
          <i className="fas fa-info-circle me-2" aria-hidden="true"></i>
          {isBn ? (
            <>
              <strong>টিপস:</strong> আপনার পুরনো পাসওয়ার্ড মনে থাকলে লগইন করার পর{" "}
              <strong>Profile</strong> পেজ থেকে নিজেই নতুন পাসওয়ার্ড সেট করতে পারবেন।
            </>
          ) : (
            <>
              <strong>Tip:</strong> If you remember your current password, you can
              change it anytime from your <strong>Profile</strong> page after signing in.
            </>
          )}
        </div>

        <Link to="/login" className="login-submit-btn text-decoration-none mb-3">
          <i className="fas fa-arrow-left me-1" aria-hidden="true"></i>
          <span>{isBn ? "লগইন পেজে ফিরে যান" : "Back to Login"}</span>
        </Link>

        <p className="mt-2 mb-0 small text-muted">&copy; 2026 Speed Net Khulna</p>
      </div>
    </div>
  );
};

export default ForgotPassword;
