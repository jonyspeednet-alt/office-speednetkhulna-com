import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import QRCode from 'react-qr-code';

const EmployeePublicProfile = () => {
  const { employee_id } = useParams();
  const [employee, setEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!employee_id) return;
    setLoading(true);
    fetch(`/api/public/employees/${encodeURIComponent(employee_id)}`)
      .then((res) => {
        if (!res.ok) throw new Error(res.status === 404 ? 'not_found' : 'server_error');
        return res.json();
      })
      .then((data) => { setEmployee(data); setLoading(false); })
      .catch((err) => { setError(err.message); setLoading(false); });
  }, [employee_id]);

  const isActive = String(employee?.status || 'Active').toLowerCase() === 'active';
  const photoSrc = employee?.profile_pic && employee.profile_pic !== 'default.png'
    ? `/uploads/${employee.profile_pic}`
    : null;
  const initial = (employee?.full_name || 'E').charAt(0).toUpperCase();
  const profileUrl = window.location.href;

  if (loading) {
    return (
      <div style={styles.page}>
        <div style={styles.card}>
          <div style={{ textAlign: 'center', padding: '60px 20px', color: '#64748b' }}>
            <div className="spinner-border text-primary" role="status" style={{ width: 40, height: 40 }}></div>
            <p style={{ marginTop: 16, fontSize: 14 }}>Loading employee profile...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error === 'not_found') {
    return (
      <div style={styles.page}>
        <div style={styles.card}>
          <div style={{ textAlign: 'center', padding: '60px 20px' }}>
            <div style={{ fontSize: 56, marginBottom: 16 }}>🔍</div>
            <h2 style={{ color: '#1e293b', marginBottom: 8 }}>Employee Not Found</h2>
            <p style={{ color: '#64748b', fontSize: 14 }}>
              No employee found with ID: <strong>{employee_id}</strong>
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={styles.page}>
        <div style={styles.card}>
          <div style={{ textAlign: 'center', padding: '60px 20px' }}>
            <div style={{ fontSize: 56, marginBottom: 16 }}>⚠️</div>
            <h2 style={{ color: '#1e293b', marginBottom: 8 }}>Something went wrong</h2>
            <p style={{ color: '#64748b', fontSize: 14 }}>Please try again later.</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.page}>
      {/* Main Card */}
      <div style={styles.card}>
        {/* Header */}
        <div style={styles.header}>
          <div style={styles.headerLogo}>
            <i className="fas fa-network-wired" style={{ fontSize: 22, marginRight: 8 }}></i>
            Speednet Khulna
          </div>
          <div style={styles.headerSub}>Employee Verification Portal</div>
        </div>

        {/* Body */}
        <div style={styles.body}>
          {/* Status Banner */}
          <div style={{
            ...styles.statusBanner,
            background: isActive ? '#d1fae5' : '#fee2e2',
            borderColor: isActive ? '#6ee7b7' : '#fca5a5',
          }}>
            <span style={{
              width: 8, height: 8, borderRadius: '50%',
              background: isActive ? '#10b981' : '#ef4444',
              display: 'inline-block', marginRight: 8,
            }}></span>
            <span style={{
              fontWeight: 700, fontSize: 13,
              color: isActive ? '#065f46' : '#991b1b',
            }}>
              {isActive ? '✓ Verified Active Employee' : '✗ Inactive Employee'}
            </span>
          </div>

          {/* Photo */}
          <div style={styles.photoWrap}>
            {photoSrc
              ? <img src={photoSrc} alt={employee.full_name} style={styles.photo} loading="lazy" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }} />
              : null}
            <div style={{ ...styles.photoInitial, display: photoSrc ? 'none' : 'flex' }}>
              {initial}
            </div>
          </div>

          {/* Name */}
          <h1 style={styles.name}>{employee.full_name}</h1>
          <div style={styles.designation}>{employee.designation || 'Staff'}</div>
          <div style={styles.department}>{employee.department || '—'}</div>

          {/* Employee ID */}
          <div style={styles.idBadge}>
            <i className="fas fa-id-badge" style={{ marginRight: 6, fontSize: 12 }}></i>
            {employee.employee_id}
          </div>

          {/* Info Grid */}
          <div style={styles.infoGrid}>
            <div style={styles.infoItem}>
              <div style={styles.infoLabel}>Father / Husband</div>
              <div style={styles.infoValue}>{employee.father_name || '—'}</div>
            </div>
            <div style={styles.infoDivider}></div>
            <div style={styles.infoItem}>
              <div style={styles.infoLabel}>Blood Group</div>
              <div style={styles.infoValue}>{employee.blood_group || '—'}</div>
            </div>
            <div style={styles.infoDivider}></div>
            <div style={styles.infoItem}>
              <div style={styles.infoLabel}>Joined</div>
              <div style={styles.infoValue}>
                {employee.joining_date
                  ? new Date(employee.joining_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
                  : '—'}
              </div>
            </div>
          </div>

          {/* QR Code — hidden for inactive employees (banner stays) */}
          {isActive && (
            <div style={styles.qrSection}>
              <div style={styles.qrLabel}>Scan to verify again</div>
              <div style={styles.qrBox}>
                <QRCode value={profileUrl} size={100} level="M" />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={styles.footer}>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>
            This is an official employee identity verification page.
          </div>
          <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4 }}>
            office.speednetkhulna.com
          </div>
        </div>
      </div>
    </div>
  );
};

const styles = {
  page: {
    minHeight: '100vh',
    background: 'linear-gradient(135deg, #e8f0fe 0%, #f0f7ff 50%, #e8eeff 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '20px',
    fontFamily: "'Segoe UI', Arial, sans-serif",
  },
  card: {
    width: '100%',
    maxWidth: 420,
    background: '#fff',
    borderRadius: 20,
    overflow: 'hidden',
    boxShadow: '0 8px 40px rgba(26,86,219,0.12)',
  },
  header: {
    background: 'linear-gradient(135deg, #1a56db 0%, #0e3a99 100%)',
    padding: '24px 24px 18px',
    textAlign: 'center',
    color: '#fff',
  },
  headerLogo: {
    fontSize: 18,
    fontWeight: 700,
    letterSpacing: '0.5px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSub: {
    fontSize: 11,
    letterSpacing: 2,
    textTransform: 'uppercase',
    opacity: 0.75,
    marginTop: 4,
  },
  body: {
    padding: '24px',
    textAlign: 'center',
  },
  statusBanner: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    border: '1px solid',
    padding: '10px 16px',
    marginBottom: 20,
  },
  photoWrap: {
    width: 100,
    height: 100,
    borderRadius: '50%',
    overflow: 'hidden',
    margin: '0 auto 16px',
    border: '4px solid #1a56db',
    background: '#dbeafe',
    position: 'relative',
  },
  photo: {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
  },
  photoInitial: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 36,
    fontWeight: 700,
    color: '#1a56db',
    background: '#dbeafe',
  },
  name: {
    fontSize: 22,
    fontWeight: 700,
    color: '#1e293b',
    marginBottom: 4,
  },
  designation: {
    fontSize: 12,
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: '0.8px',
    marginBottom: 4,
  },
  department: {
    fontSize: 14,
    color: '#475569',
    marginBottom: 12,
  },
  idBadge: {
    display: 'inline-block',
    background: '#eff6ff',
    color: '#1a56db',
    border: '1px solid #bfdbfe',
    borderRadius: 20,
    padding: '5px 16px',
    fontSize: 13,
    fontWeight: 600,
    marginBottom: 20,
  },
  infoGrid: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'stretch',
    gap: 0,
    borderTop: '1px solid #f1f5f9',
    borderBottom: '1px solid #f1f5f9',
    marginBottom: 20,
    padding: '14px 0',
  },
  infoItem: {
    flex: 1,
    textAlign: 'center',
  },
  infoDivider: {
    width: 1,
    background: '#e2e8f0',
    margin: '4px 0',
  },
  infoLabel: {
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    color: '#94a3b8',
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: 600,
    color: '#334155',
  },
  qrSection: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
  },
  qrLabel: {
    fontSize: 10,
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  qrBox: {
    padding: 10,
    background: '#fff',
    border: '1px solid #e2e8f0',
    borderRadius: 10,
  },
  footer: {
    background: '#f8fafc',
    borderTop: '1px solid #e2e8f0',
    padding: '14px',
    textAlign: 'center',
  },
};

export default EmployeePublicProfile;
