import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import moment from 'moment';
import { Link, useSearchParams } from 'react-router-dom';
import { getResellers } from '../services/resellerService';
import {
  convertOnboardingToReseller,
  createPartnerOnboarding,
  deletePartnerOnboarding,
  getPartnerOnboarding,
  getPartnerOnboardings,
  updateOnboardingStatus,
  updatePartnerOnboarding,
} from '../services/partnerOnboardingService';
import PartnerOnboardingPreview from '../components/PartnerOnboardingPreview';
import SavedOnboardingsModal from '../components/SavedOnboardingsModal';
import { confirmAction } from '../utils/confirm';
import { notify } from '../utils/notify';
import { isSuperAdminUser } from '../utils/pageAccess';
import { t } from '../i18n';
import {
  canReviewOnboardingClient,
  clearLocalOnboardingDraft,
  computeExpiryDate,
  computeTotalDistributionMbps,
  defaultFormData,
  emptyOwnerRow,
  emptyStaffRow,
  loadLocalOnboardingDraft,
  mapDbPartnerType,
  parseLatLngPair,
  saveLocalOnboardingDraft,
  toDisplayDate,
  toInputDate,
} from '../utils/partnerOnboardingFormUtils';
import './PartnerOnboardingForm.css';

const STEPS = ['step1', 'step2', 'step3', 'step4'];
const DIST_BW_FIELDS = new Set(['distIig', 'distGgc', 'distFna', 'distBdix', 'distCdn', 'distNttn']);

const PartnerOnboardingForm = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const [formData, setFormData] = useState(() => defaultFormData(user));
  const fileInputRef = useRef(null);
  const objectUrlRef = useRef(null);

  const [partners, setPartners] = useState([]);
  const [partnersLoading, setPartnersLoading] = useState(false);
  const [selectedPartnerId, setSelectedPartnerId] = useState('');
  const [partnerSearch, setPartnerSearch] = useState('');

  // DB onboarding persistence
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingStatus, setEditingStatus] = useState('draft');
  const [editingResellerId, setEditingResellerId] = useState(null);
  const [editingSubmittedBy, setEditingSubmittedBy] = useState(null);

  const [myOnboardings, setMyOnboardings] = useState([]);
  const [listLoading, setListLoading] = useState(false);
  const [showMyModal, setShowMyModal] = useState(false);
  const [pendingPhotoFile, setPendingPhotoFile] = useState(null);
  const [tempPasswordInfo, setTempPasswordInfo] = useState(null);

  // Navigation, layout & smart helpers
  const [mobileView, setMobileView] = useState('form'); // 'form' | 'preview'
  const [desktopShowPreview, setDesktopShowPreview] = useState(true);
  const [activeStep, setActiveStep] = useState('step1');
  const [openSteps, setOpenSteps] = useState({
    step1: true,
    step2: true,
    step3: false,
    step4: false,
  });
  const [gpsLoading, setGpsLoading] = useState(false);
  const [distTotalManual, setDistTotalManual] = useState(false);
  const [expiryManual, setExpiryManual] = useState(false);
  const [localDraftPrompt, setLocalDraftPrompt] = useState(null);
  const [localSavedAt, setLocalSavedAt] = useState(null);

  const [searchParamsQ] = useSearchParams();
  const appliedPartnerTypeRef = useRef(false);
  const appliedResellerRef = useRef(false);
  const appliedOnboardingRef = useRef(false);
  const saveMsgTimerRef = useRef(null);
  const submittingRef = useRef(false);

  const revokeTempPhotoUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => () => revokeTempPhotoUrl(), [revokeTempPhotoUrl]);

  useEffect(() => () => {
    if (saveMsgTimerRef.current) clearTimeout(saveMsgTimerRef.current);
  }, []);

  // Check for unsaved local draft when creating a new form (without deep-link)
  useEffect(() => {
    if (editingId || searchParamsQ.get('onboarding_id')) return;
    const saved = loadLocalOnboardingDraft();
    if (saved?.data && (saved.data.partnerName || saved.data.contactNumber || saved.data.partnerUserId)) {
      setLocalDraftPrompt(saved);
    }
  }, [editingId, searchParamsQ]);

  // Auto-save unsaved new form drafts locally (debounced)
  useEffect(() => {
    if (editingId) return;
    const hasMeaningfulData = Boolean(
      String(formData.partnerName || '').trim() ||
        String(formData.contactNumber || '').trim() ||
        String(formData.partnerUserId || '').trim() ||
        String(formData.address || '').trim()
    );
    if (!hasMeaningfulData) return;
    const timer = setTimeout(() => {
      saveLocalOnboardingDraft(formData);
      setLocalSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 800);
    return () => clearTimeout(timer);
  }, [formData, editingId]);

  // Honor ?partner_type=...
  useEffect(() => {
    const raw = String(searchParamsQ.get('partner_type') || '').trim().toLowerCase();
    if (editingId || !raw || appliedPartnerTypeRef.current === raw) return;
    let mapped = null;
    if (['mac', 'mac_partner'].includes(raw)) mapped = 'mac';
    else if (['distribution', 'distribution_partner', 'dist'].includes(raw)) mapped = 'distribution';
    else if (['channel', 'channel_partner', 'chanel', 'chanel_partner'].includes(raw)) mapped = 'channel';
    if (mapped) {
      appliedPartnerTypeRef.current = raw;
      setFormData((prev) => (prev.partnerType === mapped ? prev : { ...prev, partnerType: mapped }));
    }
  }, [searchParamsQ, editingId]);

  // Load resellers for quick linking/autofill
  useEffect(() => {
    let cancelled = false;
    const loadPartners = async () => {
      setPartnersLoading(true);
      try {
        const data = await getResellers('', { status: 'all', limit: 500 });
        if (!cancelled) setPartners(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setPartners([]);
      } finally {
        if (!cancelled) setPartnersLoading(false);
      }
    };
    loadPartners();
    return () => {
      cancelled = true;
    };
  }, []);

  const showTempMsg = useCallback((msg, isError = false) => {
    if (saveMsgTimerRef.current) clearTimeout(saveMsgTimerRef.current);
    setSaveMsg(msg);
    if (isError) notify.error(msg);
    else if (msg) notify.success(msg);
    saveMsgTimerRef.current = setTimeout(() => setSaveMsg(''), 4500);
  }, []);

  const entryMode = editingResellerId ? 'existing' : formData.entryMode === 'existing' ? 'existing' : 'new';
  const activeLinkedResellerId = editingResellerId || formData.resellerId || null;
  const isDbLinkedLocked = Boolean(editingId && editingResellerId);

  const filteredPartners = useMemo(() => {
    const term = partnerSearch.trim().toLowerCase();
    if (!term) return partners;
    return partners.filter(
      (p) =>
        String(p.id).includes(term) ||
        (p.reseller_code || '').toLowerCase().includes(term) ||
        (p.name || '').toLowerCase().includes(term) ||
        (p.contact_number || p.phone || '').includes(term)
    );
  }, [partners, partnerSearch]);

  const linkedPartner = useMemo(() => {
    if (!activeLinkedResellerId && !selectedPartnerId) return null;
    return (
      partners.find(
        (p) =>
          (activeLinkedResellerId && Number(p.id) === Number(activeLinkedResellerId)) ||
          (selectedPartnerId && (String(p.id) === String(selectedPartnerId) || String(p.reseller_code) === String(selectedPartnerId)))
      ) || null
    );
  }, [partners, activeLinkedResellerId, selectedPartnerId]);

  const duplicateCandidate = useMemo(() => {
    if (entryMode !== 'new' || editingId || editingResellerId || !partners.length) return null;
    const codeNorm = String(formData.partnerUserId || '').trim().toLowerCase();
    const phoneDigits = String(formData.contactNumber || '').replace(/\D/g, '');
    const phoneTail = phoneDigits.length >= 8 ? phoneDigits.slice(-11) : '';
    if (!codeNorm && !phoneTail) return null;
    for (const p of partners) {
      const pCode = String(p.reseller_code || '').trim().toLowerCase();
      if (codeNorm && pCode && codeNorm === pCode) {
        return { partner: p, reason: 'code' };
      }
      if (phoneTail) {
        const pDigits = String(p.contact_number || p.phone || '').replace(/\D/g, '');
        if (pDigits.length >= 8 && pDigits.slice(-11) === phoneTail) {
          return { partner: p, reason: 'phone' };
        }
      }
    }
    return null;
  }, [entryMode, editingId, editingResellerId, partners, formData.partnerUserId, formData.contactNumber]);

  const applyExistingPartnerToForm = useCallback(
    (partner) => {
      if (!partner) return;
      const joinDate = partner.joining_date || partner.created_at;
      const mappedType = mapDbPartnerType(partner.partner_type);
      setSelectedPartnerId(String(partner.id));
      setFormData((prev) => {
        const next = {
          ...prev,
          entryMode: 'existing',
          resellerId: partner.id,
          partnerUserId: partner.reseller_code || String(partner.id),
          partnerName: partner.name || prev.partnerName || '',
          contactNumber: partner.contact_number || partner.phone || prev.contactNumber || '',
          address: partner.address || partner.pop_location || prev.address || '',
          partnerType: mappedType || prev.partnerType,
          onboardingDate: joinDate ? moment(joinDate).format('DD/MM/YYYY') : prev.onboardingDate,
          ...(partner.latitude && !prev.latitude ? { latitude: String(partner.latitude) } : {}),
          ...(partner.longitude && !prev.longitude ? { longitude: String(partner.longitude) } : {}),
          ...(!prev.distIig && Number(partner.iig_bw) > 0 ? { distIig: String(partner.iig_bw) } : {}),
          ...(!prev.distGgc && Number(partner.ggc_bw) > 0 ? { distGgc: String(partner.ggc_bw) } : {}),
          ...(!prev.distFna && Number(partner.fna_bw) > 0 ? { distFna: String(partner.fna_bw) } : {}),
          ...(!prev.distBdix && Number(partner.bdix_bw) > 0 ? { distBdix: String(partner.bdix_bw) } : {}),
          ...(!prev.distCdn && Number(partner.cdn_bw) > 0 ? { distCdn: String(partner.cdn_bw) } : {}),
          ...(!prev.distNttnCapacity && Number(partner.nttn_capacity) > 0 ? { distNttnCapacity: String(partner.nttn_capacity) } : {}),
          ...(!prev.distNttnLinkId && partner.nttn_link ? { distNttnLinkId: String(partner.nttn_link) } : {}),
        };
        if (!distTotalManual && mappedType === 'distribution') {
          const sum = computeTotalDistributionMbps(next);
          if (sum !== '') next.distTotalCapacity = sum;
        }
        return next;
      });
    },
    [distTotalManual]
  );

  const handleEntryModeChange = (nextMode) => {
    if (isDbLinkedLocked) return;
    if (nextMode === 'existing') {
      setFormData((prev) => ({ ...prev, entryMode: 'existing' }));
      return;
    }
    const hadLinked = Boolean(formData.resellerId || selectedPartnerId);
    setSelectedPartnerId('');
    setPartnerSearch('');
    setFormData((prev) => ({
      ...prev,
      entryMode: 'new',
      resellerId: null,
      ...(hadLinked
        ? {
            partnerUserId: '',
            partnerName: '',
            contactNumber: '',
            address: '',
            latitude: '',
            longitude: '',
          }
        : {}),
    }));
  };

  const handleUnlinkPartner = () => {
    if (isDbLinkedLocked) return;
    setSelectedPartnerId('');
    setFormData((prev) => ({
      ...prev,
      resellerId: null,
      partnerUserId: '',
      partnerName: '',
      contactNumber: '',
      address: '',
      latitude: '',
      longitude: '',
    }));
  };

  const handlePartnerSelect = (e) => {
    const value = e.target.value;
    setSelectedPartnerId(value);
    if (!value) {
      handleUnlinkPartner();
      return;
    }
    const partner = partners.find((p) => String(p.id) === String(value) || String(p.reseller_code) === String(value));
    if (!partner) return;
    applyExistingPartnerToForm(partner);
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;

    if (name.startsWith('owner_')) {
      const [, idxRaw, field] = name.split('_');
      const idx = parseInt(idxRaw, 10);
      setFormData((prev) => {
        const owners = [...prev.owners];
        owners[idx] = { ...owners[idx], [field]: type === 'checkbox' ? checked : value };
        return { ...prev, owners };
      });
      return;
    }

    if (name.startsWith('approval_')) {
      const [, idxRaw, field] = name.split('_');
      const idx = parseInt(idxRaw, 10);
      setFormData((prev) => {
        const approvals = [...prev.approvals];
        approvals[idx] = { ...approvals[idx], [field]: value };
        return { ...prev, approvals };
      });
      return;
    }

    if (name.startsWith('staffmember_')) {
      const [, idxRaw, field] = name.split('_');
      const idx = parseInt(idxRaw, 10);
      setFormData((prev) => {
        const members = [...prev.staffMembers];
        members[idx] = { ...members[idx], [field]: value };
        return { ...prev, staffMembers: members };
      });
      return;
    }

    if (name === 'latitude') {
      const pair = parseLatLngPair(value);
      if (pair) {
        setFormData((prev) => ({ ...prev, latitude: pair.lat, longitude: pair.lng }));
        return;
      }
    }

    if (name === 'distTotalCapacity') {
      setDistTotalManual(value.trim() !== '');
    }

    if (name === 'agreementExpiryDate') {
      setExpiryManual(value.trim() !== '');
    }

    const nextVal = type === 'checkbox' ? checked : value;

    setFormData((prev) => {
      const updated = { ...prev, [name]: nextVal };

      // Auto-sum Distribution capacity when bandwidth values change
      if (DIST_BW_FIELDS.has(name) && !distTotalManual) {
        updated.distTotalCapacity = computeTotalDistributionMbps(updated);
      }

      // Auto-compute Agreement Expiry Date when start date or duration changes
      if ((name === 'agreementStartDate' || name === 'agreementDuration') && !expiryManual) {
        const autoExp = computeExpiryDate(updated.agreementStartDate, updated.agreementDuration);
        if (autoExp) updated.agreementExpiryDate = autoExp;
      }

      return updated;
    });
  };

  const handleDateFieldChange = (fieldName, isoValue) => {
    const formatted = isoValue ? toDisplayDate(isoValue) : '';
    setFormData((prev) => {
      const updated = { ...prev, [fieldName]: formatted };
      if (fieldName === 'agreementStartDate' && !expiryManual) {
        const autoExp = computeExpiryDate(formatted, updated.agreementDuration);
        if (autoExp) updated.agreementExpiryDate = autoExp;
      }
      if (fieldName === 'agreementExpiryDate') {
        setExpiryManual(Boolean(formatted));
      }
      return updated;
    });
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      notify.error(t('partnerOnboarding.gpsUnsupported'));
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        setFormData((prev) => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
        notify.success(t('partnerOnboarding.gpsSuccess'));
      },
      () => {
        setGpsLoading(false);
        notify.error(t('partnerOnboarding.gpsError'));
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      notify.error('Image must be under 2MB.');
      e.target.value = '';
      return;
    }
    if (file.type && !file.type.startsWith('image/')) {
      notify.error('Please upload an image file only');
      e.target.value = '';
      return;
    }
    revokeTempPhotoUrl();
    const previewUrl = URL.createObjectURL(file);
    objectUrlRef.current = previewUrl;
    setPendingPhotoFile(file);
    setFormData((prev) => ({ ...prev, partnerPhoto: previewUrl }));
  };

  const handleReset = useCallback(() => {
    revokeTempPhotoUrl();
    clearLocalOnboardingDraft();
    setLocalDraftPrompt(null);
    setLocalSavedAt(null);
    setFormData(defaultFormData(user));
    setSelectedPartnerId('');
    setPartnerSearch('');
    setPendingPhotoFile(null);
    setTempPasswordInfo(null);
    setEditingId(null);
    setEditingStatus('draft');
    setEditingResellerId(null);
    setEditingSubmittedBy(null);
    setDistTotalManual(false);
    setExpiryManual(false);
    setActiveStep('step1');
    setOpenSteps({ step1: true, step2: true, step3: false, step4: false });
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [revokeTempPhotoUrl, user]);

  const handleResetConfirm = async () => {
    if (!(await confirmAction({ title: 'Reset form? All unsaved changes will be lost', danger: true }))) return;
    handleReset();
  };

  const handleRestoreLocalDraft = () => {
    if (!localDraftPrompt?.data) return;
    setFormData({ ...defaultFormData(user), ...localDraftPrompt.data });
    setLocalDraftPrompt(null);
    notify.success('Local draft restored');
  };

  const handleDiscardLocalDraft = () => {
    clearLocalOnboardingDraft();
    setLocalDraftPrompt(null);
  };

  const handleSave = async (targetStatus = 'draft') => {
    if (entryMode === 'existing' && !activeLinkedResellerId) {
      setOpenSteps((p) => ({ ...p, step1: true }));
      showTempMsg(t('partnerOnboarding.saveExistingRequired'), true);
      return;
    }
    if (!formData.partnerName || !String(formData.partnerName).trim()) {
      setOpenSteps((p) => ({ ...p, step1: true }));
      showTempMsg('Partner name is required', true);
      return;
    }
    if (entryMode === 'new' && !editingId && duplicateCandidate?.reason === 'code') {
      setOpenSteps((p) => ({ ...p, step1: true }));
      showTempMsg(
        t('partnerOnboarding.duplicateMatchFound', {
          name: duplicateCandidate.partner.name,
          id: duplicateCandidate.partner.id,
        }),
        true
      );
      return;
    }
    const commRaw = String(formData.agentCommissionPct ?? '').trim();
    if (commRaw !== '' && !/^\d+(\.\d{1,2})?$/.test(commRaw.replace(/%/g, '').trim())) {
      setOpenSteps((p) => ({ ...p, step2: true }));
      showTempMsg('Agent Commission must be a number (e.g. 5 or 7.5)', true);
      return;
    }
    if (commRaw !== '') {
      const commNum = parseFloat(commRaw.replace(/%/g, '').trim());
      if (Number.isNaN(commNum) || commNum < 0 || commNum > 100) {
        setOpenSteps((p) => ({ ...p, step2: true }));
        showTempMsg('Agent Commission must be between 0 and 100', true);
        return;
      }
    }
    if (targetStatus !== 'draft') {
      if (!String(formData.contactNumber || '').trim()) {
        setOpenSteps((p) => ({ ...p, step1: true }));
        showTempMsg('Contact number is required', true);
        return;
      }
      if (!String(formData.address || '').trim()) {
        setOpenSteps((p) => ({ ...p, step1: true }));
        showTempMsg('Address is required', true);
        return;
      }
      if (formData.latitude && Number.isNaN(parseFloat(formData.latitude))) {
        setOpenSteps((p) => ({ ...p, step1: true }));
        showTempMsg('Please enter a valid Latitude', true);
        return;
      }
      if (formData.longitude && Number.isNaN(parseFloat(formData.longitude))) {
        setOpenSteps((p) => ({ ...p, step1: true }));
        showTempMsg('Please enter a valid Longitude', true);
        return;
      }
      if (formData.partnerType === 'distribution' && !String(formData.distNttnProvider || formData.distNttnLinkId || '').trim()) {
        notify.info('NTTN Provider/Link ID is empty — you can add it later');
      }
    }

    if (submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    try {
      let effectiveStatus = targetStatus;
      if (editingId && editingStatus !== 'draft' && targetStatus === 'draft') {
        effectiveStatus = editingStatus;
      }
      const resolvedResellerId = entryMode === 'existing' ? activeLinkedResellerId : null;
      const payload = {
        ...formData,
        entryMode,
        resellerId: resolvedResellerId,
        reseller_id: resolvedResellerId,
        status: effectiveStatus,
      };
      // Never send blob/large base64 URLs to the backend
      if (
        String(payload.partnerPhoto || '').startsWith('blob:') ||
        (pendingPhotoFile && String(payload.partnerPhoto || '').startsWith('data:'))
      ) {
        delete payload.partnerPhoto;
      }

      let result;
      if (editingId) {
        result = await updatePartnerOnboarding(editingId, payload, pendingPhotoFile);
        if (result.reseller_id) showTempMsg(`Updated — Reseller #${result.reseller_id} synced`);
        else showTempMsg(effectiveStatus === 'submitted' ? 'Submitted successfully — reseller pending' : 'Update successful');
      } else {
        result = await createPartnerOnboarding(payload, pendingPhotoFile);
        setEditingId(result.id);
        setEditingSubmittedBy(result.submitted_by ?? user?.id ?? null);
        clearLocalOnboardingDraft();
        setLocalDraftPrompt(null);
        setLocalSavedAt(null);
        if (result.reseller_created) {
          if (result.tempPassword) {
            setTempPasswordInfo({
              password: result.tempPassword,
              resellerId: result.reseller_id,
              resellerCode: result.reseller_code,
            });
          }
          showTempMsg(`Partner created — Reseller #${result.reseller_id} (${result.reseller_code})`);
        } else if (result.reseller_id) {
          showTempMsg(
            t('partnerOnboarding.linkedExistingSuccess', {
              id: result.reseller_id,
              code: result.reseller_code || formData.partnerUserId || result.reseller_id,
            })
          );
        } else if (targetStatus === 'draft') {
          showTempMsg('Draft saved — click "Save & Create Partner" when ready');
        } else {
          showTempMsg('Saved successfully');
        }
      }

      const finalResellerId = result.reseller_id || result.resellerId || resolvedResellerId || null;
      setEditingStatus(result.status || effectiveStatus || targetStatus);
      setEditingResellerId(finalResellerId);
      if (finalResellerId) setSelectedPartnerId(String(finalResellerId));
      setFormData((prev) => ({
        ...prev,
        entryMode: finalResellerId ? 'existing' : entryMode,
        resellerId: finalResellerId,
        ...(result.reseller_code ? { partnerUserId: result.reseller_code } : {}),
        ...(result.photo_path ? { partnerPhoto: result.photo_path } : {}),
      }));
      if (result.photo_path) {
        revokeTempPhotoUrl();
      }
      setPendingPhotoFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

      if (myOnboardings.length) {
        try {
          const data = await getPartnerOnboardings({ limit: 100 });
          setMyOnboardings(data.rows || data || []);
        } catch (_) {}
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err.message || 'Save failed';
      showTempMsg(msg, true);
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const handleLoadMy = async () => {
    setShowMyModal(true);
    setListLoading(true);
    try {
      const data = await getPartnerOnboardings({ limit: 100 });
      setMyOnboardings(data.rows || data || []);
    } catch (err) {
      showTempMsg(err?.response?.data?.message || 'Load failed', true);
    } finally {
      setListLoading(false);
    }
  };

  const handleLoadOne = useCallback(
    async (id) => {
      try {
        const row = await getPartnerOnboarding(id);
        const fd = row.form_data || {};
        const photoFallback = fd.partnerPhoto || fd.partner_photo || fd._uploadedPhotoPath || row.photo_path || '';
        const loadedRef = fd.refNumber || fd.ref_number || row.ref_number || defaultFormData(user).refNumber;
        const base = defaultFormData(user);
        const loadedOwners = Array.isArray(fd.owners) && fd.owners.length ? fd.owners : [emptyOwnerRow()];
        const loadedStaff = Array.isArray(fd.staffMembers) && fd.staffMembers.length ? fd.staffMembers : [emptyStaffRow()];

        revokeTempPhotoUrl();
        clearLocalOnboardingDraft();
        setLocalDraftPrompt(null);
        setFormData({
          ...base,
          ...fd,
          entryMode: row.reseller_id ? 'existing' : fd.entryMode || 'new',
          resellerId: row.reseller_id || fd.resellerId || null,
          refNumber: loadedRef,
          partnerPhoto: photoFallback,
          owners: loadedOwners,
          staffMembers: loadedStaff,
        });
        setEditingId(row.id);
        setEditingStatus(row.status || 'draft');
        setEditingResellerId(row.reseller_id || null);
        setEditingSubmittedBy(row.submitted_by ?? null);
        setSelectedPartnerId(row.reseller_id ? String(row.reseller_id) : '');
        setPendingPhotoFile(null);
        setTempPasswordInfo(null);
        setDistTotalManual(Boolean(fd.distTotalCapacity));
        setExpiryManual(Boolean(fd.agreementExpiryDate));
        setShowMyModal(false);
        setOpenSteps({ step1: true, step2: true, step3: true, step4: true });
        showTempMsg('Loaded — edit mode');
      } catch {
        showTempMsg('Load failed', true);
      }
    },
    [revokeTempPhotoUrl, showTempMsg, user]
  );

  const handleDeleteOne = async (id) => {
    if (!(await confirmAction({ title: 'Delete this onboarding?', danger: true }))) return;
    try {
      await deletePartnerOnboarding(id);
      setMyOnboardings((prev) => prev.filter((r) => r.id !== id));
      if (editingId === id) handleReset();
      notify.success('Deleted successfully');
    } catch (err) {
      const m = err?.response?.data?.message || 'Failed to delete';
      notify.error(m);
      showTempMsg(m, true);
    }
  };

  const handleStatusChange = async (newStatus) => {
    if (!editingId) {
      showTempMsg('Please save first', true);
      return;
    }
    if (newStatus === 'approved' && !(await confirmAction({ title: 'Approve? Reseller will become Active', danger: false }))) return;
    if (newStatus === 'rejected' && !(await confirmAction({ title: 'Reject? Reseller will become Suspended', danger: true }))) return;
    if (saving) return;
    setSaving(true);
    try {
      const updated = await updateOnboardingStatus(editingId, newStatus);
      setEditingStatus(updated.status || newStatus);
      if (updated.form_data?.approvals) {
        setFormData((prev) => ({ ...prev, approvals: updated.form_data.approvals }));
      }
      if (updated.reseller_status) notify.info(`Reseller is now ${updated.reseller_status}`);
      showTempMsg(`Status updated to ${newStatus}`);
    } catch (err) {
      const m = err?.response?.data?.message || 'Failed to update status';
      showTempMsg(m, true);
    } finally {
      setSaving(false);
    }
  };

  const handleConvert = async () => {
    if (!editingId) {
      showTempMsg('Please save first', true);
      return;
    }
    if (!(await confirmAction({ title: 'Create a new Partner from this onboarding?', text: 'A new row will be created in the resellers table', danger: true }))) return;
    setSaving(true);
    try {
      const res = await convertOnboardingToReseller(editingId);
      if (res.tempPassword) {
        setTempPasswordInfo({ password: res.tempPassword, resellerId: res.reseller_id, resellerCode: res.reseller_code });
      }
      showTempMsg(`Partner created — ID ${res.reseller_id} (${res.reseller_code})`);
      setEditingStatus('converted');
      setEditingResellerId(res.reseller_id || null);
      try {
        const data = await getResellers('', { status: 'all' });
        if (Array.isArray(data)) setPartners(data);
      } catch (_) {}
    } catch (err) {
      const msg = err?.response?.data?.message || err.message || 'Conversion failed';
      showTempMsg(msg, true);
    } finally {
      setSaving(false);
    }
  };

  // Deep-link: ?onboarding_id=XX auto-load, ?reseller_id=YY pre-select in Link Existing mode
  useEffect(() => {
    const oid = searchParamsQ.get('onboarding_id');
    if (oid && !editingId && appliedOnboardingRef.current !== oid) {
      appliedOnboardingRef.current = oid;
      handleLoadOne(oid);
    }
    const rid = searchParamsQ.get('reseller_id');
    if (rid && !editingId && !oid && appliedResellerRef.current !== rid) {
      const parsedRid = parseInt(rid, 10) || null;
      setFormData((prev) =>
        prev.entryMode === 'existing' && Number(prev.resellerId) === Number(parsedRid)
          ? prev
          : { ...prev, entryMode: 'existing', resellerId: parsedRid || prev.resellerId }
      );
      if (parsedRid) setSelectedPartnerId(String(parsedRid));
      const p = partners.find((x) => String(x.id) === String(rid) || String(x.reseller_code) === String(rid));
      if (p) {
        appliedResellerRef.current = rid;
        applyExistingPartnerToForm(p);
      }
    }
  }, [editingId, handleLoadOne, searchParamsQ, partners, applyExistingPartnerToForm]);

  const isMac = formData.partnerType === 'mac';
  const isDist = formData.partnerType === 'distribution';
  const isChannel = formData.partnerType === 'channel';

  const canModifyApprovals = useMemo(() => {
    if (!canReviewOnboardingClient(user)) return false;
    if (isSuperAdminUser(user)) return true;
    const ownerId = editingSubmittedBy ?? user?.id;
    return Number(ownerId) !== Number(user?.id);
  }, [user, editingSubmittedBy]);

  const jumpToStep = (stepKey) => {
    setActiveStep(stepKey);
    setOpenSteps((prev) => ({ ...prev, [stepKey]: true }));
    setTimeout(() => {
      document.getElementById(`po-section-${stepKey}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const toggleStep = (stepKey) => {
    setActiveStep(stepKey);
    setOpenSteps((prev) => ({ ...prev, [stepKey]: !prev[stepKey] }));
  };

  const activeIdx = STEPS.indexOf(activeStep);

  return (
    <div className="po-workspace">
      {/* Top Bar */}
      <header className="po-topbar no-print">
        <div className="po-topbar-brand">
          <div className="po-topbar-icon" aria-hidden="true">
            <i className="fas fa-handshake" />
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 className="po-topbar-title">{t('partnerOnboarding.pageTitle')}</h1>
            <div className="po-topbar-meta">
              <span>{t('partnerOnboarding.pageSubtitle')}</span>
              {editingId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {editingStatus === 'converted'
                      ? t('partnerOnboarding.convertedBanner')
                      : t('partnerOnboarding.editBanner', { id: editingId })}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{formData.refNumber}</span>
              {!editingId && localSavedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{t('partnerOnboarding.localSavedHint')} ({localSavedAt})</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="po-topbar-actions">
          {/* Mobile View Switcher */}
          <div className="po-seg-group d-lg-none" role="tablist" aria-label="View mode">
            <button
              type="button"
              role="tab"
              aria-selected={mobileView === 'form'}
              className={`po-seg-btn ${mobileView === 'form' ? 'active' : ''}`}
              onClick={() => setMobileView('form')}
            >
              {t('partnerOnboarding.tabForm')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileView === 'preview'}
              className={`po-seg-btn ${mobileView === 'preview' ? 'active' : ''}`}
              onClick={() => setMobileView('preview')}
            >
              {t('partnerOnboarding.tabPreview')}
            </button>
          </div>

          <button
            type="button"
            className="po-btn po-btn-secondary d-none d-lg-inline-flex"
            onClick={() => setDesktopShowPreview((v) => !v)}
          >
            <i className={`fas ${desktopShowPreview ? 'fa-eye-slash' : 'fa-eye'}`} />
            {desktopShowPreview ? t('partnerOnboarding.togglePreviewHide') : t('partnerOnboarding.togglePreviewShow')}
          </button>

          <button type="button" className="po-btn po-btn-secondary" onClick={handleLoadMy}>
            <i className="fas fa-folder-open" />
            {t('partnerOnboarding.myOnboardings')}
          </button>

          <button type="button" className="po-btn po-btn-secondary" onClick={handleResetConfirm}>
            <i className="fas fa-undo" />
            {editingId ? t('partnerOnboarding.newForm') : t('partnerOnboarding.resetForm')}
          </button>

          <button type="button" className="po-btn po-btn-primary" onClick={() => window.print()}>
            <i className="fas fa-print" />
            {t('partnerOnboarding.printPdf')}
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className={`po-body ${desktopShowPreview ? '' : 'preview-hidden'}`}>
        {/* Left: Guided Form */}
        <section className={`po-form-pane no-print ${mobileView !== 'form' ? 'po-pane-hidden-mobile' : ''}`}>
          <div className="po-form-inner">
            {/* Local Draft Restore Banner */}
            {localDraftPrompt && !editingId && (
              <div className="po-banner po-banner-warn" role="status">
                <span>
                  {t('partnerOnboarding.localDraftFound', {
                    time: new Date(localDraftPrompt.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                  })}
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="po-btn po-btn-primary" style={{ minHeight: '34px', padding: '4px 10px' }} onClick={handleRestoreLocalDraft}>
                    {t('partnerOnboarding.restoreDraft')}
                  </button>
                  <button type="button" className="po-btn po-btn-secondary" style={{ minHeight: '34px', padding: '4px 10px' }} onClick={handleDiscardLocalDraft}>
                    {t('partnerOnboarding.discardDraft')}
                  </button>
                </div>
              </div>
            )}

            {/* Status / Feedback Banner */}
            {saveMsg && (
              <div className="po-banner po-banner-info" role="status">
                <span>{saveMsg}</span>
              </div>
            )}

            {/* Linked Reseller Quick Link */}
            {editingResellerId && (
              <div className="po-banner po-banner-success">
                <span>
                  <i className="fas fa-link me-2" />
                  Reseller #{editingResellerId} {formData.partnerUserId ? `(${formData.partnerUserId})` : ''}
                </span>
                <Link to={`/reseller-profile/${editingResellerId}`} className="po-btn po-btn-success" style={{ minHeight: '34px', padding: '5px 12px', fontSize: '0.8rem' }}>
                  <i className="fas fa-external-link-alt" />
                  {t('partnerOnboarding.viewProfile', { id: editingResellerId })}
                </Link>
              </div>
            )}

            {/* One-Time Temp Password Card */}
            {tempPasswordInfo && (
              <div className="po-banner po-banner-success" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <strong>
                    <i className="fas fa-key me-2" />
                    {t('partnerOnboarding.tempPwTitle', {
                      id: tempPasswordInfo.resellerId,
                      code: tempPasswordInfo.resellerCode,
                    })}
                  </strong>
                  <button
                    type="button"
                    className="po-icon-btn"
                    style={{ color: 'inherit' }}
                    onClick={() => setTempPasswordInfo(null)}
                    aria-label="Close"
                  >
                    <i className="fas fa-times" />
                  </button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <code className="po-temp-pw-code">{tempPasswordInfo.password}</code>
                  <button
                    type="button"
                    className="po-btn po-btn-success"
                    style={{ minHeight: '36px', padding: '5px 12px' }}
                    onClick={() => {
                      try {
                        navigator.clipboard.writeText(tempPasswordInfo.password);
                        notify.success(t('partnerOnboarding.copiedMsg'));
                      } catch {
                        notify.error('Copy failed — select manually');
                      }
                    }}
                  >
                    <i className="fas fa-copy" />
                    {t('partnerOnboarding.copyBtn')}
                  </button>
                </div>
                <div style={{ fontSize: '0.76rem', opacity: 0.9 }}>{t('partnerOnboarding.tempPwHint')}</div>
              </div>
            )}

            {/* Quick Step Jump Tabs + Expand/Collapse */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="po-step-nav" role="tablist" aria-label="Form sections">
                {[
                  { key: 'step1', label: t('partnerOnboarding.step1Title') },
                  { key: 'step2', label: t('partnerOnboarding.step2Title') },
                  { key: 'step3', label: t('partnerOnboarding.step3Title') },
                  { key: 'step4', label: t('partnerOnboarding.step4Title') },
                ].map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    role="tab"
                    aria-selected={activeStep === s.key}
                    className={`po-step-tab ${activeStep === s.key ? 'active' : ''}`}
                    onClick={() => jumpToStep(s.key)}
                  >
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', fontSize: '0.78rem' }}>
                <button
                  type="button"
                  style={{ background: 'none', border: 0, color: 'var(--brand)', cursor: 'pointer', fontWeight: 600, padding: 0 }}
                  onClick={() => setOpenSteps({ step1: true, step2: true, step3: true, step4: true })}
                >
                  {t('partnerOnboarding.expandAll')}
                </button>
                <button
                  type="button"
                  style={{ background: 'none', border: 0, color: 'var(--text-muted)', cursor: 'pointer', fontWeight: 600, padding: 0 }}
                  onClick={() => setOpenSteps({ step1: false, step2: false, step3: false, step4: false })}
                >
                  {t('partnerOnboarding.collapseAll')}
                </button>
              </div>
            </div>

            {/* ── STEP 1: Partner & General Details ── */}
            <div className="po-card" id="po-section-step1">
              <button
                type="button"
                className="po-card-header"
                onClick={() => toggleStep('step1')}
                aria-expanded={openSteps.step1}
              >
                <span>{t('partnerOnboarding.step1Title')}</span>
                <i className={`fas ${openSteps.step1 ? 'fa-chevron-up' : 'fa-chevron-down'}`} style={{ color: 'var(--text-muted)' }} />
              </button>
              {openSteps.step1 && (
                <div className="po-card-body">
                  {/* Standardized 2-Mode Partner Entry & Linking */}
                  <div className="po-entry-mode-wrap">
                    <label className="po-label">{t('partnerOnboarding.entryModeLabel')}</label>
                    <div className="po-entry-mode-grid" role="radiogroup" aria-label={t('partnerOnboarding.entryModeLabel')}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={entryMode === 'new'}
                        disabled={isDbLinkedLocked}
                        className={`po-entry-mode-card ${entryMode === 'new' ? 'active' : ''}`}
                        onClick={() => handleEntryModeChange('new')}
                      >
                        <div className="po-entry-mode-icon" aria-hidden="true">
                          <i className="fas fa-user-plus" />
                        </div>
                        <div>
                          <div className="po-entry-mode-title">{t('partnerOnboarding.modeNewLabel')}</div>
                          <div className="po-entry-mode-desc">{t('partnerOnboarding.modeNewDesc')}</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        role="radio"
                        aria-checked={entryMode === 'existing'}
                        disabled={isDbLinkedLocked}
                        className={`po-entry-mode-card ${entryMode === 'existing' ? 'active' : ''}`}
                        onClick={() => handleEntryModeChange('existing')}
                      >
                        <div className="po-entry-mode-icon" aria-hidden="true">
                          <i className="fas fa-link" />
                        </div>
                        <div>
                          <div className="po-entry-mode-title">{t('partnerOnboarding.modeExistingLabel')}</div>
                          <div className="po-entry-mode-desc">{t('partnerOnboarding.modeExistingDesc')}</div>
                        </div>
                      </button>
                    </div>

                    {entryMode === 'existing' && (
                      <div className="po-existing-picker">
                        {!isDbLinkedLocked && (
                          <>
                            <label className="po-label">{t('partnerOnboarding.existingPartnerLabel')}</label>
                            <div className="po-grid-2">
                              <input
                                className="po-input"
                                value={partnerSearch}
                                onChange={(e) => setPartnerSearch(e.target.value)}
                                placeholder={t('partnerOnboarding.searchPartnerPlaceholder')}
                              />
                              <select
                                className="po-select"
                                value={selectedPartnerId || (activeLinkedResellerId ? String(activeLinkedResellerId) : '')}
                                onChange={handlePartnerSelect}
                              >
                                <option value="">
                                  {partnersLoading
                                    ? t('partnerOnboarding.loadingList')
                                    : `${t('partnerOnboarding.selectPartnerDefault')} (${filteredPartners.length})`}
                                </option>
                                {filteredPartners.length === 0 && !partnersLoading && (
                                  <option value="" disabled>
                                    {t('partnerOnboarding.noMatchingPartners')}
                                  </option>
                                )}
                                {filteredPartners.map((p) => (
                                  <option key={p.id} value={String(p.id)}>
                                    {p.reseller_code || `#${p.id}`} — {p.name} ({mapDbPartnerType(p.partner_type).toUpperCase()} · {p.status || 'active'})
                                  </option>
                                ))}
                              </select>
                            </div>
                          </>
                        )}

                        {activeLinkedResellerId ? (
                          <div className="po-linked-card">
                            <div className="po-linked-meta">
                              <div className="po-linked-title">
                                <i className="fas fa-check-circle" aria-hidden="true" />
                                <span>
                                  {t('partnerOnboarding.linkedSummaryBadge')} — #{activeLinkedResellerId}{' '}
                                  {linkedPartner?.reseller_code || formData.partnerUserId
                                    ? `(${linkedPartner?.reseller_code || formData.partnerUserId})`
                                    : ''}
                                  {linkedPartner?.name ? ` · ${linkedPartner.name}` : ''}
                                </span>
                                {linkedPartner?.status && <span className="po-linked-status">{linkedPartner.status}</span>}
                              </div>
                              <div className="po-hint" style={{ color: 'inherit', opacity: 0.9 }}>
                                {t('partnerOnboarding.linkedSummaryHint', { id: activeLinkedResellerId })}
                              </div>
                            </div>
                            <div className="po-linked-actions">
                              <Link
                                to={`/reseller-profile/${activeLinkedResellerId}`}
                                className="po-btn po-btn-success"
                                style={{ minHeight: '34px', padding: '4px 10px', fontSize: '0.78rem' }}
                              >
                                <i className="fas fa-external-link-alt" />
                                {t('partnerOnboarding.viewProfile', { id: activeLinkedResellerId })}
                              </Link>
                              {!isDbLinkedLocked && (
                                <button
                                  type="button"
                                  className="po-btn po-btn-secondary"
                                  style={{ minHeight: '34px', padding: '4px 10px', fontSize: '0.78rem' }}
                                  onClick={handleUnlinkPartner}
                                >
                                  <i className="fas fa-unlink" />
                                  {t('partnerOnboarding.unlinkPartnerBtn')}
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="po-hint">{t('partnerOnboarding.selectExistingPrompt')}</div>
                        )}
                      </div>
                    )}

                    {entryMode === 'new' && duplicateCandidate && (
                      <div className="po-dup-alert" role="alert">
                        <span>
                          <i className="fas fa-exclamation-triangle me-2" />
                          {t('partnerOnboarding.duplicateMatchFound', {
                            name: duplicateCandidate.partner.name,
                            id: duplicateCandidate.partner.id,
                          })}
                        </span>
                        <button
                          type="button"
                          className="po-btn po-btn-secondary"
                          style={{ minHeight: '32px', padding: '4px 10px', fontSize: '0.78rem' }}
                          onClick={() => applyExistingPartnerToForm(duplicateCandidate.partner)}
                        >
                          <i className="fas fa-link" />
                          {t('partnerOnboarding.switchToExistingBtn')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Partner Type */}
                  <div className="po-field">
                    <label className="po-label">Partner Type</label>
                    <div className="po-type-grid">
                      {[
                        { val: 'mac', label: 'MAC Partner' },
                        { val: 'distribution', label: 'Distribution' },
                        { val: 'channel', label: 'Channel Partner' },
                      ].map((pt) => (
                        <button
                          key={pt.val}
                          type="button"
                          className={`po-choice-btn ${formData.partnerType === pt.val ? 'active' : ''}`}
                          onClick={() => setFormData((prev) => ({ ...prev, partnerType: pt.val }))}
                        >
                          {pt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Photo Upload */}
                  <div className="po-field">
                    <label className="po-label">Partner Photo (Passport Size, max 2MB)</label>
                    <div
                      className="po-photo-drop"
                      role="button"
                      tabIndex={0}
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                    >
                      {formData.partnerPhoto ? (
                        <img src={formData.partnerPhoto} alt="Partner" className="po-photo-thumb" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="po-photo-thumb">
                          <i className="fas fa-camera" />
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>
                          {formData.partnerPhoto ? 'Photo attached — click to replace' : 'Click to choose passport photo'}
                        </div>
                        <div className="po-hint">JPG, PNG, WebP or GIF up to 2MB</div>
                      </div>
                      {formData.partnerPhoto && (
                        <button
                          type="button"
                          className="po-btn po-btn-danger-outline"
                          style={{ minHeight: '34px', padding: '4px 10px', fontSize: '0.78rem' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            revokeTempPhotoUrl();
                            setFormData((prev) => ({ ...prev, partnerPhoto: '' }));
                            setPendingPhotoFile(null);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handlePhotoUpload} />
                  </div>

                  {/* Basic Inputs */}
                  <div className="po-grid-2">
                    <div className="po-field">
                      <label className="po-label">
                        Partner Name <span className="po-req">*</span>
                      </label>
                      <input className="po-input" name="partnerName" value={formData.partnerName} onChange={handleChange} placeholder="e.g. Molla Telecom" />
                    </div>
                    <div className="po-field">
                      <label className="po-label">
                        Contact Number <span className="po-req">*</span>
                      </label>
                      <input className="po-input" name="contactNumber" value={formData.contactNumber} onChange={handleChange} placeholder="017XXXXXXXX" />
                    </div>
                    <div className="po-field">
                      <label className="po-label">Partner Code (User ID)</label>
                      <input className="po-input" name="partnerUserId" value={formData.partnerUserId} onChange={handleChange} placeholder="Auto-generated if empty" />
                    </div>
                    <div className="po-field">
                      <label className="po-label">Onboarding Date</label>
                      <input
                        type="date"
                        className="po-input"
                        value={toInputDate(formData.onboardingDate)}
                        onChange={(e) => handleDateFieldChange('onboardingDate', e.target.value)}
                      />
                    </div>
                    <div className="po-field span-2">
                      <label className="po-label">
                        Address <span className="po-req">*</span>
                      </label>
                      <input className="po-input" name="address" value={formData.address} onChange={handleChange} placeholder="Full business address" />
                    </div>
                    <div className="po-field">
                      <label className="po-label">Ref Number</label>
                      <input className="po-input" name="refNumber" value={formData.refNumber} onChange={handleChange} />
                    </div>
                    <div className="po-field">
                      <label className="po-label">
                        <span>GPS (Latitude / Longitude)</span>
                        <button
                          type="button"
                          onClick={handleCaptureGps}
                          disabled={gpsLoading}
                          style={{ background: 'none', border: 0, color: 'var(--brand)', fontWeight: 600, cursor: 'pointer', padding: 0, fontSize: '0.76rem' }}
                        >
                          <i className={`fas ${gpsLoading ? 'fa-spinner fa-spin' : 'fa-location-crosshairs'} me-1`} />
                          {gpsLoading ? t('partnerOnboarding.gpsLoading') : t('partnerOnboarding.gpsBtn')}
                        </button>
                      </label>
                      <div className="po-input-group">
                        <input
                          className="po-input"
                          name="latitude"
                          value={formData.latitude}
                          onChange={handleChange}
                          placeholder="Lat or Maps link"
                          title="Paste Google Maps link or lat, lng to auto-split"
                        />
                        <input
                          className="po-input"
                          name="longitude"
                          value={formData.longitude}
                          onChange={handleChange}
                          placeholder="Longitude"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Ownership Info */}
                  <div className="po-sub-block">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3 className="po-sub-title">Ownership Information</h3>
                      <button
                        type="button"
                        className="po-btn po-btn-secondary"
                        style={{ minHeight: '34px', padding: '4px 10px', fontSize: '0.78rem' }}
                        onClick={() => setFormData((prev) => ({ ...prev, owners: [...prev.owners, emptyOwnerRow()] }))}
                      >
                        <i className="fas fa-plus" /> Add Owner
                      </button>
                    </div>
                    {formData.owners.map((o, i) => (
                      <div key={i} className="po-repeater-row">
                        <div className="po-repeater-head">
                          <span>Owner #{i + 1}</span>
                          {formData.owners.length > 1 && (
                            <button
                              type="button"
                              className="po-icon-btn"
                              onClick={() =>
                                setFormData((prev) => ({
                                  ...prev,
                                  owners: prev.owners.filter((_, idx) => idx !== i),
                                }))
                              }
                            >
                              <i className="fas fa-trash" />
                            </button>
                          )}
                        </div>
                        <div className="po-grid-3">
                          <input className="po-input" name={`owner_${i}_name`} value={o.name} onChange={handleChange} placeholder="Owner Name" />
                          <input className="po-input" name={`owner_${i}_mobile`} value={o.mobile} onChange={handleChange} placeholder="Mobile" />
                          <input className="po-input" name={`owner_${i}_comment`} value={o.comment} onChange={handleChange} placeholder="Note" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ── STEP 2: Commercials, Bandwidth & Security ── */}
            <div className="po-card" id="po-section-step2">
              <button
                type="button"
                className="po-card-header"
                onClick={() => toggleStep('step2')}
                aria-expanded={openSteps.step2}
              >
                <span>{t('partnerOnboarding.step2Title')}</span>
                <i className={`fas ${openSteps.step2 ? 'fa-chevron-up' : 'fa-chevron-down'}`} style={{ color: 'var(--text-muted)' }} />
              </button>
              {openSteps.step2 && (
                <div className="po-card-body">
                  <div className="po-grid-2">
                    {!isDist && (
                      <div className="po-field">
                        <label className="po-label">Sharing Ratio (Speed Net : Partner)</label>
                        <select className="po-select" name="revenueSharing" value={formData.revenueSharing} onChange={handleChange}>
                          <option value="50:50">50 : 50</option>
                          <option value="45:55">45 : 55</option>
                          <option value="40:60">40 : 60</option>
                          <option value="35:65">35 : 65</option>
                        </select>
                      </div>
                    )}
                    <div className="po-field">
                      <label className="po-label">Agent Commission (%)</label>
                      <input
                        className="po-input"
                        name="agentCommissionPct"
                        value={formData.agentCommissionPct ?? ''}
                        onChange={handleChange}
                        placeholder="e.g. 5 or 7.5"
                        inputMode="decimal"
                      />
                    </div>
                  </div>

                  {/* MAC Partner Fields */}
                  {isMac && (
                    <div className="po-sub-block">
                      <h3 className="po-sub-title">MAC Partner Setup &amp; Payment Policy</h3>
                      <div className="po-grid-2">
                        <label className="po-check-row">
                          <input type="checkbox" name="macSoftwarePortal" checked={formData.macSoftwarePortal} onChange={handleChange} />
                          <span>Provide Software Portal</span>
                        </label>
                        <label className="po-check-row">
                          <input type="checkbox" name="macLoginCredential" checked={formData.macLoginCredential} onChange={handleChange} />
                          <span>Transfer Login Credentials</span>
                        </label>
                        <label className="po-check-row">
                          <input type="checkbox" name="macPaymentGateway" checked={formData.macPaymentGateway} onChange={handleChange} />
                          <span>Use Payment Gateway</span>
                        </label>
                      </div>

                      <div className="po-grid-2">
                        <div className="po-field">
                          <label className="po-label">Payment Method</label>
                          <select className="po-select" name="macPaymentMethod" value={formData.macPaymentMethod} onChange={handleChange}>
                            <option value="gateway">Payment Gateway</option>
                            <option value="monthly">Monthly Bill (by the 15th)</option>
                            <option value="extended">20th/25th (conditional)</option>
                          </select>
                        </div>
                        {formData.macPaymentMethod === 'extended' && (
                          <div className="po-field">
                            <label className="po-label">20th/25th Condition</label>
                            <select className="po-select" name="macAdvancePayment" value={formData.macAdvancePayment} onChange={handleChange}>
                              <option value="">-- Select --</option>
                              <option value="advance">Advance Payment</option>
                              <option value="cheque">Security Cheque</option>
                            </select>
                          </div>
                        )}
                        <div className="po-field">
                          <label className="po-label">Advance Payment Amount (Tk.)</label>
                          <input className="po-input" name="macAdvancePaymentAmount" value={formData.macAdvancePaymentAmount} onChange={handleChange} placeholder="Optional" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">Security Cheque Received</label>
                          <div style={{ display: 'flex', gap: '16px', minHeight: '42px', alignItems: 'center' }}>
                            <label className="po-check-row">
                              <input type="radio" name="macSecurityCheque" value="yes" checked={formData.macSecurityCheque === 'yes'} onChange={handleChange} />
                              <span>Yes</span>
                            </label>
                            <label className="po-check-row">
                              <input type="radio" name="macSecurityCheque" value="not_applicable" checked={formData.macSecurityCheque !== 'yes'} onChange={handleChange} />
                              <span>Not Applicable</span>
                            </label>
                          </div>
                        </div>
                      </div>

                      {formData.macSecurityCheque === 'yes' && (
                        <div className="po-grid-2">
                          <div className="po-field">
                            <label className="po-label">Cheque No.</label>
                            <input className="po-input" name="macChequeNo" value={formData.macChequeNo} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Bank Name</label>
                            <input className="po-input" name="macBankName" value={formData.macBankName} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Branch</label>
                            <input className="po-input" name="macBranch" value={formData.macBranch} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Account Holder Name</label>
                            <input className="po-input" name="macAccountHolder" value={formData.macAccountHolder} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Cheque Amount</label>
                            <input className="po-input" name="macChequeAmount" value={formData.macChequeAmount} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Verification Status</label>
                            <select className="po-select" name="macChequeVerification" value={formData.macChequeVerification} onChange={handleChange}>
                              <option value="">-- Select --</option>
                              <option value="verified">Verified (Yes)</option>
                              <option value="not_verified">Not Verified (No)</option>
                            </select>
                          </div>
                          <div className="po-field">
                            <label className="po-label">Verified By</label>
                            <input className="po-input" name="macChequeVerifiedBy" value={formData.macChequeVerifiedBy} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Verification Date</label>
                            <input
                              type="date"
                              className="po-input"
                              value={toInputDate(formData.macChequeVerificationDate)}
                              onChange={(e) => setFormData((prev) => ({ ...prev, macChequeVerificationDate: e.target.value }))}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Channel Partner Security */}
                  {isChannel && (
                    <div className="po-sub-block">
                      <h3 className="po-sub-title">Mandatory Payment Security</h3>
                      <div className="po-field">
                        <label className="po-label">Security Cheque Received</label>
                        <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                          <label className="po-check-row">
                            <input type="radio" name="macSecurityCheque" value="yes" checked={formData.macSecurityCheque === 'yes'} onChange={handleChange} />
                            <span>Yes</span>
                          </label>
                          <label className="po-check-row">
                            <input type="radio" name="macSecurityCheque" value="pending" checked={formData.macSecurityCheque !== 'yes'} onChange={handleChange} />
                            <span>Pending (activation waits until received)</span>
                          </label>
                        </div>
                      </div>

                      {formData.macSecurityCheque === 'yes' && (
                        <div className="po-grid-2">
                          <div className="po-field">
                            <label className="po-label">Cheque No.</label>
                            <input className="po-input" name="macChequeNo" value={formData.macChequeNo} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Bank Name</label>
                            <input className="po-input" name="macBankName" value={formData.macBankName} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Branch</label>
                            <input className="po-input" name="macBranch" value={formData.macBranch} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Account Holder Name</label>
                            <input className="po-input" name="macAccountHolder" value={formData.macAccountHolder} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Cheque Amount</label>
                            <input className="po-input" name="macChequeAmount" value={formData.macChequeAmount} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Verification Status</label>
                            <select className="po-select" name="macChequeVerification" value={formData.macChequeVerification} onChange={handleChange}>
                              <option value="">-- Select --</option>
                              <option value="verified">Verified (Yes)</option>
                              <option value="not_verified">Not Verified (No)</option>
                            </select>
                          </div>
                          <div className="po-field">
                            <label className="po-label">Verified By</label>
                            <input className="po-input" name="macChequeVerifiedBy" value={formData.macChequeVerifiedBy} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Verification Date</label>
                            <input
                              type="date"
                              className="po-input"
                              value={toInputDate(formData.macChequeVerificationDate)}
                              onChange={(e) => setFormData((prev) => ({ ...prev, macChequeVerificationDate: e.target.value }))}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Distribution Partner */}
                  {isDist && (
                    <div className="po-sub-block">
                      <h3 className="po-sub-title">Bandwidth Requirements (Mbps) &amp; Pricing</h3>
                      <div className="po-grid-3">
                        <div className="po-field">
                          <label className="po-label">IIG (Mbps)</label>
                          <input className="po-input" name="distIig" value={formData.distIig} onChange={handleChange} inputMode="decimal" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">GGC (Mbps)</label>
                          <input className="po-input" name="distGgc" value={formData.distGgc} onChange={handleChange} inputMode="decimal" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">FNA (Mbps)</label>
                          <input className="po-input" name="distFna" value={formData.distFna} onChange={handleChange} inputMode="decimal" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">BDIX (Mbps)</label>
                          <input className="po-input" name="distBdix" value={formData.distBdix} onChange={handleChange} inputMode="decimal" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">CDN (Mbps)</label>
                          <input className="po-input" name="distCdn" value={formData.distCdn} onChange={handleChange} inputMode="decimal" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">NTTN (Mbps)</label>
                          <input className="po-input" name="distNttn" value={formData.distNttn} onChange={handleChange} inputMode="decimal" />
                        </div>
                      </div>

                      <div className="po-grid-2">
                        <div className="po-field">
                          <label className="po-label">
                            <span>Total Capacity (Mbps)</span>
                            {!distTotalManual && formData.distTotalCapacity && (
                              <span className="po-hint">{t('partnerOnboarding.autoCalcTotal')}</span>
                            )}
                          </label>
                          <input className="po-input" name="distTotalCapacity" value={formData.distTotalCapacity} onChange={handleChange} inputMode="decimal" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">Total Amount (Taka)</label>
                          <input className="po-input" name="distTotalAmount" value={formData.distTotalAmount} onChange={handleChange} inputMode="decimal" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">Rate</label>
                          <input className="po-input" name="distReqRate" value={formData.distReqRate} onChange={handleChange} />
                        </div>
                        <div className="po-field">
                          <label className="po-label">New Rate</label>
                          <input className="po-input" name="distNewRate" value={formData.distNewRate} onChange={handleChange} />
                        </div>
                      </div>

                      <h3 className="po-sub-title" style={{ marginTop: '6px' }}>NTTN Information</h3>
                      <div className="po-grid-2">
                        <div className="po-field">
                          <label className="po-label">NTTN Provider</label>
                          <input className="po-input" name="distNttnProvider" value={formData.distNttnProvider} onChange={handleChange} />
                        </div>
                        <div className="po-field">
                          <label className="po-label">Link / Circuit ID</label>
                          <input className="po-input" name="distNttnLinkId" value={formData.distNttnLinkId} onChange={handleChange} />
                        </div>
                        <div className="po-field">
                          <label className="po-label">FID / Feasibility ID</label>
                          <input className="po-input" name="distNttnFid" value={formData.distNttnFid} onChange={handleChange} />
                        </div>
                        <div className="po-field">
                          <label className="po-label">NTTN Capacity (Mbps)</label>
                          <input className="po-input" name="distNttnCapacity" value={formData.distNttnCapacity} onChange={handleChange} />
                        </div>
                        <div className="po-field">
                          <label className="po-label">NTTN Monthly Cost (VAT Inc.)</label>
                          <input className="po-input" name="distNttnCost" value={formData.distNttnCost} onChange={handleChange} />
                        </div>
                        <div className="po-field">
                          <label className="po-label">NTTN POP / Endpoint</label>
                          <input className="po-input" name="distNttnPop" value={formData.distNttnPop} onChange={handleChange} />
                        </div>
                        <div className="po-field">
                          <label className="po-label">NTTN Type</label>
                          <select className="po-select" name="distNttnType" value={formData.distNttnType} onChange={handleChange}>
                            <option value="metro">Metro</option>
                            <option value="d2d">D2D</option>
                            <option value="longhaul">Longhaul</option>
                          </select>
                        </div>
                        <div className="po-field">
                          <label className="po-label">Installation Status</label>
                          <select className="po-select" name="distInstallStatus" value={formData.distInstallStatus} onChange={handleChange}>
                            <option value="pending">Pending</option>
                            <option value="feasibility">Feasibility Received</option>
                            <option value="work-order">Work Order Issued</option>
                            <option value="installed">Installed</option>
                            <option value="activated">Activated</option>
                          </select>
                        </div>
                        <div className="po-field">
                          <label className="po-label">NTTN Cost Sharing</label>
                          <select className="po-select" name="distNttnCostSharing" value={formData.distNttnCostSharing} onChange={handleChange}>
                            <option value="50:50">50 : 50</option>
                            <option value="partner">Partner Bear</option>
                            <option value="speednet">Speed Net Bear</option>
                            <option value="other">Other</option>
                          </select>
                        </div>
                        <div className="po-field">
                          <label className="po-label">Installation / Activation Date</label>
                          <input
                            type="date"
                            className="po-input"
                            value={toInputDate(formData.distInstallDate)}
                            onChange={(e) => handleDateFieldChange('distInstallDate', e.target.value)}
                          />
                        </div>
                        {formData.distNttnCostSharing === 'other' && (
                          <div className="po-field span-2">
                            <label className="po-label">Specify Other Sharing Terms</label>
                            <input className="po-input" name="distNttnCostSharingOther" value={formData.distNttnCostSharingOther} onChange={handleChange} />
                          </div>
                        )}
                      </div>

                      <h3 className="po-sub-title" style={{ marginTop: '6px' }}>Mandatory Payment Security</h3>
                      <div className="po-grid-2">
                        <div className="po-field">
                          <label className="po-label">Advance Payment Amount (Tk.)</label>
                          <input className="po-input" name="distAdvancePaymentAmount" value={formData.distAdvancePaymentAmount} onChange={handleChange} />
                        </div>
                        <div className="po-field">
                          <label className="po-label">Security Cheque Received</label>
                          <div style={{ display: 'flex', gap: '16px', minHeight: '42px', alignItems: 'center' }}>
                            <label className="po-check-row">
                              <input type="radio" name="distSecurityCheque" value="yes" checked={formData.distSecurityCheque === 'yes'} onChange={handleChange} />
                              <span>Yes</span>
                            </label>
                            <label className="po-check-row">
                              <input type="radio" name="distSecurityCheque" value="pending" checked={formData.distSecurityCheque !== 'yes'} onChange={handleChange} />
                              <span>Pending</span>
                            </label>
                          </div>
                        </div>
                      </div>

                      {formData.distSecurityCheque === 'yes' && (
                        <div className="po-grid-2">
                          <div className="po-field">
                            <label className="po-label">Cheque No.</label>
                            <input className="po-input" name="distChequeNo" value={formData.distChequeNo} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Bank Name</label>
                            <input className="po-input" name="distBankName" value={formData.distBankName} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Branch</label>
                            <input className="po-input" name="distBranch" value={formData.distBranch} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Account Holder Name</label>
                            <input className="po-input" name="distAccountHolder" value={formData.distAccountHolder} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Cheque Amount</label>
                            <input className="po-input" name="distChequeAmount" value={formData.distChequeAmount} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Verification Status</label>
                            <select className="po-select" name="distChequeVerification" value={formData.distChequeVerification} onChange={handleChange}>
                              <option value="">-- Select --</option>
                              <option value="verified">Verified (Yes)</option>
                              <option value="not_verified">Not Verified (No)</option>
                            </select>
                          </div>
                          <div className="po-field">
                            <label className="po-label">Verified By</label>
                            <input className="po-input" name="distChequeVerifiedBy" value={formData.distChequeVerifiedBy} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">Verification Date</label>
                            <input
                              type="date"
                              className="po-input"
                              value={toInputDate(formData.distChequeVerificationDate)}
                              onChange={(e) => setFormData((prev) => ({ ...prev, distChequeVerificationDate: e.target.value }))}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ── STEP 3: Staff, POP, Agreement & History ── */}
            <div className="po-card" id="po-section-step3">
              <button
                type="button"
                className="po-card-header"
                onClick={() => toggleStep('step3')}
                aria-expanded={openSteps.step3}
              >
                <span>{t('partnerOnboarding.step3Title')}</span>
                <i className={`fas ${openSteps.step3 ? 'fa-chevron-up' : 'fa-chevron-down'}`} style={{ color: 'var(--text-muted)' }} />
              </button>
              {openSteps.step3 && (
                <div className="po-card-body">
                  {!isChannel && (
                    <>
                      {/* Staff */}
                      <div className="po-grid-2">
                        <div className="po-field">
                          <label className="po-label">Total Staff Count</label>
                          <input className="po-input" name="totalStaff" value={formData.totalStaff} onChange={handleChange} inputMode="numeric" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">Total ID Cards Issued</label>
                          <input className="po-input" name="totalIdCard" value={formData.totalIdCard} onChange={handleChange} inputMode="numeric" />
                        </div>
                      </div>
                      <div className="po-grid-2">
                        <label className="po-check-row">
                          <input type="checkbox" name="staffListCollected" checked={formData.staffListCollected} onChange={handleChange} />
                          <span>Staff list collected</span>
                        </label>
                        <label className="po-check-row">
                          <input type="checkbox" name="idCardIssued" checked={formData.idCardIssued} onChange={handleChange} />
                          <span>Required ID cards issued</span>
                        </label>
                        <label className="po-check-row">
                          <input type="checkbox" name="nidCopyCollected" checked={formData.nidCopyCollected} onChange={handleChange} />
                          <span>Staff NID copies collected</span>
                        </label>
                        <label className="po-check-row">
                          <input type="checkbox" name="passportPhotoCollected" checked={formData.passportPhotoCollected} onChange={handleChange} />
                          <span>Staff passport photos collected</span>
                        </label>
                      </div>
                      <div className="po-field">
                        <label className="po-label">Staff Comment</label>
                        <input className="po-input" name="staffComment" value={formData.staffComment} onChange={handleChange} />
                      </div>

                      {/* Staff Members Repeater */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3 className="po-sub-title">Staff Details</h3>
                        <button
                          type="button"
                          className="po-btn po-btn-secondary"
                          style={{ minHeight: '34px', padding: '4px 10px', fontSize: '0.78rem' }}
                          onClick={() => setFormData((prev) => ({ ...prev, staffMembers: [...prev.staffMembers, emptyStaffRow()] }))}
                        >
                          <i className="fas fa-plus" /> Add Staff
                        </button>
                      </div>
                      {formData.staffMembers.map((m, i) => (
                        <div key={i} className="po-repeater-row">
                          <div className="po-repeater-head">
                            <span>Staff #{i + 1}</span>
                            {formData.staffMembers.length > 1 && (
                              <button
                                type="button"
                                className="po-icon-btn"
                                onClick={() =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    staffMembers: prev.staffMembers.filter((_, idx) => idx !== i),
                                  }))
                                }
                              >
                                <i className="fas fa-trash" />
                              </button>
                            )}
                          </div>
                          <div className="po-grid-2">
                            <input className="po-input" name={`staffmember_${i}_name`} value={m.name} onChange={handleChange} placeholder="Employee Name" />
                            <input className="po-input" name={`staffmember_${i}_designation`} value={m.designation} onChange={handleChange} placeholder="Designation" />
                            <input className="po-input" name={`staffmember_${i}_mobile`} value={m.mobile} onChange={handleChange} placeholder="Mobile" />
                            <input className="po-input" name={`staffmember_${i}_nid`} value={m.nid} onChange={handleChange} placeholder="NID Number" />
                          </div>
                        </div>
                      ))}

                      {/* Office / POP */}
                      <div className="po-sub-block">
                        <h3 className="po-sub-title">Office / POP Declaration</h3>
                        <label className="po-check-row">
                          <input type="checkbox" name="popDeclared" checked={formData.popDeclared} onChange={handleChange} />
                          <span>Office / POP Declaration Completed</span>
                        </label>
                        <div className="po-grid-2">
                          <div className="po-field">
                            <label className="po-label">Office / POP Address</label>
                            <input className="po-input" name="popAddress" value={formData.popAddress} onChange={handleChange} />
                          </div>
                          <div className="po-field">
                            <label className="po-label">POP Type</label>
                            <select className="po-select" name="popType" value={formData.popType} onChange={handleChange}>
                              <option value="office">Office POP</option>
                              <option value="distribution">Distribution POP</option>
                              <option value="both">Both</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Agreement */}
                  <div className={!isChannel ? 'po-sub-block' : ''}>
                    <h3 className="po-sub-title">Agreement Checklist &amp; Validity</h3>
                    <div className="po-grid-2">
                      <label className="po-check-row">
                        <input type="checkbox" name="agreementSpeedNet" checked={formData.agreementSpeedNet} onChange={handleChange} />
                        <span>Agreement with Speed Net</span>
                      </label>
                      {!isChannel && (
                        <label className="po-check-row">
                          <input type="checkbox" name="agreementPartner" checked={formData.agreementPartner} onChange={handleChange} />
                          <span>Agreement with Partner Office / Landlord</span>
                        </label>
                      )}
                    </div>
                    <div className="po-grid-2">
                      <div className="po-field">
                        <label className="po-label">Duration (Years)</label>
                        <input className="po-input" name="agreementDuration" value={formData.agreementDuration} onChange={handleChange} placeholder="e.g. 2" inputMode="decimal" />
                      </div>
                      <div className="po-field">
                        <label className="po-label">Comment</label>
                        <input className="po-input" name="agreementComment" value={formData.agreementComment} onChange={handleChange} />
                      </div>
                      <div className="po-field">
                        <label className="po-label">Start Date</label>
                        <input
                          type="date"
                          className="po-input"
                          value={toInputDate(formData.agreementStartDate)}
                          onChange={(e) => handleDateFieldChange('agreementStartDate', e.target.value)}
                        />
                      </div>
                      <div className="po-field">
                        <label className="po-label">
                          <span>Expiry Date</span>
                          {!expiryManual && formData.agreementExpiryDate && (
                            <span className="po-hint">{t('partnerOnboarding.autoCalcExpiry')}</span>
                          )}
                        </label>
                        <input
                          type="date"
                          className="po-input"
                          value={toInputDate(formData.agreementExpiryDate)}
                          onChange={(e) => handleDateFieldChange('agreementExpiryDate', e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Customer History */}
                  {!isChannel && (
                    <div className="po-sub-block">
                      <h3 className="po-sub-title">Customer &amp; Previous History</h3>
                      <div className="po-grid-2">
                        <div className="po-field">
                          <label className="po-label">Current Total Customers</label>
                          <input className="po-input" name="currentCustomers" value={formData.currentCustomers} onChange={handleChange} inputMode="numeric" />
                        </div>
                        <div className="po-field">
                          <label className="po-label">Previous ISP / Provider</label>
                          <input className="po-input" name="previousIsp" value={formData.previousIsp} onChange={handleChange} />
                        </div>
                        <div className="po-field">
                          <label className="po-label">Previous ISP NOC</label>
                          <select className="po-select" name="previousNoc" value={formData.previousNoc} onChange={handleChange}>
                            <option value="pending">Not Received</option>
                            <option value="received">Received</option>
                            <option value="na">N/A</option>
                          </select>
                        </div>
                        <div className="po-field" style={{ justifyContent: 'flex-end' }}>
                          <label className="po-check-row">
                            <input type="checkbox" name="hasDue" checked={formData.hasDue} onChange={handleChange} />
                            <span>Has Due Amount?</span>
                          </label>
                        </div>
                      </div>
                      {formData.hasDue && (
                        <div className="po-grid-3">
                          <input className="po-input" name="dueAmount" value={formData.dueAmount} onChange={handleChange} placeholder="Due Amount" />
                          <input className="po-input" name="duePaymentDays" value={formData.duePaymentDays} onChange={handleChange} placeholder="Deadline (days)" />
                          <input className="po-input" name="duePaymentTerms" value={formData.duePaymentTerms} onChange={handleChange} placeholder="Payment Terms" />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Extra Notes */}
                  <div className="po-sub-block">
                    <div className="po-field">
                      <label className="po-label">Additional Notes</label>
                      <textarea className="po-textarea" name="extraNotes" value={formData.extraNotes} onChange={handleChange} rows={3} />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* ── STEP 4: Signatures & Approvals ── */}
            <div className="po-card" id="po-section-step4">
              <button
                type="button"
                className="po-card-header"
                onClick={() => toggleStep('step4')}
                aria-expanded={openSteps.step4}
              >
                <span>{t('partnerOnboarding.step4Title')}</span>
                <i className={`fas ${openSteps.step4 ? 'fa-chevron-up' : 'fa-chevron-down'}`} style={{ color: 'var(--text-muted)' }} />
              </button>
              {openSteps.step4 && (
                <div className="po-card-body">
                  <div className="po-grid-2">
                    <div className="po-field">
                      <label className="po-label">Partner Signatory Name</label>
                      <input className="po-input" name="partnerSignName" value={formData.partnerSignName} onChange={handleChange} />
                    </div>
                    <div className="po-field">
                      <label className="po-label">Signature Date</label>
                      <input
                        type="date"
                        className="po-input"
                        value={toInputDate(formData.signDate)}
                        onChange={(e) => handleDateFieldChange('signDate', e.target.value)}
                      />
                    </div>
                    <div className="po-field">
                      <label className="po-label">Speed Net Representative Name</label>
                      <input className="po-input" name="speednetSignName" value={formData.speednetSignName} onChange={handleChange} />
                    </div>
                    <div className="po-field">
                      <label className="po-label">Designation</label>
                      <input className="po-input" name="speednetSignDesignation" value={formData.speednetSignDesignation} onChange={handleChange} />
                    </div>
                  </div>

                  {/* Approvals Block */}
                  <div className="po-sub-block">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <h3 className="po-sub-title">{t('partnerOnboarding.approvalSectionTitle')}</h3>
                      {!canModifyApprovals && (
                        <span className="po-hint">{t('partnerOnboarding.approvalReadOnlyHint')}</span>
                      )}
                    </div>

                    <div className="po-grid-2">
                      {formData.approvals.map((a, i) => (
                        <div key={i} className="po-repeater-row">
                          <div className="po-repeater-head">
                            <span>{a.stage}</span>
                            <span>{String(a.status || 'pending').toUpperCase()}</span>
                          </div>
                          {canModifyApprovals ? (
                            <>
                              <input
                                className="po-input"
                                name={`approval_${i}_name`}
                                value={a.name}
                                onChange={handleChange}
                                placeholder="Approver Name"
                              />
                              <div className="po-grid-2">
                                <input
                                  type="date"
                                  className="po-input"
                                  value={toInputDate(a.signDate)}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setFormData((prev) => {
                                      const approvals = [...prev.approvals];
                                      approvals[i] = { ...approvals[i], signDate: val };
                                      return { ...prev, approvals };
                                    });
                                  }}
                                />
                                <select className="po-select" name={`approval_${i}_status`} value={a.status} onChange={handleChange}>
                                  <option value="pending">Pending</option>
                                  <option value="approved">Approved</option>
                                  <option value="rejected">Rejected</option>
                                </select>
                              </div>
                            </>
                          ) : (
                            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                              {a.name || '—'} {a.signDate ? `· ${a.signDate}` : ''}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Retry linking reseller if missing */}
                    {editingId && !editingResellerId && editingStatus !== 'draft' && (
                      <button type="button" className="po-btn po-btn-secondary" onClick={handleConvert} disabled={saving}>
                        <i className="fas fa-user-plus" />
                        {t('partnerOnboarding.createLinkedPartner')}
                      </button>
                    )}

                    {/* Independent Final Approval Controls */}
                    {editingId && editingResellerId && canModifyApprovals && (
                      <div className="po-sub-block">
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="po-btn po-btn-success"
                            onClick={() => handleStatusChange('approved')}
                            disabled={saving || editingStatus === 'approved'}
                          >
                            <i className="fas fa-check" />
                            {editingStatus === 'approved' ? 'Approved' : t('partnerOnboarding.approveAction')}
                          </button>
                          <button
                            type="button"
                            className="po-btn po-btn-danger-outline"
                            onClick={() => handleStatusChange('rejected')}
                            disabled={saving || editingStatus === 'rejected'}
                          >
                            <i className="fas fa-ban" />
                            {t('partnerOnboarding.rejectAction')}
                          </button>
                        </div>
                        <div className="po-hint">{t('partnerOnboarding.approvalChainHint')}</div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right: Printable A4 Preview (always mounted for @media print) */}
        <section
          className={`po-preview-pane ${!desktopShowPreview ? 'po-pane-hidden-desktop' : ''} ${
            mobileView !== 'preview' ? 'po-pane-hidden-mobile' : ''
          }`}
        >
          <PartnerOnboardingPreview formData={formData} />
        </section>
      </div>

      {/* Single Sticky Bottom Action Bar */}
      <footer className="po-sticky-footer no-print">
        <div className="po-sticky-footer-left">
          <button
            type="button"
            className="po-btn po-btn-secondary"
            style={{ minHeight: '36px', padding: '5px 10px' }}
            disabled={activeIdx <= 0}
            onClick={() => jumpToStep(STEPS[Math.max(0, activeIdx - 1)])}
          >
            <i className="fas fa-arrow-left" />
            {t('partnerOnboarding.prevStep')}
          </button>
          <button
            type="button"
            className="po-btn po-btn-secondary"
            style={{ minHeight: '36px', padding: '5px 10px' }}
            disabled={activeIdx >= STEPS.length - 1}
            onClick={() => jumpToStep(STEPS[Math.min(STEPS.length - 1, activeIdx + 1)])}
          >
            {t('partnerOnboarding.nextStep')}
            <i className="fas fa-arrow-right" />
          </button>
        </div>

        <div className="po-sticky-footer-actions">
          {editingId && editingStatus !== 'draft' ? (
            <button
              type="button"
              className="po-btn po-btn-primary po-btn-single"
              onClick={() => handleSave(editingStatus)}
              disabled={saving}
            >
              <i className={`fas ${saving ? 'fa-spinner fa-spin' : 'fa-save'}`} />
              {saving ? t('partnerOnboarding.saving') : t('partnerOnboarding.updateRecord')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="po-btn po-btn-secondary"
                onClick={() => handleSave('draft')}
                disabled={saving}
              >
                <i className={`fas ${saving ? 'fa-spinner fa-spin' : 'fa-save'}`} />
                {editingId ? t('partnerOnboarding.updateDraft') : t('partnerOnboarding.saveDraft')}
              </button>
              <button
                type="button"
                className="po-btn po-btn-success"
                onClick={() => handleSave('submitted')}
                disabled={saving}
              >
                <i className={`fas ${saving ? 'fa-spinner fa-spin' : entryMode === 'existing' ? 'fa-link' : 'fa-user-plus'}`} />
                {entryMode === 'existing'
                  ? editingId
                    ? t('partnerOnboarding.submitAndLink')
                    : t('partnerOnboarding.saveAndLink')
                  : editingId
                    ? t('partnerOnboarding.submitAndCreate')
                    : t('partnerOnboarding.saveAndCreate')}
              </button>
            </>
          )}
        </div>
      </footer>

      {/* Searchable & Filterable Saved Forms Modal */}
      <SavedOnboardingsModal
        open={showMyModal}
        loading={listLoading}
        rows={myOnboardings}
        user={user}
        onClose={() => setShowMyModal(false)}
        onLoadOne={handleLoadOne}
        onDeleteOne={handleDeleteOne}
      />
    </div>
  );
};

export default PartnerOnboardingForm;
