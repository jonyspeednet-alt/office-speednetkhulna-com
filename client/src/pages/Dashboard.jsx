import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { currentUserFromStorage, isSuperAdminUser } from '../utils/pageAccess';

const Dashboard = () => {
  const navigate = useNavigate();

  useEffect(() => {
    const userString = localStorage.getItem('user');
    if (!userString) {
      navigate('/login', { replace: true });
      return;
    }

    const user = currentUserFromStorage();
    if (!user || (!user.id && !user.employee_id && !user.role)) {
      navigate('/login', { replace: true });
      return;
    }

    const perms = user?.permissions || {};
    const hasPower =
      user?.is_super_admin ||
      isSuperAdminUser(user) ||
      user?.all_access ||
      perms.all_access ||
      perms['system.all_access'] ||
      user?.['system.all_access'];
    const isLegacyAdmin = !user?.role_id && String(user?.role || '').trim().toLowerCase() === 'admin';

    if (hasPower || isLegacyAdmin) {
      navigate('/admin-dashboard', { replace: true });
    } else {
      navigate('/user-dashboard', { replace: true });
    }
  }, [navigate]);

  return null;
};

export default Dashboard;