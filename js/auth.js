(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  const LOCK_ENABLED_KEY = 'mp_v2_lock_enabled';
  const PIN_LENGTH_KEY = 'mp_v2_pin_len';
  const DEK_PIN_KEY = 'mp_v2_dek_pin';
  const BIO_CRED_KEY = 'mp_v2_bio_cred_id';
  const DEK_BIO_KEY = 'mp_v2_dek_bio';
  const PIN_ATTEMPTS_KEY = 'mp_v2_pin_attempts';
  const PIN_LOCK_UNTIL_KEY = 'mp_v2_pin_lock_until';

  const MIN_PIN_LENGTH = 4;
  const MAX_PIN_LENGTH = 8;
  const DEFAULT_PIN_LENGTH = 4;
  const PBKDF2_ITERATIONS = 310000;
  const DEK_BYTES_LENGTH = 32;
  const MAX_FREE_ATTEMPTS = 5;
  const LOCKOUT_STEPS_SEC = [30, 60, 120, 300];
  const MAX_LOCKOUT_MS = LOCKOUT_STEPS_SEC[LOCKOUT_STEPS_SEC.length - 1] * 1000;

  const AAD_DEK_PIN = 'mipatrimonio-dek-pin-v1';
  const AAD_DEK_BIO = 'mipatrimonio-dek-bio-v1';
  const HKDF_BIO_INFO = 'mipatrimonio-bio-kek-v1';

  // Llave maestra DEK: vive únicamente en memoria RAM mientras la sesión está desbloqueada
  let sessionDekBytes = null;
  let sessionAesKey = null;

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
    const bytes = buffer instanceof Uint8Array
      ? buffer
      : new Uint8Array(ArrayBuffer.isView(buffer) ? buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) : buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBuffer(base64url) {
    const base64 = String(base64url || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
    const binary = atob(base64 + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function toUint8Array(val) {
    if (!val) return null;
    if (val instanceof Uint8Array) return new Uint8Array(val);
    if (ArrayBuffer.isView(val)) {
      return new Uint8Array(val.buffer.slice(val.byteOffset, val.byteOffset + val.byteLength));
    }
    if (val instanceof ArrayBuffer || Object.prototype.toString.call(val) === '[object ArrayBuffer]') {
      return new Uint8Array(val.slice(0));
    }
    return null;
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

  function isCryptoSubtleSupported() {
    return Boolean(window.crypto && window.crypto.subtle && window.TextEncoder && window.TextDecoder);
  }

  async function setSessionDek(rawBytes) {
    const cleanBytes = toUint8Array(rawBytes);
    if (!cleanBytes || cleanBytes.length !== DEK_BYTES_LENGTH) {
      throw new Error('Llave de cifrado inválida.');
    }
    const aesKey = await window.crypto.subtle.importKey(
      'raw',
      cleanBytes,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    if (sessionDekBytes) {
      sessionDekBytes.fill(0);
    }
    sessionDekBytes = cleanBytes;
    sessionAesKey = aesKey;
  }

  function clearVaultKey() {
    if (sessionDekBytes) {
      sessionDekBytes.fill(0);
    }
    sessionDekBytes = null;
    sessionAesKey = null;
  }

  function getVaultKey() {
    return sessionAesKey;
  }

  function hasVaultKey() {
    return Boolean(sessionAesKey && sessionDekBytes && sessionDekBytes.length === DEK_BYTES_LENGTH);
  }

  async function derivePinKek(pin, saltBytes, iterations = PBKDF2_ITERATIONS) {
    const enc = new TextEncoder().encode(String(pin));
    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      enc,
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function deriveBioKek(prfSecretBytes, hkdfSaltBytes) {
    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      prfSecretBytes,
      { name: 'HKDF' },
      false,
      ['deriveKey']
    );
    return window.crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: hkdfSaltBytes,
        info: new TextEncoder().encode(HKDF_BIO_INFO)
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function wrapDekBytes(dekBytes, kek, aadStr) {
    const iv = new Uint8Array(12);
    window.crypto.getRandomValues(iv);
    const cipherBuf = await window.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: new TextEncoder().encode(aadStr)
      },
      kek,
      dekBytes
    );
    return {
      iv: bufferToBase64Url(iv),
      wrappedDek: bufferToBase64Url(cipherBuf)
    };
  }

  async function unwrapDekBytes(wrappedB64, ivB64, kek, aadStr) {
    const iv = new Uint8Array(base64UrlToBuffer(ivB64));
    const cipher = new Uint8Array(base64UrlToBuffer(wrappedB64));
    if (iv.length !== 12 || cipher.length < DEK_BYTES_LENGTH + 16) {
      throw new Error('Sobre de llave inválido.');
    }
    const plainBuf = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: new TextEncoder().encode(aadStr)
      },
      kek,
      cipher
    );
    const dekBytes = new Uint8Array(plainBuf);
    if (dekBytes.length !== DEK_BYTES_LENGTH) {
      throw new Error('Longitud de llave inválida.');
    }
    return dekBytes;
  }

  function isLockEnabled() {
    return safeGet(LOCK_ENABLED_KEY) === '1' && Boolean(safeGet(DEK_PIN_KEY));
  }

  function isBiometricSupported() {
    return Boolean(window.isSecureContext && window.PublicKeyCredential && navigator.credentials && isCryptoSubtleSupported());
  }

  function hasBiometric() {
    return isLockEnabled() && Boolean(safeGet(BIO_CRED_KEY)) && Boolean(safeGet(DEK_BIO_KEY));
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

  async function setupPin(pin, { reuseSessionDek = false } = {}) {
    const clean = String(pin || '');
    if (!/^\d{4,8}$/.test(clean)) {
      throw new Error('El PIN debe tener entre 4 y 8 dígitos numéricos.');
    }
    if (!isCryptoSubtleSupported()) {
      throw new Error('El cifrado con PIN requiere abrir la app por HTTPS o localhost.');
    }

    let dekBytes;
    if (reuseSessionDek) {
      if (!hasVaultKey()) {
        throw new Error('Desbloquea primero la app para cambiar tu PIN.');
      }
      dekBytes = new Uint8Array(sessionDekBytes);
    } else {
      dekBytes = new Uint8Array(DEK_BYTES_LENGTH);
      window.crypto.getRandomValues(dekBytes);
    }

    const salt = new Uint8Array(16);
    window.crypto.getRandomValues(salt);
    const kek = await derivePinKek(clean, salt, PBKDF2_ITERATIONS);
    const wrapped = await wrapDekBytes(dekBytes, kek, AAD_DEK_PIN);

    const envelope = JSON.stringify({
      v: 1,
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      salt: bufferToBase64Url(salt),
      iv: wrapped.iv,
      wrappedDek: wrapped.wrappedDek
    });

    const prevDekPin = safeGet(DEK_PIN_KEY);
    const prevLen = safeGet(PIN_LENGTH_KEY);
    const prevEnabled = safeGet(LOCK_ENABLED_KEY);

    const savedAll =
      safeSet(DEK_PIN_KEY, envelope) &&
      safeSet(PIN_LENGTH_KEY, clean.length) &&
      safeSet(LOCK_ENABLED_KEY, '1');

    if (!savedAll) {
      dekBytes.fill(0);
      if (prevDekPin !== null) safeSet(DEK_PIN_KEY, prevDekPin);
      else safeRemove(DEK_PIN_KEY);
      if (prevLen !== null) safeSet(PIN_LENGTH_KEY, prevLen);
      else safeRemove(PIN_LENGTH_KEY);
      if (prevEnabled !== null) safeSet(LOCK_ENABLED_KEY, prevEnabled);
      else safeRemove(LOCK_ENABLED_KEY);
      throw new Error('No se pudo guardar el PIN: almacenamiento local lleno o restringido.');
    }

    safeRemove('mp_v2_pin_hash');
    await setSessionDek(dekBytes);
    dekBytes.fill(0);
    resetFailedAttempts();
  }

  async function verifyPin(pin) {
    const raw = safeGet(DEK_PIN_KEY);
    // Fail-closed: sin sobre cifrado o sin Web Crypto nunca conceder acceso
    if (!raw || !isCryptoSubtleSupported()) return false;

    let env;
    try {
      env = JSON.parse(raw);
    } catch {
      return false;
    }
    if (!env || typeof env !== 'object' || env.v !== 1 || env.kdf !== 'PBKDF2-SHA256') {
      return false;
    }
    const iterations = Number(env.iterations);
    if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) {
      return false;
    }
    if (typeof env.salt !== 'string' || typeof env.iv !== 'string' || typeof env.wrappedDek !== 'string') {
      return false;
    }

    try {
      const saltBytes = new Uint8Array(base64UrlToBuffer(env.salt));
      if (saltBytes.length < 8) return false;
      const kek = await derivePinKek(String(pin || ''), saltBytes, iterations);
      const dekBytes = await unwrapDekBytes(env.wrappedDek, env.iv, kek, AAD_DEK_PIN);
      await setSessionDek(dekBytes);
      dekBytes.fill(0);
      return true;
    } catch {
      return false;
    }
  }

  function disableLock() {
    safeRemove(LOCK_ENABLED_KEY);
    safeRemove(PIN_LENGTH_KEY);
    safeRemove(DEK_PIN_KEY);
    safeRemove(BIO_CRED_KEY);
    safeRemove(DEK_BIO_KEY);
    safeRemove('mp_v2_pin_hash');
    resetFailedAttempts();
    clearVaultKey();
  }

  async function sealBiometricEnvelope(credIdB64, prfSaltB64, prfSecretBytes) {
    if (!hasVaultKey()) {
      return { ok: false, reason: 'Desbloquea primero la app con tu PIN para vincular Face ID.' };
    }
    const hkdfSalt = new Uint8Array(16);
    window.crypto.getRandomValues(hkdfSalt);
    const kek = await deriveBioKek(prfSecretBytes, hkdfSalt);
    const wrapped = await wrapDekBytes(sessionDekBytes, kek, AAD_DEK_BIO);

    const envelope = JSON.stringify({
      v: 1,
      prfSalt: prfSaltB64,
      hkdfSalt: bufferToBase64Url(hkdfSalt),
      iv: wrapped.iv,
      wrappedDek: wrapped.wrappedDek
    });

    const prevCred = safeGet(BIO_CRED_KEY);
    const prevBio = safeGet(DEK_BIO_KEY);
    const saved = safeSet(BIO_CRED_KEY, credIdB64) && safeSet(DEK_BIO_KEY, envelope);
    if (!saved) {
      if (prevCred !== null) safeSet(BIO_CRED_KEY, prevCred);
      else safeRemove(BIO_CRED_KEY);
      if (prevBio !== null) safeSet(DEK_BIO_KEY, prevBio);
      else safeRemove(DEK_BIO_KEY);
      return { ok: false, reason: 'No se pudo guardar Face ID: almacenamiento local lleno o restringido.' };
    }
    return { ok: true };
  }

  function verifyWebAuthnAssertion(assertion, expectedCredIdB64, expectedChallengeBuf) {
    if (!assertion || !assertion.rawId) return false;
    const returnedId = bufferToBase64Url(assertion.rawId);
    if (!constantTimeEqual(returnedId, expectedCredIdB64)) return false;

    const authData = assertion.response?.authenticatorData;
    if (!authData || authData.byteLength < 33) return false;
    const flags = new Uint8Array(authData)[32];
    const userPresent = (flags & 0x01) !== 0;
    const userVerified = (flags & 0x04) !== 0;
    if (!userPresent || !userVerified) return false;

    const clientDataBuf = assertion.response?.clientDataJSON;
    if (!clientDataBuf || clientDataBuf.byteLength === 0) return false;
    const clientData = JSON.parse(new TextDecoder().decode(clientDataBuf));
    if (!clientData || typeof clientData !== 'object') return false;
    if (clientData.type !== 'webauthn.get') return false;
    if (window.location?.origin && clientData.origin !== window.location.origin) return false;
    if (!constantTimeEqual(clientData.challenge, bufferToBase64Url(expectedChallengeBuf))) return false;

    return true;
  }

  function mapWebAuthnError(err) {
    const name = err?.name || '';
    if (name === 'SecurityError') {
      return 'Face ID / Touch ID requiere abrir la app por HTTPS (GitHub Pages).';
    }
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return 'Registro biométrico cancelado o expirado.';
    }
    return 'Registro biométrico cancelado o no disponible.';
  }

  async function registerBiometric() {
    if (!isBiometricSupported()) {
      return {
        ok: false,
        reason: 'Face ID / Touch ID requiere abrir la app por HTTPS (GitHub Pages).'
      };
    }
    if (!hasVaultKey()) {
      return {
        ok: false,
        reason: 'Desbloquea primero la app con tu PIN para vincular Face ID.'
      };
    }

    try {
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);
      const userId = new Uint8Array(16);
      window.crypto.getRandomValues(userId);
      const prfSalt = new Uint8Array(32);
      window.crypto.getRandomValues(prfSalt);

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
          extensions: {
            prf: {
              eval: { first: prfSalt }
            }
          },
          timeout: 60000
        }
      });

      if (!credential || !credential.rawId) {
        return { ok: false, reason: 'No se pudo registrar Face ID en este dispositivo.' };
      }

      const credIdB64 = bufferToBase64Url(credential.rawId);
      const prfSaltB64 = bufferToBase64Url(prfSalt);
      const extResults = typeof credential.getClientExtensionResults === 'function'
        ? credential.getClientExtensionResults()
        : null;
      const prfExt = extResults?.prf;

      const directSecret = toUint8Array(prfExt?.results?.first);
      if (directSecret && directSecret.length >= 16) {
        try {
          return await sealBiometricEnvelope(credIdB64, prfSaltB64, directSecret);
        } finally {
          directSecret.fill(0);
        }
      }

      if (prfExt && prfExt.enabled === true) {
        return {
          ok: false,
          needsSecondStep: true,
          pendingBio: { credId: credIdB64, prfSalt: prfSaltB64 }
        };
      }

      return {
        ok: false,
        unsupportedPrf: true,
        reason: 'Este navegador no soporta cifrado biométrico (WebAuthn PRF). Tus datos siguen cifrados con tu PIN.'
      };
    } catch (err) {
      return { ok: false, reason: mapWebAuthnError(err) };
    }
  }

  async function completeBiometricPrfRegistration(pendingBio) {
    if (!isBiometricSupported() || !hasVaultKey()) {
      return { ok: false, reason: 'No se pudo completar el registro biométrico.' };
    }
    if (!pendingBio || typeof pendingBio.credId !== 'string' || typeof pendingBio.prfSalt !== 'string') {
      return { ok: false, reason: 'Datos de registro biométrico incompletos.' };
    }

    try {
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);
      const prfSaltBytes = new Uint8Array(base64UrlToBuffer(pendingBio.prfSalt));

      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [
            {
              type: 'public-key',
              id: base64UrlToBuffer(pendingBio.credId)
            }
          ],
          userVerification: 'required',
          extensions: {
            prf: {
              eval: { first: prfSaltBytes }
            }
          },
          timeout: 60000
        }
      });

      if (!verifyWebAuthnAssertion(assertion, pendingBio.credId, challenge)) {
        return { ok: false, reason: 'Verificación biométrica no válida.' };
      }

      const extResults = typeof assertion.getClientExtensionResults === 'function'
        ? assertion.getClientExtensionResults()
        : null;
      const prfSecret = toUint8Array(extResults?.prf?.results?.first);
      if (!prfSecret || prfSecret.length < 16) {
        return {
          ok: false,
          unsupportedPrf: true,
          reason: 'El dispositivo no devolvió clave biométrica PRF. Tus datos siguen cifrados con tu PIN.'
        };
      }

      try {
        return await sealBiometricEnvelope(pendingBio.credId, pendingBio.prfSalt, prfSecret);
      } finally {
        prfSecret.fill(0);
      }
    } catch (err) {
      return { ok: false, reason: mapWebAuthnError(err) };
    }
  }

  function removeBiometric() {
    safeRemove(BIO_CRED_KEY);
    safeRemove(DEK_BIO_KEY);
  }

  async function authenticateBiometric() {
    if (!isBiometricSupported() || !hasBiometric()) return false;
    const credId = safeGet(BIO_CRED_KEY);
    const rawBioEnv = safeGet(DEK_BIO_KEY);
    if (!credId || !rawBioEnv) return false;

    let bioEnv;
    try {
      bioEnv = JSON.parse(rawBioEnv);
    } catch {
      return false;
    }
    if (
      !bioEnv ||
      typeof bioEnv !== 'object' ||
      bioEnv.v !== 1 ||
      typeof bioEnv.prfSalt !== 'string' ||
      typeof bioEnv.hkdfSalt !== 'string' ||
      typeof bioEnv.iv !== 'string' ||
      typeof bioEnv.wrappedDek !== 'string'
    ) {
      return false;
    }

    try {
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);
      const prfSaltBytes = new Uint8Array(base64UrlToBuffer(bioEnv.prfSalt));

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
          extensions: {
            prf: {
              eval: { first: prfSaltBytes }
            }
          },
          timeout: 60000
        }
      });

      if (!verifyWebAuthnAssertion(assertion, credId, challenge)) return false;

      const extResults = typeof assertion.getClientExtensionResults === 'function'
        ? assertion.getClientExtensionResults()
        : null;
      const prfSecret = toUint8Array(extResults?.prf?.results?.first);
      if (!prfSecret || prfSecret.length < 16) return false;

      try {
        const hkdfSalt = new Uint8Array(base64UrlToBuffer(bioEnv.hkdfSalt));
        if (hkdfSalt.length < 8) return false;
        const kek = await deriveBioKek(prfSecret, hkdfSalt);
        const dekBytes = await unwrapDekBytes(bioEnv.wrappedDek, bioEnv.iv, kek, AAD_DEK_BIO);
        await setSessionDek(dekBytes);
        dekBytes.fill(0);
      } finally {
        prfSecret.fill(0);
      }

      resetFailedAttempts();
      return true;
    } catch {
      return false;
    }
  }

  MP.auth = {
    LOCK_ENABLED_KEY,
    PIN_LENGTH_KEY,
    DEK_PIN_KEY,
    BIO_CRED_KEY,
    DEK_BIO_KEY,
    MIN_PIN_LENGTH,
    MAX_PIN_LENGTH,
    normalizePinLength,
    getPinLength,
    isCryptoSubtleSupported,
    isLockEnabled,
    isBiometricSupported,
    hasBiometric,
    getVaultKey,
    hasVaultKey,
    clearVaultKey,
    getLockoutRemainingMs,
    getFailedAttempts,
    recordFailedAttempt,
    resetFailedAttempts,
    setupPin,
    verifyPin,
    disableLock,
    registerBiometric,
    completeBiometricPrfRegistration,
    removeBiometric,
    authenticateBiometric
  };
})();
