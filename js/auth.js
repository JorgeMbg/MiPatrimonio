(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  const LOCK_ENABLED_KEY = 'mp_v2_lock_enabled';
  const PIN_HASH_KEY = 'mp_v2_pin_hash';
  const PIN_LENGTH_KEY = 'mp_v2_pin_len';
  const BIO_CRED_KEY = 'mp_v2_bio_cred_id';
  const PIN_ATTEMPTS_KEY = 'mp_v2_pin_attempts';
  const PIN_LOCK_UNTIL_KEY = 'mp_v2_pin_lock_until';

  const MIN_PIN_LENGTH = 4;
  const MAX_PIN_LENGTH = 8;
  const DEFAULT_PIN_LENGTH = 4;
  const PBKDF2_ITERATIONS = 310000;
  const MAX_FREE_ATTEMPTS = 5;
  const LOCKOUT_STEPS_SEC = [30, 60, 120, 300];
  const MAX_LOCKOUT_MS = LOCKOUT_STEPS_SEC[LOCKOUT_STEPS_SEC.length - 1] * 1000;

  // Accesos seguros a localStorage (evita fallos en modo privado estricto o con cuota llena)
  function safeGet(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSet(key, value) {
    try {
      localStorage.setItem(key, String(value));
      return true;
    } catch {
      return false;
    }
  }

  function safeRemove(key) {
    try {
      localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  function normalizePinLength(len) {
    const n = parseInt(len, 10);
    if (!Number.isInteger(n) || n < MIN_PIN_LENGTH || n > MAX_PIN_LENGTH) {
      return DEFAULT_PIN_LENGTH;
    }
    return n;
  }

  function getPinLength() {
    return normalizePinLength(safeGet(PIN_LENGTH_KEY));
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

  function constantTimeEqual(a, b) {
    const strA = String(a || '');
    const strB = String(b || '');
    if (strA.length !== strB.length) return false;
    let diff = 0;
    for (let i = 0; i < strA.length; i++) {
      diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
    }
    return diff === 0;
  }

  // Hash legacy mantenido únicamente para migrar PINs ya guardados sin molestar al usuario
  async function hashPinLegacy(pin) {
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

  async function hashPinPbkdf2(pin, saltBytes, iterations = PBKDF2_ITERATIONS) {
    const enc = new TextEncoder().encode(String(pin));
    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      enc,
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const bits = await window.crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations,
        hash: 'SHA-256'
      },
      baseKey,
      256
    );
    return `pbkdf2$${iterations}$${bufferToBase64Url(saltBytes)}$${bufferToBase64Url(bits)}`;
  }

  async function hashPinForStorage(pin) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('Crear un PIN seguro requiere abrir la app por HTTPS o localhost.');
    }
    const salt = new Uint8Array(16);
    window.crypto.getRandomValues(salt);
    return hashPinPbkdf2(pin, salt, PBKDF2_ITERATIONS);
  }

  function isLockEnabled() {
    return safeGet(LOCK_ENABLED_KEY) === '1' && Boolean(safeGet(PIN_HASH_KEY));
  }

  function isBiometricSupported() {
    return Boolean(window.isSecureContext && window.PublicKeyCredential && navigator.credentials);
  }

  function hasBiometric() {
    return isLockEnabled() && Boolean(safeGet(BIO_CRED_KEY));
  }

  function getLockoutRemainingMs() {
    const rawUntil = Number(safeGet(PIN_LOCK_UNTIL_KEY));
    if (!Number.isFinite(rawUntil) || rawUntil <= 0) return 0;
    const rem = rawUntil - Date.now();
    if (rem <= 0) {
      safeRemove(PIN_LOCK_UNTIL_KEY);
      return 0;
    }
    if (rem > MAX_LOCKOUT_MS) {
      safeSet(PIN_LOCK_UNTIL_KEY, Date.now() + MAX_LOCKOUT_MS);
      return MAX_LOCKOUT_MS;
    }
    return rem;
  }

  function getFailedAttempts() {
    const n = parseInt(safeGet(PIN_ATTEMPTS_KEY) || '0', 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function recordFailedAttempt() {
    const attempts = getFailedAttempts() + 1;
    safeSet(PIN_ATTEMPTS_KEY, attempts);
    let lockoutMs = 0;
    if (attempts >= MAX_FREE_ATTEMPTS) {
      const stepIdx = Math.min(LOCKOUT_STEPS_SEC.length - 1, attempts - MAX_FREE_ATTEMPTS);
      lockoutMs = LOCKOUT_STEPS_SEC[stepIdx] * 1000;
      safeSet(PIN_LOCK_UNTIL_KEY, Date.now() + lockoutMs);
    }
    return { attempts, lockoutMs };
  }

  function resetFailedAttempts() {
    safeRemove(PIN_ATTEMPTS_KEY);
    safeRemove(PIN_LOCK_UNTIL_KEY);
  }

  async function setupPin(pin) {
    const clean = String(pin || '');
    if (!/^\d{4,8}$/.test(clean)) {
      throw new Error('El PIN debe tener entre 4 y 8 dígitos numéricos.');
    }
    const hashed = await hashPinForStorage(clean);
    const prevHash = safeGet(PIN_HASH_KEY);
    const prevLen = safeGet(PIN_LENGTH_KEY);
    const prevEnabled = safeGet(LOCK_ENABLED_KEY);

    const savedAll =
      safeSet(PIN_HASH_KEY, hashed) &&
      safeSet(PIN_LENGTH_KEY, clean.length) &&
      safeSet(LOCK_ENABLED_KEY, '1');

    if (!savedAll) {
      if (prevHash !== null) safeSet(PIN_HASH_KEY, prevHash);
      else safeRemove(PIN_HASH_KEY);
      if (prevLen !== null) safeSet(PIN_LENGTH_KEY, prevLen);
      else safeRemove(PIN_LENGTH_KEY);
      if (prevEnabled !== null) safeSet(LOCK_ENABLED_KEY, prevEnabled);
      else safeRemove(LOCK_ENABLED_KEY);
      throw new Error('No se pudo guardar el PIN: almacenamiento local lleno o restringido.');
    }
    resetFailedAttempts();
  }

  async function verifyPin(pin) {
    const stored = safeGet(PIN_HASH_KEY);
    // Fail-closed: si no hay hash almacenado, nunca conceder acceso
    if (!stored) return false;

    if (stored.startsWith('pbkdf2$')) {
      if (!window.crypto || !window.crypto.subtle) return false;
      const parts = stored.split('$');
      if (parts.length !== 4) return false;
      const iterations = parseInt(parts[1], 10);
      if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) return false;
      try {
        const saltBytes = new Uint8Array(base64UrlToBuffer(parts[2]));
        const derived = await hashPinPbkdf2(pin, saltBytes, iterations);
        return constantTimeEqual(derived, stored);
      } catch {
        return false;
      }
    }

    const legacyHash = await hashPinLegacy(pin);
    const valid = constantTimeEqual(legacyHash, stored);
    if (valid && window.crypto && window.crypto.subtle) {
      // Migración silenciosa y automática a PBKDF2 con sal aleatoria
      try {
        const upgraded = await hashPinForStorage(pin);
        localStorage.setItem(PIN_HASH_KEY, upgraded);
      } catch {}
    }
    return valid;
  }

  function disableLock() {
    safeRemove(LOCK_ENABLED_KEY);
    safeRemove(PIN_HASH_KEY);
    safeRemove(PIN_LENGTH_KEY);
    safeRemove(BIO_CRED_KEY);
    resetFailedAttempts();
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

      if (!safeSet(BIO_CRED_KEY, bufferToBase64Url(credential.rawId))) {
        return { ok: false, reason: 'No se pudo guardar Face ID: almacenamiento local lleno o restringido.' };
      }
      return { ok: true };
    } catch (err) {
      const name = err?.name || '';
      if (name === 'SecurityError') {
        return { ok: false, reason: 'Face ID / Touch ID requiere abrir la app por HTTPS (GitHub Pages).' };
      }
      if (name === 'NotAllowedError' || name === 'AbortError') {
        return { ok: false, reason: 'Registro biométrico cancelado o expirado.' };
      }
      return { ok: false, reason: 'Registro biométrico cancelado o no disponible.' };
    }
  }

  function removeBiometric() {
    safeRemove(BIO_CRED_KEY);
  }

  async function authenticateBiometric() {
    if (!isBiometricSupported() || !hasBiometric()) return false;
    const credId = safeGet(BIO_CRED_KEY);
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

      if (!assertion || !assertion.rawId) return false;
      const returnedId = bufferToBase64Url(assertion.rawId);
      if (!constantTimeEqual(returnedId, credId)) return false;

      // Verificación fail-closed de authenticatorData (UP + UV)
      const authData = assertion.response?.authenticatorData;
      if (!authData || authData.byteLength < 33) return false;
      const flags = new Uint8Array(authData)[32];
      const userPresent = (flags & 0x01) !== 0;
      const userVerified = (flags & 0x04) !== 0;
      if (!userPresent || !userVerified) return false;

      // Verificación de clientDataJSON (type, origin y challenge del intento)
      const clientDataBuf = assertion.response?.clientDataJSON;
      if (!clientDataBuf || clientDataBuf.byteLength === 0) return false;
      const clientData = JSON.parse(new TextDecoder().decode(clientDataBuf));
      if (!clientData || typeof clientData !== 'object') return false;
      if (clientData.type !== 'webauthn.get') return false;
      if (window.location?.origin && clientData.origin !== window.location.origin) return false;
      if (!constantTimeEqual(clientData.challenge, bufferToBase64Url(challenge))) return false;

      resetFailedAttempts();
      return true;
    } catch (err) {
      const name = err?.name || '';
      if (name && name !== 'NotAllowedError' && name !== 'AbortError' && typeof console !== 'undefined' && console.warn) {
        console.warn('[MiPatrimonio] Error WebAuthn:', name);
      }
      return false;
    }
  }

  MP.auth = {
    LOCK_ENABLED_KEY,
    PIN_HASH_KEY,
    PIN_LENGTH_KEY,
    BIO_CRED_KEY,
    MIN_PIN_LENGTH,
    MAX_PIN_LENGTH,
    normalizePinLength,
    getPinLength,
    isLockEnabled,
    isBiometricSupported,
    hasBiometric,
    getLockoutRemainingMs,
    getFailedAttempts,
    recordFailedAttempt,
    resetFailedAttempts,
    setupPin,
    verifyPin,
    disableLock,
    registerBiometric,
    removeBiometric,
    authenticateBiometric
  };
})();
