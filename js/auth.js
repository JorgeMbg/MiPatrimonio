(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  const LOCK_ENABLED_KEY = 'mp_v2_lock_enabled';
  const PIN_HASH_KEY = 'mp_v2_pin_hash';
  const BIO_CRED_KEY = 'mp_v2_bio_cred_id';

  // Hash SHA-256 con sal (y fallback determinista si crypto.subtle no existe en file://)
  async function hashPin(pin) {
    const salted = `mp_v2_revolut_salt::${pin}`;
    if (window.crypto && window.crypto.subtle) {
      const enc = new TextEncoder().encode(salted);
      const buf = await window.crypto.subtle.digest('SHA-256', enc);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < salted.length; i++) {
      const c = salted.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
    }
    return `fb_${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
  }

  function bufferToBase64Url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBuffer(base64url) {
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
    const binary = atob(base64 + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function isLockEnabled() {
    return localStorage.getItem(LOCK_ENABLED_KEY) === '1' && Boolean(localStorage.getItem(PIN_HASH_KEY));
  }

  function isBiometricSupported() {
    return Boolean(window.isSecureContext && window.PublicKeyCredential && navigator.credentials);
  }

  function hasBiometric() {
    return isLockEnabled() && Boolean(localStorage.getItem(BIO_CRED_KEY));
  }

  async function setupPin(pin) {
    const hashed = await hashPin(pin);
    localStorage.setItem(PIN_HASH_KEY, hashed);
    localStorage.setItem(LOCK_ENABLED_KEY, '1');
  }

  async function verifyPin(pin) {
    const stored = localStorage.getItem(PIN_HASH_KEY);
    if (!stored) return true;
    const hashed = await hashPin(pin);
    return hashed === stored;
  }

  function disableLock() {
    localStorage.removeItem(LOCK_ENABLED_KEY);
    localStorage.removeItem(PIN_HASH_KEY);
    localStorage.removeItem(BIO_CRED_KEY);
  }

  async function registerBiometric() {
    if (!isBiometricSupported()) {
      return {
        ok: false,
        reason: 'Face ID / Touch ID requiere abrir la app por HTTPS (GitHub Pages).'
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
          rp: { name: 'MiPatrimonio' },
          user: {
            id: userId,
            name: 'propietario@mipatrimonio.local',
            displayName: 'MiPatrimonio'
          },
          pubKeyCredParams: [
            { alg: -7, type: 'public-key' },
            { alg: -257, type: 'public-key' }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred'
          },
          timeout: 60000
        }
      });

      if (!credential || !credential.rawId) {
        return { ok: false, reason: 'No se pudo registrar Face ID en este dispositivo.' };
      }

      localStorage.setItem(BIO_CRED_KEY, bufferToBase64Url(credential.rawId));
      return { ok: true };
    } catch {
      return { ok: false, reason: 'Registro biométrico cancelado o no disponible.' };
    }
  }

  function removeBiometric() {
    localStorage.removeItem(BIO_CRED_KEY);
  }

  async function authenticateBiometric() {
    if (!isBiometricSupported() || !hasBiometric()) return false;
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

  MP.auth = {
    isLockEnabled,
    isBiometricSupported,
    hasBiometric,
    setupPin,
    verifyPin,
    disableLock,
    registerBiometric,
    removeBiometric,
    authenticateBiometric
  };
})();
