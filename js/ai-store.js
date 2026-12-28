(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  const DB_NAME = 'mipatrimonio_v3_ai';
  const DB_VERSION = 1;
  const STORE_NAME = 'conversations';
  const ENC_FORMAT = 'mipatrimonio-ai-v1';
  const ENC_AAD = 'mipatrimonio-ai-v1';
  const MAX_CONVERSATIONS = 25;
  const MAX_MESSAGES_PER_CONV = 60;
  const MAX_MSG_TEXT_LEN = 12000;

  let dbPromise = null;
  // Respaldo en memoria solo si IndexedDB está bloqueado por el navegador
  const memoryFallback = new Map();

  function isCryptoReady() {
    return Boolean(window.crypto && window.crypto.subtle && window.TextEncoder && window.TextDecoder);
  }

  function isIndexedDbAvailable() {
    try {
      return typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;
    } catch {
      return false;
    }
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(String(b64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  function sanitizeActionForStorage(action) {
    if (!action || typeof action !== 'object') return null;
    return {
      id: typeof action.id === 'string' ? action.id.slice(0, 60) : '',
      type: typeof action.type === 'string' ? action.type.slice(0, 32) : '',
      summary: typeof action.summary === 'string' ? action.summary.slice(0, 220) : '',
      status: action.status === 'confirmed' || action.status === 'discarded' ? action.status : 'pending',
      payload: action.payload && typeof action.payload === 'object' ? action.payload : null,
      diff: action.diff && typeof action.diff === 'object' ? action.diff : null
    };
  }

  function sanitizeMessage(msg) {
    if (!msg || typeof msg !== 'object') return null;
    if (msg.isError === true) return null;
    const role = msg.role === 'user' ? 'user' : 'assistant';
    const text = typeof msg.text === 'string' ? msg.text.slice(0, MAX_MSG_TEXT_LEN) : '';
    const out = {
      id: typeof msg.id === 'string' && msg.id ? msg.id.slice(0, 60) : MP.utils.generateId('msg'),
      role,
      text,
      createdAt: Number.isFinite(Number(msg.createdAt)) ? Number(msg.createdAt) : Date.now()
    };
    if (typeof msg.privacyLabel === 'string' && msg.privacyLabel) {
      out.privacyLabel = msg.privacyLabel.slice(0, 120);
    }
    if (typeof msg.privacyUsedData === 'boolean') {
      out.privacyUsedData = msg.privacyUsedData;
    }
    if (typeof msg.modelUsed === 'string' && msg.modelUsed) {
      out.modelUsed = msg.modelUsed.slice(0, 64);
    }
    if (typeof msg.providerUsed === 'string' && msg.providerUsed) {
      out.providerUsed = msg.providerUsed.slice(0, 32);
    }
    if (typeof msg.fallbackLabel === 'string' && msg.fallbackLabel) {
      out.fallbackLabel = msg.fallbackLabel.slice(0, 120);
    }
    if (Array.isArray(msg.actions) && msg.actions.length > 0) {
      const cleanActions = msg.actions.map(sanitizeActionForStorage).filter(Boolean).slice(0, 25);
      if (cleanActions.length > 0) out.actions = cleanActions;
    }
    return out;
  }

  function sanitizeConversation(conv) {
    const id = (typeof conv?.id === 'string' && conv.id.trim())
      ? conv.id.trim().slice(0, 64)
      : MP.utils.generateId('chat');
    const title = (typeof conv?.title === 'string' && conv.title.trim())
      ? conv.title.trim().slice(0, 80)
      : 'Nueva conversación';
    const rawMsgs = Array.isArray(conv?.messages) ? conv.messages : [];
    const messages = rawMsgs
      .map(sanitizeMessage)
      .filter(Boolean)
      .slice(-MAX_MESSAGES_PER_CONV);
    const updatedAt = Number.isFinite(Number(conv?.updatedAt)) ? Number(conv.updatedAt) : Date.now();
    return { id, title, updatedAt, messages };
  }

  function isEncryptedRecord(rec) {
    return Boolean(
      rec &&
      typeof rec === 'object' &&
      rec.encrypted === true &&
      rec.format === ENC_FORMAT &&
      rec.v === 1 &&
      typeof rec.iv === 'string' &&
      typeof rec.ciphertext === 'string'
    );
  }

  async function encryptRecordPayload(conv, vaultKey) {
    if (!vaultKey || !isCryptoReady()) {
      throw new Error('Llave de cifrado no disponible para guardar el chat.');
    }
    const clean = sanitizeConversation(conv);
    const iv = new Uint8Array(12);
    window.crypto.getRandomValues(iv);
    const plaintext = new TextEncoder().encode(JSON.stringify({
      title: clean.title,
      messages: clean.messages
    }));
    const aad = new TextEncoder().encode(ENC_AAD);
    const encryptedBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      vaultKey,
      plaintext
    );
    return {
      id: clean.id,
      updatedAt: clean.updatedAt,
      messageCount: clean.messages.length,
      encrypted: true,
      format: ENC_FORMAT,
      v: 1,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encryptedBuf))
    };
  }

  async function decryptRecordPayload(rec, vaultKey) {
    if (!isEncryptedRecord(rec)) {
      return sanitizeConversation(rec);
    }
    if (!vaultKey || !isCryptoReady()) {
      return null;
    }
    try {
      const iv = base64ToBytes(rec.iv);
      const cipherBytes = base64ToBytes(rec.ciphertext);
      const aad = new TextEncoder().encode(ENC_AAD);
      const plainBuf = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        vaultKey,
        cipherBytes
      );
      const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
      return sanitizeConversation({
        id: rec.id,
        updatedAt: rec.updatedAt,
        title: parsed?.title,
        messages: parsed?.messages
      });
    } catch {
      return null;
    }
  }

  function openDb() {
    if (!isIndexedDbAvailable()) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            store.createIndex('updatedAt', 'updatedAt', { unique: false });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onclose = () => { dbPromise = null; };
          db.onversionchange = () => {
            try { db.close(); } catch {}
            dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          dbPromise = null;
          resolve(null);
        };
      } catch {
        dbPromise = null;
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function getAllRawRecords() {
    const db = await openDb();
    if (!db) {
      return Array.from(memoryFallback.values());
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  async function getRawRecord(id) {
    const db = await openDb();
    if (!db) {
      return memoryFallback.get(id) || null;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function putRawRecord(record) {
    const db = await openDb();
    if (!db) {
      memoryFallback.set(record.id, record);
      return true;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function deleteRawRecord(id) {
    const db = await openDb();
    if (!db) {
      memoryFallback.delete(id);
      return true;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function pruneOldConversations() {
    const all = await getAllRawRecords();
    if (all.length <= MAX_CONVERSATIONS) return;
    const sorted = all.slice().sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    const toRemove = sorted.slice(MAX_CONVERSATIONS);
    await Promise.all(toRemove.map((r) => deleteRawRecord(r.id)));
  }

  async function saveConversation(conv, vaultKey = null) {
    const clean = sanitizeConversation(conv);
    const record = vaultKey
      ? await encryptRecordPayload(clean, vaultKey)
      : {
          id: clean.id,
          updatedAt: clean.updatedAt,
          title: clean.title,
          messages: clean.messages,
          messageCount: clean.messages.length,
          encrypted: false
        };
    const ok = await putRawRecord(record);
    if (ok) {
      await pruneOldConversations();
    }
    return ok;
  }

  async function getConversation(id, vaultKey = null) {
    if (!id) return null;
    const raw = await getRawRecord(id);
    if (!raw) return null;
    if (isEncryptedRecord(raw)) {
      return decryptRecordPayload(raw, vaultKey);
    }
    return sanitizeConversation(raw);
  }

  async function listConversations(vaultKey = null) {
    const all = await getAllRawRecords();
    const sorted = all.slice().sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    const out = [];
    for (const rec of sorted) {
      if (isEncryptedRecord(rec)) {
        const dec = vaultKey ? await decryptRecordPayload(rec, vaultKey) : null;
        if (dec) {
          out.push({
            id: dec.id,
            title: dec.title,
            updatedAt: dec.updatedAt,
            messageCount: dec.messages.length,
            locked: false
          });
        }
      } else {
        const clean = sanitizeConversation(rec);
        out.push({
          id: clean.id,
          title: clean.title,
          updatedAt: clean.updatedAt,
          messageCount: clean.messages.length,
          locked: false
        });
      }
    }
    return out;
  }

  async function deleteConversation(id) {
    if (!id) return false;
    return deleteRawRecord(id);
  }

  async function clearAll() {
    memoryFallback.clear();
    const db = await openDb();
    if (!db) return true;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function encryptAllPlaintext(vaultKey) {
    if (!vaultKey || !isCryptoReady()) return false;
    const all = await getAllRawRecords();
    for (const rec of all) {
      if (!isEncryptedRecord(rec)) {
        const enc = await encryptRecordPayload(rec, vaultKey);
        const ok = await putRawRecord(enc);
        if (!ok) return false;
      }
    }
    return true;
  }

  async function decryptAllToPlaintext(vaultKey) {
    if (!vaultKey || !isCryptoReady()) return false;
    const all = await getAllRawRecords();
    for (const rec of all) {
      if (isEncryptedRecord(rec)) {
        const dec = await decryptRecordPayload(rec, vaultKey);
        if (!dec) continue;
        const ok = await putRawRecord({
          id: dec.id,
          updatedAt: dec.updatedAt,
          title: dec.title,
          messages: dec.messages,
          messageCount: dec.messages.length,
          encrypted: false
        });
        if (!ok) return false;
      }
    }
    return true;
  }

  MP.aiStore = {
    DB_NAME,
    ENC_FORMAT,
    MAX_CONVERSATIONS,
    MAX_MESSAGES_PER_CONV,
    isIndexedDbAvailable,
    isEncryptedRecord,
    encryptRecordPayload,
    decryptRecordPayload,
    saveConversation,
    getConversation,
    listConversations,
    deleteConversation,
    clearAll,
    encryptAllPlaintext,
    decryptAllToPlaintext
  };
})();
