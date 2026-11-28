// Fields that must never appear in general-purpose API JSON, regardless of
// who is viewing. Server code may still read them internally (e.g. password
// verification, device sync matching); only the outgoing payload is filtered.
const NEVER_RETURNED_USER_FIELDS = Object.freeze([
  'password',
  'token_version',
  'biometric_pin',
]);

/**
 * Returns a shallow copy of a user row with every never-returned field
 * removed (absent, not null).
 */
const stripSensitiveUserFields = (row) => {
  const out = { ...row };
  for (const field of NEVER_RETURNED_USER_FIELDS) delete out[field];
  return out;
};

module.exports = { NEVER_RETURNED_USER_FIELDS, stripSensitiveUserFields };
