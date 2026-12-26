(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});
  const { auth } = MP;

  const $ = (id) => document.getElementById(id);

  let host = null;
  let lockMode = null; // unlock | setup-first | setup-confirm | disable-verify | disable-bio-verify | change-verify | change-new | change-confirm | bio-offer
  let lockPinBuffer = '';
  let lockPinDraft = '';
  let lockTargetLength = 4;
  let faceIdBusy = false;
  let pinBusy = false;
  let pendingBioPrf = null;
  let lockTransitionTimer = null;
  let lockShakeTimer = null;
  let faceIdAutoTimer = null;
  let lockoutTimer = null;
  let defaultPinSubtitle = '';

  const PIN_LENGTH_HINTS = {
    4: {
      tone: 'is-warn',
      text: '⚡ Más rápido · Aviso: seguridad básica (10.000 combinaciones)'
    },
    5: {
      tone: 'is-neutral',
      text: 'Equilibrado · 100.000 combinaciones'
    },
    6: {
      tone: 'is-good',
      text: '✓ Recomendado · Buen equilibrio entre rapidez y seguridad'
    },
    7: {
      tone: 'is-strong',
      text: '🛡️ Muy seguro · 10 millones de combinaciones'
    },
    8: {
      tone: 'is-max',
      text: '🛡️ Máxima seguridad (100M comb.) · Aviso: asegúrate de recordarlo bien'
    }
  };

  function init(hostApi) {
    host = hostApi;
  }

  function yieldPaintFrame() {
    if (typeof window.requestAnimationFrame === 'function') {
      return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
    }
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function setBusySubtitle(text) {
    const sub = $('lock-pin-subtitle');
    if (sub) {
      sub.classList.remove('is-error');
      sub.textContent = text;
    }
  }

  function clearLockTimers() {
    clearTimeout(lockTransitionTimer);
    clearTimeout(lockShakeTimer);
    clearTimeout(faceIdAutoTimer);
    lockTransitionTimer = null;
    lockShakeTimer = null;
    faceIdAutoTimer = null;
  }

  function stopLockoutCountdown() {
    if (lockoutTimer) {
      clearInterval(lockoutTimer);
      lockoutTimer = null;
    }
  }

  function clearTimersAndState() {
    stopLockoutCountdown();
    clearLockTimers();
    lockPinBuffer = '';
    lockPinDraft = '';
    pendingBioPrf = null;
    pinBusy = false;
    faceIdBusy = false;
  }

  function syncBioOfferUI(isSecondStep = false) {
    const titleEl = $('lock-bio-offer-title');
    const descEl = $('lock-bio-offer-desc');
    const primaryBtn = $('btn-offer-enable-faceid');
    const skipBtn = $('btn-offer-skip-faceid');
    if (isSecondStep) {
      if (titleEl) titleEl.textContent = 'Confirmar Face ID';
      if (descEl) descEl.textContent = 'Paso 2 de 2 · Confirma una última vez con Face ID o huella para sellar el cifrado local.';
      if (primaryBtn) primaryBtn.textContent = 'Confirmar y activar';
      if (skipBtn) skipBtn.textContent = 'Cancelar (usar solo PIN)';
    } else {
      if (titleEl) titleEl.textContent = '¿Activar Face ID?';
      if (descEl) descEl.textContent = 'Entra al instante con tu cara o huella manteniendo tus datos cifrados (AES-256). Tu PIN queda como respaldo.';
      if (primaryBtn) primaryBtn.textContent = 'Activar Face ID';
      if (skipBtn) skipBtn.textContent = 'Ahora no, solo PIN';
    }
  }

  function openBioPrfConfirmStep(pendingBio) {
    clearLockTimers();
    pendingBioPrf = pendingBio;
    lockMode = 'bio-offer';
    faceIdBusy = false;
    syncBioOfferUI(true);
    showLockSubview('lock-view-bio-offer');
    document.documentElement.classList.add('is-app-locked');
    $('lock-gate').classList.add('is-open');
  }

  function showLockSubview(viewId) {
    ['lock-view-faceid', 'lock-view-pin', 'lock-view-bio-offer'].forEach((id) => {
      $(id).classList.toggle('hidden', id !== viewId);
    });
  }

  function renderLockDots(length) {
    const wrap = $('lock-pin-dots');
    if (!wrap) return;
    const count = auth.normalizePinLength(length);
    wrap.classList.toggle('is-compact', count >= 7);
    wrap.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const dot = document.createElement('span');
      dot.className = 'lock-dot';
      frag.appendChild(dot);
    }
    wrap.appendChild(frag);
    updateLockDots();
  }

  function updateLockDots() {
    document.querySelectorAll('#lock-pin-dots .lock-dot').forEach((dot, idx) => {
      dot.classList.toggle('is-filled', idx < lockPinBuffer.length);
    });
  }

  function syncPinLengthUI(length) {
    const cleanLen = auth.normalizePinLength(length);
    document.querySelectorAll('[data-pin-len]').forEach((btn) => {
      const active = Number(btn.dataset.pinLen) === cleanLen;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });
    const hintEl = $('lock-pin-length-hint');
    const meta = PIN_LENGTH_HINTS[cleanLen] || PIN_LENGTH_HINTS[6];
    if (hintEl) {
      hintEl.textContent = meta.text;
      hintEl.className = `lock-len-hint ${meta.tone}`;
    }
  }

  function setDraftPinLength(length) {
    if (lockMode !== 'setup-first' && lockMode !== 'change-new') return;
    if (pinBusy || lockTransitionTimer || lockShakeTimer) return;
    lockTargetLength = auth.normalizePinLength(length);
    lockPinBuffer = '';
    syncPinLengthUI(lockTargetLength);
    renderLockDots(lockTargetLength);
    const sub = $('lock-pin-subtitle');
    if (sub) {
      sub.classList.remove('is-error');
      defaultPinSubtitle = lockMode === 'setup-first'
        ? `Paso 1 de 2 · Elige ${lockTargetLength} dígitos (cifra tus datos locales)`
        : `Elige tu nuevo código de ${lockTargetLength} dígitos`;
      sub.textContent = defaultPinSubtitle;
    }
  }

  function shakeLockDots(errorMsg) {
    const dotsWrap = $('lock-pin-dots');
    const sub = $('lock-pin-subtitle');
    sub.textContent = errorMsg;
    sub.classList.add('is-error');
    dotsWrap.classList.remove('is-shaking');
    void dotsWrap.offsetWidth;
    dotsWrap.classList.add('is-shaking');
    clearTimeout(lockShakeTimer);
    lockShakeTimer = setTimeout(() => {
      lockShakeTimer = null;
      lockPinBuffer = '';
      updateLockDots();
      dotsWrap.classList.remove('is-shaking');
    }, 340);
  }

  function updateLockoutSubtitle() {
    const remMs = auth.getLockoutRemainingMs();
    const sub = $('lock-pin-subtitle');
    if (!sub) return false;
    if (remMs > 0) {
      const secs = Math.ceil(remMs / 1000);
      sub.textContent = `Demasiados intentos. Espera ${secs} s.`;
      sub.classList.add('is-error');
      return true;
    }
    stopLockoutCountdown();
    sub.classList.remove('is-error');
    if (defaultPinSubtitle) {
      sub.textContent = defaultPinSubtitle;
    } else if (lockMode === 'unlock') {
      sub.textContent = `PIN de respaldo de ${auth.getPinLength()} dígitos`;
    }
    return false;
  }

  function ensureLockoutCountdown() {
    if (!updateLockoutSubtitle()) return;
    stopLockoutCountdown();
    lockoutTimer = setInterval(() => {
      if (!updateLockoutSubtitle()) {
        stopLockoutCountdown();
      }
    }, 500);
  }

  function closeLockGate(unlockedNow = false) {
    stopLockoutCountdown();
    clearLockTimers();
    lockMode = null;
    lockPinBuffer = '';
    lockPinDraft = '';
    pendingBioPrf = null;
    faceIdBusy = false;
    pinBusy = false;
    updateLockDots();
    document.documentElement.classList.remove('is-app-locked');
    $('lock-gate').classList.remove('is-open');
    showLockSubview('');
    if (unlockedNow === true) {
      host.onUnlocked();
    } else {
      host.onClosedWhileHydrated();
      host.checkPendingSwReload();
    }
  }

  function openLockPinMode(mode, preferredLen = null) {
    clearLockTimers();
    pinBusy = false;
    lockMode = mode;
    lockPinBuffer = '';
    if (mode !== 'setup-confirm' && mode !== 'change-confirm') {
      lockPinDraft = '';
    }

    const title = $('lock-pin-title');
    const sub = $('lock-pin-subtitle');
    const backBio = $('btn-switch-to-faceid');
    const cancelBtn = $('btn-lock-cancel');
    const lenWrap = $('lock-pin-length-wrap');
    sub.classList.remove('is-error');

    const savedLen = auth.getPinLength();
    const showLenPicker = mode === 'setup-first' || mode === 'change-new';
    if (lenWrap) lenWrap.classList.toggle('hidden', !showLenPicker);

    if (mode === 'unlock') {
      lockTargetLength = savedLen;
      title.textContent = 'Introduce tu PIN';
      sub.textContent = `PIN de respaldo de ${lockTargetLength} dígitos`;
      backBio.classList.toggle('hidden', !(auth.hasBiometric() && auth.isBiometricSupported()));
      cancelBtn.classList.add('hidden');
    } else if (mode === 'setup-first') {
      lockTargetLength = preferredLen !== null ? auth.normalizePinLength(preferredLen) : 6;
      title.textContent = 'Crea tu PIN de cifrado';
      sub.textContent = `Paso 1 de 2 · Elige ${lockTargetLength} dígitos (cifra tus datos locales)`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
      syncPinLengthUI(lockTargetLength);
    } else if (mode === 'setup-confirm') {
      lockTargetLength = auth.normalizePinLength(lockPinDraft.length);
      title.textContent = 'Confirma tu PIN';
      sub.textContent = `Vuelve a introducir los ${lockTargetLength} dígitos`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    } else if (mode === 'disable-verify') {
      lockTargetLength = savedLen;
      title.textContent = 'Desactivar bloqueo';
      sub.textContent = `Introduce tu PIN de ${lockTargetLength} dígitos para confirmar`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    } else if (mode === 'disable-bio-verify') {
      lockTargetLength = savedLen;
      title.textContent = 'Desactivar Face ID';
      sub.textContent = `Introduce tu PIN de ${lockTargetLength} dígitos para confirmar`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    } else if (mode === 'change-verify') {
      lockTargetLength = savedLen;
      title.textContent = 'PIN actual';
      sub.textContent = `Introduce tu PIN actual de ${lockTargetLength} dígitos`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    } else if (mode === 'change-new') {
      lockTargetLength = preferredLen !== null ? auth.normalizePinLength(preferredLen) : savedLen;
      title.textContent = 'Nuevo PIN';
      sub.textContent = `Elige tu nuevo código de ${lockTargetLength} dígitos`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
      syncPinLengthUI(lockTargetLength);
    } else if (mode === 'change-confirm') {
      lockTargetLength = auth.normalizePinLength(lockPinDraft.length);
      title.textContent = 'Confirma el nuevo PIN';
      sub.textContent = `Vuelve a introducir los ${lockTargetLength} dígitos`;
      backBio.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    }

    defaultPinSubtitle = sub.textContent;
    renderLockDots(lockTargetLength);
    showLockSubview('lock-view-pin');
    document.documentElement.classList.add('is-app-locked');
    $('lock-gate').classList.add('is-open');
    if (mode === 'unlock' || mode === 'disable-verify' || mode === 'disable-bio-verify' || mode === 'change-verify') {
      ensureLockoutCountdown();
    }
  }

  function openLockForUnlock() {
    clearLockTimers();
    host.setPrivacyCurtain(false);
    lockPinBuffer = '';
    lockPinDraft = '';
    pinBusy = false;
    document.documentElement.classList.add('is-app-locked');
    $('lock-gate').classList.add('is-open');

    if (auth.hasBiometric() && auth.isBiometricSupported()) {
      lockMode = 'unlock';
      const statusEl = $('lock-faceid-status');
      statusEl.textContent = 'Protegido con Face ID';
      statusEl.classList.remove('is-error');
      showLockSubview('lock-view-faceid');

      // Intento automático suave al abrir (si iOS exige toque, el botón queda listo sin error)
      faceIdAutoTimer = setTimeout(() => {
        faceIdAutoTimer = null;
        triggerFaceIdUnlock(true);
      }, 120);
    } else {
      openLockPinMode('unlock');
    }
  }

  async function triggerFaceIdUnlock(silent = false) {
    if (faceIdBusy || lockMode !== 'unlock') return;
    const faceView = $('lock-view-faceid');
    if (faceView && faceView.classList.contains('hidden')) return;
    faceIdBusy = true;
    const statusEl = $('lock-faceid-status');
    if (!silent) {
      statusEl.textContent = 'Verificando...';
      statusEl.classList.remove('is-error');
    }

    const ok = await auth.authenticateBiometric();
    faceIdBusy = false;

    if (lockMode !== 'unlock') return;
    if (ok) {
      closeLockGate(true);
    } else if (!silent) {
      statusEl.textContent = 'No reconocido. Inténtalo de nuevo o entra con PIN.';
      statusEl.classList.add('is-error');
    }
  }

  function handleFailedPinAttempt(defaultMsg) {
    const res = auth.recordFailedAttempt();
    if (res.lockoutMs > 0) {
      shakeLockDots(`Demasiados intentos. Espera ${Math.ceil(res.lockoutMs / 1000)} s.`);
      ensureLockoutCountdown();
    } else {
      shakeLockDots(defaultMsg);
    }
  }

  async function handleLockDigit(digit) {
    if (!lockMode || pinBusy || lockTransitionTimer || lockShakeTimer || lockPinBuffer.length >= lockTargetLength) return;
    const isVerifyMode = lockMode === 'unlock' || lockMode === 'disable-verify' || lockMode === 'disable-bio-verify' || lockMode === 'change-verify';
    if (isVerifyMode && auth.getLockoutRemainingMs() > 0) {
      ensureLockoutCountdown();
      return;
    }

    lockPinBuffer += String(digit);
    updateLockDots();
    if (lockPinBuffer.length < lockTargetLength) return;

    const code = lockPinBuffer;
    const currentMode = lockMode;
    pinBusy = true;

    try {
      if (currentMode === 'unlock') {
        setBusySubtitle('Verificando...');
        await yieldPaintFrame();
        const ok = await auth.verifyPin(code);
        if (lockMode !== 'unlock') return;
        if (ok) {
          auth.resetFailedAttempts();
          closeLockGate(true);
        } else {
          handleFailedPinAttempt('PIN incorrecto. Inténtalo de nuevo.');
        }
      } else if (currentMode === 'setup-first') {
        lockPinDraft = code;
        lockTransitionTimer = setTimeout(() => {
          lockTransitionTimer = null;
          if (lockMode === 'setup-first') openLockPinMode('setup-confirm');
        }, 130);
      } else if (currentMode === 'setup-confirm') {
        if (code === lockPinDraft) {
          try {
            setBusySubtitle('Cifrando tus datos...');
            await yieldPaintFrame();
            if (lockMode !== 'setup-confirm') return;
            await auth.setupPin(code);
            const encryptedOk = await host.encryptCurrentState();
            if (!encryptedOk) {
              auth.disableLock();
              if (lockMode === 'setup-confirm') closeLockGate(false);
              host.showToast('No hay espacio suficiente para cifrar tus datos. Exporta una copia o borra snapshots antiguos.', 'error');
              return;
            }
          } catch (err) {
            auth.disableLock();
            if (lockMode === 'setup-confirm') closeLockGate(false);
            host.showToast(err?.message || 'No se pudo configurar el PIN.', 'error');
            return;
          }
          if (lockMode !== 'setup-confirm') return;
          if (auth.isBiometricSupported()) {
            pendingBioPrf = null;
            lockMode = 'bio-offer';
            syncBioOfferUI(false);
            showLockSubview('lock-view-bio-offer');
          } else {
            closeLockGate(false);
            host.showToast('Bloqueo y cifrado AES-256 activados.', 'success');
          }
        } else {
          const prevLen = lockTargetLength;
          shakeLockDots('Los códigos no coinciden. Empieza de nuevo.');
          lockTransitionTimer = setTimeout(() => {
            lockTransitionTimer = null;
            if (lockMode === 'setup-confirm') openLockPinMode('setup-first', prevLen);
          }, 480);
        }
      } else if (currentMode === 'disable-verify') {
        setBusySubtitle('Verificando...');
        await yieldPaintFrame();
        const ok = await auth.verifyPin(code);
        if (lockMode !== 'disable-verify') return;
        if (ok) {
          setBusySubtitle('Quitando cifrado...');
          await yieldPaintFrame();
          if (lockMode !== 'disable-verify') return;
          const disabledOk = await host.decryptAndDisableLock();
          if (lockMode !== 'disable-verify') return;
          closeLockGate(false);
          if (disabledOk) {
            host.showToast('Bloqueo y cifrado local desactivados.', 'info');
          }
        } else {
          handleFailedPinAttempt('PIN incorrecto.');
        }
      } else if (currentMode === 'disable-bio-verify') {
        setBusySubtitle('Verificando...');
        await yieldPaintFrame();
        const ok = await auth.verifyPin(code);
        if (lockMode !== 'disable-bio-verify') return;
        if (ok) {
          auth.resetFailedAttempts();
          auth.removeBiometric();
          closeLockGate(false);
          host.showToast('Face ID desactivado. Se usará tu PIN.', 'info');
        } else {
          handleFailedPinAttempt('PIN incorrecto.');
        }
      } else if (currentMode === 'change-verify') {
        setBusySubtitle('Verificando...');
        await yieldPaintFrame();
        const ok = await auth.verifyPin(code);
        if (lockMode !== 'change-verify') return;
        if (ok) {
          auth.resetFailedAttempts();
          lockTransitionTimer = setTimeout(() => {
            lockTransitionTimer = null;
            if (lockMode === 'change-verify') openLockPinMode('change-new');
          }, 130);
        } else {
          handleFailedPinAttempt('PIN actual incorrecto.');
        }
      } else if (currentMode === 'change-new') {
        lockPinDraft = code;
        lockTransitionTimer = setTimeout(() => {
          lockTransitionTimer = null;
          if (lockMode === 'change-new') openLockPinMode('change-confirm');
        }, 130);
      } else if (currentMode === 'change-confirm') {
        if (code === lockPinDraft) {
          try {
            setBusySubtitle('Actualizando PIN...');
            await yieldPaintFrame();
            if (lockMode !== 'change-confirm') return;
            await auth.setupPin(code, { reuseSessionDek: true });
          } catch (err) {
            if (lockMode === 'change-confirm') closeLockGate(false);
            host.showToast(err?.message || 'No se pudo actualizar el PIN.', 'error');
            return;
          }
          if (lockMode !== 'change-confirm') return;
          closeLockGate(false);
          host.showToast('PIN de cifrado actualizado.', 'success');
        } else {
          const prevLen = lockTargetLength;
          shakeLockDots('Los códigos no coinciden.');
          lockTransitionTimer = setTimeout(() => {
            lockTransitionTimer = null;
            if (lockMode === 'change-confirm') openLockPinMode('change-new', prevLen);
          }, 480);
        }
      }
    } finally {
      pinBusy = false;
    }
  }

  function handleLockBackspace() {
    if (!lockMode || pinBusy || lockTransitionTimer || lockShakeTimer || lockPinBuffer.length === 0) return;
    lockPinBuffer = lockPinBuffer.slice(0, -1);
    updateLockDots();
  }

  function isOpen() {
    return $('lock-gate').classList.contains('is-open') || document.documentElement.classList.contains('is-app-locked');
  }

  function handleKeydown(e) {
    if (!isOpen()) return false;
    if (!$('lock-view-pin').classList.contains('hidden')) {
      if (/^\d$/.test(e.key)) handleLockDigit(e.key);
      else if (e.key === 'Backspace') handleLockBackspace();
      else if (e.key === 'Escape' && lockMode !== 'unlock' && !pinBusy) closeLockGate(false);
    }
    return true;
  }

  function bindEvents() {
    $('btn-unlock-faceid').addEventListener('click', () => triggerFaceIdUnlock(false));
    $('btn-switch-to-pin').addEventListener('click', () => openLockPinMode('unlock'));
    $('btn-switch-to-faceid').addEventListener('click', () => {
      if (auth.hasBiometric() && auth.isBiometricSupported()) {
        stopLockoutCountdown();
        showLockSubview('lock-view-faceid');
        triggerFaceIdUnlock(false);
      }
    });
    $('btn-lock-cancel').addEventListener('click', () => {
      if (pinBusy) return;
      closeLockGate(false);
    });
    document.querySelectorAll('[data-pin-len]').forEach((btn) => {
      btn.addEventListener('click', () => setDraftPinLength(Number(btn.dataset.pinLen)));
    });
    document.querySelectorAll('[data-lock-digit]').forEach((btn) => {
      btn.addEventListener('click', () => handleLockDigit(btn.dataset.lockDigit));
    });
    $('btn-lock-backspace').addEventListener('click', handleLockBackspace);

    $('btn-offer-enable-faceid').addEventListener('click', async () => {
      if (faceIdBusy) return;
      faceIdBusy = true;
      const btn = $('btn-offer-enable-faceid');
      if (btn) btn.disabled = true;
      try {
        if (pendingBioPrf) {
          const res = await auth.completeBiometricPrfRegistration(pendingBioPrf);
          pendingBioPrf = null;
          if (lockMode !== 'bio-offer') return;
          closeLockGate(false);
          if (res.ok) {
            host.showToast('Face ID activado y vinculado al cifrado AES-256.', 'success');
          } else {
            host.showToast(res.reason || 'Face ID no activado. Tu PIN sigue cifrando tus datos.', 'info');
          }
          return;
        }

        const res = await auth.registerBiometric();
        if (lockMode !== 'bio-offer') return;
        if (res.needsSecondStep && res.pendingBio) {
          pendingBioPrf = res.pendingBio;
          syncBioOfferUI(true);
          return;
        }
        closeLockGate(false);
        if (res.ok) {
          host.showToast('Bloqueo con Face ID y cifrado AES-256 activado.', 'success');
        } else {
          host.showToast(`${res.reason} Tus datos siguen cifrados con tu PIN.`, 'info');
        }
      } finally {
        faceIdBusy = false;
        if (btn) btn.disabled = false;
      }
    });
    $('btn-offer-skip-faceid').addEventListener('click', () => {
      if (faceIdBusy) return;
      const wasStep2 = Boolean(pendingBioPrf);
      closeLockGate(false);
      host.showToast(
        wasStep2 ? 'Face ID cancelado. Tus datos siguen cifrados con tu PIN.' : 'Bloqueo y cifrado AES-256 activados con PIN.',
        'info'
      );
    });
  }

  function getLockMode() {
    return lockMode;
  }

  MP.lockUI = {
    init,
    bindEvents,
    openLockForUnlock,
    openLockPinMode,
    openBioPrfConfirmStep,
    closeLockGate,
    clearTimersAndState,
    isOpen,
    getLockMode,
    handleKeydown
  };
})();
