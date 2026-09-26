// controllers/partner/authController.js — Reseller portal login/logout/me
// Mirrors the legacy PHP logic in partner.speednetkhulna.com/index.php:
//   - lookup by user_id OR contact_no OR company_name
//   - bcrypt verify when the stored value looks like a hash; else legacy
//     plaintext compare with auto-upgrade to bcrypt
//   - require status = 'active'
const pool = require("../../utilities/db");
const bcrypt = require("bcrypt");
const {
  signPartnerToken,
  partnerCookieOptions,
  PARTNER_COOKIE,
  normalizePartnerType,
} = require("../../middleware/partnerAuth");

const BCRYPT_RE = /^\$2[aby]\$/;

const publicReseller = (r) => ({
  id: r.id,
  reseller_name: r.reseller_name,
  company_name: r.company_name,
  contact_no: r.contact_no,
  user_id: r.user_id,
  pop_location: r.pop_location,
  status: r.status,
  partner_type: normalizePartnerType(r.partner_type),
  profile_image: r.profile_image || null,
});

const login = async (req, res) => {
  try {
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password ?? "");

    if (!username || !password) {
      return res
        .status(400)
        .json({ message: "অনুগ্রহ করে সব তথ্য পূরণ করুন!" });
    }

    const result = await pool.query(
      `SELECT * FROM resellers
       WHERE user_id = $1 OR contact_no = $1 OR company_name = $1
       LIMIT 1`,
      [username],
    );
    const reseller = result.rows[0];
    // Generic message — must not reveal whether the username exists (S7)
    if (!reseller) {
      return res.status(401).json({ message: "ইউজারনেম বা পাসওয়ার্ড ভুল!" });
    }

    const stored = String(reseller.password ?? "").trim();
    let isMatch = false;

    if (stored !== "" && BCRYPT_RE.test(stored)) {
      try {
        isMatch = await bcrypt.compare(password, stored);
      } catch (_) {
        isMatch = false;
      }
    }

    // Legacy plaintext fallback → auto-upgrade to bcrypt.
    // Only for non-hash rows: otherwise the hash string itself would authenticate (S18).
    if (!isMatch && stored !== "" && !BCRYPT_RE.test(stored) && stored === password) {
      isMatch = true;
      try {
        const newHash = await bcrypt.hash(password, 10);
        await pool.query(`UPDATE resellers SET password = $1 WHERE id = $2`, [
          newHash,
          reseller.id,
        ]);
      } catch (e) {
        console.warn("partner password auto-upgrade failed:", e.message);
      }
    }

    if (!isMatch) {
      return res.status(401).json({ message: "ইউজারনেম বা পাসওয়ার্ড ভুল!" });
    }

    if (String(reseller.status || "").toLowerCase() !== "active") {
      return res
        .status(403)
        .json({ message: "আপনার অ্যাকাউন্টটি বর্তমানে নিষ্ক্রিয় আছে।" });
    }

    const token = signPartnerToken(reseller);
    res.cookie(PARTNER_COOKIE, token, partnerCookieOptions(req));
    res.json({ message: "Login successful", reseller: publicReseller(reseller) });
  } catch (error) {
    console.error("partner login error:", error);
    res.status(500).json({ message: "Server Error", error: error.message });
  }
};

const me = async (req, res) => {
  res.json({ reseller: publicReseller(req.reseller) });
};

const logout = (req, res) => {
  const opts = partnerCookieOptions(req);
  delete opts.maxAge;
  res.clearCookie(PARTNER_COOKIE, opts);
  res.json({ message: "Logged out successfully" });
};

module.exports = { login, me, logout, publicReseller };
