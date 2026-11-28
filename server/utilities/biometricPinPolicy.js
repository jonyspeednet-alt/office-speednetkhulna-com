// Decides the biometric PIN value to store on an employee update.
// The PIN is write-only from the UI: it is never returned to clients, so an
// omitted, blank or whitespace-only input must keep the stored value rather
// than clear device enrollment. Clearing is intentionally not possible here.
const resolveBiometricPinForUpdate = (inputPin, currentPin) => {
  if (inputPin !== undefined && inputPin !== null && String(inputPin).trim() !== '') {
    return String(inputPin).trim();
  }
  return currentPin ?? null;
};

module.exports = { resolveBiometricPinForUpdate };
