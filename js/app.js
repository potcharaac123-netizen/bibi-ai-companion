/**
 * BiBi AI Companion - Main Application Controller
 * Connects DOM events, RPG dialog typewriter, Mascot states, VoiceSystem, Widgets, and AIClient.
 */
(function (global, doc) {
  'use strict';

  const OLED_SLEEP_TIMEOUT_MS = 600000; // 10 minutes
  const TYPEWRITER_CHAR_DELAY_MS = 32;
  const TYPEWRITER_BLIP_EVERY = 2;
  const MOUSEMOVE_THROTTLE_MS = 1000;

  let currentState = 'idle'; // 'idle' | 'listening' | 'thinking' | 'speaking'
  let activeTurnId = 0;
  let typewriterRunId = 0;
  let typewriterTimerId = null;
  let cancelActiveSpeechWait = null;

  let idleTimerId = null;
  let lastMouseMoveReset = 0;
  let wokeFromPointerTarget = null;
  let wokeTimestamp = 0;

  let jumpTimerId = null;
  let hasUnlockedUserGesture = false;
  let sfxFallbackEnabled = true;

  // Cached DOM references
  let appContainer = null;
  let sceneBg = null;
  let mascotContainer = null;
  let dialogTextEl = null;
  let textInputForm = null;
  let chatTextInput = null;
  let btnSendText = null;
  let btnTalk = null;
  let btnSfx = null;
  let btnTheme = null;
  let btnSetup = null;
  let setupModal = null;
  let inputProxyUrl = null;
  let inputPin = null;
  let btnSaveSetup = null;
  let btnCloseSetup = null;
  let btnTestDay = null;
  let btnTestSunset = null;
  let btnTestNight = null;
  let btnTestAuto = null;
  let btnTestRain = null;
  let btnTestSleep = null;
  let btnThemeBlackcat = null;
  let btnThemePixel16 = null;

  function queryElements() {
    appContainer = doc.getElementById('app-container');
    sceneBg = doc.getElementById('scene-bg');
    mascotContainer = doc.getElementById('mascot-container');
    dialogTextEl = doc.getElementById('rpg-dialog-text');
    textInputForm = doc.getElementById('text-input-form');
    chatTextInput = doc.getElementById('chat-text-input');
    btnSendText = doc.getElementById('btn-send-text');
    btnTalk = doc.getElementById('btn-talk');
    btnSfx = doc.getElementById('btn-sfx');
    btnTheme = doc.getElementById('btn-theme');
    btnSetup = doc.getElementById('btn-setup');
    setupModal = doc.getElementById('setup-modal');
    inputProxyUrl = doc.getElementById('input-proxy-url');
    inputPin = doc.getElementById('input-pin');
    btnSaveSetup = doc.getElementById('btn-save-setup');
    btnCloseSetup = doc.getElementById('btn-close-setup');
    btnTestDay = doc.getElementById('btn-test-day');
    btnTestSunset = doc.getElementById('btn-test-sunset');
    btnTestNight = doc.getElementById('btn-test-night');
    btnTestAuto = doc.getElementById('btn-test-auto');
    btnTestRain = doc.getElementById('btn-test-rain');
    btnTestSleep = doc.getElementById('btn-test-sleep');
    btnThemeBlackcat = doc.getElementById('btn-theme-blackcat');
    btnThemePixel16 = doc.getElementById('btn-theme-pixel16');
  }

  function registerServiceWorker() {
    if ('serviceWorker' in global.navigator) {
      global.navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('[BiBi] ServiceWorker registration skipped:', err);
      });
    }
  }

  function unlockHardwareAndAudio() {
    if (hasUnlockedUserGesture) {
      return;
    }
    hasUnlockedUserGesture = true;

    const voice = global.VoiceSystem;
    if (voice) {
      try {
        if (typeof voice.unlockAudio === 'function') {
          voice.unlockAudio();
        } else if (typeof voice.resumeAudio === 'function') {
          voice.resumeAudio();
        } else if (typeof voice.initAudio === 'function') {
          voice.initAudio();
        }
      } catch (_) {
        // Ignore audio unlock errors on unsupported environments
      }
    }

    const widgets = global.Widgets;
    if (widgets && typeof widgets.enableWakeLock === 'function') {
      try {
        widgets.enableWakeLock();
      } catch (_) {
        // Ignore wake lock rejection
      }
    }
  }

  function safePlayBlip() {
    const voice = global.VoiceSystem;
    if (!voice || typeof voice.playBlip !== 'function') {
      return;
    }
    try {
      voice.playBlip();
    } catch (_) {
      // Prevent audio playback errors from breaking typewriter
    }
  }

  function setMascotState(nextState) {
    currentState = nextState;
    if (!mascotContainer) {
      return;
    }
    mascotContainer.classList.remove(
      'state-idle',
      'state-listening',
      'state-thinking',
      'state-speaking'
    );
    mascotContainer.classList.add(`state-${nextState}`);
    mascotContainer.dataset.state = nextState;
  }

  function setTalkButtonState(state) {
    if (!btnTalk) {
      return;
    }
    const isListening = state === 'listening';
    const isSpeaking = state === 'speaking';
    btnTalk.classList.toggle('active', isListening);
    btnTalk.classList.toggle('listening', isListening);
    btnTalk.classList.toggle('is-listening', isListening);
    btnTalk.classList.toggle('is-speaking', isSpeaking);
    btnTalk.setAttribute('aria-pressed', String(isListening));
    btnTalk.dataset.state = state;

    const labelEl = btnTalk.querySelector('.btn-label');
    if (labelEl) {
      labelEl.textContent = isListening || isSpeaking ? 'STOP' : 'TALK';
    }
  }

  function getSfxEnabled() {
    const voice = global.VoiceSystem;
    if (voice && typeof voice.isSfxEnabled === 'function') {
      try {
        return Boolean(voice.isSfxEnabled());
      } catch (_) {
        return sfxFallbackEnabled;
      }
    }
    return sfxFallbackEnabled;
  }

  function updateSfxButtonUI(enabled) {
    if (!btnSfx) {
      return;
    }
    btnSfx.classList.toggle('sfx-active', enabled);
    btnSfx.classList.toggle('sfx-muted', !enabled);
    btnSfx.setAttribute('aria-pressed', String(enabled));
    btnSfx.setAttribute('aria-label', enabled ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์');
    btnSfx.title = enabled ? 'SFX: ON' : 'SFX: OFF';

    const iconEl = btnSfx.querySelector('[data-sfx-icon], .sfx-icon, .btn-icon');
    const labelEl = btnSfx.querySelector('[data-sfx-label], .sfx-label, .btn-label');

    if (iconEl && !iconEl.querySelector('svg')) {
      iconEl.textContent = enabled ? '🔊' : '🔇';
    }
    if (labelEl) {
      labelEl.textContent = enabled ? 'SFX' : 'MUTE';
    }

    if (!iconEl && !labelEl) {
      if (btnSfx.children.length === 0) {
        btnSfx.textContent = enabled ? '🔊 SFX' : '🔇 MUTE';
      } else {
        const spans = btnSfx.querySelectorAll('span');
        spans.forEach((span) => {
          if (span.querySelector('svg')) {
            return;
          }
          const txt = span.textContent.trim();
          if (/^[🔊🔇🔈🔉]/u.test(txt)) {
            span.textContent = enabled ? '🔊' : '🔇';
          } else if (/^(sfx|sound|mute)/i.test(txt)) {
            span.textContent = enabled ? 'SFX' : 'MUTE';
          }
        });
      }
    }
  }

  function getCurrentUiTheme() {
    const widgets = global.Widgets;
    if (widgets && typeof widgets.getUiTheme === 'function') {
      try {
        const current = widgets.getUiTheme();
        return current === 'pixel16' ? 'pixel16' : 'blackcat';
      } catch (_) {
        return 'blackcat';
      }
    }
    if (appContainer && appContainer.classList && appContainer.classList.contains('ui-theme-pixel16')) {
      return 'pixel16';
    }
    return 'blackcat';
  }

  function safePlayMenuSelect() {
    const voice = global.VoiceSystem;
    if (!voice) {
      return;
    }
    try {
      if (typeof voice.playMenuSelect === 'function') {
        voice.playMenuSelect();
      } else if (typeof voice.playBlip === 'function') {
        voice.playBlip();
      }
    } catch (_) {
      // Ignore audio playback errors
    }
  }

  function syncUiThemeControls(theme) {
    const activeTheme = typeof theme === 'string'
      ? (theme.toLowerCase().trim() === 'pixel16' ? 'pixel16' : 'blackcat')
      : getCurrentUiTheme();
    const isBlackcat = activeTheme === 'blackcat';

    if (btnTheme) {
      const iconText = isBlackcat ? '🐱' : '👾';
      const labelText = isBlackcat ? 'HD CAT' : '16-BIT';
      const titleText = isBlackcat
        ? 'Theme: Black Cat HD (Click for 16-Bit)'
        : 'Theme: 16-Bit RPG (Click for Black Cat HD)';

      btnTheme.classList.toggle('theme-blackcat', isBlackcat);
      btnTheme.classList.toggle('theme-pixel16', !isBlackcat);
      btnTheme.title = titleText;
      if (typeof btnTheme.setAttribute === 'function') {
        btnTheme.setAttribute('aria-pressed', String(isBlackcat));
        btnTheme.setAttribute('title', titleText);
      }

      const iconEl = typeof btnTheme.querySelector === 'function'
        ? btnTheme.querySelector('[data-theme-icon], .theme-icon, .btn-icon')
        : null;
      const labelEl = typeof btnTheme.querySelector === 'function'
        ? btnTheme.querySelector('[data-theme-label], .theme-label, .btn-label')
        : null;

      if (iconEl) {
        const hasSvg = typeof iconEl.querySelector === 'function' && Boolean(iconEl.querySelector('svg'));
        if (!hasSvg) {
          iconEl.textContent = iconText;
        }
      }
      if (labelEl) {
        labelEl.textContent = labelText;
      }

      if (!iconEl && !labelEl) {
        if (!btnTheme.children || btnTheme.children.length === 0) {
          btnTheme.textContent = `${iconText} ${labelText}`;
        } else if (typeof btnTheme.querySelectorAll === 'function') {
          const spans = btnTheme.querySelectorAll('span');
          if (spans.length >= 2) {
            const hasSvg0 = typeof spans[0].querySelector === 'function' && Boolean(spans[0].querySelector('svg'));
            if (!hasSvg0) {
              spans[0].textContent = iconText;
            }
            spans[1].textContent = labelText;
          } else if (spans.length === 1) {
            spans[0].textContent = `${iconText} ${labelText}`;
          }
        }
      }
    }

    if (btnThemeBlackcat) {
      btnThemeBlackcat.classList.toggle('active', isBlackcat);
      if (typeof btnThemeBlackcat.setAttribute === 'function') {
        btnThemeBlackcat.setAttribute('aria-pressed', String(isBlackcat));
      }
    }

    if (btnThemePixel16) {
      btnThemePixel16.classList.toggle('active', !isBlackcat);
      if (typeof btnThemePixel16.setAttribute === 'function') {
        btnThemePixel16.setAttribute('aria-pressed', String(!isBlackcat));
      }
    }
  }

  function handleThemeToggle() {
    unlockHardwareAndAudio();
    resetIdleTimer();

    let nextTheme = getCurrentUiTheme() === 'blackcat' ? 'pixel16' : 'blackcat';
    const widgets = global.Widgets;
    if (widgets && typeof widgets.toggleUiTheme === 'function') {
      nextTheme = widgets.toggleUiTheme();
    } else if (widgets && typeof widgets.setUiTheme === 'function') {
      nextTheme = widgets.setUiTheme(nextTheme);
    }

    safePlayMenuSelect();
    syncUiThemeControls(nextTheme);
  }

  function cancelTypewriter() {
    typewriterRunId += 1;
    if (typewriterTimerId !== null) {
      clearTimeout(typewriterTimerId);
      typewriterTimerId = null;
    }
  }

  function setDialogTextImmediate(text) {
    cancelTypewriter();
    if (!dialogTextEl) {
      return;
    }
    dialogTextEl.textContent = text;
    scrollDialogToBottom();
  }

  function scrollDialogToBottom() {
    if (!dialogTextEl) {
      return;
    }
    dialogTextEl.scrollTop = dialogTextEl.scrollHeight;
    if (dialogTextEl.parentElement) {
      dialogTextEl.parentElement.scrollTop = dialogTextEl.parentElement.scrollHeight;
    }
  }

  /**
   * Display text character-by-character inside #rpg-dialog-text.
   * @param {string} text
   * @param {{ charDelayMs?: number, blipEvery?: number, withBlip?: boolean, turnId?: number }} [options]
   * @returns {Promise<void>}
   */
  function runTypewriter(text, options = {}) {
    const {
      charDelayMs = TYPEWRITER_CHAR_DELAY_MS,
      blipEvery = TYPEWRITER_BLIP_EVERY,
      withBlip = true,
      turnId = null
    } = options;

    cancelTypewriter();
    const runId = typewriterRunId;
    const chars = Array.from(String(text ?? ''));

    if (!dialogTextEl) {
      return Promise.resolve();
    }

    dialogTextEl.textContent = '';
    if (chars.length === 0) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let index = 0;

      function step() {
        if (runId !== typewriterRunId) {
          resolve();
          return;
        }
        if (turnId !== null && turnId !== activeTurnId) {
          resolve();
          return;
        }

        const ch = chars[index];
        dialogTextEl.textContent += ch;
        scrollDialogToBottom();

        if (withBlip && index % blipEvery === 0 && !/\s/.test(ch)) {
          safePlayBlip();
        }

        index += 1;
        if (index < chars.length) {
          typewriterTimerId = setTimeout(step, charDelayMs);
        } else {
          typewriterTimerId = null;
          resolve();
        }
      }

      step();
    });
  }

  function speakWithPromise(text, turnId) {
    if (cancelActiveSpeechWait) {
      cancelActiveSpeechWait();
      cancelActiveSpeechWait = null;
    }

    return new Promise((resolve) => {
      const voice = global.VoiceSystem;
      if (!voice || typeof voice.speak !== 'function') {
        resolve();
        return;
      }

      let settled = false;
      let safetyTimerId = null;

      function finish() {
        if (settled) {
          return;
        }
        settled = true;
        if (safetyTimerId !== null) {
          clearTimeout(safetyTimerId);
          safetyTimerId = null;
        }
        if (cancelActiveSpeechWait === finish) {
          cancelActiveSpeechWait = null;
        }
        resolve();
      }

      cancelActiveSpeechWait = finish;

      // Guard against browser speechSynthesis engines that drop onend events
      const maxDurationMs = Math.max(8000, Array.from(String(text)).length * 180 + 4000);
      safetyTimerId = setTimeout(finish, maxDurationMs);

      try {
        voice.speak(text, finish);
      } catch (err) {
        console.warn('[BiBi] TTS speak failed:', err);
        finish();
      }
    });
  }

  function stopOngoingSpeechOrListening() {
    activeTurnId += 1;
    cancelTypewriter();

    if (cancelActiveSpeechWait) {
      cancelActiveSpeechWait();
      cancelActiveSpeechWait = null;
    }

    const voice = global.VoiceSystem;
    if (voice) {
      if (typeof voice.stopSpeaking === 'function') {
        try {
          voice.stopSpeaking();
        } catch (_) {
          // Ignore stopSpeaking errors
        }
      }
      if (typeof voice.stopListening === 'function') {
        try {
          voice.stopListening();
        } catch (_) {
          // Ignore stopListening errors
        }
      }
    }

    setTalkButtonState('idle');
    setMascotState('idle');
  }

  async function processUserMessage(userText, turnId) {
    const cleanText = String(userText ?? '').trim();
    if (!cleanText || turnId !== activeTurnId) {
      return;
    }

    // 2. Thinking
    setTalkButtonState('thinking');
    setMascotState('thinking');
    setDialogTextImmediate('กำลังประมวลผลผ่านดาวเทียมแมว...');
    resetIdleTimer();

    try {
      const client = global.AIClient;
      if (!client || typeof client.sendMessage !== 'function') {
        throw new Error('ระบบเชื่อมต่อ AI ยังไม่พร้อมใช้งาน เมี๊ยว~');
      }

      // 3. Call AIClient.sendMessage
      const result = await client.sendMessage(cleanText);
      if (turnId !== activeTurnId) {
        return;
      }

      const reply = result && typeof result.reply === 'string'
        ? result.reply
        : String(result ?? '');

      if (!reply.trim()) {
        throw new Error('บีบีไม่ได้รับคำตอบกลับมา ลองใหม่อีกครั้งนะ เมี๊ยว~');
      }

      // 4. Speaking: run Typewriter + TTS in parallel, wait for BOTH to finish
      setTalkButtonState('speaking');
      setMascotState('speaking');
      resetIdleTimer();

      await Promise.all([
        runTypewriter(reply, {
          charDelayMs: TYPEWRITER_CHAR_DELAY_MS,
          blipEvery: TYPEWRITER_BLIP_EVERY,
          withBlip: true,
          turnId
        }),
        speakWithPromise(reply, turnId)
      ]);

      if (turnId !== activeTurnId) {
        return;
      }

      setTalkButtonState('idle');
      setMascotState('idle');
      resetIdleTimer();
    } catch (err) {
      if (turnId !== activeTurnId) {
        return;
      }
      console.error('[BiBi] Conversation error:', err);
      const errMsg = err && err.message
        ? err.message
        : 'เกิดข้อผิดพลาดระหว่างติดต่อดาวเทียมแมว ลองใหม่อีกครั้งนะ เมี๊ยว~';
      setDialogTextImmediate(`⚠️ ${errMsg}`);
      setTalkButtonState('idle');
      setMascotState('idle');
      resetIdleTimer();
    }
  }

  function ensureChatModuleActive() {
    if (
      global.MenuModules &&
      typeof global.MenuModules.getActiveModule === 'function' &&
      global.MenuModules.getActiveModule() !== 'chat' &&
      typeof global.MenuModules.switchModule === 'function'
    ) {
      global.MenuModules.switchModule('chat', { silent: true });
    }
  }

  function handleTalkButtonClick() {
    unlockHardwareAndAudio();
    resetIdleTimer();
    ensureChatModuleActive();

    // Interrupt cleanly if currently speaking or listening (or thinking)
    if (currentState === 'speaking') {
      stopOngoingSpeechOrListening();
      return;
    }

    if (currentState === 'listening') {
      stopOngoingSpeechOrListening();
      setDialogTextImmediate('หยุดฟังแล้วนะ พร้อมคุยเมื่อไหร่กดปุ่มพูดได้เลย เมี๊ยว~');
      return;
    }

    if (currentState === 'thinking') {
      stopOngoingSpeechOrListening();
      setDialogTextImmediate('ยกเลิกคำขอก่อนหน้าแล้วนะ เมี๊ยว~');
      return;
    }

    const voice = global.VoiceSystem;
    if (!voice || typeof voice.startListening !== 'function') {
      setDialogTextImmediate('อุปกรณ์นี้ไม่รองรับการรับเสียง ลองพิมพ์ข้อความคุยกับบีบีด้านล่างแทนได้นะ เมี๊ยว~');
      if (chatTextInput) {
        chatTextInput.focus();
      }
      return;
    }

    const turnId = ++activeTurnId;
    let gotTranscript = false;

    setMascotState('listening');
    setTalkButtonState('listening');
    setDialogTextImmediate('กำลังฟังอยู่นะ เมี๊ยว...');

    const onResult = (result) => {
      if (turnId !== activeTurnId) {
        return;
      }
      const transcript = typeof result === 'string'
        ? result
        : (result && (result.transcript || result.text)) || '';
      const cleanTranscript = String(transcript).trim();
      if (!cleanTranscript) {
        return;
      }

      gotTranscript = true;
      setTalkButtonState('thinking');
      processUserMessage(cleanTranscript, turnId);
    };

    const onStateChange = (state, detail) => {
      if (turnId !== activeTurnId) {
        return;
      }

      if (state === 'listening') {
        setMascotState('listening');
        setTalkButtonState('listening');
        return;
      }

      // Recognition ended after already capturing a transcript -> do not override 'thinking'
      if (gotTranscript) {
        return;
      }

      if (state === 'error' || state === 'unsupported') {
        setTalkButtonState('idle');
        setMascotState('idle');
        const detailText = typeof detail === 'string' && detail.trim()
          ? detail.trim()
          : 'ไม่ได้รับเสียงหรือไมโครโฟนไม่พร้อม ลองพิมพ์คุยด้านล่างแทนได้นะ เมี๊ยว~';
        setDialogTextImmediate(`⚠️ ${detailText}`);
        return;
      }

      if (state === 'idle' || state === 'end' || state === 'stopped') {
        setTalkButtonState('idle');
        if (currentState === 'listening') {
          setMascotState('idle');
          setDialogTextImmediate('ยังไม่ได้ยินเสียงเลย ลองกดพูดใหม่หรือพิมพ์คุยด้านล่างนะ เมี๊ยว~');
        }
      }
    };

    try {
      const started = voice.startListening(onResult, onStateChange);
      if (started === false && !gotTranscript && turnId === activeTurnId) {
        setTalkButtonState('idle');
        setMascotState('idle');
        setDialogTextImmediate('ไม่รองรับการใช้ไมโครโฟนในเบราว์เซอร์นี้ ลองพิมพ์คุยด้านล่างแทนนะ เมี๊ยว~');
      }
    } catch (err) {
      if (turnId === activeTurnId) {
        setTalkButtonState('idle');
        setMascotState('idle');
        setDialogTextImmediate('⚠️ เปิดไมโครโฟนไม่สำเร็จ ลองพิมพ์ข้อความด้านล่างแทนได้นะ เมี๊ยว~');
      }
      console.warn('[BiBi] startListening failed:', err);
    }
  }

  function handleTextFormSubmit(event) {
    if (event) {
      event.preventDefault();
    }
    unlockHardwareAndAudio();
    resetIdleTimer();
    ensureChatModuleActive();

    if (!chatTextInput) {
      return;
    }

    const userText = chatTextInput.value.trim();
    if (!userText) {
      chatTextInput.focus();
      return;
    }

    chatTextInput.value = '';
    stopOngoingSpeechOrListening();
    const turnId = ++activeTurnId;
    processUserMessage(userText, turnId);
  }

  function handleSfxToggle() {
    unlockHardwareAndAudio();
    resetIdleTimer();

    const voice = global.VoiceSystem;
    let nextEnabled;

    if (voice && typeof voice.toggleSfx === 'function') {
      const result = voice.toggleSfx();
      nextEnabled = typeof result === 'boolean' ? result : getSfxEnabled();
    } else if (voice && typeof voice.setSfxEnabled === 'function') {
      nextEnabled = !getSfxEnabled();
      voice.setSfxEnabled(nextEnabled);
    } else {
      sfxFallbackEnabled = !sfxFallbackEnabled;
      nextEnabled = sfxFallbackEnabled;
    }

    updateSfxButtonUI(nextEnabled);
    if (nextEnabled) {
      safePlayBlip();
    }
  }

  function spawnFloatingHearts(container) {
    if (!container) {
      return;
    }
    const heartCount = 2 + Math.floor(Math.random() * 2); // 2-3 hearts

    for (let i = 0; i < heartCount; i++) {
      const heart = doc.createElement('span');
      heart.classList.add('floating-heart');
      heart.setAttribute('aria-hidden', 'true');
      heart.textContent = '♥';

      const leftPercent = 22 + Math.round(Math.random() * 56);
      const topPercent = 12 + Math.round(Math.random() * 22);
      const delayMs = i * 90;

      heart.style.left = `${leftPercent}%`;
      heart.style.top = `${topPercent}%`;
      heart.style.animationDelay = `${delayMs}ms`;

      container.appendChild(heart);

      let removed = false;
      const cleanup = () => {
        if (removed) {
          return;
        }
        removed = true;
        if (heart.parentNode) {
          heart.parentNode.removeChild(heart);
        }
      };

      heart.addEventListener('animationend', cleanup, { once: true });
      setTimeout(cleanup, 1050 + delayMs);
    }
  }

  function handleMascotClick() {
    unlockHardwareAndAudio();
    resetIdleTimer();

    const voice = global.VoiceSystem;
    if (voice) {
      try {
        if (typeof voice.playMascotChirp === 'function') {
          voice.playMascotChirp();
        } else if (typeof voice.playBlip === 'function') {
          voice.playBlip();
        }
      } catch (_) {
        // Ignore audio errors
      }
    }

    if (!mascotContainer) {
      return;
    }

    if (jumpTimerId !== null) {
      clearTimeout(jumpTimerId);
      jumpTimerId = null;
    }

    mascotContainer.classList.remove('mascot-jump');
    // Force reflow so rapid clicks re-trigger jump animation
    void mascotContainer.offsetWidth;
    mascotContainer.classList.add('mascot-jump');

    jumpTimerId = setTimeout(() => {
      if (mascotContainer) {
        mascotContainer.classList.remove('mascot-jump');
      }
      jumpTimerId = null;
    }, 500);

    spawnFloatingHearts(mascotContainer);
  }

  // --- OLED Idle Sleep Management ---

  function isOledSleeping() {
    return Boolean(appContainer && appContainer.classList.contains('oled-sleep'));
  }

  function enterOledSleep() {
    if (idleTimerId !== null) {
      clearTimeout(idleTimerId);
      idleTimerId = null;
    }
    if (appContainer) {
      appContainer.classList.add('oled-sleep');
    }
  }

  function exitOledSleep() {
    if (appContainer) {
      appContainer.classList.remove('oled-sleep');
    }
    resetIdleTimer();
  }

  function resetIdleTimer() {
    if (idleTimerId !== null) {
      clearTimeout(idleTimerId);
    }
    idleTimerId = setTimeout(() => {
      idleTimerId = null;
      if (currentState === 'idle') {
        enterOledSleep();
      } else {
        // Defer sleep while actively listening, thinking, or speaking
        resetIdleTimer();
      }
    }, OLED_SLEEP_TIMEOUT_MS);
  }

  function initOledSleepListeners() {
    resetIdleTimer();

    const handleWakeInteraction = (event) => {
      unlockHardwareAndAudio();

      if (isOledSleeping()) {
        wokeFromPointerTarget = event.target || null;
        wokeTimestamp = Date.now();
        exitOledSleep();
        return;
      }

      resetIdleTimer();
    };

    doc.addEventListener('pointerdown', handleWakeInteraction, true);
    doc.addEventListener('touchstart', handleWakeInteraction, { capture: true, passive: true });
    doc.addEventListener('keydown', (event) => {
      unlockHardwareAndAudio();
      if (isOledSleeping()) {
        wokeFromPointerTarget = null;
        wokeTimestamp = 0;
        exitOledSleep();
        return;
      }
      resetIdleTimer();
    }, true);

    // Suppress accidental button click from the exact tap that woke OLED sleep
    doc.addEventListener('click', (event) => {
      unlockHardwareAndAudio();

      if (isOledSleeping()) {
        event.preventDefault();
        event.stopPropagation();
        exitOledSleep();
        return;
      }

      if (
        wokeFromPointerTarget &&
        Date.now() - wokeTimestamp < 450 &&
        event.target &&
        (event.target === wokeFromPointerTarget ||
          wokeFromPointerTarget.contains(event.target) ||
          event.target.contains(wokeFromPointerTarget))
      ) {
        wokeFromPointerTarget = null;
        wokeTimestamp = 0;
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      wokeFromPointerTarget = null;
      resetIdleTimer();
    }, true);

    doc.addEventListener('mousemove', () => {
      if (isOledSleeping()) {
        return;
      }
      const now = Date.now();
      if (now - lastMouseMoveReset >= MOUSEMOVE_THROTTLE_MS) {
        lastMouseMoveReset = now;
        resetIdleTimer();
      }
    }, { passive: true });
  }

  // --- Setup Modal & Scene Test Controls ---

  function isSetupModalOpen() {
    return Boolean(setupModal && !setupModal.classList.contains('hidden'));
  }

  function syncSceneTestButtons() {
    const themeMode = global.Widgets && typeof global.Widgets.getThemeMode === 'function'
      ? global.Widgets.getThemeMode()
      : 'auto';

    const themeButtons = [
      [btnTestDay, 'day'],
      [btnTestSunset, 'sunset'],
      [btnTestNight, 'night'],
      [btnTestAuto, 'auto']
    ];

    themeButtons.forEach(([btn, mode]) => {
      if (!btn) {
        return;
      }
      const isActive = themeMode === mode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });

    if (btnTestRain && sceneBg) {
      const raining = sceneBg.classList.contains('weather-rain');
      btnTestRain.classList.toggle('active', raining);
      btnTestRain.setAttribute('aria-pressed', String(raining));
    }

    syncUiThemeControls();
  }

  function openSetupModal() {
    unlockHardwareAndAudio();
    resetIdleTimer();

    if (!setupModal) {
      return;
    }

    const client = global.AIClient;
    const config = client && typeof client.getConfig === 'function'
      ? client.getConfig()
      : { proxyUrl: '', pin: '' };

    if (inputProxyUrl) {
      inputProxyUrl.value = config.proxyUrl || '';
    }
    if (inputPin) {
      inputPin.value = config.pin || '';
    }

    syncSceneTestButtons();
    setupModal.classList.remove('hidden');
    setupModal.setAttribute('aria-hidden', 'false');

    if (inputProxyUrl && typeof inputProxyUrl.focus === 'function') {
      inputProxyUrl.focus();
    }
  }

  function closeSetupModal() {
    if (!setupModal) {
      return;
    }
    setupModal.classList.add('hidden');
    setupModal.setAttribute('aria-hidden', 'true');
  }

  function handleSaveSetup(event) {
    if (event) {
      event.preventDefault();
    }
    unlockHardwareAndAudio();
    resetIdleTimer();

    const client = global.AIClient;
    const proxyUrlVal = inputProxyUrl ? inputProxyUrl.value : '';
    const pinVal = inputPin ? inputPin.value : '';

    if (client && typeof client.saveConfig === 'function') {
      const prevConfig = typeof client.getConfig === 'function' ? client.getConfig() : { proxyUrl: '' };
      const savedConfig = client.saveConfig(proxyUrlVal, pinVal);
      if (
        prevConfig &&
        savedConfig &&
        prevConfig.proxyUrl !== savedConfig.proxyUrl &&
        typeof client.clearHistory === 'function'
      ) {
        client.clearHistory();
      }
    }

    closeSetupModal();

    const isLiveMode = Boolean(client && typeof client.hasValidConfig === 'function' && client.hasValidConfig());
    const confirmMsg = isLiveMode
      ? 'บันทึกการตั้งค่า Proxy เรียบร้อยแล้ว เมี๊ยว~ บีบีพร้อมเชื่อมต่อดาวเทียมแมวแล้วนะ!'
      : 'บันทึกการตั้งค่าแล้ว เมี๊ยว~ ตอนนี้ใช้งานในโหมดทดลองแสนอบอุ่น (Cozy Demo Mode)';

    if (currentState === 'idle') {
      runTypewriter(confirmMsg, { withBlip: true });
    }
  }

  function bindSetupControls() {
    if (btnSetup) {
      btnSetup.addEventListener('click', openSetupModal);
    }

    if (btnCloseSetup) {
      btnCloseSetup.addEventListener('click', closeSetupModal);
    }

    if (btnSaveSetup) {
      btnSaveSetup.addEventListener('click', handleSaveSetup);
      const modalForm = btnSaveSetup.closest('form');
      if (modalForm) {
        modalForm.addEventListener('submit', handleSaveSetup);
      }
    }

    const handleSetupInputEnter = (event) => {
      if (event.key === 'Enter') {
        handleSaveSetup(event);
      }
    };
    if (inputProxyUrl) {
      inputProxyUrl.addEventListener('keydown', handleSetupInputEnter);
    }
    if (inputPin) {
      inputPin.addEventListener('keydown', handleSetupInputEnter);
    }

    if (setupModal) {
      setupModal.addEventListener('click', (event) => {
        if (event.target === setupModal) {
          closeSetupModal();
        }
      });
    }

    doc.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isSetupModalOpen()) {
        closeSetupModal();
      }
    });

    const widgets = global.Widgets;
    const bindThemeButton = (btn, mode) => {
      if (!btn) {
        return;
      }
      btn.addEventListener('click', () => {
        unlockHardwareAndAudio();
        resetIdleTimer();
        if (global.Widgets && typeof global.Widgets.setThemeMode === 'function') {
          global.Widgets.setThemeMode(mode);
        }
        syncSceneTestButtons();
      });
    };

    bindThemeButton(btnTestDay, 'day');
    bindThemeButton(btnTestSunset, 'sunset');
    bindThemeButton(btnTestNight, 'night');
    bindThemeButton(btnTestAuto, 'auto');

    if (btnTestRain) {
      btnTestRain.addEventListener('click', () => {
        unlockHardwareAndAudio();
        resetIdleTimer();
        const currentWidgets = global.Widgets || widgets;
        if (currentWidgets && typeof currentWidgets.toggleRainOverride === 'function') {
          currentWidgets.toggleRainOverride();
        }
        syncSceneTestButtons();
      });
    }

    if (btnTestSleep) {
      btnTestSleep.addEventListener('click', (event) => {
        event.stopPropagation();
        closeSetupModal();
        setTimeout(() => {
          if (!appContainer) {
            return;
          }
          if (isOledSleeping()) {
            exitOledSleep();
          } else {
            enterOledSleep();
          }
        }, 50);
      });
    }

    const bindUiThemeButton = (btn, themeName) => {
      if (!btn) {
        return;
      }
      btn.addEventListener('click', () => {
        unlockHardwareAndAudio();
        resetIdleTimer();
        let nextTheme = themeName;
        if (global.Widgets && typeof global.Widgets.setUiTheme === 'function') {
          nextTheme = global.Widgets.setUiTheme(themeName);
        }
        safePlayMenuSelect();
        syncUiThemeControls(nextTheme);
      });
    };

    bindUiThemeButton(btnThemeBlackcat, 'blackcat');
    bindUiThemeButton(btnThemePixel16, 'pixel16');
  }

  function showWelcomeGreeting() {
    const client = global.AIClient;
    const isLiveMode = Boolean(
      client && typeof client.hasValidConfig === 'function' && client.hasValidConfig()
    );

    const welcomeMessage = isLiveMode
      ? 'สัญญาณดาวเทียมแมวเชื่อมต่อแล้ว! บีบีพร้อมคุยกับเธอแล้วนะ เมี๊ยว~ กดปุ่มพูดหรือพิมพ์คุยด้านล่างได้เลย'
      : 'ยินดีต้อนรับสู่ยานอวกาศแสนอบอุ่น เมี๊ยว~ ตอนนี้บีบีอยู่ในโหมดทดลอง (Cozy Demo Mode) กดปุ่มพูด พิมพ์คุย หรือตั้งค่า Proxy ใน Setup ได้เลยนะ';

    runTypewriter(welcomeMessage, {
      charDelayMs: TYPEWRITER_CHAR_DELAY_MS,
      blipEvery: TYPEWRITER_BLIP_EVERY,
      withBlip: hasUnlockedUserGesture
    });
  }

  function initSubsystems() {
    const widgets = global.Widgets;
    if (widgets) {
      if (typeof widgets.initUiTheme === 'function') {
        try { widgets.initUiTheme(); } catch (err) { console.warn('[BiBi] initUiTheme error:', err); }
      }
      if (typeof widgets.initClock === 'function') {
        try { widgets.initClock(); } catch (err) { console.warn('[BiBi] initClock error:', err); }
      }
      if (typeof widgets.initWeather === 'function') {
        try { widgets.initWeather(); } catch (err) { console.warn('[BiBi] initWeather error:', err); }
      }
      if (typeof widgets.initBattery === 'function') {
        try { widgets.initBattery(); } catch (err) { console.warn('[BiBi] initBattery error:', err); }
      }
      if (typeof widgets.enableWakeLock === 'function') {
        try { widgets.enableWakeLock(); } catch (err) { console.warn('[BiBi] enableWakeLock error:', err); }
      }
    }
  }

  function init() {
    queryElements();
    registerServiceWorker();
    initSubsystems();
    if (global.MenuModules && typeof global.MenuModules.init === 'function') {
      global.MenuModules.init();
    }

    updateSfxButtonUI(getSfxEnabled());
    if (typeof global.addEventListener === 'function') {
      global.addEventListener('bibi:sfx-change', (e) => {
        const enabled = e && e.detail && typeof e.detail.enabled === 'boolean'
          ? e.detail.enabled
          : getSfxEnabled();
        updateSfxButtonUI(Boolean(enabled));
      });
    }

    syncUiThemeControls(getCurrentUiTheme());
    if (typeof global.addEventListener === 'function') {
      global.addEventListener('bibi:ui-theme-change', (e) => {
        const nextTheme = e && e.detail && typeof e.detail.theme === 'string'
          ? e.detail.theme
          : getCurrentUiTheme();
        syncUiThemeControls(nextTheme);
      });
    }

    setMascotState('idle');
    setTalkButtonState('idle');

    if (btnTalk) {
      btnTalk.addEventListener('click', handleTalkButtonClick);
    }

    if (textInputForm) {
      textInputForm.addEventListener('submit', handleTextFormSubmit);
    }

    if (btnSendText && btnSendText.type === 'button') {
      btnSendText.addEventListener('click', handleTextFormSubmit);
    }

    if (btnSfx) {
      btnSfx.addEventListener('click', handleSfxToggle);
    }

    if (btnTheme) {
      btnTheme.addEventListener('click', handleThemeToggle);
    }

    if (mascotContainer) {
      mascotContainer.addEventListener('click', handleMascotClick);
      mascotContainer.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleMascotClick();
        }
      });
    }

    bindSetupControls();
    initOledSleepListeners();
    showWelcomeGreeting();
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window, document);
