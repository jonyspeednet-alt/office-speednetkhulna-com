import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';

const ViewStaticInvoice = () => {
  const { search } = useLocation();
  return <Navigate to={`/invoice${search || ''}`} replace />;
};

export default ViewStaticInvoice;
