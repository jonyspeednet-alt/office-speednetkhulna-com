import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';

const RequestBw = () => {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.set('tab', 'new');
  return <Navigate to={`/requests-admin?${params.toString()}`} replace />;
};

export default RequestBw;
