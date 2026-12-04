/**
 * BiBi AI Companion - Voice & 16-Bit RPG Procedural Audio System
 * Exposes `window.VoiceSystem` using 100% procedural Web Audio API synthesis,
 * Web Speech API recognition (th-TH), and speechSynthesis TTS.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY_SFX = 'bibi_sfx_enabled';
  var BLIP_BASE_HZ = 250;
  var BLIP_VARIATION_HZ = 15;
  var BLIP_DURATION_SEC = 0.04;

  var sfxEnabled = loadSfxSetting();
  var audioCtx = null;
  var masterGain = null;
  var hasUserGesture = false;
  var gestureListenersAttached = false;

  var ambientRunning = false;
  var ambientNodes = null;
  var ambientRainActive = null; // null = follow #scene-bg.weather-rain until set explicitly

  var activeRecognition = null;
  var manualAbortRecognition = false;

  var currentSpeechToken = 0;
  var activeSpeechTimer = null;

  function loadSfxSetting() {
    try {
      if (typeof global.localStorage !== 'undefined' && global.localStorage) {
        var stored = global.localStorage.getItem(STORAGE_KEY_SFX);
        if (stored === 'false') {
          return false;
        }
        if (stored === 'true') {
          return true;
        }
      }
    } catch (_err) {
      // Ignore storage access errors in restricted contexts
    }
    return true;
  }

  function saveSfxSetting(value) {
    try {
      if (typeof global.localStorage !== 'undefined' && global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY_SFX, value ? 'true' : 'false');
      }
    } catch (_err) {
      // Ignore storage access errors
    }
  }

  function getAudioContextConstructor() {
    return global.AudioContext || global.webkitAudioContext || null;
  }

  function ensureAudioContext() {
    if (!audioCtx) {
      var AudioCtx = getAudioContextConstructor();
      if (!AudioCtx) {
        return null;
      }
      try {
        audioCtx = new AudioCtx();
        if (audioCtx && typeof audioCtx.createGain === 'function') {
          masterGain = audioCtx.createGain();
          masterGain.gain.value = 1.0;
          masterGain.connect(audioCtx.destination);
        }
      } catch (_err) {
        audioCtx = null;
        masterGain = null;
        return null;
      }
    }
    return audioCtx;
  }

  function getDestinationNode(ctx) {
    return masterGain || ctx.destination;
  }

  function isRainCurrentlyActive() {
    if (ambientRainActive !== null) {
      return ambientRainActive;
    }
    try {
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        var sceneBg = document.getElementById('scene-bg');
        if (sceneBg && sceneBg.classList) {
          return sceneBg.classList.contains('weather-rain');
        }
      }
    } catch (_err) {
      // Ignore DOM access errors
    }
    return false;
  }

  function setAudioParam(param, value, now, rampSec) {
    if (!param) {
      return;
    }
    try {
      if (rampSec && typeof param.setTargetAtTime === 'function') {
        param.setTargetAtTime(value, now, rampSec);
      } else if (typeof param.setValueAtTime === 'function') {
        param.setValueAtTime(value, now);
      } else {
        param.value = value;
      }
    } catch (_err) {
      param.value = value;
    }
  }

  function createCozyNoiseBuffer(ctx) {
    var sampleRate = ctx.sampleRate || 44100;
    var length = Math.floor(sampleRate * 3);
    var buffer = ctx.createBuffer(1, length, sampleRate);
    var data = buffer.getChannelData(0);

    // Paul Kellet pink noise blended with warm brown noise
    var b0 = 0;
    var b1 = 0;
    var b2 = 0;
    var b3 = 0;
    var b4 = 0;
    var b5 = 0;
    var b6 = 0;
    var brown = 0;

    for (var i = 0; i < length; i += 1) {
      var white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      var pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;

      brown = (brown + 0.02 * white) / 1.02;
      data[i] = Math.max(-0.8, Math.min(0.8, pink * 0.55 + brown * 1.4));
    }

    // Crossfade loop seam (first/last 512 samples) to prevent loop clicks
    var fadeLen = Math.min(512, Math.floor(length / 4));
    for (var j = 0; j < fadeLen; j += 1) {
      var ratio = j / fadeLen;
      data[j] = data[j] * ratio + data[length - fadeLen + j] * (1 - ratio);
    }

    return buffer;
  }

  function applyAmbientRainMix(ctx, nodes, raining) {
    if (!ctx || !nodes) {
      return;
    }
    var now = ctx.currentTime || 0;
    var targetCutoff = raining ? 1750 : 620;
    var targetNoiseGain = raining ? 0.032 : 0.008;

    if (nodes.noiseFilter) {
      setAudioParam(nodes.noiseFilter.frequency, targetCutoff, now, 0.45);
    }
    if (nodes.noiseGain) {
      setAudioParam(nodes.noiseGain.gain, targetNoiseGain, now, 0.45);
    }
  }

  function startAmbient() {
    if (!sfxEnabled || ambientRunning) {
      return;
    }
    var ctx = ensureAudioContext();
    if (!ctx || ctx.state === 'suspended') {
      return;
    }
    if (
      typeof ctx.createBuffer !== 'function' ||
      typeof ctx.createBufferSource !== 'function' ||
      typeof ctx.createGain !== 'function' ||
      typeof ctx.createOscillator !== 'function'
    ) {
      return;
    }

    try {
      var now = ctx.currentTime || 0;
      var dest = getDestinationNode(ctx);
      var raining = isRainCurrentlyActive();

      var ambientBus = ctx.createGain();
      ambientBus.gain.value = 0.0001;
      ambientBus.connect(dest);
      if (typeof ambientBus.gain.linearRampToValueAtTime === 'function') {
        ambientBus.gain.setValueAtTime(0.0001, now);
        ambientBus.gain.linearRampToValueAtTime(1.0, now + 0.6);
      } else {
        ambientBus.gain.value = 1.0;
      }

      // 1. Cozy filtered pink/brown noise (soft vinyl warmth / rain outside window)
      var noiseBuffer = createCozyNoiseBuffer(ctx);
      var noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      var noiseFilter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (noiseFilter) {
        noiseFilter.type = 'lowpass';
        noiseFilter.frequency.value = raining ? 1750 : 620;
        noiseFilter.Q.value = 0.6;
      }

      var noiseGain = ctx.createGain();
      noiseGain.gain.value = raining ? 0.032 : 0.008;

      if (noiseFilter) {
        noiseSource.connect(noiseFilter);
        noiseFilter.connect(noiseGain);
      } else {
        noiseSource.connect(noiseGain);
      }
      noiseGain.connect(ambientBus);
      noiseSource.start(now);

      // 2. Subtle warm low-pass lo-fi pad drone (C3 + G3 + soft B3)
      var padFilter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (padFilter) {
        padFilter.type = 'lowpass';
        padFilter.frequency.value = 340;
        padFilter.Q.value = 0.7;
      }

      var padGain = ctx.createGain();
      padGain.gain.value = 0.015;

      if (padFilter) {
        padFilter.connect(padGain);
      }
      padGain.connect(ambientBus);

      var padTarget = padFilter || padGain;
      var padSpecs = [
        { freq: 130.81, type: 'sine', gain: 0.55 },     // C3
        { freq: 196.0, type: 'triangle', gain: 0.3 },   // G3
        { freq: 246.94, type: 'sine', gain: 0.15 }      // B3
      ];

      var padOscillators = [];
      for (var i = 0; i < padSpecs.length; i += 1) {
        var spec = padSpecs[i];
        var osc = ctx.createOscillator();
        var oscGain = ctx.createGain();
        osc.type = spec.type;
        osc.frequency.value = spec.freq;
        oscGain.gain.value = spec.gain;
        osc.connect(oscGain);
        oscGain.connect(padTarget);
        osc.start(now);
        padOscillators.push(osc);
      }

      // Gentle slow LFO breathing on pad filter
      var lfoOsc = null;
      if (padFilter) {
        lfoOsc = ctx.createOscillator();
        var lfoGain = ctx.createGain();
        lfoOsc.type = 'sine';
        lfoOsc.frequency.value = 0.08;
        lfoGain.gain.value = 55;
        lfoOsc.connect(lfoGain);
        lfoGain.connect(padFilter.frequency);
        lfoOsc.start(now);
      }

      ambientNodes = {
        ambientBus: ambientBus,
        noiseSource: noiseSource,
        noiseFilter: noiseFilter,
        noiseGain: noiseGain,
        padFilter: padFilter,
        padGain: padGain,
        padOscillators: padOscillators,
        lfoOsc: lfoOsc
      };
      ambientRunning = true;
    } catch (_err) {
      ambientRunning = false;
      ambientNodes = null;
    }
  }

  function stopAmbient() {
    if (!ambientRunning && !ambientNodes) {
      return;
    }
    var nodes = ambientNodes;
    var ctx = audioCtx;
    ambientRunning = false;
    ambientNodes = null;

    if (!nodes) {
      return;
    }

    var stopDelayMs = 160;
    if (ctx && nodes.ambientBus && nodes.ambientBus.gain) {
      var now = ctx.currentTime || 0;
      try {
        if (typeof nodes.ambientBus.gain.cancelScheduledValues === 'function') {
          nodes.ambientBus.gain.cancelScheduledValues(now);
        }
        if (typeof nodes.ambientBus.gain.linearRampToValueAtTime === 'function') {
          nodes.ambientBus.gain.setValueAtTime(nodes.ambientBus.gain.value, now);
          nodes.ambientBus.gain.linearRampToValueAtTime(0.0001, now + 0.14);
        } else {
          nodes.ambientBus.gain.value = 0;
        }
      } catch (_err) {
        nodes.ambientBus.gain.value = 0;
      }
    } else {
      stopDelayMs = 0;
    }

    setTimeout(function () {
      try {
        if (nodes.noiseSource && typeof nodes.noiseSource.stop === 'function') {
          nodes.noiseSource.stop();
        }
      } catch (_e1) {}
      if (nodes.padOscillators) {
        for (var i = 0; i < nodes.padOscillators.length; i += 1) {
          try {
            nodes.padOscillators[i].stop();
          } catch (_e2) {}
        }
      }
      try {
        if (nodes.lfoOsc && typeof nodes.lfoOsc.stop === 'function') {
          nodes.lfoOsc.stop();
        }
      } catch (_e3) {}
      try {
        if (nodes.ambientBus && typeof nodes.ambientBus.disconnect === 'function') {
          nodes.ambientBus.disconnect();
        }
      } catch (_e4) {}
    }, stopDelayMs);
  }

  function unlockAudio() {
    hasUserGesture = true;
    var ctx = ensureAudioContext();
    if (!ctx) {
      return Promise.resolve(null);
    }

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        return Promise.resolve(ctx.resume())
          .then(function () {
            if (sfxEnabled && !ambientRunning) {
              startAmbient();
            }
            return ctx;
          })
          .catch(function () {
            return ctx;
          });
      } catch (_err) {
        return Promise.resolve(ctx);
      }
    }

    if (sfxEnabled && !ambientRunning) {
      startAmbient();
    }
    return Promise.resolve(ctx);
  }

  function onFirstGesture() {
    removeGestureListeners();
    unlockAudio();
  }

  function removeGestureListeners() {
    if (!gestureListenersAttached || typeof document === 'undefined') {
      return;
    }
    gestureListenersAttached = false;
    var events = ['pointerdown', 'touchstart', 'mousedown', 'keydown'];
    for (var i = 0; i < events.length; i += 1) {
      document.removeEventListener(events[i], onFirstGesture, true);
    }
  }

  function attachGestureListeners() {
    if (
      gestureListenersAttached ||
      typeof document === 'undefined' ||
      typeof document.addEventListener !== 'function'
    ) {
      return;
    }
    gestureListenersAttached = true;
    var events = ['pointerdown', 'touchstart', 'mousedown', 'keydown'];
    for (var i = 0; i < events.length; i += 1) {
      document.addEventListener(events[i], onFirstGesture, { capture: true, passive: true });
    }
  }

  attachGestureListeners();

  function renderBlip(ctx) {
    if (
      !ctx ||
      ctx.state === 'suspended' ||
      typeof ctx.createOscillator !== 'function' ||
      typeof ctx.createGain !== 'function'
    ) {
      return;
    }

    try {
      var now = ctx.currentTime || 0;
      var dest = getDestinationNode(ctx);
      var pitchJitter = (Math.random() * 2 - 1) * BLIP_VARIATION_HZ;
      var freq = BLIP_BASE_HZ + pitchJitter; // ~235Hz - 265Hz

      // Soft warm low-pass filter to keep 16-bit square harmonics cozy
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.value = 950;
        filter.connect(dest);
      }
      var target = filter || dest;

      // Primary warm triangle voice
      var triOsc = ctx.createOscillator();
      var triGain = ctx.createGain();
      triOsc.type = 'triangle';
      triOsc.frequency.setValueAtTime(freq, now);

      triGain.gain.setValueAtTime(0.0001, now);
      triGain.gain.linearRampToValueAtTime(0.06, now + 0.006);
      triGain.gain.exponentialRampToValueAtTime(0.0001, now + BLIP_DURATION_SEC);

      triOsc.connect(triGain);
      triGain.connect(target);

      // Subtle square harmonic layer for authentic 16-bit RPG character texture
      var sqOsc = ctx.createOscillator();
      var sqGain = ctx.createGain();
      sqOsc.type = 'square';
      sqOsc.frequency.setValueAtTime(freq, now);

      sqGain.gain.setValueAtTime(0.0001, now);
      sqGain.gain.linearRampToValueAtTime(0.015, now + 0.005);
      sqGain.gain.exponentialRampToValueAtTime(0.0001, now + BLIP_DURATION_SEC - 0.004);

      sqOsc.connect(sqGain);
      sqGain.connect(target);

      triOsc.start(now);
      triOsc.stop(now + BLIP_DURATION_SEC + 0.006);
      sqOsc.start(now);
      sqOsc.stop(now + BLIP_DURATION_SEC + 0.006);
    } catch (_err) {
      // Never throw on audio synthesis issues
    }
  }

  /**
   * Synthesizes a cozy 16-bit RPG dialog blip when SFX is enabled.
   */
  function playBlip() {
    if (!sfxEnabled) {
      return;
    }
    var ctx = ensureAudioContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === 'suspended') {
      if (hasUserGesture && typeof ctx.resume === 'function') {
        ctx.resume().catch(function () {});
      }
      return;
    }
    renderBlip(ctx);
  }

  function renderMascotChirp(ctx) {
    if (
      !ctx ||
      ctx.state === 'suspended' ||
      typeof ctx.createOscillator !== 'function' ||
      typeof ctx.createGain !== 'function'
    ) {
      return;
    }

    try {
      var now = ctx.currentTime || 0;
      var dest = getDestinationNode(ctx);

      // Note 1: cute upward space-cat chirp (520Hz -> 780Hz)
      var osc1 = ctx.createOscillator();
      var gain1 = ctx.createGain();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(520, now);
      osc1.frequency.exponentialRampToValueAtTime(780, now + 0.07);
      osc1.frequency.exponentialRampToValueAtTime(700, now + 0.11);

      gain1.gain.setValueAtTime(0.0001, now);
      gain1.gain.linearRampToValueAtTime(0.075, now + 0.015);
      gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);

      osc1.connect(gain1);
      gain1.connect(dest);
      osc1.start(now);
      osc1.stop(now + 0.125);

      // Note 2: playful follow-up meow glide (640Hz -> 780Hz -> 620Hz)
      var t2 = now + 0.105;
      var osc2 = ctx.createOscillator();
      var gain2 = ctx.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(640, t2);
      osc2.frequency.exponentialRampToValueAtTime(780, t2 + 0.055);
      osc2.frequency.exponentialRampToValueAtTime(620, t2 + 0.15);

      gain2.gain.setValueAtTime(0.0001, t2);
      gain2.gain.linearRampToValueAtTime(0.07, t2 + 0.02);
      gain2.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.16);

      osc2.connect(gain2);
      gain2.connect(dest);
      osc2.start(t2);
      osc2.stop(t2 + 0.17);
    } catch (_err) {
      // Ignore synthesis errors
    }
  }

  /**
   * Synthesizes a 2-note 16-bit space-cat chirp when the user taps the mascot.
   */
  function playMascotChirp() {
    if (!sfxEnabled) {
      return;
    }
    unlockAudio().then(function (ctx) {
      if (sfxEnabled && ctx && ctx.state !== 'suspended') {
        renderMascotChirp(ctx);
      }
    });
  }

  /**
   * Toggles SFX/ambient audio state, persists to localStorage, and returns the new boolean.
   * @returns {boolean}
   */
  function toggleSfx() {
    sfxEnabled = !sfxEnabled;
    saveSfxSetting(sfxEnabled);

    if (sfxEnabled) {
      unlockAudio();
      if (audioCtx && audioCtx.state !== 'suspended' && !ambientRunning) {
        startAmbient();
      }
    } else {
      hasUserGesture = true;
      stopAmbient();
    }

    return sfxEnabled;
  }

  /**
   * Returns whether SFX and ambient audio are currently enabled.
   * @returns {boolean}
   */
  function isSfxEnabled() {
    return Boolean(sfxEnabled);
  }

  /**
   * Adjusts procedural ambient rain filter/gain when weather rain state changes.
   * @param {boolean} isRaining
   */
  function setAmbientRain(isRaining) {
    ambientRainActive = Boolean(isRaining);
    if (sfxEnabled && ambientRunning && ambientNodes && audioCtx) {
      applyAmbientRainMix(audioCtx, ambientNodes, ambientRainActive);
    }
  }

  function safeInvoke(fn, arg1, arg2) {
    if (typeof fn === 'function') {
      try {
        fn(arg1, arg2);
      } catch (_err) {
        // Prevent callback exceptions from crashing voice flow
      }
    }
  }

  function mapSpeechErrorThai(errorCode) {
    switch (errorCode) {
      case 'not-allowed':
      case 'service-not-allowed':
        return 'กรุณาอนุญาตการใช้ไมโครโฟนในการตั้งค่าเบราว์เซอร์นะครับ';
      case 'no-speech':
        return 'ไม่ได้ยินเสียงพูดเลย ลองกดคุยใหม่อีกครั้งนะครับ';
      case 'network':
        return 'เครือข่ายมีปัญหา ไม่สามารถเชื่อมต่อระบบรับเสียงได้ครับ';
      case 'audio-capture':
        return 'ไม่พบไมโครโฟนบนอุปกรณ์นี้ครับ';
      default:
        return 'เกิดข้อผิดพลาดในการรับเสียง ลองใหม่อีกครั้งนะครับ';
    }
  }

  /**
   * Stops active speech recognition if running.
   */
  function stopListening() {
    if (!activeRecognition) {
      return;
    }
    var rec = activeRecognition;
    manualAbortRecognition = true;
    try {
      if (typeof rec.stop === 'function') {
        rec.stop();
      } else if (typeof rec.abort === 'function') {
        rec.abort();
      }
    } catch (_err) {
      try {
        if (typeof rec.abort === 'function') {
          rec.abort();
        }
      } catch (_err2) {}
    }
  }

  /**
   * Starts Web Speech API recognition configured for Thai ('th-TH').
   * @param {function(string): void} onResultCallback
   * @param {function(string, string=): void} onStateChange
   * @returns {boolean}
   */
  function startListening(onResultCallback, onStateChange) {
    var SpeechRecognition =
      global.SpeechRecognition || global.webkitSpeechRecognition || null;

    if (typeof SpeechRecognition !== 'function') {
      safeInvoke(
        onStateChange,
        'error',
        'เบราว์เซอร์นี้ไม่รองรับการรับเสียง กรุณาพิมพ์ข้อความแทนนะครับ'
      );
      return false;
    }

    if (activeRecognition) {
      stopListening();
    }

    try {
      var recognition = new SpeechRecognition();
      recognition.lang = 'th-TH';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      manualAbortRecognition = false;
      activeRecognition = recognition;

      recognition.onstart = function () {
        safeInvoke(onStateChange, 'listening');
      };

      recognition.onresult = function (event) {
        var transcript = '';
        try {
          if (
            event &&
            event.results &&
            event.results[0] &&
            event.results[0][0] &&
            typeof event.results[0][0].transcript === 'string'
          ) {
            transcript = event.results[0][0].transcript.trim();
          }
        } catch (_err) {
          transcript = '';
        }
        if (transcript) {
          safeInvoke(onResultCallback, transcript);
        }
      };

      recognition.onerror = function (event) {
        var errCode = event && event.error ? event.error : '';
        if (errCode === 'aborted' && manualAbortRecognition) {
          return;
        }
        safeInvoke(onStateChange, 'error', mapSpeechErrorThai(errCode));
      };

      recognition.onend = function () {
        if (activeRecognition === recognition) {
          activeRecognition = null;
        }
        manualAbortRecognition = false;
        safeInvoke(onStateChange, 'idle');
      };

      recognition.start();
      return true;
    } catch (_err) {
      activeRecognition = null;
      safeInvoke(
        onStateChange,
        'error',
        'ไม่สามารถเปิดไมโครโฟนได้ กรุณาตรวจสอบสิทธิ์การใช้งานนะครับ'
      );
      return false;
    }
  }

  function sanitizeTextForSpeech(text) {
    if (typeof text !== 'string') {
      return '';
    }
    var cleaned = text;
    // Preserve link labels when markdown links appear
    cleaned = cleaned.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    // Strip emojis, pictographs, variation selectors, ZWJ, keycaps, and regional indicators
    try {
      cleaned = cleaned.replace(
        new RegExp(
          '[\\p{Extended_Pictographic}\\u{1F3FB}-\\u{1F3FF}\\u{1F1E6}-\\u{1F1FF}\\u2600-\\u27BF\\uFE0E\\uFE0F\\u200D\\u20E3]',
          'gu'
        ),
        ''
      );
    } catch (_err) {
      cleaned = cleaned.replace(
        /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF\uFE0E\uFE0F\u200D\u20E3]/g,
        ''
      );
    }
    // Strip markdown formatting symbols (*, _, #, `, ~, [, ])
    cleaned = cleaned.replace(/[*_#`~\[\]]/g, '');
    // Collapse extra whitespace
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    return cleaned;
  }

  function pickPreferredThaiVoice(synth) {
    if (!synth || typeof synth.getVoices !== 'function') {
      return null;
    }
    var voices = [];
    try {
      voices = synth.getVoices() || [];
    } catch (_err) {
      return null;
    }
    var fallbackThai = null;
    for (var i = 0; i < voices.length; i += 1) {
      var voice = voices[i];
      if (!voice || !voice.lang) {
        continue;
      }
      var langLower = String(voice.lang).toLowerCase();
      if (langLower === 'th-th' || langLower === 'th_th') {
        return voice;
      }
      if (!fallbackThai && langLower.indexOf('th') === 0) {
        fallbackThai = voice;
      }
    }
    return fallbackThai;
  }

  function clearSpeechTimer() {
    if (activeSpeechTimer !== null) {
      clearTimeout(activeSpeechTimer);
      activeSpeechTimer = null;
    }
  }

  /**
   * Immediately cancels any active speech synthesis utterance.
   */
  function stopSpeaking() {
    currentSpeechToken += 1;
    clearSpeechTimer();
    try {
      if (
        typeof global.speechSynthesis !== 'undefined' &&
        global.speechSynthesis &&
        typeof global.speechSynthesis.cancel === 'function'
      ) {
        global.speechSynthesis.cancel();
      }
    } catch (_err) {
      // Ignore speechSynthesis cancel errors
    }
  }

  /**
   * Speaks text via Thai TTS after stripping emojis and markdown symbols.
   * Guarantees onEndCallback fires cleanly on completion, error, unsupported API, or stall.
   * @param {string} text
   * @param {function(): void} [onEndCallback]
   */
  function speak(text, onEndCallback) {
    var cleanText = sanitizeTextForSpeech(text);
    var synth = typeof global.speechSynthesis !== 'undefined' ? global.speechSynthesis : null;
    var Utterance =
      typeof global.SpeechSynthesisUtterance === 'function'
        ? global.SpeechSynthesisUtterance
        : null;

    if (!synth || !Utterance || !cleanText) {
      stopSpeaking();
      safeInvoke(onEndCallback);
      return;
    }

    // Cancel any ongoing speech first and allocate a fresh token
    stopSpeaking();
    var token = currentSpeechToken;
    var completed = false;

    function finish() {
      if (completed || token !== currentSpeechToken) {
        return;
      }
      completed = true;
      clearSpeechTimer();
      safeInvoke(onEndCallback);
    }

    try {
      var utterance = new Utterance(cleanText);
      utterance.lang = 'th-TH';
      utterance.rate = 1.0;
      utterance.pitch = 1.08;

      var thaiVoice = pickPreferredThaiVoice(synth);
      if (thaiVoice) {
        utterance.voice = thaiVoice;
      }

      utterance.onend = finish;
      utterance.onerror = finish;

      // Safety fallback timeout in case browser speechSynthesis.onend stalls
      var fallbackMs = Math.min(45000, Math.max(5000, cleanText.length * 250 + 4000));
      activeSpeechTimer = setTimeout(finish, fallbackMs);

      synth.speak(utterance);
    } catch (_err) {
      finish();
    }
  }

  var VoiceSystem = {
    unlockAudio: unlockAudio,
    playBlip: playBlip,
    playMascotChirp: playMascotChirp,
    toggleSfx: toggleSfx,
    isSfxEnabled: isSfxEnabled,
    setAmbientRain: setAmbientRain,
    startListening: startListening,
    stopListening: stopListening,
    speak: speak,
    stopSpeaking: stopSpeaking
  };

  global.VoiceSystem = VoiceSystem;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = VoiceSystem;
  }
})(typeof window !== 'undefined' ? window : globalThis);
