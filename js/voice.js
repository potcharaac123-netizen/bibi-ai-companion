/**
 * BiBi AI Companion - Voice & 16-Bit RPG Procedural Audio System
 * Exposes `window.VoiceSystem` using 100% procedural Web Audio API synthesis,
 * a 4-channel Lo-Fi soundscape mixer, Web Speech API recognition (th-TH), and speechSynthesis TTS.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY_SFX = 'bibi_sfx_enabled';
  var STORAGE_KEY_MIXER = 'bibi_mixer_volumes';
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
  var audioCtx = null;
  var masterGain = null;
  var hasUserGesture = false;
  var gestureListenersAttached = false;

  var mixerRunning = false;
  var mixerNodes = null;
  var synthChordIndex = 0;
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

  function dispatchSfxChangeEvent(enabled) {
    try {
      var target = (typeof window !== 'undefined' ? window : null) || global;
      var CustomEvt =
        (target && typeof target.CustomEvent === 'function' && target.CustomEvent) ||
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
   * Applies a named Lo-Fi soundscape preset ('study' | 'rainy' | 'nap' | 'reset'),
   * persists volumes, enables SFX for active listening presets, and updates audio nodes.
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
