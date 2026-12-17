import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';

const PARTNER_TYPE_MAP = {
  mac_partner: 'mac',
  'mac partner': 'mac',
  mac: 'mac',
  distribution_partner: 'distribution',
  'distribution partner': 'distribution',
  distribution: 'distribution',
  channel_partner: 'channel',
  'channel partner': 'channel',
  chanel_partner: 'channel',
  'chanel partner': 'channel',
  channel: 'channel',
  chanel: 'channel',
};

const AddReseller = () => {
  const { search } = useLocation();
  const params = new URLSearchParams(search || '');
  const rawType = params.get('partner_type');

  if (rawType) {
    const mapped = PARTNER_TYPE_MAP[String(rawType).trim().toLowerCase()];
    if (mapped) {
      params.set('partner_type', mapped);
    }
  }
  params.delete('legacy');

  const nextQuery = params.toString();
  return (
    <Navigate
      to={`/partner-onboarding-form${nextQuery ? `?${nextQuery}` : ''}`}
      replace
    />
  );
};

export default AddReseller;
