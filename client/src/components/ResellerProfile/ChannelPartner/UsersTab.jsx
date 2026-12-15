import React, { useEffect, useMemo, useRef, useState } from 'react';
import { money } from '../../../utils/formatters';
import ModalWrap from '../ModalWrap';

const UsersTab = ({
  cpUsers,
  cpMonth,
  cpUserSearch,
  setCpUserSearch,
  canViewFinancials = false,
  canWriteFinancials = false,
  cpProductSummary,
  cpProductCatalog,
  onAddUser,
  onEditUser,
  onDeleteUser,
  onMaximSync,
  maximSyncing,
  maximStatus,
  onEditUserProducts,
  onImportCatalog,
  importingCatalog,
  lastImportResult,
  onClearImportResult,
  showManualProductCharge,
  setShowManualProductCharge,
  manualProductChargeForm,
  setManualProductChargeForm,
  manualProductChargeLoading,
  handleSaveManualProductCharge,
  defaultShowProductsPanel = false,
}) => {
  const [showProductTools, setShowProductTools] = useState(defaultShowProductsPanel);
  const [selectedFile, setSelectedFile] = useState(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (defaultShowProductsPanel) setShowProductTools(true);
  }, [defaultShowProductsPanel]);

  useEffect(() => {
    if (!lastImportResult || !onClearImportResult) return undefined;
    const t = window.setTimeout(onClearImportResult, 10000);
    return () => window.clearTimeout(t);
  }, [lastImportResult, onClearImportResult]);

  const userTotals = useMemo(() => {
    const map = {};
    (cpProductSummary?.by_user || []).forEach((row) => {
      map[row.user_id] = row;
    });
    return map;
  }, [cpProductSummary]);

  const activeCount = useMemo(
    () =>
      cpUsers.filter(
        (u) => String(u.status || 'active').toLowerCase() === 'active',
      ).length,
    [cpUsers],
  );

  const filteredUsers = useMemo(() => {
    const term = String(cpUserSearch || '').trim().toLowerCase();
    if (!term) return cpUsers;
    return cpUsers.filter(
      (u) =>
        u.user_name?.toLowerCase().includes(term) ||
        u.user_id_code?.toLowerCase().includes(term) ||
        u.phone?.toLowerCase().includes(term) ||
        u.package_name?.toLowerCase().includes(term),
    );
  }, [cpUsers, cpUserSearch]);

  const isOverridden =
    manualProductChargeForm?.amount !== '' &&
    manualProductChargeForm?.amount !== null &&
    manualProductChargeForm?.amount !== undefined;

  const lastLog = maximStatus?.log || null;
  const lastSyncText = lastLog
    ? `${lastLog.status === 'completed' ? 'সিঙ্কড' : lastLog.status} · ${lastLog.rows_payments || 0} পেমেন্ট`
    : 'সিঙ্ক হয়নি';

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) setSelectedFile(file);
  };

  return (
    <div className="rp-tab-body">
      {/* Compact Product Deduction Bar (Financial Users Only) */}
      {canViewFinancials && (
        <div className="cp-product-bar">
          <div className="cp-product-bar-main">
            <div>
              <div className="cp-kpi-label">
                মাসিক প্রোডাক্ট চার্জ ({cpMonth})
                {isOverridden && (
                  <span className="rp-tag rp-tag--warn ms-2">ম্যানুয়াল ওভাররাইড</span>
                )}
              </div>
              <div className="cp-product-total rp-tabular">
                {money(cpProductSummary?.total_product_deduction || 0)}
                <span className="cp-product-sub">
                  কমিশন থেকে কর্তন হবে · ক্যাটালগ {cpProductCatalog?.length || 0} টি
                </span>
              </div>
            </div>

            <div className="cp-product-bar-actions">
              {canWriteFinancials && setShowManualProductCharge && (
                <button
                  type="button"
                  className="cp-btn cp-btn-ghost"
                  onClick={() => setShowManualProductCharge(true)}
                >
                  <i className="fas fa-pen" aria-hidden="true" />
                  <span>ম্যানুয়াল চার্জ</span>
                </button>
              )}
              <button
                type="button"
                className="cp-btn cp-btn-ghost"
                onClick={() => setShowProductTools((v) => !v)}
              >
                <i
                  className={`fas ${showProductTools ? 'fa-chevron-up' : 'fa-box-open'}`}
                  aria-hidden="true"
                />
                <span>{showProductTools ? 'ক্যাটালগ বন্ধ' : 'প্রোডাক্ট ও ইমপোর্ট'}</span>
              </button>
            </div>
          </div>

          {showProductTools && (
            <div className="cp-product-drawer">
              <div className="cp-product-chips">
                {(cpProductSummary?.by_product || []).length > 0 ? (
                  cpProductSummary.by_product.slice(0, 8).map((p) => (
                    <span
                      key={p.id}
                      className="rp-code-tag"
                      title={p.product_code}
                    >
                      {p.name}: {money(p.total_amount)}
                    </span>
                  ))
                ) : manualProductChargeForm?.note?.startsWith('Excel Import:') ? (
                  manualProductChargeForm.note
                    .replace('Excel Import: ', '')
                    .split(',')
                    .map((item, idx) => (
                      <span key={idx} className="rp-code-tag">
                        {item.trim()}
                      </span>
                    ))
                ) : (
                  <span className="rp-sub-cell">
                    এই মাসে কোনো প্রোডাক্ট অ্যাসাইন করা হয়নি — নিচের প্রতিটি ইউজারের পাশের &quot;প্রোডাক্ট&quot; বাটনে ক্লিক করুন।
                  </span>
                )}
              </div>

              {canWriteFinancials && onImportCatalog && (
                <div className="cp-product-import-row">
                  <button
                    type="button"
                    className="cp-btn cp-btn-ghost"
                    onClick={() =>
                      import('../../../utils/excelGenerator').then((m) =>
                        m.downloadProductImportSample(),
                      )
                    }
                  >
                    <i className="fas fa-download" aria-hidden="true" />
                    <span>স্যাম্পল এক্সেল</span>
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                    style={{ display: 'none' }}
                    onChange={handleFileChange}
                    disabled={importingCatalog}
                    id="catalog-import-file-input"
                  />
                  <label
                    htmlFor="catalog-import-file-input"
                    className={`cp-btn cp-btn-ghost mb-0 ${importingCatalog ? 'disabled' : ''}`}
                  >
                    <i className="fas fa-folder-open" aria-hidden="true" />
                    <span>
                      {selectedFile
                        ? selectedFile.name.length > 18
                          ? `${selectedFile.name.slice(0, 15)}...`
                          : selectedFile.name
                        : 'ফাইল বাছুন'}
                    </span>
                  </label>
                  <button
                    type="button"
                    className="cp-btn cp-btn-primary"
                    disabled={importingCatalog}
                    onClick={() => {
                      if (!selectedFile) {
                        fileInputRef.current?.click();
                      } else {
                        onImportCatalog(selectedFile);
                        window.setTimeout(() => {
                          setSelectedFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }, 400);
                      }
                    }}
                  >
                    <i className="fas fa-file-excel" aria-hidden="true" />
                    <span>
                      {importingCatalog
                        ? 'ইমপোর্ট হচ্ছে...'
                        : selectedFile
                          ? 'ইমপোর্ট করুন'
                          : 'ক্যাটালগ ইমপোর্ট'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {lastImportResult && (
            <div className="cp-inline-notice cp-inline-notice--success mt-2">
              <span>
                <i className="fas fa-check-circle me-1" aria-hidden="true" />
                {lastImportResult.type === 'partner_total'
                  ? `প্রোডাক্ট চার্জ ইমপোর্ট সফল! মোট: ${money(lastImportResult.amount)}`
                  : `ক্যাটালগ ইমপোর্ট সফল: ${lastImportResult.created} নতুন, ${lastImportResult.updated} আপডেট`}
              </span>
              {onClearImportResult && (
                <button
                  type="button"
                  className="cp-icon-close"
                  onClick={onClearImportResult}
                  aria-label="Close"
                >
                  <i className="fas fa-times" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Users Toolbar */}
      <div className="cp-toolbar mb-3">
        <div className="cp-toolbar-left">
          <div className="cp-search-box">
            <i className="fas fa-search" aria-hidden="true" />
            <input
              type="search"
              placeholder="ইউজার নাম, আইডি, ফোন বা প্যাকেজ খুঁজুন..."
              value={cpUserSearch}
              onChange={(e) => setCpUserSearch(e.target.value)}
              aria-label="Search users"
            />
          </div>
          <span className="rp-code-tag rp-tabular">
            সক্রিয় {activeCount} / মোট {cpUsers.length}
          </span>
          {canViewFinancials && onMaximSync && (
            <span className="rp-sub-cell" title="সর্বশেষ Maxim সিঙ্ক">
              <i className="fas fa-history me-1" aria-hidden="true" />
              {lastSyncText}
            </span>
          )}
        </div>

        <div className="cp-toolbar-right">
          {canViewFinancials && canWriteFinancials && onMaximSync && (
            <button
              type="button"
              className="cp-btn cp-btn-ghost"
              onClick={() => onMaximSync()}
              disabled={Boolean(maximSyncing)}
              title="Maxim থেকে চলতি মাসের কাস্টমার ও পেমেন্ট সিঙ্ক করুন"
            >
              <i
                className={`fas ${maximSyncing ? 'fa-spinner fa-spin' : 'fa-cloud-download-alt'}`}
                aria-hidden="true"
              />
              <span>{maximSyncing ? 'সিঙ্ক হচ্ছে...' : 'Maxim সিঙ্ক'}</span>
            </button>
          )}
          <button type="button" className="cp-btn cp-btn-primary" onClick={onAddUser}>
            <i className="fas fa-user-plus" aria-hidden="true" />
            <span>নতুন ইউজার</span>
          </button>
        </div>
      </div>

      {filteredUsers.length === 0 ? (
        <div className="rp-info-panel cp-empty-inline">
          <i className="fas fa-users" aria-hidden="true" />
          <span>কোনো ইউজার পাওয়া যায়নি।</span>
        </div>
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="rp-mobile-list d-md-none">
            {filteredUsers.map((u) => {
              const prod = userTotals[u.id];
              const isActive = String(u.status || 'active').toLowerCase() === 'active';
              return (
                <article key={u.id} className="rp-mobile-card">
                  <div className="rp-mobile-card-head">
                    <div>
                      <div className="rp-bold-cell">{u.user_name}</div>
                      <span className="rp-code-tag mt-1">{u.user_id_code || '—'}</span>
                    </div>
                    <span className={`rp-tag ${isActive ? 'rp-tag--success' : 'rp-tag--muted'}`}>
                      {isActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                    </span>
                  </div>
                  <div className="rp-kv mt-2">
                    <div>
                      <span className="label">ফোন</span>
                      <div className="rp-tabular">{u.phone || '—'}</div>
                    </div>
                    <div>
                      <span className="label">প্যাকেজ</span>
                      <div>{u.package_name || '—'}</div>
                    </div>
                    <div>
                      <span className="label">মাসিক রেট</span>
                      <div className="rp-tabular fw-semibold">{money(u.monthly_rate)}</div>
                    </div>
                    {canViewFinancials && (
                      <div>
                        <span className="label">প্রোডাক্ট ({cpMonth})</span>
                        <div className="rp-tabular fw-semibold">
                          {Number(prod?.total_amount || 0) > 0
                            ? money(prod.total_amount)
                            : '—'}
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="d-flex gap-2 mt-2">
                    {canViewFinancials && canWriteFinancials && onEditUserProducts && (
                      <button
                        type="button"
                        className="cp-btn cp-btn-ghost flex-fill"
                        onClick={() => onEditUserProducts(u)}
                      >
                        <i className="fas fa-box" aria-hidden="true" />
                        <span>প্রোডাক্ট</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="cp-btn cp-btn-ghost flex-fill"
                      onClick={() => onEditUser(u)}
                    >
                      <i className="fas fa-edit" aria-hidden="true" />
                      <span>এডিট</span>
                    </button>
                    <button
                      type="button"
                      className="cp-btn cp-btn-danger-ghost"
                      onClick={() => onDeleteUser(u.id)}
                      aria-label="Delete"
                    >
                      <i className="fas fa-trash" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="rp-table-scroll d-none d-md-block">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>ইউজার নাম</th>
                  <th>আইডি কোড</th>
                  <th>ফোন</th>
                  <th>প্যাকেজ</th>
                  <th className="rp-num-col">মাসিক রেট</th>
                  {canViewFinancials && (
                    <th className="rp-num-col">প্রোডাক্ট ({cpMonth})</th>
                  )}
                  <th>স্ট্যাটাস</th>
                  <th className="rp-num-col">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const prod = userTotals[u.id];
                  const prodAmount = Number(prod?.total_amount || 0);
                  const isActive = String(u.status || 'active').toLowerCase() === 'active';
                  return (
                    <tr key={u.id}>
                      <td className="rp-bold-cell">{u.user_name}</td>
                      <td>
                        <span className="rp-code-tag">{u.user_id_code || '—'}</span>
                      </td>
                      <td className="rp-tabular">{u.phone || '—'}</td>
                      <td>{u.package_name || '—'}</td>
                      <td className="rp-num-col rp-bold-cell">{money(u.monthly_rate)}</td>
                      {canViewFinancials && (
                        <td className="rp-num-col">
                          {prodAmount > 0 ? (
                            <span className="cp-text-danger fw-semibold">
                              {money(prodAmount)}
                            </span>
                          ) : (
                            <span className="rp-muted-cell">—</span>
                          )}
                        </td>
                      )}
                      <td>
                        <span className={`rp-tag ${isActive ? 'rp-tag--success' : 'rp-tag--muted'}`}>
                          {isActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                        </span>
                      </td>
                      <td className="rp-num-col">
                        <div className="cp-row-actions">
                          {canViewFinancials && canWriteFinancials && onEditUserProducts && (
                            <button
                              type="button"
                              className="cp-btn-xs"
                              onClick={() => onEditUserProducts(u)}
                              title="এই ইউজারের প্রোডাক্ট অ্যাসাইন করুন"
                            >
                              <i className="fas fa-box" aria-hidden="true" />
                              <span>প্রোডাক্ট</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="cp-btn-xs"
                            onClick={() => onEditUser(u)}
                            title="এডিট"
                            aria-label="Edit user"
                          >
                            <i className="fas fa-edit" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="cp-btn-xs cp-btn-xs--danger"
                            onClick={() => onDeleteUser(u.id)}
                            title="মুছে ফেলুন"
                            aria-label="Delete user"
                          >
                            <i className="fas fa-trash" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Manual Product Charge Modal */}
      {showManualProductCharge && setShowManualProductCharge && (
        <ModalWrap
          title="ম্যানুয়াল প্রোডাক্ট চার্জ"
          onClose={() => setShowManualProductCharge(false)}
          size="sm"
        >
          <form onSubmit={handleSaveManualProductCharge}>
            <div className="mb-3">
              <label className="form-label text-muted small fw-medium">
                মোট প্রোডাক্ট চার্জ (টাকা)
              </label>
              <input
                type="number"
                step="0.01"
                className="form-control shadow-none"
                placeholder="যেমন: 2500"
                value={manualProductChargeForm?.amount ?? ''}
                onChange={(e) =>
                  setManualProductChargeForm({
                    ...manualProductChargeForm,
                    amount: e.target.value,
                  })
                }
              />
              <small className="text-muted d-block mt-1">
                {isOverridden
                  ? 'খালি রেখে সেভ করলে ইউজার-ভিত্তিক অটো হিসাবে ফিরে যাবে।'
                  : 'অঙ্ক দিলে সেটি ইউজার-ভিত্তিক প্রোডাক্ট যোগফলকে ওভাররাইড করবে।'}
              </small>
            </div>
            <div className="mb-3">
              <label className="form-label text-muted small fw-medium">
                নোট (ঐচ্ছিক)
              </label>
              <input
                type="text"
                className="form-control shadow-none"
                placeholder="যেমন: অতিরিক্ত কেবল/ডিভাইস চার্জ..."
                value={manualProductChargeForm?.note || ''}
                onChange={(e) =>
                  setManualProductChargeForm({
                    ...manualProductChargeForm,
                    note: e.target.value,
                  })
                }
              />
            </div>
            <div className="d-flex justify-content-end gap-2">
              <button
                type="button"
                className="cp-btn cp-btn-ghost"
                onClick={() => setShowManualProductCharge(false)}
                disabled={manualProductChargeLoading}
              >
                বাতিল
              </button>
              <button
                type="submit"
                className="cp-btn cp-btn-primary"
                disabled={manualProductChargeLoading}
              >
                {manualProductChargeLoading ? 'সেভ হচ্ছে...' : 'সংরক্ষণ করুন'}
              </button>
            </div>
          </form>
        </ModalWrap>
      )}
    </div>
  );
};

export default UsersTab;
