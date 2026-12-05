/**
 * BiBi AI Companion - Voice & 16-Bit RPG Procedural Audio System
 * Exposes `window.VoiceSystem` using 100% procedural Web Audio API synthesis,
 * a 4-channel Lo-Fi soundscape mixer, Web Speech API recognition (th-TH), and speechSynthesis TTS.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY_SFX = 'bibi_sfx_enabled';
  var STORAGE_KEY_MIXER = 'bibi_mixer_volumes';
  var STORAGE_KEY_BGM = 'bibi_bgm_state';
  var BLIP_BASE_HZ = 250;
  var BLIP_VARIATION_HZ = 15;
  var BLIP_DURATION_SEC = 0.04;

  var MIXER_CHANNELS = ['rain', 'campfire', 'synth', 'purr'];
  var DEFAULT_MIXER_VOLUMES = {
    rain: 20,
    campfire: 0,
    synth: 25,
    purr: 0
  };
  var MIXER_PRESETS = {
    study: { rain: 35, campfire: 20, synth: 55, purr: 0 },
    rainy: { rain: 75, campfire: 45, synth: 25, purr: 20 },
    nap: { rain: 40, campfire: 30, synth: 0, purr: 65 },
    reset: { rain: 20, campfire: 0, synth: 25, purr: 0 }
  };

  var DEFAULT_BGM_TRACK_ID = 'boba_beats';
  var DEFAULT_BGM_VOLUME = 65;
  var RADIO_STREAM_URLS = [
    'https://streams.ilovemusic.de/iloveradio17.mp3',
    'https://play.streamafrica.net/lofiradio'
  ];
  var RADIO_CONNECT_TIMEOUT_MS = 6000;
  var RADIO_OFFLINE_TITLE = '📻 Radio (Offline -> Boba Lo-Fi)';
  var BGM_TRACKS = [
    { id: 'boba_beats', title: '🎵 1. Boba Cafe Lo-Fi', stepMs: 395 },
    { id: 'starlight_box', title: '✨ 2. Starlight Music Box', stepMs: 350 },
    { id: 'cat_jazz', title: '🎷 3. Cozy Cat Jazz', stepMs: 325 },
    { id: 'rpg_town', title: '🏰 4. 16-Bit RPG Town', stepMs: 300 },
    { id: 'online_radio', title: '📻 5. Online Lo-Fi Radio', stepMs: 395 }
  ];
  var BGM_MIXER_PRESETS = {
    study: { trackId: 'boba_beats', volume: 65 },
    rainy: { trackId: 'cat_jazz', volume: 55 },
    nap: { trackId: 'starlight_box', volume: 50 }
  };

  // Space Lo-Fi chord progression: Cmaj7 -> Am7 -> Fmaj7 -> G6
  var LOFI_CHORDS = [
    [130.81, 196.0, 246.94, 329.63],  // Cmaj7 (C3, G3, B3, E4)
    [110.0, 164.81, 196.0, 261.63],   // Am7   (A2, E3, G3, C4)
    [174.61, 220.0, 261.63, 329.63],  // Fmaj7 (F3, A3, C4, E4)
    [196.0, 246.94, 293.66, 329.63]   // G6    (G3, B3, D4, E4)
  ];
  var SYNTH_STEP_MS = 3600;

  var sfxEnabled = loadSfxSetting();
  var mixerVolumes = loadMixerVolumes();
  var initialBgmState = loadBgmState();
  var bgmTrackId = initialBgmState.trackId;
  var bgmVolume = initialBgmState.volume;
  var bgmPlaying = false; // Default false on page load to comply with autoplay policies
  var bgmIsRadioLive = false;
  var bgmRadioOfflineFallback = false;

  var audioCtx = null;
  var masterGain = null;
  var bgmGain = null;
  var bgmGainCtx = null;
  var bgmNoiseBuffer = null;
  var bgmNoiseBufferCtx = null;
  var hasUserGesture = false;
  var gestureListenersAttached = false;

  var mixerRunning = false;
  var mixerNodes = null;
  var synthChordIndex = 0;
  var ambientRainActive = null; // null = follow #scene-bg.weather-rain until set explicitly

  var bgmSessionToken = 0;
  var bgmSynthRunning = false;
  var bgmActiveSynthKey = null;
  var bgmSequencerTimerId = null;
  var bgmTrackBus = null;
  var bgmStepIndex = 0;
  var bgmAudioEl = null;
  var bgmRadioWatchdogId = null;
  var bgmActiveNodes = [];
  var suppressBgmDispatch = false;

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

  function clampVolume(value, fallback) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
      return typeof fallback === 'number' ? fallback : 0;
    }
    var num = Number(value);
    if (!isFinite(num) || isNaN(num)) {
      return typeof fallback === 'number' ? fallback : 0;
    }
    return Math.max(0, Math.min(100, num));
  }

  function cloneVolumes(volumes) {
    return {
      rain: volumes.rain,
      campfire: volumes.campfire,
      synth: volumes.synth,
      purr: volumes.purr
    };
  }

  function loadMixerVolumes() {
    var result = cloneVolumes(DEFAULT_MIXER_VOLUMES);
    try {
      if (typeof global.localStorage !== 'undefined' && global.localStorage) {
        var raw = global.localStorage.getItem(STORAGE_KEY_MIXER);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            result.rain = clampVolume(parsed.rain, DEFAULT_MIXER_VOLUMES.rain);
            result.campfire = clampVolume(parsed.campfire, DEFAULT_MIXER_VOLUMES.campfire);
            result.synth = clampVolume(parsed.synth, DEFAULT_MIXER_VOLUMES.synth);
            result.purr = clampVolume(parsed.purr, DEFAULT_MIXER_VOLUMES.purr);
          }
        }
      }
    } catch (_err) {
      // Ignore malformed JSON or restricted storage errors
    }
    return result;
  }

  function saveMixerVolumes(volumes) {
    try {
      if (typeof global.localStorage !== 'undefined' && global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY_MIXER, JSON.stringify(cloneVolumes(volumes)));
      }
    } catch (_err) {
      // Ignore storage access errors
    }
  }

  function getBgmTrackIndex(trackId) {
    for (var i = 0; i < BGM_TRACKS.length; i += 1) {
      if (BGM_TRACKS[i].id === trackId) {
        return i;
      }
    }
    return -1;
  }

  function getBgmTrackConfig(trackId) {
    var idx = getBgmTrackIndex(trackId);
    return idx !== -1 ? BGM_TRACKS[idx] : null;
  }

  function loadBgmState() {
    var result = {
      trackId: DEFAULT_BGM_TRACK_ID,
      volume: DEFAULT_BGM_VOLUME
    };
    try {
      if (typeof global.localStorage !== 'undefined' && global.localStorage) {
        var raw = global.localStorage.getItem(STORAGE_KEY_BGM);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            if (typeof parsed.trackId === 'string' && getBgmTrackConfig(parsed.trackId)) {
              result.trackId = parsed.trackId;
            }
            result.volume = clampVolume(parsed.volume, DEFAULT_BGM_VOLUME);
          }
        }
      }
    } catch (_err) {
      // Ignore malformed JSON or restricted storage errors
    }
    return result;
  }

  function saveBgmState() {
    try {
      if (typeof global.localStorage !== 'undefined' && global.localStorage) {
        global.localStorage.setItem(
          STORAGE_KEY_BGM,
          JSON.stringify({
            trackId: bgmTrackId,
            volume: bgmVolume
          })
        );
      }
    } catch (_err) {
      // Ignore storage access errors
    }
  }

  function getBgmTrackTitle() {
    if (bgmTrackId === 'online_radio' && bgmPlaying && bgmRadioOfflineFallback) {
      return RADIO_OFFLINE_TITLE;
    }
    var cfg = getBgmTrackConfig(bgmTrackId) || BGM_TRACKS[0];
    return cfg.title;
  }

  function getBgmState() {
    return {
      playing: Boolean(bgmPlaying),
      trackId: bgmTrackId,
      trackTitle: getBgmTrackTitle(),
      volume: bgmVolume,
      isRadioLive: Boolean(bgmPlaying && bgmTrackId === 'online_radio' && bgmIsRadioLive)
    };
  }

  function dispatchSfxChangeEvent(enabled) {
    try {
      var target = (typeof window !== 'undefined' ? window : null) || global;
      var CustomEvt =
        (target && typeof target.CustomEvent === 'function' && target.CustomEvent) ||
        (global && typeof global.CustomEvent === 'function' && global.CustomEvent) ||
        (typeof CustomEvent === 'function' ? CustomEvent : null);
      if (target && typeof target.dispatchEvent === 'function' && CustomEvt) {
        target.dispatchEvent(
          new CustomEvt('bibi:sfx-change', {
            detail: { enabled: Boolean(enabled) }
          })
        );
      }
    } catch (_err) {
      // Ignore event dispatch errors in restricted environments
    }
  }

  function dispatchBgmChangeEvent() {
    try {
      var state = getBgmState();
      var target = (typeof window !== 'undefined' ? window : null) || global;
      var CustomEvt =
        (target && typeof target.CustomEvent === 'function' && target.CustomEvent) ||
        (global && typeof global.CustomEvent === 'function' && global.CustomEvent) ||
        (typeof CustomEvent === 'function' ? CustomEvent : null);
      if (target && typeof target.dispatchEvent === 'function') {
        var evt = CustomEvt
          ? new CustomEvt('bibi:bgm-change', { detail: state })
          : { type: 'bibi:bgm-change', detail: state };
        target.dispatchEvent(evt);
      }
    } catch (_err) {
      // Ignore event dispatch errors in restricted environments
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

  function setParamAt(param, value, time) {
    if (!param) {
      return;
    }
    try {
      if (typeof param.setValueAtTime === 'function') {
        param.setValueAtTime(value, time);
      } else {
        param.value = value;
      }
    } catch (_err) {
      param.value = value;
    }
  }

  function rampParamLinear(param, value, time) {
    if (!param) {
      return;
    }
    try {
      if (typeof param.linearRampToValueAtTime === 'function') {
        param.linearRampToValueAtTime(value, time);
      } else {
        param.value = value;
      }
    } catch (_err) {
      param.value = value;
    }
  }

  function rampParamExp(param, value, time) {
    if (!param) {
      return;
    }
    var safeVal = value > 0 ? value : 0.0001;
    try {
      if (typeof param.exponentialRampToValueAtTime === 'function') {
        param.exponentialRampToValueAtTime(safeVal, time);
      } else {
        param.value = safeVal;
      }
    } catch (_err) {
      param.value = safeVal;
    }
  }

  function createCozyNoiseBuffer(ctx) {
    var sampleRate = ctx.sampleRate || 44100;
    var length = Math.floor(sampleRate * 3);
    var buffer = ctx.createBuffer(1, length, sampleRate);
    if (!buffer || typeof buffer.getChannelData !== 'function') {
      return buffer;
    }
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

    // Crossfade continuous tail into buffer start so sample[length - 1] -> sample[0] is seamless
    var fadeLen = Math.min(512, Math.floor(length / 4));
    for (var j = 0; j < fadeLen; j += 1) {
      var tailWhite = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + tailWhite * 0.0555179;
      b1 = 0.99332 * b1 + tailWhite * 0.0750759;
      b2 = 0.96900 * b2 + tailWhite * 0.1538520;
      b3 = 0.86650 * b3 + tailWhite * 0.3104856;
      b4 = 0.55000 * b4 + tailWhite * 0.5329522;
      b5 = -0.7616 * b5 - tailWhite * 0.0168980;
      var tailPink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + tailWhite * 0.5362) * 0.06;
      b6 = tailWhite * 0.115926;

      brown = (brown + 0.02 * tailWhite) / 1.02;
      var cont = Math.max(-0.8, Math.min(0.8, tailPink * 0.55 + brown * 1.4));
      var ratio = j / fadeLen;
      data[j] = cont * (1 - ratio) + data[j] * ratio;
    }

    return buffer;
  }

  function createCampfireCrackleBuffer(ctx) {
    var sampleRate = ctx.sampleRate || 44100;
    var length = Math.floor(sampleRate * 4);
    var buffer = ctx.createBuffer(1, length, sampleRate);
    if (!buffer || typeof buffer.getChannelData !== 'function') {
      return buffer;
    }
    var data = buffer.getChannelData(0);

    var brown = 0;
    var popEnv = 0;
    var popSign = 1;
    var popDecay = Math.exp(-1 / Math.max(8, sampleRate * 0.0018));

    for (var i = 0; i < length; i += 1) {
      var white = Math.random() * 2 - 1;
      brown = (brown + 0.025 * white) / 1.025;

      // Sparse subtle wood crackle impulses (avoid triggering right before loop wrap)
      if (i < length - 128 && Math.random() < 0.00042) {
        popEnv = 0.35 + Math.random() * 0.55;
        popSign = Math.random() < 0.5 ? -1 : 1;
      } else {
        popEnv *= popDecay;
      }

      var crackle = popEnv * popSign * (0.55 + Math.random() * 0.45);
      var rumble = brown * 0.45;
      data[i] = Math.max(-0.9, Math.min(0.9, crackle + rumble));
    }

    // Crossfade continuous tail into buffer start to prevent loop clicks
    var fadeLen = Math.min(512, Math.floor(length / 4));
    for (var j = 0; j < fadeLen; j += 1) {
      var tailWhite = Math.random() * 2 - 1;
      brown = (brown + 0.025 * tailWhite) / 1.025;
      popEnv *= popDecay;
      var tailCrackle = popEnv * popSign * (0.55 + Math.random() * 0.45);
      var tailRumble = brown * 0.45;
      var cont = Math.max(-0.9, Math.min(0.9, tailCrackle + tailRumble));
      var ratio = j / fadeLen;
      data[j] = cont * (1 - ratio) + data[j] * ratio;
    }

    return buffer;
  }

  function computeChannelTargetGain(channel, volume, raining) {
    var norm = clampVolume(volume, 0) / 100;
    if (norm <= 0) {
      return 0;
    }
    switch (channel) {
      case 'rain':
        return raining
          ? Math.min(0.085, norm * 0.06 + 0.016)
          : norm * 0.06;
      case 'campfire':
        return norm * 0.085;
      case 'synth':
        return norm * 0.06;
      case 'purr':
        return norm * 0.085;
      default:
        return 0;
    }
  }

  function applyRainMix(ctx, nodes, raining, immediate) {
    if (!ctx || !nodes) {
      return;
    }
    var now = ctx.currentTime || 0;
    var targetCutoff = raining ? 1850 : 1500;
    var targetGain = computeChannelTargetGain('rain', mixerVolumes.rain, raining);

    if (nodes.rainFilter) {
      setAudioParam(nodes.rainFilter.frequency, targetCutoff, now, immediate ? 0 : 0.45);
    }
    if (nodes.rainGain) {
      setAudioParam(nodes.rainGain.gain, targetGain, now, immediate ? 0 : 0.14);
    }
  }

  function updateMixerGains(immediate) {
    if (!mixerRunning || !mixerNodes || !audioCtx) {
      return;
    }
    var now = audioCtx.currentTime || 0;
    var ramp = immediate ? 0 : 0.12;
    var raining = isRainCurrentlyActive();

    applyRainMix(audioCtx, mixerNodes, raining, immediate);

    if (mixerNodes.campfireGain) {
      setAudioParam(
        mixerNodes.campfireGain.gain,
        computeChannelTargetGain('campfire', mixerVolumes.campfire, raining),
        now,
        ramp
      );
    }
    if (mixerNodes.synthGain) {
      setAudioParam(
        mixerNodes.synthGain.gain,
        computeChannelTargetGain('synth', mixerVolumes.synth, raining),
        now,
        ramp
      );
    }
    if (mixerNodes.purrGain) {
      setAudioParam(
        mixerNodes.purrGain.gain,
        computeChannelTargetGain('purr', mixerVolumes.purr, raining),
        now,
        ramp
      );
    }
  }

  function stepSynthChord(ctx, nodes) {
    if (!ctx || !nodes || !nodes.synthVoices || ctx.state === 'suspended') {
      return;
    }
    synthChordIndex = (synthChordIndex + 1) % LOFI_CHORDS.length;
    var chord = LOFI_CHORDS[synthChordIndex];
    var now = ctx.currentTime || 0;

    // Gentle lo-fi tape breath dip on chord transitions when setTargetAtTime is supported
    if (
      nodes.synthBreathGain &&
      nodes.synthBreathGain.gain &&
      typeof nodes.synthBreathGain.gain.setTargetAtTime === 'function'
    ) {
      try {
        nodes.synthBreathGain.gain.setTargetAtTime(0.72, now, 0.08);
        nodes.synthBreathGain.gain.setTargetAtTime(1.0, now + 0.14, 0.28);
      } catch (_err) {}
    }

    for (var i = 0; i < nodes.synthVoices.length; i += 1) {
      var voice = nodes.synthVoices[i];
      var baseFreq = chord[voice.chordToneIndex % chord.length];
      var targetFreq = voice.hasDetune ? baseFreq : baseFreq * voice.freqRatio;
      setAudioParam(voice.osc.frequency, targetFreq, now, 0.075);
    }
  }

  function startMixer() {
    if (!sfxEnabled || mixerRunning) {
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
      var hasBiquad = typeof ctx.createBiquadFilter === 'function';

      var mixerBus = ctx.createGain();
      mixerBus.gain.value = 0.0001;
      mixerBus.connect(dest);
      if (typeof mixerBus.gain.linearRampToValueAtTime === 'function') {
        setParamAt(mixerBus.gain, 0.0001, now);
        rampParamLinear(mixerBus.gain, 1.0, now + 0.55);
      } else {
        mixerBus.gain.value = 1.0;
      }

      var sources = [];
      var oscillators = [];

      // ------------------------------------------------------------------
      // Channel 1: Rain (Seamless pink/brown noise -> ~1500Hz low-pass)
      // ------------------------------------------------------------------
      var noiseBuffer = createCozyNoiseBuffer(ctx);
      var rainSource = ctx.createBufferSource();
      rainSource.buffer = noiseBuffer;
      rainSource.loop = true;

      var rainFilter = hasBiquad ? ctx.createBiquadFilter() : null;
      if (rainFilter) {
        rainFilter.type = 'lowpass';
        rainFilter.frequency.value = raining ? 1850 : 1500;
        rainFilter.Q.value = 0.65;
      }

      var rainGain = ctx.createGain();
      rainGain.gain.value = computeChannelTargetGain('rain', mixerVolumes.rain, raining);

      if (rainFilter) {
        rainSource.connect(rainFilter);
        rainFilter.connect(rainGain);
      } else {
        rainSource.connect(rainGain);
      }
      rainGain.connect(mixerBus);
      rainSource.start(now);
      sources.push(rainSource);

      // ------------------------------------------------------------------
      // Channel 2: Campfire (Procedural crackle pops + ~180Hz warm rumble)
      // ------------------------------------------------------------------
      var crackleBuffer = createCampfireCrackleBuffer(ctx);
      var campfireGain = ctx.createGain();
      campfireGain.gain.value = computeChannelTargetGain('campfire', mixerVolumes.campfire, raining);
      campfireGain.connect(mixerBus);

      var crackleSource = ctx.createBufferSource();
      crackleSource.buffer = crackleBuffer;
      crackleSource.loop = true;

      var crackleFilter = hasBiquad ? ctx.createBiquadFilter() : null;
      if (crackleFilter) {
        crackleFilter.type = 'bandpass';
        crackleFilter.frequency.value = 1400;
        crackleFilter.Q.value = 1.4;
      }

      var crackleLayerGain = ctx.createGain();
      crackleLayerGain.gain.value = 0.68;

      if (crackleFilter) {
        crackleSource.connect(crackleFilter);
        crackleFilter.connect(crackleLayerGain);
      } else {
        crackleSource.connect(crackleLayerGain);
      }
      crackleLayerGain.connect(campfireGain);
      crackleSource.start(now);
      sources.push(crackleSource);

      var rumbleSource = ctx.createBufferSource();
      rumbleSource.buffer = noiseBuffer;
      rumbleSource.loop = true;

      var rumbleFilter = hasBiquad ? ctx.createBiquadFilter() : null;
      if (rumbleFilter) {
        rumbleFilter.type = 'lowpass';
        rumbleFilter.frequency.value = 180;
        rumbleFilter.Q.value = 0.8;
      }

      var rumbleLayerGain = ctx.createGain();
      rumbleLayerGain.gain.value = 0.6;

      if (rumbleFilter) {
        rumbleSource.connect(rumbleFilter);
        rumbleFilter.connect(rumbleLayerGain);
      } else {
        rumbleSource.connect(rumbleLayerGain);
      }
      rumbleLayerGain.connect(campfireGain);
      rumbleSource.start(now);
      sources.push(rumbleSource);

      // Gentle flame flicker LFO on campfire rumble filter
      if (rumbleFilter) {
        try {
          var flameLfo = ctx.createOscillator();
          var flameLfoGain = ctx.createGain();
          flameLfo.type = 'sine';
          flameLfo.frequency.value = 0.65;
          flameLfoGain.gain.value = 35;
          flameLfo.connect(flameLfoGain);
          flameLfoGain.connect(rumbleFilter.frequency);
          flameLfo.start(now);
          oscillators.push(flameLfo);
        } catch (_flameErr) {}
      }

      // ------------------------------------------------------------------
      // Channel 3: Synth (Cmaj7 -> Am7 -> Fmaj7 -> G6 detuned pad @ ~480Hz)
      // ------------------------------------------------------------------
      var synthFilter = hasBiquad ? ctx.createBiquadFilter() : null;
      if (synthFilter) {
        synthFilter.type = 'lowpass';
        synthFilter.frequency.value = 480;
        synthFilter.Q.value = 0.7;
      }

      var synthBreathGain = ctx.createGain();
      synthBreathGain.gain.value = 1.0;

      var synthGain = ctx.createGain();
      synthGain.gain.value = computeChannelTargetGain('synth', mixerVolumes.synth, raining);

      if (synthFilter) {
        synthFilter.connect(synthBreathGain);
      }
      synthBreathGain.connect(synthGain);
      synthGain.connect(mixerBus);

      var synthTarget = synthFilter || synthBreathGain;
      var initialChord = LOFI_CHORDS[synthChordIndex % LOFI_CHORDS.length];
      var synthVoices = [];

      for (var c = 0; c < initialChord.length; c += 1) {
        var toneFreq = initialChord[c];

        // Warm sine voice (-5 cents detune)
        var sinOsc = ctx.createOscillator();
        var sinGain = ctx.createGain();
        var sinHasDetune = Boolean(sinOsc.detune && typeof sinOsc.detune === 'object');
        sinOsc.type = 'sine';
        sinOsc.frequency.value = sinHasDetune ? toneFreq : toneFreq * 0.997;
        if (sinHasDetune) {
          sinOsc.detune.value = -5;
        }
        sinGain.gain.value = 0.56;
        sinOsc.connect(sinGain);
        sinGain.connect(synthTarget);
        sinOsc.start(now);
        oscillators.push(sinOsc);
        synthVoices.push({
          osc: sinOsc,
          chordToneIndex: c,
          hasDetune: sinHasDetune,
          freqRatio: 0.997
        });

        // Warm triangle harmonic voice (+6 cents detune)
        var triOsc = ctx.createOscillator();
        var triGain = ctx.createGain();
        var triHasDetune = Boolean(triOsc.detune && typeof triOsc.detune === 'object');
        triOsc.type = 'triangle';
        triOsc.frequency.value = triHasDetune ? toneFreq : toneFreq * 1.0035;
        if (triHasDetune) {
          triOsc.detune.value = 6;
        }
        triGain.gain.value = 0.3;
        triOsc.connect(triGain);
        triGain.connect(synthTarget);
        triOsc.start(now);
        oscillators.push(triOsc);
        synthVoices.push({
          osc: triOsc,
          chordToneIndex: c,
          hasDetune: triHasDetune,
          freqRatio: 1.0035
        });
      }

      if (synthFilter) {
        try {
          var synthLfo = ctx.createOscillator();
          var synthLfoGain = ctx.createGain();
          synthLfo.type = 'sine';
          synthLfo.frequency.value = 0.08;
          synthLfoGain.gain.value = 65;
          synthLfo.connect(synthLfoGain);
          synthLfoGain.connect(synthFilter.frequency);
          synthLfo.start(now);
          oscillators.push(synthLfo);
        } catch (_synthLfoErr) {}
      }

      // ------------------------------------------------------------------
      // Channel 4: Purr (28Hz + 56Hz warm low-pass + 0.28Hz breathing LFO)
      // ------------------------------------------------------------------
      var purrFilter = hasBiquad ? ctx.createBiquadFilter() : null;
      if (purrFilter) {
        purrFilter.type = 'lowpass';
        purrFilter.frequency.value = 160;
        purrFilter.Q.value = 0.8;
      }

      var purrModGain = ctx.createGain();
      purrModGain.gain.value = 0.65;

      var purrGain = ctx.createGain();
      purrGain.gain.value = computeChannelTargetGain('purr', mixerVolumes.purr, raining);

      if (purrFilter) {
        purrFilter.connect(purrModGain);
      }
      purrModGain.connect(purrGain);
      purrGain.connect(mixerBus);

      var purrTarget = purrFilter || purrModGain;

      var purrOsc28 = ctx.createOscillator();
      var purrGain28 = ctx.createGain();
      purrOsc28.type = 'sine';
      purrOsc28.frequency.value = 28;
      purrGain28.gain.value = 0.62;
      purrOsc28.connect(purrGain28);
      purrGain28.connect(purrTarget);
      purrOsc28.start(now);
      oscillators.push(purrOsc28);

      var purrOsc56 = ctx.createOscillator();
      var purrGain56 = ctx.createGain();
      purrOsc56.type = 'triangle';
      purrOsc56.frequency.value = 56;
      purrGain56.gain.value = 0.42;
      purrOsc56.connect(purrGain56);
      purrGain56.connect(purrTarget);
      purrOsc56.start(now);
      oscillators.push(purrOsc56);

      try {
        var purrLfo = ctx.createOscillator();
        var purrLfoGain = ctx.createGain();
        purrLfo.type = 'sine';
        purrLfo.frequency.value = 0.28;
        purrLfoGain.gain.value = 0.32;
        purrLfo.connect(purrLfoGain);
        purrLfoGain.connect(purrModGain.gain);
        purrLfo.start(now);
        oscillators.push(purrLfo);
      } catch (_purrLfoErr) {}

      var nodes = {
        mixerBus: mixerBus,
        sources: sources,
        oscillators: oscillators,
        rainFilter: rainFilter,
        rainGain: rainGain,
        campfireGain: campfireGain,
        synthFilter: synthFilter,
        synthBreathGain: synthBreathGain,
        synthGain: synthGain,
        synthVoices: synthVoices,
        purrFilter: purrFilter,
        purrModGain: purrModGain,
        purrGain: purrGain,
        synthIntervalId: null
      };

      nodes.synthIntervalId = setInterval(function () {
        if (!mixerRunning || mixerNodes !== nodes || !sfxEnabled) {
          return;
        }
        stepSynthChord(audioCtx, nodes);
      }, SYNTH_STEP_MS);

      mixerNodes = nodes;
      mixerRunning = true;
    } catch (_err) {
      mixerRunning = false;
      mixerNodes = null;
    }
  }

  function stopMixer() {
    if (!mixerRunning && !mixerNodes) {
      return;
    }
    var nodes = mixerNodes;
    var ctx = audioCtx;
    mixerRunning = false;
    mixerNodes = null;

    if (!nodes) {
      return;
    }

    if (nodes.synthIntervalId !== null && nodes.synthIntervalId !== undefined) {
      clearInterval(nodes.synthIntervalId);
      nodes.synthIntervalId = null;
    }

    var stopDelayMs = 160;
    if (ctx && nodes.mixerBus && nodes.mixerBus.gain) {
      var now = ctx.currentTime || 0;
      try {
        if (typeof nodes.mixerBus.gain.cancelScheduledValues === 'function') {
          nodes.mixerBus.gain.cancelScheduledValues(now);
        }
        if (typeof nodes.mixerBus.gain.linearRampToValueAtTime === 'function') {
          nodes.mixerBus.gain.setValueAtTime(nodes.mixerBus.gain.value, now);
          nodes.mixerBus.gain.linearRampToValueAtTime(0.0001, now + 0.14);
        } else {
          nodes.mixerBus.gain.value = 0;
        }
      } catch (_err) {
        nodes.mixerBus.gain.value = 0;
      }
    } else {
      stopDelayMs = 0;
    }

    setTimeout(function () {
      if (nodes.sources) {
        for (var i = 0; i < nodes.sources.length; i += 1) {
          try {
            if (nodes.sources[i] && typeof nodes.sources[i].stop === 'function') {
              nodes.sources[i].stop();
            }
          } catch (_e1) {}
        }
      }
      if (nodes.oscillators) {
        for (var j = 0; j < nodes.oscillators.length; j += 1) {
          try {
            if (nodes.oscillators[j] && typeof nodes.oscillators[j].stop === 'function') {
              nodes.oscillators[j].stop();
            }
          } catch (_e2) {}
        }
      }
      try {
        if (nodes.mixerBus && typeof nodes.mixerBus.disconnect === 'function') {
          nodes.mixerBus.disconnect();
        }
      } catch (_e3) {}
    }, stopDelayMs);
  }

  function computeBgmTargetGain(volume) {
    return clampVolume(volume, 0) / 100;
  }

  function ensureBgmGain(ctx) {
    if (!ctx || typeof ctx.createGain !== 'function') {
      return null;
    }
    if (!bgmGain || bgmGainCtx !== ctx) {
      try {
        bgmGain = ctx.createGain();
        bgmGain.gain.value = computeBgmTargetGain(bgmVolume);
        bgmGain.connect(getDestinationNode(ctx));
        bgmGainCtx = ctx;
      } catch (_err) {
        bgmGain = null;
        bgmGainCtx = null;
      }
    }
    return bgmGain;
  }

  function updateBgmVolumeLive(immediate) {
    var clampedVol = clampVolume(bgmVolume, 0);
    if (bgmAudioEl) {
      try {
        bgmAudioEl.volume = clampedVol / 100;
      } catch (_err) {}
    }
    if (audioCtx) {
      var gainNode = ensureBgmGain(audioCtx);
      if (gainNode && gainNode.gain) {
        var now = audioCtx.currentTime || 0;
        setAudioParam(gainNode.gain, computeBgmTargetGain(clampedVol), now, immediate ? 0 : 0.06);
      }
    }
  }

  function getBgmNoiseBuffer(ctx) {
    if (!ctx || typeof ctx.createBuffer !== 'function') {
      return null;
    }
    if (bgmNoiseBuffer && bgmNoiseBufferCtx === ctx) {
      return bgmNoiseBuffer;
    }
    try {
      var sampleRate = ctx.sampleRate || 44100;
      var length = Math.floor(sampleRate * 0.6);
      var buffer = ctx.createBuffer(1, length, sampleRate);
      if (buffer && typeof buffer.getChannelData === 'function') {
        var data = buffer.getChannelData(0);
        var last = 0;
        for (var i = 0; i < length; i += 1) {
          var white = Math.random() * 2 - 1;
          last = (last + 0.08 * white) / 1.08;
          data[i] = Math.max(-0.9, Math.min(0.9, white * 0.65 + last * 0.35));
        }
      }
      bgmNoiseBuffer = buffer;
      bgmNoiseBufferCtx = ctx;
      return buffer;
    } catch (_err) {
      return null;
    }
  }

  function trackBgmNode(node, endTime) {
    if (!node) {
      return;
    }
    bgmActiveNodes.push({ node: node, endTime: endTime || 0 });
    if (bgmActiveNodes.length > 64) {
      bgmActiveNodes.splice(0, bgmActiveNodes.length - 64);
    }
  }

  function pruneBgmNodes(now) {
    if (!bgmActiveNodes.length) {
      return;
    }
    var kept = [];
    for (var i = 0; i < bgmActiveNodes.length; i += 1) {
      if (bgmActiveNodes[i].endTime > now) {
        kept.push(bgmActiveNodes[i]);
      }
    }
    bgmActiveNodes = kept;
  }

  function playEpianoChord(ctx, dest, freqs, startTime, durationSec, peakGain, strumSec) {
    if (!ctx || !dest || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.value = 1150;
        filter.Q.value = 0.6;
        filter.connect(dest);
      }
      var target = filter || dest;
      var strum = typeof strumSec === 'number' ? strumSec : 0.018;

      for (var i = 0; i < freqs.length; i += 1) {
        var freq = freqs[i];
        var t = startTime + i * strum;

        var bodyOsc = ctx.createOscillator();
        var bodyGain = ctx.createGain();
        bodyOsc.type = 'sine';
        setParamAt(bodyOsc.frequency, freq, t);
        setParamAt(bodyGain.gain, 0.0001, t);
        rampParamLinear(bodyGain.gain, peakGain, t + 0.016);
        rampParamExp(bodyGain.gain, Math.max(0.0002, peakGain * 0.42), t + durationSec * 0.58);
        rampParamExp(bodyGain.gain, 0.0001, t + durationSec);
        bodyOsc.connect(bodyGain);
        bodyGain.connect(target);
        bodyOsc.start(t);
        bodyOsc.stop(t + durationSec + 0.02);
        trackBgmNode(bodyOsc, t + durationSec + 0.02);

        var tineOsc = ctx.createOscillator();
        var tineGain = ctx.createGain();
        tineOsc.type = 'triangle';
        setParamAt(tineOsc.frequency, freq * 2, t);
        setParamAt(tineGain.gain, 0.0001, t);
        rampParamLinear(tineGain.gain, peakGain * 0.24, t + 0.006);
        rampParamExp(tineGain.gain, 0.0001, t + 0.13);
        tineOsc.connect(tineGain);
        tineGain.connect(target);
        tineOsc.start(t);
        tineOsc.stop(t + 0.15);
        trackBgmNode(tineOsc, t + 0.15);
      }
    } catch (_err) {}
  }

  function playSubBassNote(ctx, dest, freq, startTime, durationSec, peakGain) {
    if (!ctx || !dest || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.value = 240;
        filter.connect(dest);
      }
      var target = filter || dest;

      var subOsc = ctx.createOscillator();
      var subGain = ctx.createGain();
      subOsc.type = 'sine';
      setParamAt(subOsc.frequency, freq, startTime);
      setParamAt(subGain.gain, 0.0001, startTime);
      rampParamLinear(subGain.gain, peakGain, startTime + 0.018);
      rampParamExp(subGain.gain, 0.0001, startTime + durationSec);
      subOsc.connect(subGain);
      subGain.connect(target);
      subOsc.start(startTime);
      subOsc.stop(startTime + durationSec + 0.02);
      trackBgmNode(subOsc, startTime + durationSec + 0.02);

      var warmOsc = ctx.createOscillator();
      var warmGain = ctx.createGain();
      warmOsc.type = 'triangle';
      setParamAt(warmOsc.frequency, freq, startTime);
      setParamAt(warmGain.gain, 0.0001, startTime);
      rampParamLinear(warmGain.gain, peakGain * 0.25, startTime + 0.015);
      rampParamExp(warmGain.gain, 0.0001, startTime + durationSec * 0.85);
      warmOsc.connect(warmGain);
      warmGain.connect(target);
      warmOsc.start(startTime);
      warmOsc.stop(startTime + durationSec + 0.02);
      trackBgmNode(warmOsc, startTime + durationSec + 0.02);
    } catch (_err) {}
  }

  function playLofiKick(ctx, dest, startTime, peakGain) {
    if (!ctx || !dest || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.value = 250;
        filter.connect(dest);
      }
      var target = filter || dest;

      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      setParamAt(osc.frequency, 115, startTime);
      rampParamExp(osc.frequency, 42, startTime + 0.11);

      setParamAt(gain.gain, 0.0001, startTime);
      rampParamLinear(gain.gain, peakGain, startTime + 0.006);
      rampParamExp(gain.gain, 0.0001, startTime + 0.16);

      osc.connect(gain);
      gain.connect(target);
      osc.start(startTime);
      osc.stop(startTime + 0.18);
      trackBgmNode(osc, startTime + 0.18);
    } catch (_err) {}
  }

  function playBrushedSnare(ctx, dest, startTime, peakGain) {
    if (!ctx || !dest || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var noiseBuffer = getBgmNoiseBuffer(ctx);
      if (noiseBuffer && typeof ctx.createBufferSource === 'function') {
        var src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
        if (filter) {
          filter.type = 'bandpass';
          filter.frequency.value = 1450;
          filter.Q.value = 0.9;
        }
        var gain = ctx.createGain();
        setParamAt(gain.gain, 0.0001, startTime);
        rampParamLinear(gain.gain, peakGain, startTime + 0.008);
        rampParamExp(gain.gain, 0.0001, startTime + 0.13);

        if (filter) {
          src.connect(filter);
          filter.connect(gain);
        } else {
          src.connect(gain);
        }
        gain.connect(dest);
        src.start(startTime);
        src.stop(startTime + 0.15);
        trackBgmNode(src, startTime + 0.15);
      }

      if (typeof ctx.createOscillator === 'function') {
        var bodyOsc = ctx.createOscillator();
        var bodyGain = ctx.createGain();
        bodyOsc.type = 'triangle';
        setParamAt(bodyOsc.frequency, 180, startTime);
        rampParamExp(bodyOsc.frequency, 125, startTime + 0.06);
        setParamAt(bodyGain.gain, 0.0001, startTime);
        rampParamLinear(bodyGain.gain, peakGain * 0.35, startTime + 0.005);
        rampParamExp(bodyGain.gain, 0.0001, startTime + 0.08);
        bodyOsc.connect(bodyGain);
        bodyGain.connect(dest);
        bodyOsc.start(startTime);
        bodyOsc.stop(startTime + 0.09);
        trackBgmNode(bodyOsc, startTime + 0.09);
      }
    } catch (_err) {}
  }

  function playHiHatTick(ctx, dest, startTime, peakGain) {
    if (!ctx || !dest || typeof ctx.createBufferSource !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var noiseBuffer = getBgmNoiseBuffer(ctx);
      if (!noiseBuffer) {
        return;
      }
      var src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'highpass';
        filter.frequency.value = 5400;
        filter.Q.value = 0.8;
      }
      var gain = ctx.createGain();
      setParamAt(gain.gain, 0.0001, startTime);
      rampParamLinear(gain.gain, peakGain, startTime + 0.004);
      rampParamExp(gain.gain, 0.0001, startTime + 0.042);

      if (filter) {
        src.connect(filter);
        filter.connect(gain);
      } else {
        src.connect(gain);
      }
      gain.connect(dest);
      src.start(startTime);
      src.stop(startTime + 0.055);
      trackBgmNode(src, startTime + 0.055);
    } catch (_err) {}
  }

  function playMusicBoxNote(ctx, dest, freq, startTime, durationSec, peakGain) {
    if (!ctx || !dest || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      setParamAt(osc.frequency, freq, startTime);
      setParamAt(gain.gain, 0.0001, startTime);
      rampParamLinear(gain.gain, peakGain, startTime + 0.004);
      rampParamExp(gain.gain, 0.0001, startTime + durationSec);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(startTime);
      osc.stop(startTime + durationSec + 0.02);
      trackBgmNode(osc, startTime + durationSec + 0.02);

      // Bright sparkling harmonic ping
      var pingOsc = ctx.createOscillator();
      var pingGain = ctx.createGain();
      pingOsc.type = 'sine';
      setParamAt(pingOsc.frequency, freq * 2, startTime);
      setParamAt(pingGain.gain, 0.0001, startTime);
      rampParamLinear(pingGain.gain, peakGain * 0.34, startTime + 0.003);
      rampParamExp(pingGain.gain, 0.0001, startTime + 0.12);
      pingOsc.connect(pingGain);
      pingGain.connect(dest);
      pingOsc.start(startTime);
      pingOsc.stop(startTime + 0.14);
      trackBgmNode(pingOsc, startTime + 0.14);
    } catch (_err) {}
  }

  function playSoftPadChord(ctx, dest, freqs, startTime, durationSec, peakGain) {
    if (!ctx || !dest || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.value = 620;
        filter.Q.value = 0.6;
        filter.connect(dest);
      }
      var target = filter || dest;

      for (var i = 0; i < freqs.length; i += 1) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'sine';
        setParamAt(osc.frequency, freqs[i], startTime);
        setParamAt(gain.gain, 0.0001, startTime);
        rampParamLinear(gain.gain, peakGain, startTime + 0.32);
        rampParamLinear(gain.gain, peakGain * 0.72, startTime + durationSec * 0.7);
        rampParamExp(gain.gain, 0.0001, startTime + durationSec);
        osc.connect(gain);
        gain.connect(target);
        osc.start(startTime);
        osc.stop(startTime + durationSec + 0.03);
        trackBgmNode(osc, startTime + durationSec + 0.03);
      }
    } catch (_err) {}
  }

  function playWalkingBassNote(ctx, dest, freq, startTime, durationSec, peakGain) {
    if (!ctx || !dest || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.value = 360;
        filter.Q.value = 0.7;
        filter.connect(dest);
      }
      var target = filter || dest;

      var triOsc = ctx.createOscillator();
      var triGain = ctx.createGain();
      triOsc.type = 'triangle';
      setParamAt(triOsc.frequency, freq, startTime);
      setParamAt(triGain.gain, 0.0001, startTime);
      rampParamLinear(triGain.gain, peakGain * 0.75, startTime + 0.012);
      rampParamExp(triGain.gain, 0.0001, startTime + durationSec);
      triOsc.connect(triGain);
      triGain.connect(target);
      triOsc.start(startTime);
      triOsc.stop(startTime + durationSec + 0.02);
      trackBgmNode(triOsc, startTime + durationSec + 0.02);

      var sinOsc = ctx.createOscillator();
      var sinGain = ctx.createGain();
      sinOsc.type = 'sine';
      setParamAt(sinOsc.frequency, freq, startTime);
      setParamAt(sinGain.gain, 0.0001, startTime);
      rampParamLinear(sinGain.gain, peakGain, startTime + 0.014);
      rampParamExp(sinGain.gain, 0.0001, startTime + durationSec);
      sinOsc.connect(sinGain);
      sinGain.connect(target);
      sinOsc.start(startTime);
      sinOsc.stop(startTime + durationSec + 0.02);
      trackBgmNode(sinOsc, startTime + durationSec + 0.02);
    } catch (_err) {}
  }

  function playJazzBrush(ctx, dest, startTime, durationSec, peakGain) {
    if (!ctx || !dest || typeof ctx.createBufferSource !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var noiseBuffer = getBgmNoiseBuffer(ctx);
      if (!noiseBuffer) {
        return;
      }
      var src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'bandpass';
        filter.frequency.value = 3400;
        filter.Q.value = 0.7;
      }
      var gain = ctx.createGain();
      setParamAt(gain.gain, 0.0001, startTime);
      rampParamLinear(gain.gain, peakGain, startTime + 0.008);
      rampParamExp(gain.gain, 0.0001, startTime + durationSec);

      if (filter) {
        src.connect(filter);
        filter.connect(gain);
      } else {
        src.connect(gain);
      }
      gain.connect(dest);
      src.start(startTime);
      src.stop(startTime + durationSec + 0.02);
      trackBgmNode(src, startTime + durationSec + 0.02);
    } catch (_err) {}
  }

  function playFluteNote(ctx, dest, freq, startTime, durationSec, peakGain) {
    if (!ctx || !dest || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.value = 1350;
        filter.Q.value = 0.6;
        filter.connect(dest);
      }
      var target = filter || dest;

      var triOsc = ctx.createOscillator();
      var triGain = ctx.createGain();
      triOsc.type = 'triangle';
      setParamAt(triOsc.frequency, freq, startTime);
      setParamAt(triGain.gain, 0.0001, startTime);
      rampParamLinear(triGain.gain, peakGain, startTime + 0.032);
      rampParamLinear(triGain.gain, peakGain * 0.8, startTime + durationSec * 0.72);
      rampParamExp(triGain.gain, 0.0001, startTime + durationSec);
      triOsc.connect(triGain);
      triGain.connect(target);
      triOsc.start(startTime);
      triOsc.stop(startTime + durationSec + 0.02);
      trackBgmNode(triOsc, startTime + durationSec + 0.02);

      var pulseOsc = ctx.createOscillator();
      var pulseGain = ctx.createGain();
      pulseOsc.type = 'square';
      setParamAt(pulseOsc.frequency, freq, startTime);
      setParamAt(pulseGain.gain, 0.0001, startTime);
      rampParamLinear(pulseGain.gain, peakGain * 0.16, startTime + 0.028);
      rampParamExp(pulseGain.gain, 0.0001, startTime + durationSec * 0.9);
      pulseOsc.connect(pulseGain);
      pulseGain.connect(target);
      pulseOsc.start(startTime);
      pulseOsc.stop(startTime + durationSec + 0.02);
      trackBgmNode(pulseOsc, startTime + durationSec + 0.02);
    } catch (_err) {}
  }

  function playHarpPluck(ctx, dest, freq, startTime, durationSec, peakGain) {
    if (!ctx || !dest || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return;
    }
    try {
      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.value = 1500;
        filter.connect(dest);
      }
      var target = filter || dest;

      var triOsc = ctx.createOscillator();
      var triGain = ctx.createGain();
      triOsc.type = 'triangle';
      setParamAt(triOsc.frequency, freq, startTime);
      setParamAt(triGain.gain, 0.0001, startTime);
      rampParamLinear(triGain.gain, peakGain, startTime + 0.006);
      rampParamExp(triGain.gain, 0.0001, startTime + durationSec);
      triOsc.connect(triGain);
      triGain.connect(target);
      triOsc.start(startTime);
      triOsc.stop(startTime + durationSec + 0.02);
      trackBgmNode(triOsc, startTime + durationSec + 0.02);
    } catch (_err) {}
  }

  function renderBobaBeatsStep(ctx, dest, step) {
    var chords = [
      { notes: [261.63, 329.63, 392.0, 493.88], bass: 65.41, fifth: 98.0 },   // Cmaj7
      { notes: [220.0, 261.63, 329.63, 392.0], bass: 55.0, fifth: 82.41 },    // Am7
      { notes: [174.61, 220.0, 261.63, 329.63], bass: 87.31, fifth: 65.41 },  // Fmaj7
      { notes: [196.0, 246.94, 293.66, 329.63], bass: 98.0, fifth: 73.42 }    // G6
    ];
    var melMap = {
      2: 659.25,
      6: 783.99,
      10: 523.25,
      14: 659.25,
      18: 440.0,
      22: 523.25,
      26: 587.33,
      30: 659.25
    };
    var s = step % 32;
    var bar = Math.floor(s / 8);
    var barStep = s % 8;
    var chord = chords[bar];
    var now = (ctx.currentTime || 0) + 0.015;
    var swing = barStep % 2 === 1 ? 0.022 : 0;
    var t = now + swing;

    if (barStep === 0) {
      playEpianoChord(ctx, dest, chord.notes, t, 1.85, 0.052, 0.02);
      playSubBassNote(ctx, dest, chord.bass, t, 0.95, 0.11);
      playLofiKick(ctx, dest, t, 0.15);
    } else if (barStep === 3) {
      playSubBassNote(ctx, dest, chord.bass, t, 0.45, 0.075);
      playLofiKick(ctx, dest, t, 0.12);
    } else if (barStep === 4) {
      playSubBassNote(ctx, dest, chord.fifth, t, 0.65, 0.085);
      if (bar % 2 === 0) {
        playLofiKick(ctx, dest, t, 0.125);
      }
    } else if (barStep === 5) {
      playEpianoChord(ctx, dest, chord.notes, t, 0.95, 0.036, 0.012);
    }

    if (barStep === 2 || barStep === 6) {
      playBrushedSnare(ctx, dest, t, 0.042);
    }

    playHiHatTick(ctx, dest, t, barStep % 2 === 0 ? 0.022 : 0.012);

    if (melMap[s]) {
      playEpianoChord(ctx, dest, [melMap[s]], t, 0.72, 0.032, 0);
    }
  }

  function renderStarlightBoxStep(ctx, dest, step) {
    var bars = [
      { pad: [261.63, 329.63, 392.0], arp: [261.63, 392.0, 493.88, 392.0, 329.63, 392.0, 493.88, 329.63] },  // Cmaj7
      { pad: [246.94, 329.63, 392.0], arp: [329.63, 392.0, 493.88, 392.0, 293.66, 392.0, 493.88, 293.66] },  // Em7
      { pad: [174.61, 220.0, 261.63], arp: [349.23, 440.0, 523.25, 440.0, 329.63, 440.0, 523.25, 329.63] },  // Fmaj7
      { pad: [196.0, 246.94, 293.66], arp: [392.0, 493.88, 587.33, 493.88, 329.63, 493.88, 587.33, 392.0] }   // G6
    ];
    var lullaby = {
      0: 659.25,
      3: 783.99,
      6: 987.77,
      8: 880.0,
      11: 783.99,
      14: 659.25,
      16: 698.46,
      19: 659.25,
      22: 587.33,
      24: 587.33,
      28: 523.25
    };
    var s = step % 32;
    var bar = Math.floor(s / 8);
    var barStep = s % 8;
    var cfg = bars[bar];
    var now = (ctx.currentTime || 0) + 0.015;

    if (barStep === 0) {
      playSoftPadChord(ctx, dest, cfg.pad, now, 2.65, 0.032);
    }

    playMusicBoxNote(ctx, dest, cfg.arp[barStep], now, 0.72, 0.052);

    if (lullaby[s]) {
      playMusicBoxNote(ctx, dest, lullaby[s], now + 0.008, 0.95, 0.068);
    }
  }

  function renderCatJazzStep(ctx, dest, step) {
    var bars = [
      // Dm7
      { chord: [293.66, 349.23, 440.0, 523.25], walk: [73.42, 87.31, 98.0, 103.83] },
      // G7 (G9 voicing)
      { chord: [246.94, 293.66, 349.23, 440.0], walk: [98.0, 123.47, 146.83, 138.59] },
      // Cmaj7
      { chord: [261.63, 329.63, 392.0, 493.88], walk: [65.41, 82.41, 98.0, 123.47] },
      // A7
      { chord: [220.0, 277.18, 329.63, 392.0], walk: [55.0, 69.3, 82.41, 77.78] }
    ];
    var jazzMel = {
      1: 698.46,
      4: 659.25,
      7: 587.33,
      10: 493.88,
      13: 587.33,
      16: 659.25,
      19: 783.99,
      22: 659.25,
      25: 554.37,
      28: 440.0
    };
    var s = step % 32;
    var bar = Math.floor(s / 8);
    var barStep = s % 8;
    var cfg = bars[bar];
    var now = (ctx.currentTime || 0) + 0.015;
    var swing = barStep % 2 === 1 ? 0.032 : 0;
    var t = now + swing;

    if (barStep % 2 === 0) {
      playWalkingBassNote(ctx, dest, cfg.walk[barStep / 2], t, 0.54, 0.11);
    }

    if (barStep === 0) {
      playEpianoChord(ctx, dest, cfg.chord, t, 0.72, 0.052, 0.015);
      playLofiKick(ctx, dest, t, 0.085);
    } else if (barStep === 3) {
      playEpianoChord(ctx, dest, cfg.chord, t, 0.48, 0.042, 0.01);
    } else if (barStep === 6) {
      playEpianoChord(ctx, dest, cfg.chord, t, 0.44, 0.038, 0.01);
    }

    if (barStep === 0 || barStep === 2 || barStep === 3 || barStep === 4 || barStep === 6 || barStep === 7) {
      playJazzBrush(ctx, dest, t, barStep === 2 || barStep === 6 ? 0.11 : 0.075, barStep === 2 || barStep === 6 ? 0.028 : 0.018);
    }
    if (barStep === 2 || barStep === 6) {
      playBrushedSnare(ctx, dest, t, 0.025);
    }

    if (jazzMel[s]) {
      playEpianoChord(ctx, dest, [jazzMel[s]], t, 0.65, 0.04, 0);
    }
  }

  function renderRpgTownStep(ctx, dest, step) {
    var bars = [
      { arp: [261.63, 329.63, 392.0, 523.25], bass: 130.81 }, // C
      { arp: [246.94, 293.66, 392.0, 493.88], bass: 123.47 }, // G/B
      { arp: [220.0, 261.63, 329.63, 440.0], bass: 110.0 },   // Am
      { arp: [164.81, 246.94, 329.63, 392.0], bass: 82.41 },  // Em
      { arp: [174.61, 220.0, 261.63, 349.23], bass: 87.31 },  // F
      { arp: [164.81, 261.63, 329.63, 392.0], bass: 82.41 },  // C/E
      { arp: [146.83, 220.0, 261.63, 349.23], bass: 73.42 },  // Dm7
      { arp: [196.0, 246.94, 293.66, 392.0], bass: 98.0 }     // G
    ];
    var arpOrder = [0, 1, 2, 3, 2, 1, 2, 3];
    var fluteMap = {
      0: { f: 659.25, d: 0.56 },  // E5
      2: { f: 783.99, d: 0.56 },  // G5
      4: { f: 880.0, d: 0.56 },   // A5
      6: { f: 783.99, d: 0.56 },  // G5
      8: { f: 587.33, d: 0.56 },  // D5
      10: { f: 698.46, d: 0.56 }, // F5
      12: { f: 659.25, d: 0.85 }, // E5
      16: { f: 523.25, d: 0.56 }, // C5
      18: { f: 659.25, d: 0.56 }, // E5
      20: { f: 783.99, d: 0.56 }, // G5
      22: { f: 659.25, d: 0.56 }, // E5
      24: { f: 493.88, d: 0.56 }, // B4
      26: { f: 587.33, d: 0.56 }, // D5
      28: { f: 659.25, d: 0.85 }, // E5
      32: { f: 698.46, d: 0.56 }, // F5
      34: { f: 659.25, d: 0.56 }, // E5
      36: { f: 587.33, d: 0.56 }, // D5
      38: { f: 523.25, d: 0.56 }, // C5
      40: { f: 659.25, d: 0.56 }, // E5
      42: { f: 587.33, d: 0.56 }, // D5
      44: { f: 523.25, d: 0.85 }, // C5
      48: { f: 587.33, d: 0.56 }, // D5
      50: { f: 659.25, d: 0.56 }, // E5
      52: { f: 698.46, d: 0.56 }, // F5
      54: { f: 659.25, d: 0.56 }, // E5
      56: { f: 587.33, d: 1.05 }, // D5
      60: { f: 783.99, d: 0.85 }  // G5
    };
    var s = step % 64;
    var bar = Math.floor(s / 8);
    var barStep = s % 8;
    var cfg = bars[bar];
    var now = (ctx.currentTime || 0) + 0.015;

    var harpFreq = cfg.arp[arpOrder[barStep]];
    playHarpPluck(ctx, dest, harpFreq, now, 0.48, 0.044);

    if (barStep === 0 || barStep === 4) {
      playSubBassNote(ctx, dest, cfg.bass, now, 0.85, 0.062);
    }

    if (fluteMap[s]) {
      playFluteNote(ctx, dest, fluteMap[s].f, now, fluteMap[s].d, 0.058);
    }
  }

  function renderBgmStep(ctx, dest, synthKey, step) {
    if (!ctx || !dest || ctx.state === 'suspended') {
      return;
    }
    pruneBgmNodes(ctx.currentTime || 0);
    switch (synthKey) {
      case 'starlight_box':
        renderStarlightBoxStep(ctx, dest, step);
        break;
      case 'cat_jazz':
        renderCatJazzStep(ctx, dest, step);
        break;
      case 'rpg_town':
        renderRpgTownStep(ctx, dest, step);
        break;
      case 'boba_beats':
      default:
        renderBobaBeatsStep(ctx, dest, step);
        break;
    }
  }

  function clearBgmSynthOnly() {
    if (bgmSequencerTimerId !== null) {
      clearInterval(bgmSequencerTimerId);
      bgmSequencerTimerId = null;
    }
    bgmSynthRunning = false;
    bgmActiveSynthKey = null;

    var oldBus = bgmTrackBus;
    var oldNodes = bgmActiveNodes.slice();
    var ctx = audioCtx;
    bgmTrackBus = null;
    bgmActiveNodes = [];

    if (oldBus && ctx && oldBus.gain) {
      var now = ctx.currentTime || 0;
      try {
        if (typeof oldBus.gain.cancelScheduledValues === 'function') {
          oldBus.gain.cancelScheduledValues(now);
        }
        if (typeof oldBus.gain.linearRampToValueAtTime === 'function') {
          oldBus.gain.setValueAtTime(oldBus.gain.value, now);
          oldBus.gain.linearRampToValueAtTime(0.0001, now + 0.1);
        } else {
          oldBus.gain.value = 0;
        }
      } catch (_err) {
        oldBus.gain.value = 0;
      }

      var cleanupTimer = setTimeout(function () {
        for (var i = 0; i < oldNodes.length; i += 1) {
          try {
            if (oldNodes[i] && oldNodes[i].node && typeof oldNodes[i].node.stop === 'function') {
              oldNodes[i].node.stop();
            }
          } catch (_e1) {}
        }
        try {
          if (typeof oldBus.disconnect === 'function') {
            oldBus.disconnect();
          }
        } catch (_e2) {}
      }, 120);
      if (cleanupTimer && typeof cleanupTimer.unref === 'function') {
        cleanupTimer.unref();
      }
    } else if (oldBus && typeof oldBus.disconnect === 'function') {
      try {
        oldBus.disconnect();
      } catch (_e3) {}
    }
  }

  function clearRadioWatchdog() {
    if (bgmRadioWatchdogId !== null) {
      clearTimeout(bgmRadioWatchdogId);
      bgmRadioWatchdogId = null;
    }
  }

  function teardownRadioAudio() {
    var audio = bgmAudioEl;
    bgmAudioEl = null;
    if (!audio) {
      return;
    }
    try {
      if (audio._bibiListeners && typeof audio.removeEventListener === 'function') {
        audio.removeEventListener('playing', audio._bibiListeners.onLive);
        audio.removeEventListener('canplay', audio._bibiListeners.onLive);
        audio.removeEventListener('error', audio._bibiListeners.onFail);
        audio.removeEventListener('stalled', audio._bibiListeners.onFail);
      }
      audio._bibiListeners = null;
      audio.onplaying = null;
      audio.oncanplay = null;
      audio.onerror = null;
      audio.onstalled = null;
      if (typeof audio.pause === 'function') {
        audio.pause();
      }
      audio.src = '';
      if (typeof audio.load === 'function') {
        audio.load();
      }
    } catch (_err) {}
  }

  function clearRadioOnly() {
    clearRadioWatchdog();
    teardownRadioAudio();
    bgmIsRadioLive = false;
    bgmRadioOfflineFallback = false;
  }

  function stopBgmPlayback() {
    bgmSessionToken += 1;
    clearRadioOnly();
    clearBgmSynthOnly();
  }

  function startBgmSynth(synthKey, sessionToken) {
    if (!bgmPlaying || !sfxEnabled || sessionToken !== bgmSessionToken) {
      return;
    }
    var ctx = ensureAudioContext();
    if (!ctx || ctx.state === 'suspended') {
      return;
    }
    var masterBgm = ensureBgmGain(ctx);
    if (!masterBgm || typeof ctx.createGain !== 'function') {
      return;
    }

    clearBgmSynthOnly();

    var cfg = getBgmTrackConfig(synthKey) || BGM_TRACKS[0];
    var stepMs = cfg.stepMs || 395;

    try {
      var bus = ctx.createGain();
      bus.gain.value = 1.0;
      bus.connect(masterBgm);
      bgmTrackBus = bus;
      bgmActiveSynthKey = synthKey;
      bgmSynthRunning = true;
      bgmStepIndex = 0;

      updateBgmVolumeLive(true);
      renderBgmStep(ctx, bus, synthKey, bgmStepIndex);
      bgmStepIndex += 1;

      bgmSequencerTimerId = setInterval(function () {
        if (!bgmPlaying || !sfxEnabled || !bgmSynthRunning || sessionToken !== bgmSessionToken || bgmTrackBus !== bus) {
          return;
        }
        renderBgmStep(audioCtx, bus, synthKey, bgmStepIndex);
        bgmStepIndex += 1;
      }, stepMs);
      if (bgmSequencerTimerId && typeof bgmSequencerTimerId.unref === 'function') {
        bgmSequencerTimerId.unref();
      }
    } catch (_err) {
      bgmSynthRunning = false;
      bgmActiveSynthKey = null;
      bgmTrackBus = null;
    }
  }

  function activateRadioOfflineFallback(sessionToken) {
    if (sessionToken !== bgmSessionToken || !bgmPlaying || bgmTrackId !== 'online_radio') {
      return;
    }
    clearRadioWatchdog();
    teardownRadioAudio();
    bgmIsRadioLive = false;
    bgmRadioOfflineFallback = true;
    startBgmSynth('boba_beats', sessionToken);
    if (!suppressBgmDispatch) {
      dispatchBgmChangeEvent();
    }
  }

  function tryRadioStreamAtIndex(urlIndex, sessionToken) {
    if (sessionToken !== bgmSessionToken || !bgmPlaying || bgmTrackId !== 'online_radio') {
      return;
    }
    var AudioCtor =
      (typeof global.Audio === 'function' && global.Audio) ||
      (typeof Audio === 'function' && Audio) ||
      null;
    if (!AudioCtor || urlIndex >= RADIO_STREAM_URLS.length) {
      activateRadioOfflineFallback(sessionToken);
      return;
    }

    try {
      var audio = new AudioCtor();
      audio.crossOrigin = 'anonymous';
      audio.preload = 'none';
      audio.volume = clampVolume(bgmVolume, 0) / 100;
      audio.src = RADIO_STREAM_URLS[urlIndex];
      bgmAudioEl = audio;

      var settled = false;
      var onLive = function () {
        if (
          sessionToken !== bgmSessionToken ||
          !bgmPlaying ||
          bgmTrackId !== 'online_radio' ||
          bgmAudioEl !== audio
        ) {
          return;
        }
        clearRadioWatchdog();
        if (!bgmIsRadioLive || bgmRadioOfflineFallback) {
          bgmIsRadioLive = true;
          bgmRadioOfflineFallback = false;
          dispatchBgmChangeEvent();
        }
      };

      var onFail = function () {
        if (settled) {
          return;
        }
        settled = true;
        if (
          sessionToken !== bgmSessionToken ||
          !bgmPlaying ||
          bgmTrackId !== 'online_radio' ||
          bgmAudioEl !== audio
        ) {
          return;
        }
        bgmIsRadioLive = false;
        teardownRadioAudio();
        if (urlIndex + 1 < RADIO_STREAM_URLS.length) {
          tryRadioStreamAtIndex(urlIndex + 1, sessionToken);
        } else {
          activateRadioOfflineFallback(sessionToken);
        }
      };

      audio._bibiListeners = { onLive: onLive, onFail: onFail };
      if (typeof audio.addEventListener === 'function') {
        audio.addEventListener('playing', onLive);
        audio.addEventListener('canplay', onLive);
        audio.addEventListener('error', onFail);
        audio.addEventListener('stalled', onFail);
      } else {
        audio.onplaying = onLive;
        audio.oncanplay = onLive;
        audio.onerror = onFail;
        audio.onstalled = onFail;
      }

      if (typeof audio.play === 'function') {
        var playResult = audio.play();
        if (playResult && typeof playResult.then === 'function') {
          playResult.then(
            function () {},
            function () {
              onFail();
            }
          );
        }
      }
    } catch (_err) {
      activateRadioOfflineFallback(sessionToken);
    }
  }

  function startOnlineRadio(sessionToken) {
    if (sessionToken !== bgmSessionToken || !bgmPlaying || !sfxEnabled || bgmTrackId !== 'online_radio') {
      return;
    }

    var AudioCtor =
      (typeof global.Audio === 'function' && global.Audio) ||
      (typeof Audio === 'function' && Audio) ||
      null;
    var isOffline =
      typeof global.navigator !== 'undefined' &&
      global.navigator &&
      global.navigator.onLine === false;

    if (!AudioCtor || isOffline) {
      activateRadioOfflineFallback(sessionToken);
      return;
    }

    clearRadioWatchdog();
    bgmRadioWatchdogId = setTimeout(function () {
      bgmRadioWatchdogId = null;
      if (
        sessionToken === bgmSessionToken &&
        bgmPlaying &&
        bgmTrackId === 'online_radio' &&
        !bgmIsRadioLive
      ) {
        activateRadioOfflineFallback(sessionToken);
      }
    }, RADIO_CONNECT_TIMEOUT_MS);
    if (bgmRadioWatchdogId && typeof bgmRadioWatchdogId.unref === 'function') {
      bgmRadioWatchdogId.unref();
    }

    tryRadioStreamAtIndex(0, sessionToken);
  }

  function startBgmPlayback() {
    bgmSessionToken += 1;
    var token = bgmSessionToken;
    clearRadioOnly();
    clearBgmSynthOnly();

    if (!bgmPlaying || !sfxEnabled) {
      return;
    }

    if (bgmTrackId === 'online_radio') {
      startOnlineRadio(token);
    } else {
      startBgmSynth(bgmTrackId, token);
    }
  }

  function ensureBgmPlaybackIfNeeded() {
    if (!bgmPlaying || !sfxEnabled) {
      return;
    }
    if (bgmTrackId === 'online_radio') {
      if (bgmRadioOfflineFallback && !bgmSynthRunning) {
        startBgmSynth('boba_beats', bgmSessionToken);
      }
      return;
    }
    if (!bgmSynthRunning || bgmActiveSynthKey !== bgmTrackId) {
      startBgmSynth(bgmTrackId, bgmSessionToken);
    }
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
            if (sfxEnabled && !mixerRunning) {
              startMixer();
            }
            if (sfxEnabled && bgmPlaying) {
              ensureBgmPlaybackIfNeeded();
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

    if (sfxEnabled && !mixerRunning) {
      startMixer();
    }
    if (sfxEnabled && bgmPlaying) {
      ensureBgmPlaybackIfNeeded();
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

  function runSfx(renderFn) {
    if (!sfxEnabled) {
      return;
    }
    var ctx = ensureAudioContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === 'suspended') {
      unlockAudio().then(function (resumedCtx) {
        if (sfxEnabled && resumedCtx && resumedCtx.state !== 'suspended') {
          renderFn(resumedCtx);
        }
      });
      return;
    }
    hasUserGesture = true;
    if (!mixerRunning) {
      startMixer();
    }
    renderFn(ctx);
  }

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
      setParamAt(triOsc.frequency, freq, now);

      setParamAt(triGain.gain, 0.0001, now);
      rampParamLinear(triGain.gain, 0.06, now + 0.006);
      rampParamExp(triGain.gain, 0.0001, now + BLIP_DURATION_SEC);

      triOsc.connect(triGain);
      triGain.connect(target);

      // Subtle square harmonic layer for authentic 16-bit RPG character texture
      var sqOsc = ctx.createOscillator();
      var sqGain = ctx.createGain();
      sqOsc.type = 'square';
      setParamAt(sqOsc.frequency, freq, now);

      setParamAt(sqGain.gain, 0.0001, now);
      rampParamLinear(sqGain.gain, 0.015, now + 0.005);
      rampParamExp(sqGain.gain, 0.0001, now + BLIP_DURATION_SEC - 0.004);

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
      setParamAt(osc1.frequency, 520, now);
      rampParamExp(osc1.frequency, 780, now + 0.07);
      rampParamExp(osc1.frequency, 700, now + 0.11);

      setParamAt(gain1.gain, 0.0001, now);
      rampParamLinear(gain1.gain, 0.075, now + 0.015);
      rampParamExp(gain1.gain, 0.0001, now + 0.115);

      osc1.connect(gain1);
      gain1.connect(dest);
      osc1.start(now);
      osc1.stop(now + 0.125);

      // Note 2: playful follow-up meow glide (640Hz -> 780Hz -> 620Hz)
      var t2 = now + 0.105;
      var osc2 = ctx.createOscillator();
      var gain2 = ctx.createGain();
      osc2.type = 'triangle';
      setParamAt(osc2.frequency, 640, t2);
      rampParamExp(osc2.frequency, 780, t2 + 0.055);
      rampParamExp(osc2.frequency, 620, t2 + 0.15);

      setParamAt(gain2.gain, 0.0001, t2);
      rampParamLinear(gain2.gain, 0.07, t2 + 0.02);
      rampParamExp(gain2.gain, 0.0001, t2 + 0.16);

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
    runSfx(renderMascotChirp);
  }

  function renderMenuSelect(ctx) {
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

      // Tone 1: crisp 520Hz triangle cursor chirp (~30ms)
      var osc1 = ctx.createOscillator();
      var gain1 = ctx.createGain();
      osc1.type = 'triangle';
      setParamAt(osc1.frequency, 520, now);

      setParamAt(gain1.gain, 0.0001, now);
      rampParamLinear(gain1.gain, 0.05, now + 0.005);
      rampParamExp(gain1.gain, 0.0001, now + 0.032);

      osc1.connect(gain1);
      gain1.connect(dest);
      osc1.start(now);
      osc1.stop(now + 0.035);

      // Tone 2: crisp 780Hz triangle cursor chirp (~37ms, total ~65ms)
      var t2 = now + 0.028;
      var osc2 = ctx.createOscillator();
      var gain2 = ctx.createGain();
      osc2.type = 'triangle';
      setParamAt(osc2.frequency, 780, t2);

      setParamAt(gain2.gain, 0.0001, t2);
      rampParamLinear(gain2.gain, 0.055, t2 + 0.005);
      rampParamExp(gain2.gain, 0.0001, now + 0.065);

      osc2.connect(gain2);
      gain2.connect(dest);
      osc2.start(t2);
      osc2.stop(now + 0.068);
    } catch (_err) {
      // Ignore synthesis errors
    }
  }

  /**
   * Synthesizes a crisp 2-tone 16-bit RPG menu cursor chirp (~65ms).
   */
  function playMenuSelect() {
    runSfx(renderMenuSelect);
  }

  function renderQuestComplete(ctx) {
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

      var filter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.value = 1800;
        filter.connect(dest);
      }
      var target = filter || dest;

      var notes = [
        { freq: 523.25, offset: 0.0, dur: 0.11, peak: 0.065 },   // C5
        { freq: 659.25, offset: 0.085, dur: 0.11, peak: 0.065 }, // E5
        { freq: 783.99, offset: 0.17, dur: 0.11, peak: 0.068 },  // G5
        { freq: 1046.5, offset: 0.255, dur: 0.36, peak: 0.075 }  // C6
      ];

      for (var i = 0; i < notes.length; i += 1) {
        var n = notes[i];
        var t = now + n.offset;

        var triOsc = ctx.createOscillator();
        var triGain = ctx.createGain();
        triOsc.type = 'triangle';
        setParamAt(triOsc.frequency, n.freq, t);
        setParamAt(triGain.gain, 0.0001, t);
        rampParamLinear(triGain.gain, n.peak, t + 0.008);
        rampParamExp(triGain.gain, 0.0001, t + n.dur);
        triOsc.connect(triGain);
        triGain.connect(target);
        triOsc.start(t);
        triOsc.stop(t + n.dur + 0.01);

        var sqOsc = ctx.createOscillator();
        var sqGain = ctx.createGain();
        sqOsc.type = 'square';
        setParamAt(sqOsc.frequency, n.freq, t);
        setParamAt(sqGain.gain, 0.0001, t);
        rampParamLinear(sqGain.gain, n.peak * 0.2, t + 0.006);
        rampParamExp(sqGain.gain, 0.0001, t + n.dur * 0.85);
        sqOsc.connect(sqGain);
        sqGain.connect(target);
        sqOsc.start(t);
        sqOsc.stop(t + n.dur + 0.01);
      }
    } catch (_err) {
      // Ignore synthesis errors
    }
  }

  /**
   * Synthesizes a joyful 4-note 16-bit RPG arpeggio (C5 -> E5 -> G5 -> C6).
   */
  function playQuestComplete() {
    runSfx(renderQuestComplete);
  }

  function renderTimerAlarm(ctx) {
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

      var chimes = [
        { freq: 783.99, offset: 0.0, dur: 0.36 },  // G5
        { freq: 659.25, offset: 0.22, dur: 0.36 }, // E5
        { freq: 1046.5, offset: 0.44, dur: 0.62 }  // C6
      ];

      for (var i = 0; i < chimes.length; i += 1) {
        var c = chimes[i];
        var t = now + c.offset;

        // Warm sine bell body
        var sinOsc = ctx.createOscillator();
        var sinGain = ctx.createGain();
        sinOsc.type = 'sine';
        setParamAt(sinOsc.frequency, c.freq, t);
        setParamAt(sinGain.gain, 0.0001, t);
        rampParamLinear(sinGain.gain, 0.06, t + 0.014);
        rampParamExp(sinGain.gain, 0.0001, t + c.dur);
        sinOsc.connect(sinGain);
        sinGain.connect(dest);
        sinOsc.start(t);
        sinOsc.stop(t + c.dur + 0.015);

        // Soft 16-bit triangle shimmer blend
        var triOsc = ctx.createOscillator();
        var triGain = ctx.createGain();
        triOsc.type = 'triangle';
        setParamAt(triOsc.frequency, c.freq, t);
        setParamAt(triGain.gain, 0.0001, t);
        rampParamLinear(triGain.gain, 0.028, t + 0.012);
        rampParamExp(triGain.gain, 0.0001, t + c.dur * 0.9);
        triOsc.connect(triGain);
        triGain.connect(dest);
        triOsc.start(t);
        triOsc.stop(t + c.dur + 0.015);
      }
    } catch (_err) {
      // Ignore synthesis errors
    }
  }

  /**
   * Synthesizes a warm cozy 3-chime 16-bit notification bell (G5 -> E5 -> C6).
   */
  function playTimerAlarm() {
    runSfx(renderTimerAlarm);
  }

  function renderPurrBurst(ctx) {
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

      // 1. Warm 28Hz purr rumble filtered for cozy resonance
      var purrFilter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      if (purrFilter) {
        purrFilter.type = 'lowpass';
        purrFilter.frequency.value = 150;
        purrFilter.connect(dest);
      }
      var purrTarget = purrFilter || dest;

      var rumbleOsc = ctx.createOscillator();
      var rumbleGain = ctx.createGain();
      rumbleOsc.type = 'triangle';
      setParamAt(rumbleOsc.frequency, 28, now);
      setParamAt(rumbleGain.gain, 0.0001, now);
      rampParamLinear(rumbleGain.gain, 0.095, now + 0.06);
      rampParamLinear(rumbleGain.gain, 0.075, now + 0.24);
      rampParamExp(rumbleGain.gain, 0.0001, now + 0.44);
      rumbleOsc.connect(rumbleGain);
      rumbleGain.connect(purrTarget);
      rumbleOsc.start(now);
      rumbleOsc.stop(now + 0.46);

      // 2. Happy cat trill chirp (540Hz -> 720Hz)
      var chirpStart = now + 0.05;
      var chirpOsc = ctx.createOscillator();
      var chirpGain = ctx.createGain();
      chirpOsc.type = 'triangle';
      setParamAt(chirpOsc.frequency, 540, chirpStart);
      rampParamExp(chirpOsc.frequency, 720, chirpStart + 0.11);
      rampParamExp(chirpOsc.frequency, 660, chirpStart + 0.18);

      setParamAt(chirpGain.gain, 0.0001, chirpStart);
      rampParamLinear(chirpGain.gain, 0.065, chirpStart + 0.018);
      rampParamExp(chirpGain.gain, 0.0001, chirpStart + 0.19);

      // Subtle trill flutter LFO on chirp pitch
      try {
        var trillLfo = ctx.createOscillator();
        var trillDepth = ctx.createGain();
        trillLfo.type = 'sine';
        trillLfo.frequency.value = 22;
        trillDepth.gain.value = 16;
        trillLfo.connect(trillDepth);
        trillDepth.connect(chirpOsc.frequency);
        trillLfo.start(chirpStart);
        trillLfo.stop(chirpStart + 0.2);
      } catch (_trillErr) {}

      chirpOsc.connect(chirpGain);
      chirpGain.connect(dest);
      chirpOsc.start(chirpStart);
      chirpOsc.stop(chirpStart + 0.2);
    } catch (_err) {
      // Ignore synthesis errors
    }
  }

  /**
   * Synthesizes a warm purring rumble (28Hz) + happy cat trill (540Hz -> 720Hz).
   */
  function playPurrBurst() {
    runSfx(renderPurrBurst);
  }

  /**
   * Explicitly enables or disables SFX and the procedural mixer, persists to localStorage,
   * and dispatches a `bibi:sfx-change` CustomEvent.
   * @param {boolean} enabled
   * @returns {boolean}
   */
  function setSfxEnabled(enabled) {
    sfxEnabled = Boolean(enabled);
    saveSfxSetting(sfxEnabled);

    if (sfxEnabled) {
      unlockAudio();
      if (audioCtx && audioCtx.state !== 'suspended') {
        if (!mixerRunning) {
          startMixer();
        } else {
          updateMixerGains(false);
        }
      }
    } else {
      stopMixer();
      bgmPlaying = false;
      stopBgmPlayback();
      dispatchBgmChangeEvent();
    }

    dispatchSfxChangeEvent(sfxEnabled);
    return sfxEnabled;
  }

  /**
   * Toggles SFX/ambient audio state, persists to localStorage, and returns the new boolean.
   * @returns {boolean}
   */
  function toggleSfx() {
    hasUserGesture = true;
    return setSfxEnabled(!sfxEnabled);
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
   * Preserves the user's configured rain slider value while subtly boosting rain sheen.
   * @param {boolean} isRaining
   */
  function setAmbientRain(isRaining) {
    ambientRainActive = Boolean(isRaining);
    if (sfxEnabled && mixerRunning && mixerNodes && audioCtx) {
      applyRainMix(audioCtx, mixerNodes, ambientRainActive, false);
    }
  }

  /**
   * Returns a shallow copy of current Lo-Fi mixer channel volumes (0..100).
   * @returns {{ rain: number, campfire: number, synth: number, purr: number }}
   */
  function getMixerVolumes() {
    return cloneVolumes(mixerVolumes);
  }

  /**
   * Sets a mixer channel ('rain' | 'campfire' | 'synth' | 'purr') volume (0..100),
   * persists to localStorage, auto-enables SFX when volume > 0, and smoothly updates audio.
   * @param {'rain'|'campfire'|'synth'|'purr'} channel
   * @param {number} volume
   * @returns {{ rain: number, campfire: number, synth: number, purr: number }}
   */
  function setMixerChannel(channel, volume) {
    if (MIXER_CHANNELS.indexOf(channel) === -1) {
      return getMixerVolumes();
    }

    var clamped = clampVolume(volume, mixerVolumes[channel]);
    mixerVolumes[channel] = clamped;
    saveMixerVolumes(mixerVolumes);

    if (clamped > 0 && !sfxEnabled) {
      setSfxEnabled(true);
    } else if (sfxEnabled) {
      unlockAudio();
      if (audioCtx && audioCtx.state !== 'suspended') {
        if (!mixerRunning) {
          startMixer();
        } else {
          updateMixerGains(false);
        }
      }
    }

    return getMixerVolumes();
  }

  /**
   * Sets the active BGM track and optionally starts playback immediately.
   * @param {string} trackId
   * @param {boolean} [autoPlay=true]
   * @returns {{ playing: boolean, trackId: string, trackTitle: string, volume: number, isRadioLive: boolean }}
   */
  function setBgmTrack(trackId, autoPlay) {
    var cfg = getBgmTrackConfig(trackId);
    if (!cfg) {
      return getBgmState();
    }

    var shouldPlay = autoPlay === undefined ? true : Boolean(autoPlay);
    bgmTrackId = cfg.id;
    bgmIsRadioLive = false;
    bgmRadioOfflineFallback = false;
    saveBgmState();

    if (shouldPlay) {
      hasUserGesture = true;
      bgmPlaying = false;
      clearRadioOnly();
      clearBgmSynthOnly();

      if (!sfxEnabled) {
        setSfxEnabled(true);
      } else {
        unlockAudio();
      }

      bgmPlaying = true;
      suppressBgmDispatch = true;
      try {
        startBgmPlayback();
      } finally {
        suppressBgmDispatch = false;
      }
    } else {
      bgmPlaying = false;
      stopBgmPlayback();
    }

    dispatchBgmChangeEvent();
    return getBgmState();
  }

  /**
   * Toggles BGM playback on or off cleanly.
   * @returns {{ playing: boolean, trackId: string, trackTitle: string, volume: number, isRadioLive: boolean }}
   */
  function toggleBgm() {
    hasUserGesture = true;
    if (!bgmPlaying) {
      clearRadioOnly();
      clearBgmSynthOnly();

      if (!sfxEnabled) {
        setSfxEnabled(true);
      } else {
        unlockAudio();
      }

      bgmPlaying = true;
      suppressBgmDispatch = true;
      try {
        startBgmPlayback();
      } finally {
        suppressBgmDispatch = false;
      }
    } else {
      bgmPlaying = false;
      stopBgmPlayback();
    }

    dispatchBgmChangeEvent();
    return getBgmState();
  }

  /**
   * Cycles to the next BGM track and starts playing it.
   * @returns {{ playing: boolean, trackId: string, trackTitle: string, volume: number, isRadioLive: boolean }}
   */
  function nextBgmTrack() {
    var idx = getBgmTrackIndex(bgmTrackId);
    var nextIdx = (idx === -1 ? 0 : idx + 1) % BGM_TRACKS.length;
    return setBgmTrack(BGM_TRACKS[nextIdx].id, true);
  }

  /**
   * Cycles to the previous BGM track and starts playing it.
   * @returns {{ playing: boolean, trackId: string, trackTitle: string, volume: number, isRadioLive: boolean }}
   */
  function prevBgmTrack() {
    var idx = getBgmTrackIndex(bgmTrackId);
    var prevIdx = ((idx === -1 ? 0 : idx) - 1 + BGM_TRACKS.length) % BGM_TRACKS.length;
    return setBgmTrack(BGM_TRACKS[prevIdx].id, true);
  }

  /**
   * Sets BGM volume (0..100), persists to localStorage, auto-enables SFX when > 0,
   * updates live bgmGain and <audio> element volume smoothly, and dispatches `bibi:bgm-change`.
   * @param {number} volume
   * @returns {{ playing: boolean, trackId: string, trackTitle: string, volume: number, isRadioLive: boolean }}
   */
  function setBgmVolume(volume) {
    var clamped = clampVolume(volume, bgmVolume);
    bgmVolume = clamped;
    saveBgmState();

    if (clamped > 0 && !sfxEnabled) {
      setSfxEnabled(true);
    }
    updateBgmVolumeLive(false);

    dispatchBgmChangeEvent();
    return getBgmState();
  }

  /**
   * Applies a named Lo-Fi soundscape preset ('study' | 'rainy' | 'nap' | 'reset'),
   * persists volumes, enables SFX for active listening presets, updates audio nodes,
   * and coordinates BGM track & volume presets.
   * @param {'study'|'rainy'|'nap'|'reset'} preset
   * @returns {{ rain: number, campfire: number, synth: number, purr: number }}
   */
  function applyMixerPreset(preset) {
    var key = typeof preset === 'string' ? preset.toLowerCase().trim() : '';
    var target = MIXER_PRESETS[key];
    if (!target) {
      return getMixerVolumes();
    }

    mixerVolumes = cloneVolumes(target);
    saveMixerVolumes(mixerVolumes);

    var hasNonZero =
      mixerVolumes.rain > 0 ||
      mixerVolumes.campfire > 0 ||
      mixerVolumes.synth > 0 ||
      mixerVolumes.purr > 0;

    if (key !== 'reset' && hasNonZero && !sfxEnabled) {
      setSfxEnabled(true);
    } else if (sfxEnabled) {
      unlockAudio();
      if (audioCtx && audioCtx.state !== 'suspended') {
        if (!mixerRunning) {
          startMixer();
        } else {
          updateMixerGains(false);
        }
      }
    }

    var bgmPreset = BGM_MIXER_PRESETS[key];
    if (bgmPreset) {
      setBgmVolume(bgmPreset.volume);
      setBgmTrack(bgmPreset.trackId, true);
    } else if (key === 'reset' && bgmPlaying) {
      bgmPlaying = false;
      stopBgmPlayback();
      dispatchBgmChangeEvent();
    }

    return getMixerVolumes();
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
    playMenuSelect: playMenuSelect,
    playQuestComplete: playQuestComplete,
    playTimerAlarm: playTimerAlarm,
    playPurrBurst: playPurrBurst,
    toggleSfx: toggleSfx,
    setSfxEnabled: setSfxEnabled,
    isSfxEnabled: isSfxEnabled,
    setAmbientRain: setAmbientRain,
    setMixerChannel: setMixerChannel,
    getMixerVolumes: getMixerVolumes,
    applyMixerPreset: applyMixerPreset,
    getBgmState: getBgmState,
    setBgmTrack: setBgmTrack,
    toggleBgm: toggleBgm,
    nextBgmTrack: nextBgmTrack,
    prevBgmTrack: prevBgmTrack,
    setBgmVolume: setBgmVolume,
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
