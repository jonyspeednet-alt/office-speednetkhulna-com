// Decides the biometric PIN write for an employee update.
//
// The PIN is write-only from the UI and is never returned to clients. Therefore:
// - an omitted, blank or whitespace-only input returns null, meaning "do not
//   write the column". The SQL uses COALESCE($n, biometric_pin), so the value
//   stored at execution time is kept. A stale snapshot can never be written back.
// - a non-empty input returns the trimmed replacement. The caller must then add
//   a compare-and-set guard: biometric_pin IS NOT DISTINCT FROM <expected old PIN>.
// Clearing a PIN is not supported by this helper.
const resolveBiometricPinWrite = (inputPin) => {
  if (inputPin === undefined || inputPin === null) return null;
  const trimmed = String(inputPin).trim();
  return trimmed === '' ? null : trimmed;
};

module.exports = { resolveBiometricPinWrite };
