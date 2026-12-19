import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { logoutUser } from '../services/authService';

const Logout = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const performLogout = async () => {
      await logoutUser();
      // Clear all React Query cache on logout
      queryClient.clear();
      // Redirect to login page after cleanup
      navigate('/login?reason=logged_out', { replace: true });
    };

    performLogout();
  }, [navigate, queryClient]);

  return (
    <div className="d-flex justify-content-center align-items-center vh-100">
      <div className="spinner-border text-primary" role="status">
        <span className="visually-hidden">Logging out...</span>
      </div>
    </div>
  );
};

export default Logout;