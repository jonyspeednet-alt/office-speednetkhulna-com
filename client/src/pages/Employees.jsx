import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from 'react-bootstrap';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import ImageWithFallback from '../components/ImageWithFallback';
import EmployeeQRModal from '../components/EmployeeQRModal';
import { getEmployees, getDepartments, getNextEmployeeId, addEmployee, toggleEmployeeStatus } from '../services/employeeService';
import { t } from '../i18n';
import '../styles/AdminDashboard.css';
import '../styles/Employees.css';

const Employees = () => {
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState({ search: '', dept: '', status: 'all' });
  const loggedInUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); }
    catch { return {}; }
  }, []);
  const canAddEmployee = useMemo(() => {
    const perms = loggedInUser?.permissions || {};
    return Boolean(
      loggedInUser?.all_access || loggedInUser?.p_manage_users || loggedInUser?.['users.manage'] ||
      perms.all_access || perms.p_manage_users || perms['users.manage']
    );
  }, [loggedInUser]);

  const [debouncedSearch, setDebouncedSearch] = useState(filters.search);
  React.useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearch(filters.search), 400);
    return () => clearTimeout(handler);
  }, [filters.search]);

  const [showModal, setShowModal] = useState(false);
  const [qrEmployee, setQrEmployee] = useState(null);
  const getBlankFormData = () => ({
    employee_id: '',
    role: 'Staff',
    blood_group: '',
    emergency_phone: '',
    present_address: '',
    permanent_address: '',
    nid_number: '',
    password: '',
    full_name: '',
    father_name: '',
    email: '',
    phone: '',
    department: '',
    designation: '',
    status: 'Active',
    joining_date: new Date().toISOString().split('T')[0],
    reporting_manager: '',
    work_location: '',
    employment_type: '',
  });
  const [formData, setFormData] = useState(getBlankFormData());

  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: getDepartments });

  const { data: allEmployees = [], isLoading: loading } = useQuery({
    queryKey: ['employees', debouncedSearch, filters.dept],
    queryFn: () => getEmployees({ search: debouncedSearch, dept: filters.dept }),
    placeholderData: (prev) => prev,
  });

  // Client-side status filter
  const employees = useMemo(() => {
    if (filters.status === 'all') return allEmployees;
    return allEmployees.filter((emp) => String(emp.status || 'Active').toLowerCase() === filters.status);
  }, [allEmployees, filters.status]);

  const addMutation = useMutation({
    mutationFn: addEmployee,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setShowModal(false);
      Swal.fire(t('employees.successTitle'), t('employees.addSuccess'), 'success');
    },
    onError: (error) => {
      Swal.fire(t('employees.errorTitle'), error.response?.data?.message || t('employees.addFailed'), 'error');
    }
  });

  const toggleStatusMutation = useMutation({
    mutationFn: toggleEmployeeStatus,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      Swal.fire({
        icon: data.new_status === 'Active' ? 'success' : 'warning',
        title: data.new_status === 'Active' ? 'সক্রিয় করা হয়েছে' : 'নিষ্ক্রিয় করা হয়েছে',
        text: `${data.name}-এর অ্যাকাউন্ট এখন ${data.new_status === 'Active' ? 'Active' : 'Inactive'} করা হয়েছে।`,
        timer: 2500,
        showConfirmButton: false,
      });
    },
    onError: (error) => {
      Swal.fire('Error', error.response?.data?.message || 'Status update failed', 'error');
    }
  });

  const handleToggleStatus = (emp) => {
    const isActive = String(emp.status || 'Active').toLowerCase() === 'active';
    Swal.fire({
      title: isActive ? `"${emp.full_name}" কে Inactive করবেন?` : `"${emp.full_name}" কে Active করবেন?`,
      html: isActive
        ? '<p style="color:#6b7280;margin:0">এই কর্মী আর সিস্টেমে লগইন করতে পারবেন না।</p>'
        : '<p style="color:#6b7280;margin:0">এই কর্মী আবার সিস্টেমে অ্যাক্সেস পাবেন।</p>',
      icon: isActive ? 'warning' : 'question',
      showCancelButton: true,
      confirmButtonColor: isActive ? '#ef4444' : '#10b981',
      cancelButtonColor: '#6b7280',
      confirmButtonText: isActive ? 'হ্যাঁ, Inactive করুন' : 'হ্যাঁ, Active করুন',
      cancelButtonText: 'বাতিল',
    }).then((result) => {
      if (result.isConfirmed) toggleStatusMutation.mutate(emp.id);
    });
  };

  const stats = useMemo(() => {
    const active = allEmployees.filter((emp) => String(emp.status || 'Active').toLowerCase() === 'active').length;
    return { total: allEmployees.length, active, inactive: Math.max(allEmployees.length - active, 0) };
  }, [allEmployees]);

  const handleFilterChange = (e) => setFilters((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  const handleReset = () => setFilters({ search: '', dept: '', status: 'all' });

  const openAddModal = () => {
    if (!canAddEmployee) { Swal.fire(t('employees.unauthorizedTitle'), t('employees.unauthorizedAdd'), 'warning'); return; }
    setFormData(getBlankFormData());
    setShowModal(true);
  };

  const handleInputChange = (e) => setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  const handleFileChange = (e) => setFormData((prev) => ({ ...prev, [e.target.name]: e.target.files[0] }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const payload = new FormData();
    Object.keys(formData).forEach((key) => { if (formData[key] !== undefined && formData[key] !== null) payload.append(key, formData[key]); });
    addMutation.mutate(payload);
  };

  return (
    <>
      <section className="emp-hero">
        <div>
          <span className="emp-chip"><i className="fas fa-users-cog"></i>{t('employees.heroTag')}</span>
          <h1>{t('employees.heroTitle')}</h1>
          <p>{t('employees.heroSubtitle')}</p>
        </div>
        <div className="emp-hero-side">
          <div className="emp-metrics">
            <article style={{ cursor: 'pointer' }} onClick={() => setFilters(f => ({ ...f, status: 'all' }))}>
              <span>{t('employees.total')}</span>
              <strong>{stats.total}</strong>
            </article>
            <article style={{ cursor: 'pointer' }} onClick={() => setFilters(f => ({ ...f, status: 'active' }))}>
              <span>{t('employees.active')}</span>
              <strong style={{ color: '#10b981' }}>{stats.active}</strong>
            </article>
            <article style={{ cursor: 'pointer' }} onClick={() => setFilters(f => ({ ...f, status: 'inactive' }))}>
              <span>{t('employees.inactive')}</span>
              <strong style={{ color: '#ef4444' }}>{stats.inactive}</strong>
            </article>
          </div>
          {canAddEmployee && (
            <button className="emp-add-btn" onClick={openAddModal}>
              <i className="fas fa-user-plus"></i>{t('employees.addEmployee')}
            </button>
          )}
        </div>
      </section>

      <section className="emp-filter-card">
        <form onSubmit={(e) => e.preventDefault()} className="emp-filter-form">
          <div className="emp-input with-icon">
            <i className="fas fa-search"></i>
            <input type="text" name="search" placeholder={t('employees.searchPlaceholder')} value={filters.search} onChange={handleFilterChange} />
            {filters.search && (<button type="button" className="clear-btn" onClick={() => setFilters((prev) => ({ ...prev, search: '' }))}><i className="fas fa-times"></i></button>)}
          </div>
          <select name="dept" value={filters.dept} onChange={handleFilterChange}>
            <option value="">{t('employees.allDepartments')}</option>
            {departments.map((dept) => (<option key={dept.id} value={dept.dept_name}>{dept.dept_name}</option>))}
          </select>
          <select name="status" value={filters.status} onChange={handleFilterChange}>
            <option value="all">সকল কর্মী</option>
            <option value="active">Active কর্মী</option>
            <option value="inactive">Inactive কর্মী</option>
          </select>
          <button type="button" className="emp-btn secondary" onClick={handleReset}>
            <i className="fas fa-rotate"></i>{t('employees.reset')}
          </button>
        </form>
      </section>

      <section className="emp-table-card">
        <header>
          <h2>{t('employees.listTitle')}</h2>
          <p>{loading ? t('employees.loadingRecords') : t('employees.foundCount', { count: employees.length })}</p>
        </header>
        <div className="table-responsive">
          <table className="table align-middle mb-0 emp-table">
            <thead>
              <tr>
                <th>{t('employees.memberDetails')}</th>
                <th>{t('employees.contact')}</th>
                <th>{t('employees.officeInfo')}</th>
                <th>{t('employees.status')}</th>
                <th>{t('employees.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {loading && [...Array(5)].map((_, i) => (
                <tr key={`sk-${i}`}>
                  {[...Array(5)].map((__, c) => (
                    <td key={c}><span className="ui-skeleton ui-skeleton-line" /></td>
                  ))}
                </tr>
              ))}
              {!loading && employees.length === 0 && (
                <tr><td colSpan="5">
                  <div className="ui-empty">
                    <i className="fas fa-users-slash ui-empty-icon"></i>
                    <span className="ui-empty-title">{t('employees.noEmployees')}</span>
                  </div>
                </td></tr>
              )}
              {!loading && employees.map((user) => {
                const isActive = String(user.status || 'Active').toLowerCase() === 'active';
                const isSelf = Number(user.id) === Number(loggedInUser?.id);
                const isAdminUser = ['admin', 'super admin'].includes((loggedInUser?.role || '').toLowerCase());
                return (
                  <tr key={user.id} style={{ opacity: isActive ? 1 : 0.6 }}>
                    <td>
                      <Link to={`/profile/${user.id}`} className="text-decoration-none emp-user-cell">
                        <div style={{ position: 'relative', display: 'inline-block' }}>
                          <ImageWithFallback
                            src={user.profile_pic && user.profile_pic !== 'default.png' ? `/uploads/${user.profile_pic}` : null}
                            fallbackName={user.full_name} className="emp-avatar" alt={t('employees.profileAlt')}
                            width="44px" height="44px"
                            style={{ filter: isActive ? 'none' : 'grayscale(100%)' }}
                          />
                          <span style={{ position: 'absolute', bottom: 1, right: 1, width: 10, height: 10, borderRadius: '50%', background: isActive ? '#10b981' : '#9ca3af', border: '2px solid white' }} />
                        </div>
                        <div>
                          <strong style={{ color: isActive ? undefined : '#9ca3af' }}>{user.full_name}</strong>
                          <small>{user.designation || t('employees.positionNa')}</small>
                        </div>
                      </Link>
                    </td>
                    <td>
                      <div className="emp-contact">
                        <div><i className="fas fa-phone"></i>{user.phone || t('employees.na')}</div>
                        <div><i className="fas fa-droplet"></i>{t('employees.bloodLabel')}: {user.blood_group || t('employees.bloodUnknown')}</div>
                      </div>
                    </td>
                    <td>
                      <div className="emp-office">
                        <strong>{user.department || t('employees.general')}</strong>
                        <span>{user.role || t('employees.staff')}</span>
                      </div>
                    </td>
                    <td>
                      <span className={`emp-status ${isActive ? 'active' : 'inactive'}`}>
                        {isActive ? t('employees.active') : t('employees.inactive')}
                      </span>
                    </td>
                    <td>
                      <div className="emp-actions">
                        <Link title={t('employees.viewProfile')} to={`/profile/${user.id}`}>
                          <i className="fas fa-eye"></i>
                        </Link>
                        {user.employee_id && (
                          <button
                            title="QR Code / ID Card"
                            onClick={() => setQrEmployee(user)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '5px 7px', borderRadius: 7, color: '#6366f1', fontSize: 15, transition: 'all 0.2s' }}
                          >
                            <i className="fas fa-qrcode"></i>
                          </button>
                        )}
                        {(isSelf || isAdminUser) && (
                          <Link title={t('employees.editProfile')} to={`/edit-employee/${user.id}`} className="edit">
                            <i className="fas fa-user-edit"></i>
                          </Link>
                        )}
                        {canAddEmployee && !isSelf && (
                          <button
                            title={isActive ? 'Inactive করুন' : 'Active করুন'}
                            onClick={() => handleToggleStatus(user)}
                            disabled={toggleStatusMutation.isPending}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '5px 7px', borderRadius: 7, color: isActive ? '#ef4444' : '#10b981', fontSize: 15, transition: 'all 0.2s' }}
                          >
                            <i className={`fas fa-${isActive ? 'user-slash' : 'user-check'}`}></i>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <EmployeeQRModal
        show={Boolean(qrEmployee)}
        onHide={() => setQrEmployee(null)}
        employee={qrEmployee}
      />

      <Modal show={showModal} onHide={() => setShowModal(false)} size="lg" centered className="emp-modal" unmountOnExit>
        <Modal.Header closeButton className="border-0 pt-4 px-4 bg-white rounded-top-4">
          <Modal.Title className="fw-bold">
            <i className="fas fa-user-plus text-primary me-2"></i>{t('employees.modalTitle')}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-4 bg-white rounded-bottom-4">
          <form onSubmit={handleSubmit} autoComplete="off">
            <div className="row g-3">
              <div className="col-12"><div className="emp-form-section">{t('employees.sectionBasic')}</div></div>
              <div className="col-md-4">
                <label className="emp-form-label">{t('employees.employeeId')}</label>
                <input type="text" name="employee_id" className="emp-form-input fw-bold text-primary" placeholder="যেমন: SNKHL-AD-CEO-M-0715-0001" value={formData.employee_id || ''} onChange={handleInputChange} autoComplete="off" />
                <small className="text-muted">খালি রাখলে স্বয়ংক্রিয়ভাবে তৈরি হবে</small>
              </div>
              <div className="col-md-8">
                <label className="emp-form-label">{t('employees.fullName')}</label>
                <input type="text" name="full_name" className="emp-form-input" onChange={handleInputChange} required />
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">{t('employees.fatherName')}</label>
                <input type="text" name="father_name" className="emp-form-input" onChange={handleInputChange} />
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">{t('employees.email')}</label>
                <input type="email" name="email" className="emp-form-input" onChange={handleInputChange} />
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">{t('employees.phone')}</label>
                <input type="text" name="phone" className="emp-form-input" onChange={handleInputChange} required />
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">পাসওয়ার্ড</label>
                <input type="password" name="password" className="emp-form-input" onChange={handleInputChange} required />
              </div>
              <div className="col-12 mt-2"><div className="emp-form-section">{t('employees.sectionOfficial')}</div></div>
              <div className="col-md-4">
                <label className="emp-form-label">{t('employees.department')}</label>
                <select name="department" className="emp-form-input" onChange={handleInputChange} required>
                  <option value="">{t('employees.selectDepartment')}</option>
                  {departments.map((dept) => (<option key={dept.id} value={dept.dept_name}>{dept.dept_name}</option>))}
                </select>
              </div>
              <div className="col-md-4">
                <label className="emp-form-label">{t('employees.designation')}</label>
                <input type="text" name="designation" className="emp-form-input" onChange={handleInputChange} />
              </div>
              <div className="col-md-4">
                <label className="emp-form-label">{t('employees.role')}</label>
                <select name="role" className="emp-form-input" value={formData.role || 'Staff'} onChange={handleInputChange}>
                  <option value="Staff">{t('employees.staff')}</option>
                  <option value="Admin">{t('employees.roleAdmin')}</option>
                  <option value="HR">{t('employees.roleHr')}</option>
                  <option value="Manager">{t('employees.roleManager')}</option>
                </select>
              </div>
              <div className="col-md-4">
                <label className="emp-form-label">{t('employees.status')}</label>
                <select name="status" className="emp-form-input" value={formData.status || 'Active'} onChange={handleInputChange}>
                  <option value="Active">{t('employees.active')}</option>
                  <option value="Inactive">{t('employees.inactive')}</option>
                </select>
              </div>
              <div className="col-12 mt-2"><div className="emp-form-section">{t('employees.sectionAdditional')}</div></div>
              <div className="col-md-4">
                <label className="emp-form-label">{t('employees.bloodGroup')}</label>
                <select name="blood_group" className="emp-form-input" value={formData.blood_group || ''} onChange={handleInputChange}>
                  <option value="">{t('employees.select')}</option>
                  {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((blood) => (<option key={blood} value={blood}>{blood}</option>))}
                </select>
              </div>
              <div className="col-md-4">
                <label className="emp-form-label">{t('employees.emergencyPhone')}</label>
                <input type="text" name="emergency_phone" className="emp-form-input" onChange={handleInputChange} />
              </div>
              <div className="col-md-4">
                <label className="emp-form-label">{t('employees.nidNumber')}</label>
                <input type="text" name="nid_number" className="emp-form-input" onChange={handleInputChange} />
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">{t('employees.presentAddress')}</label>
                <textarea name="present_address" className="emp-form-input" rows="2" onChange={handleInputChange}></textarea>
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">{t('employees.permanentAddress')}</label>
                <textarea name="permanent_address" className="emp-form-input" rows="2" onChange={handleInputChange}></textarea>
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">{t('employees.joiningDate')}</label>
                <input type="date" name="joining_date" className="emp-form-input" value={formData.joining_date || ''} onChange={handleInputChange} />
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">রিপোর্টিং ম্যানেজার</label>
                <select name="reporting_manager" className="emp-form-input" value={formData.reporting_manager || ''} onChange={handleInputChange}>
                  <option value="">নির্বাচন করুন</option>
                  {allEmployees.filter(e => String(e.status || 'Active').toLowerCase() === 'active').map((emp) => (
                    <option key={emp.id} value={emp.full_name}>{emp.full_name} ({emp.designation || '—'})</option>
                  ))}
                </select>
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">কর্মস্থল</label>
                <select name="work_location" className="emp-form-input" value={formData.work_location || ''} onChange={handleInputChange}>
                  <option value="">নির্বাচন করুন</option>
                  <option value="Khulna Head Office">Khulna Head Office</option>
                  <option value="Sonadanga Office">Sonadanga Office</option>
                  <option value="Gollamari Office">Gollamari Office</option>
                  <option value="Boyra Office">Boyra Office</option>
                </select>
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">নিয়োগের ধরন</label>
                <select name="employment_type" className="emp-form-input" value={formData.employment_type || ''} onChange={handleInputChange}>
                  <option value="">নির্বাচন করুন</option>
                  <option value="পূর্ণকালীন (Full-Time, Permanent)">পূর্ণকালীন (Full-Time, Permanent)</option>
                  <option value="আংশিককালীন (Part-Time)">আংশিককালীন (Part-Time)</option>
                  <option value="চুক্তিভিত্তিক (Contract)">চুক্তিভিত্তিক (Contract)</option>
                  <option value="ইন্টার্ন (Intern)">ইন্টার্ন (Intern)</option>
                </select>
              </div>
              <div className="col-md-6">
                <label className="emp-form-label">{t('employees.profilePic')}</label>
                <input type="file" name="profile_pic" className="emp-form-input" onChange={handleFileChange} accept="image/*" />
              </div>
            </div>
            <div className="mt-4 text-end">
              <button type="button" className="emp-btn secondary me-2" onClick={() => setShowModal(false)}>{t('employees.cancel')}</button>
              <button type="submit" className="emp-btn primary">{t('employees.saveEmployee')}</button>
            </div>
          </form>
        </Modal.Body>
      </Modal>
    </>
  );
};

export default Employees;
