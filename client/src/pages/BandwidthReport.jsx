import React from 'react';
import { Navigate } from 'react-router-dom';

const BandwidthReport = () => <Navigate to="/requests-admin?tab=report" replace />;

export default BandwidthReport;
