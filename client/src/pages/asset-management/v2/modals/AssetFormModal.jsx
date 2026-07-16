import React, { useState, useEffect } from 'react';

const AssetFormModal = ({ asset, onClose, onSubmit, offices, categories, vendors, users, desks }) => {
  const [form, setForm] = useState({
    asset_tag: '',
    asset_name: '',
    category_id: '',
    vendor_id: '',
    office_id: '',
    desk_id: '',
    assigned_user_id: '',
    brand: '',
    model: '',
    serial_number: '',
    purchase_date: '',
    purchase_price: '',
    warranty_start_date: '',
    warranty_end_date: '',
    warranty_type: '',
    status: 'in_stock',
    condition: 'good',
    notes: '',
  });

  const [filteredDesks, setFilteredDesks] = useState([]);

  useEffect(() => {
    if (asset) {
      setForm({
        asset_tag: asset.asset_tag || '',
        asset_name: asset.asset_name || '',
        category_id: asset.category_id || '',
        vendor_id: asset.vendor_id || '',
        office_id: asset.office_id || '',
        desk_id: asset.desk_id || '',
        assigned_user_id: asset.assigned_user_id || '',
        brand: asset.brand || '',
        model: asset.model || '',
        serial_number: asset.serial_number || '',
        purchase_date: asset.purchase_date || '',
        purchase_price: asset.purchase_price || '',
        warranty_start_date: asset.warranty_start_date || '',
        warranty_end_date: asset.warranty_end_date || '',
        warranty_type: asset.warranty_type || '',
        status: asset.status || 'in_stock',
        condition: asset.condition || 'good',
        notes: asset.notes || '',
      });
    } else {
      setForm({
        asset_tag: '',
        asset_name: '',
        category_id: '',
        vendor_id: '',
        office_id: '',
        desk_id: '',
        assigned_user_id: '',
        brand: '',
        model: '',
        serial_number: '',
        purchase_date: '',
        purchase_price: '',
        warranty_start_date: '',
        warranty_end_date: '',
        warranty_type: '',
        status: 'in_stock',
        condition: 'good',
        notes: '',
      });
    }
  }, [asset]);

  useEffect(() => {
    if (form.office_id) {
      const filtered = (desks || []).filter(d => String(d.office_id) === String(form.office_id));
      setFilteredDesks(filtered);
    } else {
      setFilteredDesks([]);
    }
  }, [form.office_id, desks]);

  const handleChange = (field, value) => {
    if (field === 'office_id') {
      setForm(prev => ({ ...prev, [field]: value, desk_id: '' }));
    } else {
      setForm(prev => ({ ...prev, [field]: value }));
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.asset_name.trim()) return;
    onSubmit(form);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog" style={{ maxWidth: '900px' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h5 className="mb-0">{asset ? `Edit Asset: ${asset.asset_tag}` : 'Add New Asset'}</h5>
          <button type="button" className="btn-close" onClick={onClose} />
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="section-divider">
              <div className="section-title">Basic Information</div>
              <div className="row g-3">
                <div className="col-md-4">
                  <label className="form-label small text-muted">Asset Tag *</label>
                  <input type="text" className="form-control form-control-sm" value={form.asset_tag} onChange={e => handleChange('asset_tag', e.target.value)} placeholder="SN-LAPTOP-001" required />
                </div>
                <div className="col-md-8">
                  <label className="form-label small text-muted">Asset Name *</label>
                  <input type="text" className="form-control form-control-sm" value={form.asset_name} onChange={e => handleChange('asset_name', e.target.value)} placeholder="Dell XPS 15 Laptop" required />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Category</label>
                  <select className="form-select form-select-sm" value={form.category_id} onChange={e => handleChange('category_id', e.target.value)}>
                    <option value="">Select</option>
                    {categories?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Vendor</label>
                  <select className="form-select form-select-sm" value={form.vendor_id} onChange={e => handleChange('vendor_id', e.target.value)}>
                    <option value="">Select</option>
                    {vendors?.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Status</label>
                  <select className="form-select form-select-sm" value={form.status} onChange={e => handleChange('status', e.target.value)}>
                    <option value="in_stock">In Stock</option>
                    <option value="active">Active</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="repair">Under Repair</option>
                    <option value="broken">Broken</option>
                    <option value="replaced">Replaced</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="section-divider">
              <div className="section-title">Location & Assignment</div>
              <div className="row g-3">
                <div className="col-md-4">
                  <label className="form-label small text-muted">Office</label>
                  <select className="form-select form-select-sm" value={form.office_id} onChange={e => handleChange('office_id', e.target.value)}>
                    <option value="">Select</option>
                    {offices?.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Desk</label>
                  <select className="form-select form-select-sm" value={form.desk_id} onChange={e => handleChange('desk_id', e.target.value)}>
                    <option value="">Select</option>
                    {filteredDesks.map(d => <option key={d.id} value={d.id}>Desk {d.desk_no} {d.desk_label ? `→ ${d.desk_label}` : ''}</option>)}
                  </select>
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Assigned To</label>
                  <select className="form-select form-select-sm" value={form.assigned_user_id} onChange={e => handleChange('assigned_user_id', e.target.value)}>
                    <option value="">Select User</option>
                    {users?.map(u => <option key={u.id} value={u.id}>{u.full_name} {u.designation ? `- ${u.designation}` : ''}</option>)}
                  </select>
                </div>
              </div>
            </div>

            <div className="section-divider">
              <div className="section-title">Hardware Details</div>
              <div className="row g-3">
                <div className="col-md-4">
                  <label className="form-label small text-muted">Brand</label>
                  <input type="text" className="form-control form-control-sm" value={form.brand} onChange={e => handleChange('brand', e.target.value)} placeholder="Dell" />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Model</label>
                  <input type="text" className="form-control form-control-sm" value={form.model} onChange={e => handleChange('model', e.target.value)} placeholder="XPS 15 9520" />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Serial Number</label>
                  <input type="text" className="form-control form-control-sm" value={form.serial_number} onChange={e => handleChange('serial_number', e.target.value)} placeholder="SN123456789" />
                </div>
              </div>
            </div>

            <div className="section-divider">
              <div className="section-title">Purchase & Warranty</div>
              <div className="row g-3">
                <div className="col-md-4">
                  <label className="form-label small text-muted">Purchase Date</label>
                  <input type="date" className="form-control form-control-sm" value={form.purchase_date} onChange={e => handleChange('purchase_date', e.target.value)} />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Purchase Price (৳)</label>
                  <input type="number" step="0.01" min="0" className="form-control form-control-sm" value={form.purchase_price} onChange={e => handleChange('purchase_price', e.target.value)} placeholder="135000" />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Warranty Type</label>
                  <input type="text" className="form-control form-control-sm" value={form.warranty_type} onChange={e => handleChange('warranty_type', e.target.value)} placeholder="Manufacturer (3 Years)" />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Warranty Start</label>
                  <input type="date" className="form-control form-control-sm" value={form.warranty_start_date} onChange={e => handleChange('warranty_start_date', e.target.value)} />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Warranty End</label>
                  <input type="date" className="form-control form-control-sm" value={form.warranty_end_date} onChange={e => handleChange('warranty_end_date', e.target.value)} />
                </div>
                <div className="col-md-4">
                  <label className="form-label small text-muted">Condition</label>
                  <select className="form-select form-select-sm" value={form.condition} onChange={e => handleChange('condition', e.target.value)}>
                    <option value="good">Good</option>
                    <option value="fair">Fair</option>
                    <option value="poor">Poor</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="section-divider">
              <div className="section-title">Notes</div>
              <div className="row g-3">
                <div className="col-12">
                  <textarea className="form-control form-control-sm" rows="3" value={form.notes} onChange={e => handleChange('notes', e.target.value)} placeholder="Additional notes..." />
                </div>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary btn-sm">{asset ? 'Save Changes' : 'Create Asset'}</button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AssetFormModal;