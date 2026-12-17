import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';

const ResellerStatusNoc = () => {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.set('view', 'noc');
  return <Navigate to={`/reseller-list?${params.toString()}`} replace />;
};

export default ResellerStatusNoc;
