import { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "react-hot-toast";
import {
  getResellerProfileDetails,
  updateReseller,
  addBillingLog,
  addDiscount,
  changeResellerRate,
  getResellerRateChangeLogs,
} from "../services/resellerService";
import { toDhakaDateInputValue, getDhakaDateYmd } from "../utils/formatters";

export const useResellerProfile = (profileId) => {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Modal visibility states
  const [showPay, setShowPay] = useState(false);
  const [showDiscount, setShowDiscount] = useState(false);
  const [showProductCharge, setShowProductCharge] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showBillHistory, setShowBillHistory] = useState(false);
  const [showRateChange, setShowRateChange] = useState(false);

  // Form states
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(getDhakaDateYmd());
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [paymentNote, setPaymentNote] = useState("");

  const [discountAmount, setDiscountAmount] = useState("");
  const [discountDate, setDiscountDate] = useState(getDhakaDateYmd());
  const [discountNote, setDiscountNote] = useState("");

  const [productChargeAmount, setProductChargeAmount] = useState("");
  const [productChargeDate, setProductChargeDate] = useState(getDhakaDateYmd());
  const [productChargeNote, setProductChargeNote] = useState("");

  const [editForm, setEditForm] = useState(null);
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [discountSaving, setDiscountSaving] = useState(false);
  const [productChargeSaving, setProductChargeSaving] = useState(false);
  const [rateChangeForm, setRateChangeForm] = useState(null);
  const [rateChangeSaving, setRateChangeSaving] = useState(false);
  const [rateChangeLogs, setRateChangeLogs] = useState([]);

  // Synchronous ref guard to prevent race conditions (faster than useState)
  const submittingRef = useRef(false);
  const genIdempotencyKey = () =>
    crypto.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const loadRateChangeLogs = useCallback(async () => {
    if (!profileId) return;
    try {
      const logs = await getResellerRateChangeLogs(profileId);
      setRateChangeLogs(Array.isArray(logs) ? logs : []);
    } catch (_) {
      setRateChangeLogs([]);
    }
  }, [profileId]);

  const load = useCallback(async () => {
    if (!profileId) return;
    setLoadError("");
    setRefreshing(true);
    try {
      const payload = await getResellerProfileDetails(profileId);
      setData(payload);
      const r = payload.reseller;
      const partnersData =
        Array.isArray(payload.partners) && payload.partners.length > 0
          ? payload.partners.map((p) => ({
              partner_name: p.partner_name || "",
              contact_no: p.contact_no || "",
            }))
          : [{ partner_name: r.name || "", contact_no: r.phone || "" }];
      setEditForm({
        name: r.name || "",
        company_name: r.company_name || "",
        phone: r.phone || "",
        pop_location: r.pop_location || "",
        latitude: r.latitude || "",
        longitude: r.longitude || "",
        reseller_code: r.reseller_code || "",
        status: r.status || "active",
        partner_type: r.partner_type || "distribution_partner",
        partners: partnersData,
        iig_bw: Number(r.iig_bw || 0),
        bdix_bw: Number(r.bdix_bw || 0),
        ggc_bw: Number(r.ggc_bw || 0),
        fna_bw: Number(r.fna_bw || 0),
        cdn_bw: Number(r.cdn_bw || 0),
        bcdn_bw: Number(r.bcdn_bw || 0),
        ncdn_bw: Number(r.ncdn_bw || 0),
        pni_bw: Number(r.pni_bw || 0),
        nttn_capacity: Number(r.nttn_capacity || 0),
        nttn_type: r.nttn_type || "",
        nttn_link: r.nttn_link || "",
        connection_type: r.connection_type || "",
        next_pay_date: toDhakaDateInputValue(r.next_pay_date),
        security_deposit: Number(r.security_deposit || 0),
        otc_charge: Number(r.otc_charge || 0),
        real_ip_count: Number(r.real_ip_count || 0),
        real_ip_price: Number(r.real_ip_price || 0),
        channel_user_count: Number(r.channel_user_count || 0),
        profit_share_percentage: Number(r.profit_share_percentage || 0),
        joining_date: toDhakaDateInputValue(r.joining_date || r.created_at),
      });

      if (
        r.partner_type !== "channel_partner" &&
        payload?.permissions?.can_view_financials
      ) {
        loadRateChangeLogs();
      } else {
        setRateChangeLogs([]);
      }
    } catch (e) {
      setData(null);
      setLoadError(
        e?.response?.data?.message || "পার্টনারের প্রোফাইল লোড করা যায়নি",
      );
    } finally {
      setRefreshing(false);
    }
  }, [profileId, loadRateChangeLogs]);

  useEffect(() => {
    load();
  }, [load]);

  const submitPayment = async (e) => {
    e.preventDefault();
    if (!Number(paymentAmount) || submittingRef.current) return;
    submittingRef.current = true;
    setPaymentSaving(true);
    const idempotencyKey = genIdempotencyKey();
    try {
      const note = `Payment Received (${paymentMethod}): ${Number(paymentAmount).toFixed(2)} Tk.${paymentNote ? ` Note: ${paymentNote}` : ""}`;
      await addBillingLog({
        reseller_id: profileId,
        log_type: "payment",
        amount: Number(paymentAmount),
        note,
        effective_date: `${paymentDate}T${new Date().toTimeString().slice(0, 8)}`,
        idempotency_key: idempotencyKey,
      });
      toast.success("পেমেন্ট সফলভাবে সংরক্ষিত হয়েছে");
      setShowPay(false);
      setPaymentAmount("");
      setPaymentMethod("Cash");
      setPaymentNote("");
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.message || "পেমেন্ট সেভ করা যায়নি");
    } finally {
      setPaymentSaving(false);
      submittingRef.current = false;
    }
  };

  const submitDiscount = async (e) => {
    e.preventDefault();
    if (!Number(discountAmount) || submittingRef.current) return;
    submittingRef.current = true;
    setDiscountSaving(true);
    const idempotencyKey = genIdempotencyKey();
    try {
      const payload = {
        amount: Number(discountAmount),
        note: discountNote || "Monthly discount",
        effective_date: `${discountDate}T${new Date().toTimeString().slice(0, 8)}`,
        idempotency_key: idempotencyKey,
      };
      await addDiscount(profileId, payload);
      toast.success("ডিসকাউন্ট সফলভাবে সংরক্ষিত হয়েছে");
      setShowDiscount(false);
      setDiscountAmount("");
      setDiscountNote("");
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.message || "ডিসকাউন্ট সেভ করা যায়নি");
    } finally {
      setDiscountSaving(false);
      submittingRef.current = false;
    }
  };

  const submitProductCharge = async (e) => {
    e.preventDefault();
    if (!Number(productChargeAmount) || submittingRef.current) return;
    submittingRef.current = true;
    setProductChargeSaving(true);
    const idempotencyKey = genIdempotencyKey();
    try {
      const note = `Product Charge: ${Number(productChargeAmount).toFixed(2)} Tk.${productChargeNote ? ` Note: ${productChargeNote}` : ""}`;
      await addBillingLog({
        reseller_id: profileId,
        log_type: "product",
        amount: Number(productChargeAmount),
        note,
        effective_date: `${productChargeDate}T${new Date().toTimeString().slice(0, 8)}`,
        idempotency_key: idempotencyKey,
      });
      toast.success("প্রোডাক্ট চার্জ যোগ করা হয়েছে");
      setShowProductCharge(false);
      setProductChargeAmount("");
      setProductChargeNote("");
      await load();
    } catch (err) {
      toast.error(
        err?.response?.data?.message || "প্রোডাক্ট চার্জ যোগ করা যায়নি",
      );
    } finally {
      setProductChargeSaving(false);
      submittingRef.current = false;
    }
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...editForm };
      if (!String(payload.password || "").trim()) delete payload.password;

      // Never send ignored/bypassed computed or rate fields from general profile edit
      delete payload.monthly_rate;
      delete payload.due_amount;
      [
        "rate_iig",
        "rate_bdix",
        "rate_ggc",
        "rate_fna",
        "rate_cdn",
        "rate_bcdn",
        "rate_ncdn",
        "rate_pni",
        "rate_nttn",
      ].forEach((k) => delete payload[k]);

      if (Array.isArray(payload.partners)) {
        const cleaned = payload.partners.filter(
          (p) =>
            String(p.partner_name || "").trim() ||
            String(p.contact_no || "").trim(),
        );
        payload.partners = cleaned;
        if (cleaned.length > 0) {
          if (cleaned[0].partner_name.trim()) {
            payload.name = cleaned[0].partner_name.trim();
          }
          payload.phone = cleaned[0].contact_no.trim();
        }
      } else {
        delete payload.partners;
      }

      if (payload.partner_type !== "channel_partner") {
        delete payload.channel_user_count;
      }
      if (
        payload.partner_type !== "channel_partner" &&
        payload.partner_type !== "mac_partner"
      ) {
        delete payload.profit_share_percentage;
      }

      await updateReseller(profileId, payload);
      toast.success("প্রোফাইল সফলভাবে আপডেট হয়েছে");
      setShowEdit(false);
      await load();
    } catch (err) {
      console.error("Update failed:", err);
      toast.error(err?.response?.data?.message || "আপডেট করা যায়নি");
    } finally {
      setSaving(false);
    }
  };

  const openRateChangeModal = () => {
    const r = data?.reseller || {};
    setRateChangeForm({
      effective_date: getDhakaDateYmd(),
      note: "",
      rate_iig: Number(r.rate_iig || 0),
      rate_bdix: Number(r.rate_bdix || 0),
      rate_ggc: Number(r.rate_ggc || 0),
      rate_fna: Number(r.rate_fna || 0),
      rate_cdn: Number(r.rate_cdn || 0),
      rate_bcdn: Number(r.rate_bcdn || 0),
      rate_ncdn: Number(r.rate_ncdn || 0),
      rate_pni: Number(r.rate_pni || 0),
      rate_nttn: Number(r.rate_nttn || 0),
    });
    setShowRateChange(true);
  };

  const submitRateChange = async (e) => {
    e.preventDefault();
    setRateChangeSaving(true);
    try {
      const result = await changeResellerRate(profileId, rateChangeForm);
      setShowRateChange(false);
      await load();
      if (
        result?.new_projected_bill !== undefined &&
        result?.new_projected_bill !== null
      ) {
        toast.success(
          `রেট আপডেট হয়েছে! নতুন প্রজেক্টেড বিল: ৳${Number(result.new_projected_bill).toLocaleString("en-BD", { minimumFractionDigits: 2 })}`,
        );
      } else {
        toast.success("ব্যান্ডউইথ রেট সফলভাবে আপডেট হয়েছে");
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "রেট পরিবর্তন সেভ করা যায়নি");
    } finally {
      setRateChangeSaving(false);
    }
  };

  return {
    data,
    loadError,
    refreshing,
    saving,
    load,
    // Modal states
    showPay,
    setShowPay,
    showDiscount,
    setShowDiscount,
    showEdit,
    setShowEdit,
    showBillHistory,
    setShowBillHistory,
    showRateChange,
    setShowRateChange,
    // Payment form
    paymentSaving,
    paymentAmount,
    setPaymentAmount,
    paymentDate,
    setPaymentDate,
    paymentMethod,
    setPaymentMethod,
    paymentNote,
    setPaymentNote,
    submitPayment,
    // Discount form
    discountSaving,
    discountAmount,
    setDiscountAmount,
    discountDate,
    setDiscountDate,
    discountNote,
    setDiscountNote,
    submitDiscount,
    // Product Charge form
    productChargeSaving,
    showProductCharge,
    setShowProductCharge,
    productChargeAmount,
    setProductChargeAmount,
    productChargeDate,
    setProductChargeDate,
    productChargeNote,
    setProductChargeNote,
    submitProductCharge,
    // Edit form
    editForm,
    setEditForm,
    saveProfile,
    // Rate change
    rateChangeForm,
    setRateChangeForm,
    rateChangeSaving,
    rateChangeLogs,
    openRateChangeModal,
    submitRateChange,
  };
};
