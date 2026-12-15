import React from 'react';
import ModalWrap from '../ModalWrap';
import { splitCsv } from '../../../utils/formatters';

const BW_FIELDS = [
  { key: 'iig_bw', label: 'IIG (Mbps)' },
  { key: 'bdix_bw', label: 'BDIX (Mbps)' },
  { key: 'ggc_bw', label: 'GGC (Mbps)' },
  { key: 'fna_bw', label: 'FNA (Mbps)' },
  { key: 'cdn_bw', label: 'CDN (Mbps)' },
  { key: 'bcdn_bw', label: 'BCDN (Mbps)' },
  { key: 'ncdn_bw', label: 'NCDN (Mbps)' },
  { key: 'pni_bw', label: 'PNI (Mbps)' },
  { key: 'nttn_capacity', label: 'NTTN (Mbps)' },
];

const EditProfileModal = ({ editForm, setEditForm, saving, onSubmit, onClose }) => {
  if (!editForm) return null;

  const isChannel = editForm.partner_type === 'channel_partner';
  const isMac = editForm.partner_type === 'mac_partner';

  const toggleCsvValue = (key, value) => {
    const current = new Set(splitCsv(editForm?.[key]));
    if (current.has(value)) current.delete(value);
    else current.add(value);
    setEditForm({ ...editForm, [key]: Array.from(current).join(', ') });
  };

  const handleRemovePartner = (idx) => {
    const updated = (editForm.partners || []).filter((_, i) => i !== idx);
    const nextFirst = updated[0] || { partner_name: '', contact_no: '' };
    setEditForm({
      ...editForm,
      partners: updated,
      ...(idx === 0
        ? { name: nextFirst.partner_name || '', phone: nextFirst.contact_no || '' }
        : {}),
    });
  };

  return (
    <ModalWrap title="প্রোফাইল এডিট করুন" size="lg" onClose={onClose}>
      <form className="row g-3" onSubmit={onSubmit}>
        <div className="col-12">
          <div className="rp-form-section-title">সাধারণ তথ্য</div>
        </div>

        {/* Multi-partner editor */}
        {(editForm.partners || []).map((p, idx) => (
          <React.Fragment key={idx}>
            <div className="col-md-5">
              <label className="form-label fw-semibold">
                {idx === 0 ? 'পার্টনারের নাম *' : `পার্টনার ${idx + 1}-এর নাম`}
              </label>
              <input
                className="form-control"
                value={p.partner_name}
                onChange={(e) => {
                  const updated = [...(editForm.partners || [])];
                  updated[idx] = { ...updated[idx], partner_name: e.target.value };
                  setEditForm({
                    ...editForm,
                    partners: updated,
                    name: idx === 0 ? e.target.value : editForm.name,
                  });
                }}
                required={idx === 0}
              />
            </div>
            <div className="col-md-5">
              <label className="form-label fw-semibold">যোগাযোগ নম্বর</label>
              <input
                className="form-control"
                value={p.contact_no}
                onChange={(e) => {
                  const updated = [...(editForm.partners || [])];
                  updated[idx] = { ...updated[idx], contact_no: e.target.value };
                  setEditForm({
                    ...editForm,
                    partners: updated,
                    phone: idx === 0 ? e.target.value : editForm.phone,
                  });
                }}
              />
            </div>
            <div className="col-md-2 d-flex align-items-end gap-1">
              {(editForm.partners || []).length > 1 && (
                <button
                  type="button"
                  className="btn btn-outline-danger btn-sm"
                  style={{ minWidth: 36, minHeight: 36 }}
                  onClick={() => handleRemovePartner(idx)}
                  title="মুছে ফেলুন"
                >
                  <i className="fas fa-trash-alt" aria-hidden="true" />
                </button>
              )}
              {idx === (editForm.partners || []).length - 1 && (
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm"
                  style={{ minWidth: 36, minHeight: 36 }}
                  onClick={() => {
                    const updated = [
                      ...(editForm.partners || []),
                      { partner_name: '', contact_no: '' },
                    ];
                    setEditForm({ ...editForm, partners: updated });
                  }}
                  title="আরও পার্টনার যোগ করুন"
                >
                  <i className="fas fa-plus" aria-hidden="true" />
                </button>
              )}
            </div>
          </React.Fragment>
        ))}

        <div className="col-md-4">
          <label className="form-label fw-semibold">কোম্পানির নাম</label>
          <input
            className="form-control"
            value={editForm.company_name}
            onChange={(e) =>
              setEditForm({ ...editForm, company_name: e.target.value })
            }
          />
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">ইউজার আইডি</label>
          <input
            className="form-control"
            value={editForm.reseller_code}
            onChange={(e) =>
              setEditForm({ ...editForm, reseller_code: e.target.value })
            }
          />
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">পার্টনার ধরন</label>
          <select
            className="form-select"
            value={editForm.partner_type}
            onChange={(e) =>
              setEditForm({ ...editForm, partner_type: e.target.value })
            }
          >
            <option value="distribution_partner">Distribution Partner</option>
            <option value="mac_partner">Mac Partner</option>
            <option value="channel_partner">Channel Partner</option>
          </select>
        </div>

        <div className="col-md-4">
          <label className="form-label fw-semibold">POP লোকেশন</label>
          <input
            className="form-control"
            value={editForm.pop_location}
            onChange={(e) =>
              setEditForm({ ...editForm, pop_location: e.target.value })
            }
          />
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">যোগদানের তারিখ</label>
          <input
            type="date"
            className="form-control"
            value={editForm.joining_date || ''}
            onChange={(e) =>
              setEditForm({ ...editForm, joining_date: e.target.value })
            }
          />
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">স্ট্যাটাস</label>
          <select
            className="form-select"
            value={editForm.status}
            onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
          >
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <div className="col-md-4">
          <label className="form-label fw-semibold">Latitude</label>
          <input
            className="form-control"
            value={editForm.latitude}
            onChange={(e) => setEditForm({ ...editForm, latitude: e.target.value })}
            placeholder="যেমন: 22.8456"
          />
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">Longitude</label>
          <input
            className="form-control"
            value={editForm.longitude}
            onChange={(e) =>
              setEditForm({ ...editForm, longitude: e.target.value })
            }
            placeholder="যেমন: 89.5403"
          />
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold text-danger">
            নতুন পাসওয়ার্ড (ঐচ্ছিক)
          </label>
          <input
            type="password"
            minLength={8}
            className="form-control"
            value={editForm.password || ''}
            onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
            placeholder="কমপক্ষে ৮ অক্ষর (খালি রাখলে অপরিবর্তিত)"
          />
        </div>

        {/* Partner-type specific section */}
        {isChannel ? (
          <>
            <div className="col-12">
              <div className="rp-form-section-title">ইউজার ও কমিশন তথ্য</div>
            </div>
            <div className="col-md-6">
              <label className="form-label fw-semibold">মোট ইউজার</label>
              <input
                type="number"
                min="0"
                className="form-control"
                value={editForm.channel_user_count}
                onChange={(e) =>
                  setEditForm({ ...editForm, channel_user_count: e.target.value })
                }
              />
            </div>
            <div className="col-md-6">
              <label className="form-label fw-semibold">প্রফিট শেয়ার (%)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                className="form-control"
                value={editForm.profit_share_percentage}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    profit_share_percentage: e.target.value,
                  })
                }
              />
            </div>
          </>
        ) : (
          <>
            <div className="col-12">
              <div className="rp-form-section-title">ব্যান্ডউইথ বরাদ্দ (Mbps)</div>
              <div className="rp-inline-note">
                <i className="fas fa-info-circle" aria-hidden="true" />
                <span>
                  ব্যান্ডউইথ রেট পরিবর্তন করতে <strong>ব্যান্ডউইথ</strong> ট্যাবের{' '}
                  <strong>&ldquo;রেট পরিবর্তন করুন&rdquo;</strong> বাটন ব্যবহার করুন, যাতে কার্যকর তারিখ ও ইতিহাস সঠিকভাবে সংরক্ষিত হয়।
                </span>
              </div>
            </div>

            {isMac && (
              <div className="col-md-4">
                <label className="form-label fw-semibold">প্রফিট শেয়ার (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  className="form-control"
                  value={editForm.profit_share_percentage}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      profit_share_percentage: e.target.value,
                    })
                  }
                />
              </div>
            )}

            {BW_FIELDS.map((field) => (
              <div key={field.key} className="col-md-4 col-6">
                <label className="form-label fw-semibold">{field.label}</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  className="form-control"
                  value={editForm[field.key]}
                  onChange={(e) =>
                    setEditForm({ ...editForm, [field.key]: e.target.value })
                  }
                />
              </div>
            ))}

            <div className="col-md-6">
              <label className="form-label fw-semibold">NTTN লিংক / বিবরণ</label>
              <input
                className="form-control"
                value={editForm.nttn_link}
                onChange={(e) =>
                  setEditForm({ ...editForm, nttn_link: e.target.value })
                }
                placeholder="লিংক বা নোট (মুছতে খালি রাখুন)"
              />
            </div>
            <div className="col-md-3">
              <label className="form-label fw-semibold d-block">NTTN ধরন</label>
              {['D2D', 'OHF', 'Longhaul'].map((item) => {
                const checked = splitCsv(editForm.nttn_type).includes(item);
                return (
                  <div key={item} className="form-check form-check-inline">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id={`nttn_${item}`}
                      checked={checked}
                      onChange={() => toggleCsvValue('nttn_type', item)}
                    />
                    <label className="form-check-label" htmlFor={`nttn_${item}`}>
                      {item}
                    </label>
                  </div>
                );
              })}
            </div>
            <div className="col-md-3">
              <label className="form-label fw-semibold d-block">কানেকশন ধরন</label>
              {['Speed Net', 'L3'].map((item) => {
                const checked = splitCsv(editForm.connection_type).includes(item);
                return (
                  <div key={item} className="form-check form-check-inline">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id={`con_${item}`}
                      checked={checked}
                      onChange={() => toggleCsvValue('connection_type', item)}
                    />
                    <label className="form-check-label" htmlFor={`con_${item}`}>
                      {item}
                    </label>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Financial & Real IP */}
        <div className="col-12">
          <div className="rp-form-section-title">ডিপোজিট, OTC ও Real IP</div>
        </div>
        <div className="col-md-3 col-6">
          <label className="form-label fw-semibold">সিকিউরিটি ডিপোজিট</label>
          <input
            type="number"
            min="0"
            step="0.01"
            className="form-control"
            value={editForm.security_deposit}
            onChange={(e) =>
              setEditForm({ ...editForm, security_deposit: e.target.value })
            }
          />
        </div>
        <div className="col-md-3 col-6">
          <label className="form-label fw-semibold">OTC চার্জ</label>
          <input
            type="number"
            min="0"
            step="0.01"
            className="form-control"
            value={editForm.otc_charge}
            onChange={(e) =>
              setEditForm({ ...editForm, otc_charge: e.target.value })
            }
          />
        </div>
        <div className="col-md-3 col-6">
          <label className="form-label fw-semibold">Real IP সংখ্যা</label>
          <input
            type="number"
            min="0"
            className="form-control"
            value={editForm.real_ip_count}
            onChange={(e) =>
              setEditForm({ ...editForm, real_ip_count: e.target.value })
            }
          />
        </div>
        <div className="col-md-3 col-6">
          <label className="form-label fw-semibold">Real IP একক মূল্য</label>
          <input
            type="number"
            step="0.01"
            min="0"
            className="form-control"
            value={editForm.real_ip_price}
            onChange={(e) =>
              setEditForm({ ...editForm, real_ip_price: e.target.value })
            }
          />
        </div>

        <div className="col-12 d-flex justify-content-end gap-2 pt-2 border-top">
          <button
            type="button"
            className="rp-btn rp-btn-ghost"
            onClick={onClose}
            disabled={saving}
          >
            বাতিল
          </button>
          <button type="submit" className="rp-btn rp-btn-primary" disabled={saving}>
            {saving ? 'সংরক্ষণ হচ্ছে...' : 'আপডেট করুন'}
          </button>
        </div>
      </form>
    </ModalWrap>
  );
};

export default EditProfileModal;
