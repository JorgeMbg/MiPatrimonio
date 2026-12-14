(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  const PIN_HASH_KEY = 'mipatrimonio_v2_pin_hash';
  const BIO_ENABLED_KEY = 'mipatrimonio_v2_bio_enabled';
  const BIO_CRED_KEY = 'mipatrimonio_v2_bio_cred_id';
  const LEGACY_V1_PIN_KEY = 'app_pin';

  // Hash SHA-256 con fallback determinista si crypto.subtle no está disponible (ej. file://)
  async function hashPin(pin) {
    const salted = `mp_v2_salt::${pin}`;
    if (window.crypto && window.crypto.subtle) {
      const enc = new TextEncoder().encode(salted);
      const buf = await window.crypto.subtle.digest('SHA-256', enc);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    // Fallback FNV-1a extendido para entornos sin WebCrypto (file://)
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < salted.length; i++) {
      const c = salted.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
    }
    return `fallback_${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
  }

  async function migrateLegacyPinIfNeeded() {
    if (localStorage.getItem(PIN_HASH_KEY)) return;
    const legacy = localStorage.getItem(LEGACY_V1_PIN_KEY);
    if (legacy && /^\d{4}$/.test(legacy)) {
      const hashed = await hashPin(legacy);
      localStorage.setItem(PIN_HASH_KEY, hashed);
      localStorage.removeItem(LEGACY_V1_PIN_KEY);
    }
  }

  function clearAllSecurityData() {
    localStorage.removeItem(LEGACY_V1_PIN_KEY);
    localStorage.removeItem(PIN_HASH_KEY);
    localStorage.removeItem('biometric_enabled');
    localStorage.removeItem(BIO_ENABLED_KEY);
    localStorage.removeItem(BIO_CRED_KEY);
  }

  function hasPin() {
    return Boolean(localStorage.getItem(PIN_HASH_KEY));
  }

  async function setPin(pin) {
    const hashed = await hashPin(pin);
    localStorage.setItem(PIN_HASH_KEY, hashed);
  }

  function clearPin() {
    localStorage.removeItem(PIN_HASH_KEY);
    localStorage.removeItem(BIO_ENABLED_KEY);
  }

  async function verifyPin(pin) {
    const stored = localStorage.getItem(PIN_HASH_KEY);
    if (!stored) return true;
    const hashed = await hashPin(pin);
    return hashed === stored;
  }

  // --- WebAuthn Biometría (requiere HTTPS o localhost) ---
  function bufferToBase64Url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBuffer(base64url) {
    const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function isBiometricSupported() {
    return Boolean(window.isSecureContext && window.PublicKeyCredential && navigator.credentials);
  }

  function isBiometricEnabled() {
    return localStorage.getItem(BIO_ENABLED_KEY) === 'true' && Boolean(localStorage.getItem(BIO_CRED_KEY));
  }

  async function enableBiometric() {
    if (!isBiometricSupported()) {
      return {
        ok: false,
        reason: 'La biometría requiere abrir la app por HTTPS (GitHub Pages) o localhost.'
      };
    }

    try {
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const userId = new Uint8Array(16);
      crypto.getRandomValues(userId);

      const credential = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: 'MiPatrimonio V2' },
          user: {
            id: userId,
            name: 'local@mipatrimonio.app',
            displayName: 'Propietario'
          },
          pubKeyCredParams: [
            { alg: -7, type: 'public-key' },
            { alg: -257, type: 'public-key' }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required'
          },
          timeout: 60000
        }
      });

      if (!credential || !credential.rawId) {
        return { ok: false, reason: 'No se pudo completar el registro biométrico.' };
      }

      localStorage.setItem(BIO_CRED_KEY, bufferToBase64Url(credential.rawId));
      localStorage.setItem(BIO_ENABLED_KEY, 'true');
      return { ok: true };
    } catch {
      return { ok: false, reason: 'Registro biométrico cancelado o no disponible en este dispositivo.' };
    }
  }

  function disableBiometric() {
    localStorage.setItem(BIO_ENABLED_KEY, 'false');
    localStorage.removeItem(BIO_CRED_KEY);
  }

  async function authenticateBiometric() {
    if (!isBiometricSupported() || !isBiometricEnabled()) return false;
    const credId = localStorage.getItem(BIO_CRED_KEY);
    if (!credId) return false;

    try {
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);

      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [
            {
              type: 'public-key',
              id: base64UrlToBuffer(credId)
            }
          ],
          userVerification: 'required',
          timeout: 60000
        }
      });
      return Boolean(assertion);
    } catch {
      return false;
    }
  }

  MP.security = {
    migrateLegacyPinIfNeeded,
    hasPin,
    setPin,
    clearPin,
    clearAllSecurityData,
    verifyPin,
    isBiometricSupported,
    isBiometricEnabled,
    enableBiometric,
    disableBiometric,
    authenticateBiometric
  };
})();
