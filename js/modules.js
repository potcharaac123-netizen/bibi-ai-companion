/**
 * BiBi AI Companion - Cozy Menu Modules Controller
 * Manages bottom RPG Menu Dock navigation, dynamic mascot poses,
 * Pomodoro Focus, RPG Quest Log, Lo-Fi Sound Mixer, Pet Care & Daily Fortune, and Zen Clock.
 * Exposes `window.MenuModules`.
 */
(function (global, doc) {
  'use strict';

  const VALID_MODULES = ['chat', 'quota', 'focus', 'quests', 'mixer', 'pet', 'zen'];
  const PANEL_MAP = {
    chat: 'rpg-dialog-box',
    quota: 'panel-quota',
    focus: 'panel-focus',
    quests: 'panel-quests',
    mixer: 'panel-mixer',
    pet: 'panel-pet'
  };

  const POSE_CLASSES = [
    'pose-chat',
    'pose-quota',
    'pose-quota-low',
    'pose-focus',
    'pose-focus-break',
    'pose-quests',
    'pose-mixer',
    'pose-pet',
    'pose-zen'
  ];

  const STORAGE_KEY_POMO_STREAK = 'bibi_pomo_streak';
  const STORAGE_KEY_QUESTS = 'bibi_quests_state';
  const STORAGE_KEY_PET = 'bibi_pet_state';
  const STORAGE_KEY_QUOTA = 'bibi_ai_quota_state';

  const QUOTA_POOLS_ORDER = ['agy_gemini', 'agy_claude', 'bibi_api', 'extra_ai'];
  const QUOTA_DOM_SUFFIX = {
    agy_gemini: 'agy-gemini',
    agy_claude: 'agy-claude',
    bibi_api: 'bibi-api',
    extra_ai: 'extra-ai'
  };
  const QUOTA_EXTRA_LABELS = ['CURSOR/GPT', 'CLAUDE WEB', 'CHATGPT', 'COPILOT'];
  const QUOTA_DAILY_LIMIT_PRESETS = [250, 1000, 1500, 2000];
  const QUOTA_DAILY_LIMIT_TIERS = {
    250: 'Gemini API Free',
    1000: 'Gemini CLI',
    1500: 'AI Pro',
    2000: 'AI Ultra'
  };
  const QUOTA_PUSH_DEBOUNCE_MS = 1500;
  const QUOTA_SYNC_INTERVAL_MS = 120000;
  const QUOTA_DEFAULT_STATE = {
    selectedPool: 'agy_gemini',
    updatedAt: 0,
    pools: {
      agy_gemini: { label: 'AGY • GEMINI', pct: 85, weeklyPct: 90, resetAt: 0 },
      agy_claude: { label: 'AGY • CLAUDE/GPT', pct: 72, weeklyPct: 78, resetAt: 0 },
      bibi_api: { label: 'GEMINI API', dailyLimit: 250 },
      extra_ai: { label: 'CURSOR/GPT', pct: 90, weeklyPct: 92, resetAt: 0 }
    }
  };

  const DEFAULT_POMO_MINUTES = {
    focus: 25,
    short: 5,
    long: 15
  };

  const MAX_POMO_MINUTES = 90;
  const QUEST_EXP_REWARD = 25;
  const EXP_PER_LEVEL = 100;

  const STARTER_QUESTS = [
    { id: 'q-seed-1', text: 'ดื่มน้ำให้สดชื่นสักแก้ว', done: false },
    { id: 'q-seed-2', text: 'โฟกัสทำงาน 1 รอบ Pomodoro', done: false },
    { id: 'q-seed-3', text: 'พักสายตามองดวงดาว 1 นาที', done: false }
  ];

  const MIXER_CHANNELS = ['rain', 'campfire', 'synth', 'purr'];
  const FALLBACK_MIXER_PRESETS = {
    study: { rain: 35, campfire: 20, synth: 55, purr: 0 },
    rainy: { rain: 75, campfire: 45, synth: 25, purr: 20 },
    nap: { rain: 40, campfire: 30, synth: 0, purr: 65 },
    reset: { rain: 20, campfire: 0, synth: 25, purr: 0 }
  };

  const PET_DEFAULT_STATE = {
    energy: 82,
    mood: 88,
    sync: 75,
    lastFortune: '',
    lastUpdated: 0
  };

  const PET_SNACK_REACTIONS = [
    'งั่มๆ ขนมปลาอวกาศอร่อยที่สุดเลย! พลังงานเพิ่มขึ้นแล้ว เมี๊ยว~',
    'ปิ๊บๆ ได้กินคุกกี้ดาวเสาร์แล้วอารมณ์ดีสุดๆ เลย เมี๊ยว!',
    'กรุบกรอบ~ ขอบคุณสำหรับขนมนะ เมี๊ยว! แผงโซลาร์ชาร์จไวขึ้นเลย',
    'อร่อยจนหูกระดิก! บีบีมีแรงอยู่เป็นเพื่อนเธอทั้งวันเลย ปิ๊บๆ'
  ];

  const PET_PAT_REACTIONS = [
    'เมี๊ยว~ ลูบหัวแบบนี้บีบีครางปุรุๆ เลย อุ่นใจจัง',
    'ปิ๊บๆ ความเข้ากันพุ่งขึ้นอีกแล้ว! ชอบให้ลูบหัวที่สุดเลย',
    'แง้ว~ สบายตัวจัง เสาอากาศกระดิกดุ๊กดิ๊กเลย เมี๊ยว!',
    'ฟินมาก~ เหมือนได้นอนอาบแสงดาวอุ่นๆ ขอบคุณนะ เมี๊ยว~'
  ];

  const DAILY_FORTUNES = [
    '🔮 ดวงวันนี้: ดาวเนบิวลาสีมินต์ส่งพลังให้เธอ! งานที่ตั้งใจไว้จะราบรื่นแบบไม่น่าเชื่อ เมี๊ยว~',
    '🔮 ดวงวันนี้: ระวังหลงเสน่ห์ขนมอร่อยยามบ่ายนะ แต่พลังงานบวกกำลังพุ่งเต็มถังเลย ปิ๊บๆ',
    '🔮 ดวงวันนี้: เหมาะกับการเปิดโหมดโฟกัสทีละก้าวเล็กๆ แล้วจะได้รางวัลใหญ่ท้ายวัน เมี๊ยว~',
    '🔮 ดวงวันนี้: ดาวเทียมแมวตรวจพบข่าวดีกำลังลอยเข้ามาใกล้ อย่าลืมยิ้มให้ตัวเองด้วยนะ!',
    '🔮 ดวงวันนี้: สีนำโชคคือสีส้มโคมไฟอุ่นๆ ลองจิบเครื่องดื่มอุ่นๆ แล้วใจจะนิ่งขึ้นมาก เมี๊ยว~',
    '🔮 ดวงวันนี้: วันนี้สมองแล่นเป็นพิเศษ เหมือนยานอวกาศที่อัปเกรดไฮเปอร์ไดรฟ์แล้ว ปิ๊บๆ',
    '🔮 ดวงวันนี้: หากรู้สึกเหนื่อย ลองพักสายตามองดวงดาว 1 นาที แล้วไอเดียปิ๊งๆ จะวิ่งมาหาเอง เมี๊ยว~',
    '🔮 ดวงวันนี้: ดาวนำทางบอกว่า "ความสม่ำเสมอชนะทุกสิ่ง" แค่ทำต่ออีกนิดก็สุดยอดแล้ว!',
    '🔮 ดวงวันนี้: วันนี้เหมาะกับการเคลียร์ Quest เล็กๆ ให้สำเร็จทีละข้อ ความสุขจะสะสมไวสุดๆ เมี๊ยว~',
    '🔮 ดวงวันนี้: เสาอากาศบีบีจับสัญญาณความโชคดีระดับ 5 ดาว! มีคนแอบชื่นชมความพยายามของเธออยู่นะ',
    '🔮 ดวงวันนี้: เสียงฝนอวกาศเบาๆ จะช่วยให้เธอมีสมาธิลึกขึ้น ลองเปิด Lo-Fi Mixer คลอไปด้วยสิ ปิ๊บๆ',
    '🔮 ดวงวันนี้: อย่ากดดันตัวเองเกินไปนะ ดวงจันทร์ยังต้องมีข้างขึ้นข้างแรม พักบ้างก็เก่งมากแล้ว เมี๊ยว~',
    '🔮 ดวงวันนี้: วันนี้เป็นวันที่ดีในการเริ่มต้นโปรเจกต์ใหม่ หรือจัดโต๊ะทำงานให้น่านั่งกว่าเดิม!',
    '🔮 ดวงวันนี้: เลขนำโชคประจำสถานีอวกาศวันนี้คือ 25 และ 5 — เหมาะกับ Pomodoro สักรอบสุดๆ เมี๊ยว~'
  ];

  const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  const memoryStorage = {};

  let initialized = false;
  let activeModule = 'chat';

  // Quota Radar state
  let quotaState = {
    selectedPool: QUOTA_DEFAULT_STATE.selectedPool,
    updatedAt: QUOTA_DEFAULT_STATE.updatedAt,
    pools: {
      agy_gemini: { ...QUOTA_DEFAULT_STATE.pools.agy_gemini },
      agy_claude: { ...QUOTA_DEFAULT_STATE.pools.agy_claude },
      bibi_api: { ...QUOTA_DEFAULT_STATE.pools.bibi_api },
      extra_ai: { ...QUOTA_DEFAULT_STATE.pools.extra_ai }
    }
  };
  let quotaTickIntervalId = null;
  let quotaSyncIntervalId = null;
  let quotaPushDebounceId = null;
  let quotaSyncInFlight = false;
  let quotaStatusOverride = { text: '', expiresAt: 0 };

  // Pomodoro state
  let pomoMode = 'focus'; // 'focus' | 'short' | 'long'
  let pomoDurations = {
    focus: DEFAULT_POMO_MINUTES.focus,
    short: DEFAULT_POMO_MINUTES.short,
    long: DEFAULT_POMO_MINUTES.long
  };
  let pomoRemainingSeconds = DEFAULT_POMO_MINUTES.focus * 60;
  let pomoRunning = false;
  let pomoTargetEndMs = null;
  let pomoIntervalId = null;
  let pomoStreak = 0;

  // Quests state
  let questState = {
    exp: 0,
    level: 1,
    quests: []
  };

  // Mixer state
  let detectedVoiceScale = null; // null | 'unit' | 'percent'
  let fallbackMixerVolumes = { rain: 0, campfire: 0, synth: 0, purr: 0 };

  // Pet state
  let petState = { ...PET_DEFAULT_STATE };
  let lastSnackIdx = -1;
  let lastPatIdx = -1;
  let lastFortuneIdx = -1;
  let eatingTimerId = null;
  let fortuneTimerId = null;
  let petJumpTimerId = null;

  // Zen Clock timer
  let zenIntervalId = null;

  // Cached DOM references
  let appContainer = null;
  let mascotContainer = null;
  let weatherInfoEl = null;

  let dockButtons = [];
  let focusBadgeEl = null;
  let quotaBadgeEl = null;

  let panels = {};
  let zenOverlayEl = null;
  let zenTimeEl = null;
  let zenDateEl = null;
  let zenSubInfoEl = null;
  let btnExitZen = null;

  // Quota Radar DOM
  let quotaSelectedLabelEl = null;
  let quotaBtnMinus = null;
  let quotaBtnPlus = null;
  let quotaBtnFull = null;
  let quotaBtnWeekly = null;
  let quotaBtnTimer = null;
  let quotaBtnSync = null;
  let quotaStatusTextEl = null;
  let quotaCards = {};
  let quotaVals = {};
  let quotaBars = {};
  let quotaMetas = {};
  let quotaExtraTitleEl = null;

  // Pomodoro DOM
  let pomoModeButtons = {};
  let pomoBtnMinus = null;
  let pomoBtnPlus = null;
  let pomoBtnToggle = null;
  let pomoBtnReset = null;
  let pomoTimerDisplayEl = null;
  let pomoStreakCountEl = null;
  let pomoStatusTextEl = null;

  // Quest DOM
  let questListEl = null;
  let questLevelLabelEl = null;
  let questExpFillEl = null;
  let questExpTextEl = null;
  let questAddForm = null;
  let questInputEl = null;
  let questBtnAdd = null;

  // Mixer DOM
  let mixerSliders = {};
  let mixerValueEls = {};
  let mixerPresetBtns = {};
  let bgmBtnPrev = null;
  let bgmBtnToggle = null;
  let bgmBtnNext = null;
  let bgmTrackTitleEl = null;
  let bgmSlider = null;
  let bgmValEl = null;
  let bgmTrackButtons = [];
  let bgmListenerBound = false;

  // Pet DOM
  let petBarEnergy = null;
  let petValEnergy = null;
  let petBarMood = null;
  let petValMood = null;
  let petBarSync = null;
  let petValSync = null;
  let petStatusMessageEl = null;
  let btnPetFeed = null;
  let btnPetPat = null;
  let btnPetFortune = null;

  // --- Utilities ---

  function getEl(id) {
    if (!doc || typeof doc.getElementById !== 'function') {
      return null;
    }
    return doc.getElementById(id);
  }

  function clamp(num, min, max) {
    const val = Number(num);
    if (!Number.isFinite(val)) {
      return min;
    }
    return Math.max(min, Math.min(max, val));
  }

  function pad2(num) {
    return num < 10 ? `0${num}` : String(num);
  }

  function formatMMSS(totalSeconds) {
    const safeSec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const mins = Math.floor(safeSec / 60);
    const secs = safeSec % 60;
    return `${pad2(mins)}:${pad2(secs)}`;
  }

  function setButtonLabel(btn, text) {
    if (!btn) {
      return;
    }
    const labelEl = typeof btn.querySelector === 'function' ? btn.querySelector('.btn-label') : null;
    if (labelEl) {
      labelEl.textContent = text;
    } else {
      btn.textContent = text;
    }
  }

  function safeStorageGet(key) {
    try {
      if (global.localStorage) {
        const val = global.localStorage.getItem(key);
        if (val !== null) {
          return val;
        }
      }
    } catch (_) {
      // Fallback to in-memory storage when localStorage is blocked
    }
    return Object.prototype.hasOwnProperty.call(memoryStorage, key) ? memoryStorage[key] : null;
  }

  function safeStorageSet(key, value) {
    const strVal = String(value);
    memoryStorage[key] = strVal;
    try {
      if (global.localStorage) {
        global.localStorage.setItem(key, strVal);
      }
    } catch (_) {
      // Ignore storage quota / security errors
    }
  }

  function pickNonRepeating(list, lastIdx) {
    if (!Array.isArray(list) || list.length === 0) {
      return { text: '', idx: -1 };
    }
    if (list.length === 1) {
      return { text: list[0], idx: 0 };
    }
    let idx = Math.floor(Math.random() * list.length);
    if (idx === lastIdx) {
      idx = (idx + 1) % list.length;
    }
    return { text: list[idx], idx };
  }

  function callVoice(methodName, ...args) {
    const voice = global.VoiceSystem;
    if (!voice || typeof voice[methodName] !== 'function') {
      return undefined;
    }
    try {
      return voice[methodName](...args);
    } catch (_) {
      return undefined;
    }
  }

  function hasVoiceMethod(methodName) {
    const voice = global.VoiceSystem;
    return Boolean(voice && typeof voice[methodName] === 'function');
  }

  function unlockVoiceOnInteraction() {
    callVoice('unlockAudio');
  }

  // --- DOM Query ---

  function queryElements() {
    appContainer = getEl('app-container');
    mascotContainer = getEl('mascot-container');
    weatherInfoEl = getEl('weather-info');

    // Collect dock buttons defensively from .menu-dock-btn and explicit IDs
    const seenButtons = new Set();
    dockButtons = [];

    if (doc && typeof doc.querySelectorAll === 'function') {
      const nodeList = doc.querySelectorAll('.menu-dock-btn');
      nodeList.forEach((btn) => {
        if (btn && !seenButtons.has(btn)) {
          seenButtons.add(btn);
          dockButtons.push(btn);
        }
      });
    }

    VALID_MODULES.forEach((mod) => {
      const btn = getEl(`menu-btn-${mod}`);
      if (btn && !seenButtons.has(btn)) {
        seenButtons.add(btn);
        dockButtons.push(btn);
      }
    });

    focusBadgeEl = getEl('menu-focus-badge');
    quotaBadgeEl = getEl('menu-quota-badge');

    panels = {};
    Object.keys(PANEL_MAP).forEach((mod) => {
      panels[mod] = getEl(PANEL_MAP[mod]);
    });

    zenOverlayEl = getEl('zen-clock-overlay');
    zenTimeEl = getEl('zen-clock-time');
    zenDateEl = getEl('zen-clock-date');
    zenSubInfoEl = getEl('zen-sub-info');
    btnExitZen = getEl('btn-exit-zen');

    // Quota Radar elements
    quotaSelectedLabelEl = getEl('quota-selected-label');
    quotaBtnMinus = getEl('quota-btn-minus');
    quotaBtnPlus = getEl('quota-btn-plus');
    quotaBtnFull = getEl('quota-btn-full');
    quotaBtnWeekly = getEl('quota-btn-weekly');
    quotaBtnTimer = getEl('quota-btn-timer');
    quotaBtnSync = getEl('quota-btn-sync');
    quotaStatusTextEl = getEl('quota-status-text');
    quotaExtraTitleEl = getEl('quota-title-extra-ai');

    quotaCards = {};
    quotaVals = {};
    quotaBars = {};
    quotaMetas = {};
    QUOTA_POOLS_ORDER.forEach((poolKey) => {
      const suffix = QUOTA_DOM_SUFFIX[poolKey];
      quotaCards[poolKey] = getEl(`quota-card-${suffix}`);
      quotaVals[poolKey] = getEl(`quota-val-${suffix}`);
      quotaBars[poolKey] = getEl(`quota-bar-${suffix}`);
      quotaMetas[poolKey] = getEl(`quota-meta-${suffix}`);
    });

    // Pomodoro elements
    pomoModeButtons = {
      focus: getEl('pomo-mode-focus'),
      short: getEl('pomo-mode-short'),
      long: getEl('pomo-mode-long')
    };
    pomoBtnMinus = getEl('pomo-btn-minus');
    pomoBtnPlus = getEl('pomo-btn-plus');
    pomoBtnToggle = getEl('pomo-btn-toggle');
    pomoBtnReset = getEl('pomo-btn-reset');
    pomoTimerDisplayEl = getEl('pomo-timer-display');
    pomoStreakCountEl = getEl('pomo-streak-count');
    pomoStatusTextEl = getEl('pomo-status-text');

    // Quest Log elements
    questListEl = getEl('quest-list');
    questLevelLabelEl = getEl('quest-level-label');
    questExpFillEl = getEl('quest-exp-fill');
    questExpTextEl = getEl('quest-exp-text');
    questAddForm = getEl('quest-add-form');
    questInputEl = getEl('quest-input');
    questBtnAdd = getEl('quest-btn-add');

    // Mixer elements
    mixerSliders = {};
    mixerValueEls = {};
    MIXER_CHANNELS.forEach((ch) => {
      mixerSliders[ch] = getEl(`mixer-${ch}`);
      mixerValueEls[ch] = getEl(`mixer-val-${ch}`);
    });
    mixerPresetBtns = {
      study: getEl('mixer-preset-study'),
      rainy: getEl('mixer-preset-rainy'),
      nap: getEl('mixer-preset-nap'),
      reset: getEl('mixer-preset-reset')
    };

    // BGM player elements
    bgmBtnPrev = getEl('bgm-btn-prev');
    bgmBtnToggle = getEl('bgm-btn-toggle');
    bgmBtnNext = getEl('bgm-btn-next');
    bgmTrackTitleEl = getEl('bgm-track-title');
    bgmSlider = getEl('mixer-bgm');
    bgmValEl = getEl('mixer-val-bgm');
    bgmTrackButtons = ['boba', 'starlight', 'jazz', 'rpg', 'radio']
      .map((key) => getEl(`bgm-track-${key}`))
      .filter(Boolean);

    // Pet Care elements
    petBarEnergy = getEl('pet-bar-energy');
    petValEnergy = getEl('pet-val-energy');
    petBarMood = getEl('pet-bar-mood');
    petValMood = getEl('pet-val-mood');
    petBarSync = getEl('pet-bar-sync');
    petValSync = getEl('pet-val-sync');
    petStatusMessageEl = getEl('pet-status-message');
    btnPetFeed = getEl('btn-pet-feed');
    btnPetPat = getEl('btn-pet-pat');
    btnPetFortune = getEl('btn-pet-fortune');
  }

  // --- Module Navigation & Mascot Poses ---

  function resolveModuleFromButton(btn) {
    if (!btn) {
      return null;
    }
    if (btn.dataset && btn.dataset.module && VALID_MODULES.indexOf(btn.dataset.module) !== -1) {
      return btn.dataset.module;
    }
    if (btn.id && btn.id.indexOf('menu-btn-') === 0) {
      const parsed = btn.id.slice('menu-btn-'.length);
      if (VALID_MODULES.indexOf(parsed) !== -1) {
        return parsed;
      }
    }
    return null;
  }

  function getPoseForModule(moduleName) {
    if (moduleName === 'focus') {
      return pomoMode === 'short' || pomoMode === 'long' ? 'pose-focus-break' : 'pose-focus';
    }
    switch (moduleName) {
      case 'quota':
        return 'pose-quota';
      case 'quests':
        return 'pose-quests';
      case 'mixer':
        return 'pose-mixer';
      case 'pet':
        return 'pose-pet';
      case 'zen':
        return 'pose-zen';
      case 'chat':
      default:
        return 'pose-chat';
    }
  }

  function isAgyQuotaLow() {
    const pools = quotaState && quotaState.pools ? quotaState.pools : {};
    const geminiPct = pools.agy_gemini ? Number(pools.agy_gemini.pct) : 100;
    const claudePct = pools.agy_claude ? Number(pools.agy_claude.pct) : 100;
    return geminiPct <= 20 || claudePct <= 20;
  }

  function updateMascotPose() {
    if (!mascotContainer || !mascotContainer.classList) {
      return;
    }
    const existingClasses = Array.from(mascotContainer.classList);
    existingClasses.forEach((cls) => {
      if (cls.indexOf('pose-') === 0) {
        mascotContainer.classList.remove(cls);
      }
    });
    POSE_CLASSES.forEach((cls) => {
      mascotContainer.classList.remove(cls);
    });

    const nextPose = getPoseForModule(activeModule);
    mascotContainer.classList.add(nextPose);
    if (activeModule === 'quota' && isAgyQuotaLow()) {
      mascotContainer.classList.add('pose-quota-low');
    }
    if (mascotContainer.dataset) {
      mascotContainer.dataset.pose = nextPose;
    }
  }

  function updateFocusBadge() {
    if (!focusBadgeEl) {
      return;
    }
    const shouldShow = pomoRunning && activeModule !== 'focus';
    if (shouldShow) {
      focusBadgeEl.textContent = formatMMSS(pomoRemainingSeconds);
      focusBadgeEl.classList.remove('hidden');
      focusBadgeEl.setAttribute('aria-hidden', 'false');
    } else {
      focusBadgeEl.textContent = '';
      focusBadgeEl.classList.add('hidden');
      focusBadgeEl.setAttribute('aria-hidden', 'true');
    }
  }

  function updateQuotaBadge() {
    if (!quotaBadgeEl) {
      return;
    }
    const shouldShow = isAgyQuotaLow() && activeModule !== 'quota';
    quotaBadgeEl.classList.toggle('is-low', shouldShow);
    if (shouldShow) {
      quotaBadgeEl.textContent = 'LOW';
      quotaBadgeEl.classList.remove('hidden');
      quotaBadgeEl.setAttribute('aria-hidden', 'false');
    } else {
      quotaBadgeEl.textContent = '';
      quotaBadgeEl.classList.add('hidden');
      quotaBadgeEl.setAttribute('aria-hidden', 'true');
    }
  }

  function stopZenClockSync() {
    if (zenIntervalId !== null) {
      clearInterval(zenIntervalId);
      zenIntervalId = null;
    }
  }

  function syncZenClock() {
    const now = new Date();
    const timeStr = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    const dateStr = `${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;

    if (zenTimeEl && zenTimeEl.textContent !== timeStr) {
      zenTimeEl.textContent = timeStr;
    }
    if (zenDateEl && zenDateEl.textContent !== dateStr) {
      zenDateEl.textContent = dateStr;
    }

    if (zenSubInfoEl) {
      const weatherText = weatherInfoEl ? String(weatherInfoEl.textContent || '').trim() : '';
      const parts = [];
      if (weatherText) {
        parts.push(weatherText);
      }
      if (pomoRunning) {
        const modeTag = pomoMode === 'focus' ? 'FOCUS' : 'BREAK';
        parts.push(`🍅 ${modeTag} ${formatMMSS(pomoRemainingSeconds)}`);
      }
      const nextSub = parts.length > 0 ? parts.join('  •  ') : 'SPACE STATION • COZY MODE';
      if (zenSubInfoEl.textContent !== nextSub) {
        zenSubInfoEl.textContent = nextSub;
      }
    }
  }

  function startZenClockSync() {
    syncZenClock();
    stopZenClockSync();
    zenIntervalId = setInterval(syncZenClock, 1000);
  }

  function switchModule(moduleName, options = {}) {
    const normalized = typeof moduleName === 'string' ? moduleName.trim().toLowerCase() : 'chat';
    const targetModule = VALID_MODULES.indexOf(normalized) !== -1 ? normalized : 'chat';
    const silent = Boolean(options && options.silent);

    activeModule = targetModule;

    // 1. Update dock buttons active & ARIA state
    dockButtons.forEach((btn) => {
      const btnModule = resolveModuleFromButton(btn);
      if (!btnModule) {
        return;
      }
      const isActive = btnModule === targetModule;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
      btn.setAttribute('aria-pressed', String(isActive));
    });

    // 2. Show matching bottom panel, hide the others
    Object.keys(panels).forEach((mod) => {
      const panel = panels[mod];
      if (!panel) {
        return;
      }
      const isMatch = mod === targetModule;
      panel.classList.toggle('hidden', !isMatch);
      panel.setAttribute('aria-hidden', String(!isMatch));
    });

    // 3. Handle Zen Clock overlay & #app-container.mode-zen
    const isZen = targetModule === 'zen';
    if (appContainer && appContainer.classList) {
      appContainer.classList.toggle('mode-zen', isZen);
    }
    if (zenOverlayEl) {
      zenOverlayEl.classList.toggle('hidden', !isZen);
      zenOverlayEl.setAttribute('aria-hidden', String(!isZen));
    }
    if (isZen) {
      startZenClockSync();
    } else {
      stopZenClockSync();
    }

    // 4. Refresh Quota Radar if active & manage live countdown timer
    if (targetModule === 'quota') {
      checkQuotaExpirations({ silent });
      renderQuotaUI();
    }
    ensureQuotaTickTimer();

    // 5. Update mascot pose class & HUD dock badges
    updateMascotPose();
    updateFocusBadge();
    updateQuotaBadge();

    // 6. Play retro menu SFX (skipped on initial startup)
    if (!silent) {
      unlockVoiceOnInteraction();
      callVoice('playMenuSelect');
    }

    return activeModule;
  }

  function bindNavigation() {
    dockButtons.forEach((btn) => {
      const mod = resolveModuleFromButton(btn);
      if (!mod) {
        return;
      }
      btn.addEventListener('click', () => {
        switchModule(mod);
      });
    });

    if (btnExitZen) {
      btnExitZen.addEventListener('click', () => {
        switchModule('chat');
      });
    }

    if (doc) {
      doc.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && activeModule === 'zen') {
          const setupModal = getEl('setup-modal');
          const setupOpen = Boolean(setupModal && !setupModal.classList.contains('hidden'));
          if (!setupOpen) {
            switchModule('chat');
          }
        }
      });
    }
  }

  // --- Module 2: Pomodoro Focus ---

  function loadPomoStreak() {
    const raw = safeStorageGet(STORAGE_KEY_POMO_STREAK);
    const parsed = parseInt(raw, 10);
    pomoStreak = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }

  function savePomoStreak() {
    safeStorageSet(STORAGE_KEY_POMO_STREAK, String(pomoStreak));
  }

  function getMinMinutesForMode(mode) {
    return mode === 'short' || mode === 'long' ? 1 : 5;
  }

  function setPomoStatus(text) {
    if (pomoStatusTextEl) {
      pomoStatusTextEl.textContent = text;
    }
  }

  function getDefaultStatusForMode(mode, running) {
    if (mode === 'short') {
      return running
        ? 'กำลังพักเบรก จิบน้ำให้ชื่นใจนะ เมี๊ยว~'
        : 'พักสายตาสั้นๆ สักครู่นะ เมี๊ยว~';
    }
    if (mode === 'long') {
      return running
        ? 'กำลังพักยาว ยืดเส้นยืดสายกันเถอะ ปิ๊บๆ'
        : 'พักผ่อนยาวให้หายเหนื่อยนะ เมี๊ยว~';
    }
    return running
      ? 'กำลังโฟกัสอย่างตั้งใจ... บีบีอยู่ข้างๆ นะ ปิ๊บๆ'
      : 'พร้อมโฟกัสไปกับบีบีแล้วหรือยัง? เมี๊ยว~';
  }

  function renderPomoUI() {
    if (pomoTimerDisplayEl) {
      pomoTimerDisplayEl.textContent = formatMMSS(pomoRemainingSeconds);
    }
    if (pomoStreakCountEl) {
      pomoStreakCountEl.textContent = String(pomoStreak);
    }
    if (pomoBtnToggle) {
      setButtonLabel(pomoBtnToggle, pomoRunning ? 'PAUSE' : 'START');
      pomoBtnToggle.classList.toggle('active', pomoRunning);
      pomoBtnToggle.setAttribute('aria-pressed', String(pomoRunning));
    }

    ['focus', 'short', 'long'].forEach((mode) => {
      const btn = pomoModeButtons[mode];
      if (!btn) {
        return;
      }
      const isActive = pomoMode === mode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });

    updateFocusBadge();
    if (activeModule === 'zen') {
      syncZenClock();
    }
  }

  function clearPomoTimer() {
    if (pomoIntervalId !== null) {
      clearInterval(pomoIntervalId);
      pomoIntervalId = null;
    }
    pomoRunning = false;
    pomoTargetEndMs = null;
  }

  function switchPomoMode(nextMode, options = {}) {
    if (nextMode !== 'focus' && nextMode !== 'short' && nextMode !== 'long') {
      return;
    }
    const silent = Boolean(options && options.silent);
    const preserveStatus = Boolean(options && options.preserveStatus);

    clearPomoTimer();
    pomoMode = nextMode;
    pomoRemainingSeconds = pomoDurations[nextMode] * 60;

    if (!preserveStatus) {
      setPomoStatus(getDefaultStatusForMode(nextMode, false));
    }

    renderPomoUI();
    if (activeModule === 'focus') {
      updateMascotPose();
    }

    if (!silent) {
      unlockVoiceOnInteraction();
      callVoice('playMenuSelect');
    }
  }

  function handlePomoComplete() {
    clearPomoTimer();
    pomoRemainingSeconds = 0;
    callVoice('playTimerAlarm');

    if (pomoMode === 'focus') {
      pomoStreak += 1;
      savePomoStreak();
      awardExp(QUEST_EXP_REWARD, { playSound: false });

      const nextBreakMode = pomoStreak % 4 === 0 ? 'long' : 'short';
      const completionMsg = nextBreakMode === 'long'
        ? `เก่งมากครบ ${pomoStreak} รอบแล้ว! +${QUEST_EXP_REWARD} EXP พักยาวได้เลย เมี๊ยว~`
        : `สำเร็จรอบโฟกัสแล้ว! +${QUEST_EXP_REWARD} EXP เมี๊ยว~ พักสายตาสักครู่ก่อนเริ่มรอบถัดไปนะ`;

      switchPomoMode(nextBreakMode, { silent: true, preserveStatus: true });
      setPomoStatus(completionMsg);
      triggerMascotJumpAndHearts();
    } else {
      switchPomoMode('focus', { silent: true, preserveStatus: true });
      setPomoStatus('หมดเวลาพักแล้วนะ เมี๊ยว~ พร้อมลุยโฟกัสรอบใหม่กด START ได้เลย!');
    }
  }

  function tickPomo() {
    if (!pomoRunning || pomoTargetEndMs === null) {
      return;
    }
    const remaining = Math.max(0, Math.ceil((pomoTargetEndMs - Date.now()) / 1000));
    if (remaining !== pomoRemainingSeconds) {
      pomoRemainingSeconds = remaining;
      renderPomoUI();
    }
    if (remaining <= 0) {
      handlePomoComplete();
    }
  }

  function startPomo() {
    if (pomoRunning) {
      return;
    }
    if (pomoRemainingSeconds <= 0) {
      pomoRemainingSeconds = pomoDurations[pomoMode] * 60;
    }
    pomoRunning = true;
    pomoTargetEndMs = Date.now() + pomoRemainingSeconds * 1000;

    if (pomoIntervalId !== null) {
      clearInterval(pomoIntervalId);
    }
    pomoIntervalId = setInterval(tickPomo, 250);

    setPomoStatus(getDefaultStatusForMode(pomoMode, true));
    renderPomoUI();
  }

  function pausePomo() {
    if (!pomoRunning) {
      return;
    }
    if (pomoTargetEndMs !== null) {
      pomoRemainingSeconds = Math.max(0, Math.ceil((pomoTargetEndMs - Date.now()) / 1000));
    }
    clearPomoTimer();
    setPomoStatus('หยุดพักชั่วคราว กด START เพื่อไปต่อได้เลย เมี๊ยว~');
    renderPomoUI();
  }

  function adjustPomoMinutes(deltaMinutes) {
    unlockVoiceOnInteraction();
    callVoice('playBlip');

    const minMins = getMinMinutesForMode(pomoMode);
    const minSecs = minMins * 60;
    const maxSecs = MAX_POMO_MINUTES * 60;

    if (pomoRunning && pomoTargetEndMs !== null) {
      const currentRem = Math.max(0, Math.ceil((pomoTargetEndMs - Date.now()) / 1000));
      pomoRemainingSeconds = clamp(currentRem + deltaMinutes * 60, minSecs, maxSecs);
      pomoTargetEndMs = Date.now() + pomoRemainingSeconds * 1000;
    } else {
      const wasAtConfiguredFull = pomoRemainingSeconds === pomoDurations[pomoMode] * 60;
      pomoRemainingSeconds = clamp(pomoRemainingSeconds + deltaMinutes * 60, minSecs, maxSecs);
      if (wasAtConfiguredFull) {
        pomoDurations[pomoMode] = clamp(Math.round(pomoRemainingSeconds / 60), minMins, MAX_POMO_MINUTES);
      }
    }

    renderPomoUI();
  }

  function resetPomo() {
    unlockVoiceOnInteraction();
    callVoice('playMenuSelect');
    clearPomoTimer();
    pomoRemainingSeconds = pomoDurations[pomoMode] * 60;
    setPomoStatus(getDefaultStatusForMode(pomoMode, false));
    renderPomoUI();
  }

  function bindPomodoro() {
    loadPomoStreak();
    pomoRemainingSeconds = pomoDurations[pomoMode] * 60;
    setPomoStatus(getDefaultStatusForMode(pomoMode, false));
    renderPomoUI();

    ['focus', 'short', 'long'].forEach((mode) => {
      const btn = pomoModeButtons[mode];
      if (btn) {
        btn.addEventListener('click', () => switchPomoMode(mode));
      }
    });

    if (pomoBtnMinus) {
      pomoBtnMinus.addEventListener('click', () => adjustPomoMinutes(-5));
    }
    if (pomoBtnPlus) {
      pomoBtnPlus.addEventListener('click', () => adjustPomoMinutes(5));
    }
    if (pomoBtnToggle) {
      pomoBtnToggle.addEventListener('click', () => {
        unlockVoiceOnInteraction();
        if (pomoRunning) {
          callVoice('playMenuSelect');
          pausePomo();
        } else {
          callVoice('playMenuSelect');
          startPomo();
        }
      });
    }
    if (pomoBtnReset) {
      pomoBtnReset.addEventListener('click', resetPomo);
    }
  }

  // --- Module 3: RPG Quest Log ---

  function normalizeQuestState(rawObj) {
    if (!rawObj || typeof rawObj !== 'object') {
      return {
        exp: 0,
        level: 1,
        quests: STARTER_QUESTS.map((q) => ({ ...q }))
      };
    }

    const rawLevel = parseInt(rawObj.level, 10);
    const rawExp = parseInt(rawObj.exp, 10);
    const safeLevel = Number.isFinite(rawLevel) && rawLevel >= 1 ? rawLevel : 1;
    const safeExp = Number.isFinite(rawExp) && rawExp >= 0 ? rawExp : 0;
    const totalExp = Math.max(0, (safeLevel - 1) * EXP_PER_LEVEL + safeExp);

    const quests = Array.isArray(rawObj.quests)
      ? rawObj.quests
          .filter((item) => item && typeof item.text === 'string' && item.text.trim())
          .map((item, idx) => ({
            id: typeof item.id === 'string' && item.id ? item.id : `q-${Date.now()}-${idx}`,
            text: item.text.trim(),
            done: Boolean(item.done)
          }))
      : STARTER_QUESTS.map((q) => ({ ...q }));

    return {
      exp: totalExp % EXP_PER_LEVEL,
      level: Math.floor(totalExp / EXP_PER_LEVEL) + 1,
      quests
    };
  }

  function loadQuestsState() {
    const raw = safeStorageGet(STORAGE_KEY_QUESTS);
    if (raw === null) {
      questState = {
        exp: 0,
        level: 1,
        quests: STARTER_QUESTS.map((q) => ({ ...q }))
      };
      saveQuestsState();
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      questState = normalizeQuestState(parsed);
    } catch (_) {
      questState = normalizeQuestState(null);
      saveQuestsState();
    }
  }

  function saveQuestsState() {
    safeStorageSet(STORAGE_KEY_QUESTS, JSON.stringify(questState));
  }

  function awardExp(delta, options = {}) {
    const playSound = options.playSound !== false;
    const prevLevel = questState.level;
    const currentTotal = (questState.level - 1) * EXP_PER_LEVEL + questState.exp;
    const nextTotal = Math.max(0, currentTotal + Number(delta || 0));

    questState.level = Math.floor(nextTotal / EXP_PER_LEVEL) + 1;
    questState.exp = nextTotal % EXP_PER_LEVEL;

    saveQuestsState();
    renderQuestStats();

    if (delta > 0 && playSound) {
      callVoice('playQuestComplete');
    }
    if (questState.level > prevLevel) {
      triggerMascotJumpAndHearts();
    }
  }

  function renderQuestStats() {
    if (questLevelLabelEl) {
      questLevelLabelEl.textContent = `LV.${questState.level}`;
    }
    if (questExpFillEl) {
      const pct = clamp(Math.round((questState.exp / EXP_PER_LEVEL) * 100), 0, 100);
      questExpFillEl.style.width = `${pct}%`;
    }
    if (questExpTextEl) {
      questExpTextEl.textContent = `${questState.exp}/${EXP_PER_LEVEL} EXP`;
    }
  }

  function renderQuestList() {
    if (!questListEl || !doc) {
      return;
    }
    questListEl.textContent = '';

    questState.quests.forEach((quest) => {
      const li = doc.createElement('li');
      li.className = quest.done ? 'quest-item done completed' : 'quest-item';
      li.dataset.questId = quest.id;

      const checkboxId = `quest-chk-${quest.id}`;
      const checkbox = doc.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.id = checkboxId;
      checkbox.className = 'quest-checkbox';
      checkbox.checked = Boolean(quest.done);
      checkbox.setAttribute('aria-label', quest.text);

      checkbox.addEventListener('change', () => {
        unlockVoiceOnInteraction();
        const isDone = Boolean(checkbox.checked);
        quest.done = isDone;
        li.classList.toggle('done', isDone);
        li.classList.toggle('completed', isDone);
        awardExp(isDone ? QUEST_EXP_REWARD : -QUEST_EXP_REWARD, { playSound: isDone });
      });

      const label = doc.createElement('label');
      label.htmlFor = checkboxId;
      label.className = 'quest-text';
      label.textContent = quest.text;
      label.style.flex = '1';
      label.style.minWidth = '0';
      label.style.cursor = 'pointer';
      label.style.wordBreak = 'break-word';

      const deleteBtn = doc.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'quest-delete-btn';
      deleteBtn.setAttribute('aria-label', `ลบภารกิจ ${quest.text}`);
      deleteBtn.textContent = '×';

      deleteBtn.addEventListener('click', () => {
        unlockVoiceOnInteraction();
        callVoice('playBlip');
        questState.quests = questState.quests.filter((q) => q.id !== quest.id);
        saveQuestsState();
        renderQuestList();
      });

      li.appendChild(checkbox);
      li.appendChild(label);
      li.appendChild(deleteBtn);
      questListEl.appendChild(li);
    });
  }

  function handleAddQuest(event) {
    if (event) {
      event.preventDefault();
    }
    unlockVoiceOnInteraction();

    if (!questInputEl) {
      return;
    }
    const text = String(questInputEl.value || '').trim();
    if (!text) {
      if (typeof questInputEl.focus === 'function') {
        questInputEl.focus();
      }
      return;
    }

    const newQuest = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      done: false
    };

    questState.quests.push(newQuest);
    questInputEl.value = '';
    saveQuestsState();
    renderQuestList();
    callVoice('playBlip');
  }

  function bindQuests() {
    loadQuestsState();
    renderQuestStats();
    renderQuestList();

    if (questAddForm) {
      questAddForm.addEventListener('submit', handleAddQuest);
    }
    if (questBtnAdd && (!questAddForm || questBtnAdd.type === 'button')) {
      questBtnAdd.addEventListener('click', handleAddQuest);
    }
  }

  // --- Module 4: Lo-Fi Sound Mixer ---

  function detectVolumeScale(volumes) {
    if (!volumes || typeof volumes !== 'object') {
      return detectedVoiceScale;
    }
    let hasGreaterThanOne = false;
    let hasFractionalUnit = false;

    MIXER_CHANNELS.forEach((ch) => {
      const val = Number(volumes[ch]);
      if (!Number.isFinite(val)) {
        return;
      }
      if (val > 1) {
        hasGreaterThanOne = true;
      } else if (val > 0 && val < 1) {
        hasFractionalUnit = true;
      }
    });

    if (hasGreaterThanOne) {
      detectedVoiceScale = 'percent';
    } else if (hasFractionalUnit) {
      detectedVoiceScale = 'unit';
    }
    return detectedVoiceScale;
  }

  function normalizeVolumeToPercent(rawValue, scaleHint) {
    const val = Number(rawValue);
    if (!Number.isFinite(val)) {
      return 0;
    }
    if (val > 1) {
      return clamp(Math.round(val), 0, 100);
    }
    if (scaleHint === 'unit' || (val > 0 && val < 1)) {
      return clamp(Math.round(val * 100), 0, 100);
    }
    if (val === 1 && scaleHint === 'unit') {
      return 100;
    }
    return clamp(Math.round(val), 0, 100);
  }

  function getSliderMax(slider) {
    if (!slider) {
      return 100;
    }
    const maxNum = Number(slider.max);
    return Number.isFinite(maxNum) && maxNum > 0 ? maxNum : 100;
  }

  function syncMixerSlidersFromVolumes(volumes) {
    if (!volumes || typeof volumes !== 'object') {
      return;
    }
    const scale = detectVolumeScale(volumes);

    MIXER_CHANNELS.forEach((ch) => {
      const slider = mixerSliders[ch];
      const valEl = mixerValueEls[ch];
      const pct = normalizeVolumeToPercent(volumes[ch], scale);
      fallbackMixerVolumes[ch] = pct;

      if (slider) {
        const sliderMax = getSliderMax(slider);
        slider.value = sliderMax <= 1 ? String(pct / 100) : String(pct);
      }
      if (valEl) {
        valEl.textContent = `${pct}%`;
      }
    });
  }

  function syncMixerFromVoice() {
    const volumes = callVoice('getMixerVolumes');
    if (volumes && typeof volumes === 'object') {
      syncMixerSlidersFromVolumes(volumes);
    } else {
      syncMixerSlidersFromVolumes(fallbackMixerVolumes);
    }
  }

  function clearActiveMixerPresetHighlight() {
    Object.keys(mixerPresetBtns).forEach((key) => {
      const btn = mixerPresetBtns[key];
      if (btn) {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
      }
    });
  }

  function setActiveMixerPresetHighlight(presetName) {
    Object.keys(mixerPresetBtns).forEach((key) => {
      const btn = mixerPresetBtns[key];
      if (!btn) {
        return;
      }
      const isMatch = key === presetName;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    });
  }

  function handleMixerChannelInput(channel, slider) {
    if (!slider) {
      return;
    }
    unlockVoiceOnInteraction();
    clearActiveMixerPresetHighlight();

    const raw = Number(slider.value);
    const sliderMax = getSliderMax(slider);
    const pct = sliderMax <= 1 ? clamp(Math.round(raw * 100), 0, 100) : clamp(Math.round(raw), 0, 100);

    fallbackMixerVolumes[channel] = pct;

    if (mixerValueEls[channel]) {
      mixerValueEls[channel].textContent = `${pct}%`;
    }

    const scale = detectedVoiceScale || (sliderMax <= 1 ? 'unit' : 'percent');
    const valueForVoice = scale === 'unit' ? pct / 100 : pct;
    callVoice('setMixerChannel', channel, valueForVoice);
  }

  function handleMixerPresetClick(presetName) {
    unlockVoiceOnInteraction();
    callVoice('playMenuSelect');

    const voice = global.VoiceSystem;
    if (voice && typeof voice.applyMixerPreset === 'function') {
      try {
        voice.applyMixerPreset(presetName);
      } catch (_) {
        // Ignore audio preset error
      }
      syncMixerFromVoice();
    } else if (FALLBACK_MIXER_PRESETS[presetName]) {
      syncMixerSlidersFromVolumes(FALLBACK_MIXER_PRESETS[presetName]);
    }

    if (presetName === 'reset') {
      clearActiveMixerPresetHighlight();
    } else {
      setActiveMixerPresetHighlight(presetName);
    }
  }

  function bindMixer() {
    syncMixerFromVoice();

    MIXER_CHANNELS.forEach((ch) => {
      const slider = mixerSliders[ch];
      if (slider) {
        slider.addEventListener('input', () => {
          handleMixerChannelInput(ch, slider);
        });
      }
    });

    Object.keys(mixerPresetBtns).forEach((preset) => {
      const btn = mixerPresetBtns[preset];
      if (btn) {
        btn.addEventListener('click', () => {
          handleMixerPresetClick(preset);
        });
      }
    });

    bindBgmPlayer();
  }

  // --- BGM Music Player (inside Sound Mixer) ---

  function renderBgmUI(state) {
    const s = state && typeof state === 'object' ? state : callVoice('getBgmState');
    if (!s || typeof s !== 'object') {
      return;
    }
    const playing = Boolean(s.playing);
    if (bgmBtnToggle) {
      bgmBtnToggle.textContent = playing ? '❚❚ PAUSE' : '▶ PLAY';
      bgmBtnToggle.setAttribute('aria-pressed', String(playing));
      bgmBtnToggle.classList.toggle('active', playing);
    }
    if (bgmTrackTitleEl && s.trackTitle) {
      let title = s.trackTitle;
      if (s.trackId === 'online_radio' && playing) {
        if (s.isRadioLive) { title += ' • LIVE'; }
      }
      bgmTrackTitleEl.textContent = title;
    }
    const vol = clamp(Math.round(Number(s.volume) || 0), 0, 100);
    if (bgmSlider && !(typeof document !== 'undefined' && document.activeElement === bgmSlider)) {
      bgmSlider.value = String(vol);
    }
    if (bgmValEl) {
      bgmValEl.textContent = `${vol}%`;
    }
    bgmTrackButtons.forEach((btn) => {
      const isMatch = btn.getAttribute('data-bgm-track') === s.trackId;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    });
    if (mascotContainer && mascotContainer.classList) {
      mascotContainer.classList.toggle('bgm-playing', playing);
    }
  }

  function bindBgmPlayer() {
    if (bgmBtnToggle) {
      bgmBtnToggle.addEventListener('click', () => {
        unlockVoiceOnInteraction();
        renderBgmUI(callVoice('toggleBgm'));
      });
    }
    if (bgmBtnPrev) {
      bgmBtnPrev.addEventListener('click', () => {
        unlockVoiceOnInteraction();
        renderBgmUI(callVoice('prevBgmTrack'));
      });
    }
    if (bgmBtnNext) {
      bgmBtnNext.addEventListener('click', () => {
        unlockVoiceOnInteraction();
        renderBgmUI(callVoice('nextBgmTrack'));
      });
    }
    bgmTrackButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        unlockVoiceOnInteraction();
        const trackId = btn.getAttribute('data-bgm-track');
        if (trackId) {
          renderBgmUI(callVoice('setBgmTrack', trackId, true));
        }
      });
    });
    if (bgmSlider) {
      bgmSlider.addEventListener('input', () => {
        const vol = clamp(Math.round(Number(bgmSlider.value) || 0), 0, 100);
        if (bgmValEl) {
          bgmValEl.textContent = `${vol}%`;
        }
        callVoice('setBgmVolume', vol);
      });
    }
    if (!bgmListenerBound && typeof global.addEventListener === 'function') {
      bgmListenerBound = true;
      global.addEventListener('bibi:bgm-change', (evt) => {
        renderBgmUI(evt && evt.detail);
      });
    }
    renderBgmUI();
  }

  // --- Module 5: Pet Care & Daily Fortune ---

  function loadPetState() {
    const raw = safeStorageGet(STORAGE_KEY_PET);
    if (!raw) {
      petState = { ...PET_DEFAULT_STATE, lastUpdated: Date.now() };
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      petState = {
        energy: clamp(parsed && parsed.energy !== undefined ? parsed.energy : PET_DEFAULT_STATE.energy, 0, 100),
        mood: clamp(parsed && parsed.mood !== undefined ? parsed.mood : PET_DEFAULT_STATE.mood, 0, 100),
        sync: clamp(parsed && parsed.sync !== undefined ? parsed.sync : PET_DEFAULT_STATE.sync, 0, 100),
        lastFortune: parsed && typeof parsed.lastFortune === 'string' ? parsed.lastFortune : '',
        lastUpdated: parsed && Number.isFinite(Number(parsed.lastUpdated)) ? Number(parsed.lastUpdated) : Date.now()
      };
    } catch (_) {
      petState = { ...PET_DEFAULT_STATE, lastUpdated: Date.now() };
    }
  }

  function savePetState() {
    petState.lastUpdated = Date.now();
    safeStorageSet(STORAGE_KEY_PET, JSON.stringify(petState));
  }

  function renderPetUI(customStatusMessage) {
    const stats = [
      [petBarEnergy, petValEnergy, petState.energy],
      [petBarMood, petValMood, petState.mood],
      [petBarSync, petValSync, petState.sync]
    ];

    stats.forEach(([barEl, valEl, value]) => {
      const clamped = clamp(value, 0, 100);
      if (barEl) {
        barEl.style.width = `${clamped}%`;
        barEl.setAttribute('aria-valuenow', String(clamped));
      }
      if (valEl) {
        valEl.textContent = `${clamped}%`;
      }
    });

    if (petStatusMessageEl) {
      if (typeof customStatusMessage === 'string' && customStatusMessage) {
        petStatusMessageEl.textContent = customStatusMessage;
      } else if (petState.lastFortune) {
        petStatusMessageEl.textContent = petState.lastFortune;
      } else {
        petStatusMessageEl.textContent = 'บีบีกำลังลอยตัวสบายใจ ดูแลบีบีหรือเสี่ยงทายดวงวันนี้ได้เลย เมี๊ยว~';
      }
    }
  }

  function spawnFloatingHearts(container) {
    if (!container || !doc || typeof doc.createElement !== 'function') {
      return;
    }
    const heartCount = 2 + Math.floor(Math.random() * 2);

    for (let i = 0; i < heartCount; i += 1) {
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

  function triggerMascotJumpAndHearts() {
    if (!mascotContainer) {
      return;
    }
    if (petJumpTimerId !== null) {
      clearTimeout(petJumpTimerId);
      petJumpTimerId = null;
    }

    mascotContainer.classList.remove('mascot-jump');
    void mascotContainer.offsetWidth;
    mascotContainer.classList.add('mascot-jump');

    petJumpTimerId = setTimeout(() => {
      if (mascotContainer) {
        mascotContainer.classList.remove('mascot-jump');
      }
      petJumpTimerId = null;
    }, 550);

    spawnFloatingHearts(mascotContainer);
  }

  function triggerTemporaryMascotClass(className, durationMs, timerType) {
    if (!mascotContainer) {
      return;
    }

    if (timerType === 'eating') {
      if (eatingTimerId !== null) {
        clearTimeout(eatingTimerId);
        eatingTimerId = null;
      }
      mascotContainer.classList.remove('pet-fortune');
    } else if (timerType === 'fortune') {
      if (fortuneTimerId !== null) {
        clearTimeout(fortuneTimerId);
        fortuneTimerId = null;
      }
      mascotContainer.classList.remove('pet-eating');
    }

    mascotContainer.classList.remove(className);
    void mascotContainer.offsetWidth;
    mascotContainer.classList.add(className);

    const timerId = setTimeout(() => {
      if (mascotContainer) {
        mascotContainer.classList.remove(className);
      }
      if (timerType === 'eating') {
        eatingTimerId = null;
      } else if (timerType === 'fortune') {
        fortuneTimerId = null;
      }
    }, durationMs);

    if (timerType === 'eating') {
      eatingTimerId = timerId;
    } else if (timerType === 'fortune') {
      fortuneTimerId = timerId;
    }
  }

  function handlePetFeed() {
    unlockVoiceOnInteraction();
    petState.energy = clamp(petState.energy + 15, 0, 100);
    petState.mood = clamp(petState.mood + 8, 0, 100);
    savePetState();

    if (hasVoiceMethod('playPurrBurst')) {
      callVoice('playPurrBurst');
    } else {
      callVoice('playMascotChirp');
    }

    triggerTemporaryMascotClass('pet-eating', 1600, 'eating');

    const picked = pickNonRepeating(PET_SNACK_REACTIONS, lastSnackIdx);
    lastSnackIdx = picked.idx;
    renderPetUI(picked.text);
  }

  function handlePetPat() {
    unlockVoiceOnInteraction();
    petState.mood = clamp(petState.mood + 15, 0, 100);
    petState.sync = clamp(petState.sync + 8, 0, 100);
    savePetState();

    if (hasVoiceMethod('playPurrBurst')) {
      callVoice('playPurrBurst');
    } else {
      callVoice('playMascotChirp');
    }

    triggerMascotJumpAndHearts();

    const picked = pickNonRepeating(PET_PAT_REACTIONS, lastPatIdx);
    lastPatIdx = picked.idx;
    renderPetUI(picked.text);
  }

  function handlePetFortune() {
    unlockVoiceOnInteraction();
    petState.sync = clamp(petState.sync + 5, 0, 100);

    const picked = pickNonRepeating(DAILY_FORTUNES, lastFortuneIdx);
    lastFortuneIdx = picked.idx;
    petState.lastFortune = picked.text;
    savePetState();

    if (hasVoiceMethod('playQuestComplete')) {
      callVoice('playQuestComplete');
    } else {
      callVoice('playMascotChirp');
    }

    triggerTemporaryMascotClass('pet-fortune', 2200, 'fortune');
    renderPetUI(picked.text);
  }

  function bindPetCare() {
    loadPetState();
    renderPetUI();

    if (btnPetFeed) {
      btnPetFeed.addEventListener('click', handlePetFeed);
    }
    if (btnPetPat) {
      btnPetPat.addEventListener('click', handlePetPat);
    }
    if (btnPetFortune) {
      btnPetFortune.addEventListener('click', handlePetFortune);
    }
  }

  // --- Module 7: AGY & AI Quota Radar ---

  function cloneQuotaState(src) {
    const base = src && typeof src === 'object' ? src : QUOTA_DEFAULT_STATE;
    const srcPools = base.pools && typeof base.pools === 'object' ? base.pools : {};
    const defPools = QUOTA_DEFAULT_STATE.pools;

    return {
      selectedPool: QUOTA_POOLS_ORDER.indexOf(base.selectedPool) !== -1
        ? base.selectedPool
        : QUOTA_DEFAULT_STATE.selectedPool,
      updatedAt: Number.isFinite(Number(base.updatedAt)) && Number(base.updatedAt) >= 0
        ? Number(base.updatedAt)
        : 0,
      pools: {
        agy_gemini: {
          ...defPools.agy_gemini,
          ...(srcPools.agy_gemini && typeof srcPools.agy_gemini === 'object' ? srcPools.agy_gemini : {})
        },
        agy_claude: {
          ...defPools.agy_claude,
          ...(srcPools.agy_claude && typeof srcPools.agy_claude === 'object' ? srcPools.agy_claude : {})
        },
        bibi_api: {
          ...defPools.bibi_api,
          ...(srcPools.bibi_api && typeof srcPools.bibi_api === 'object' ? srcPools.bibi_api : {})
        },
        extra_ai: {
          ...defPools.extra_ai,
          ...(srcPools.extra_ai && typeof srcPools.extra_ai === 'object' ? srcPools.extra_ai : {})
        }
      }
    };
  }

  function normalizeStandardPool(rawPool, defaultPool) {
    const src = rawPool && typeof rawPool === 'object' ? rawPool : {};
    const label = typeof src.label === 'string' && src.label.trim()
      ? src.label.trim()
      : defaultPool.label;
    const rawPct = src.pct !== undefined && src.pct !== null ? Number(src.pct) : NaN;
    const pct = Number.isFinite(rawPct) ? clamp(Math.round(rawPct), 0, 100) : defaultPool.pct;
    const rawWeekly = src.weeklyPct !== undefined && src.weeklyPct !== null ? Number(src.weeklyPct) : NaN;
    const weeklyPct = Number.isFinite(rawWeekly)
      ? clamp(Math.round(rawWeekly), 0, 100)
      : defaultPool.weeklyPct;
    const rawReset = src.resetAt !== undefined && src.resetAt !== null ? Number(src.resetAt) : NaN;
    const resetAt = Number.isFinite(rawReset) && rawReset > 0 ? Math.floor(rawReset) : 0;

    return { label, pct, weeklyPct, resetAt };
  }

  function mergePoolObjects(primary, secondary) {
    const a = primary && typeof primary === 'object' ? primary : {};
    const b = secondary && typeof secondary === 'object' ? secondary : {};
    return { ...a, ...b };
  }

  function normalizeQuotaState(rawObj) {
    if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
      return cloneQuotaState(QUOTA_DEFAULT_STATE);
    }

    const defPools = QUOTA_DEFAULT_STATE.pools;
    const rawPools = rawObj.pools && typeof rawObj.pools === 'object' ? rawObj.pools : {};
    const rawBibi = mergePoolObjects(rawPools.bibi_api, rawObj.bibi_api);
    const rawLimit = rawBibi.dailyLimit !== undefined && rawBibi.dailyLimit !== null
      ? Number(rawBibi.dailyLimit)
      : NaN;
    const dailyLimit = Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.floor(rawLimit)
      : defPools.bibi_api.dailyLimit;

    const rawUpdated = rawObj.updatedAt !== undefined && rawObj.updatedAt !== null
      ? Number(rawObj.updatedAt)
      : NaN;

    const mergedGemini = mergePoolObjects(rawPools.agy_gemini, rawObj.agy_gemini);
    const mergedClaude = mergePoolObjects(rawPools.agy_claude, rawObj.agy_claude);
    const mergedExtra = mergePoolObjects(
      mergePoolObjects(rawPools.extra_ai, rawObj.extra_ai),
      rawObj.extra
    );

    return {
      selectedPool: QUOTA_POOLS_ORDER.indexOf(rawObj.selectedPool) !== -1
        ? rawObj.selectedPool
        : QUOTA_DEFAULT_STATE.selectedPool,
      updatedAt: Number.isFinite(rawUpdated) && rawUpdated >= 0 ? Math.floor(rawUpdated) : 0,
      pools: {
        agy_gemini: normalizeStandardPool(mergedGemini, defPools.agy_gemini),
        agy_claude: normalizeStandardPool(mergedClaude, defPools.agy_claude),
        bibi_api: {
          label: typeof rawBibi.label === 'string' && rawBibi.label.trim()
            ? rawBibi.label.trim()
            : defPools.bibi_api.label,
          dailyLimit
        },
        extra_ai: normalizeStandardPool(mergedExtra, defPools.extra_ai)
      }
    };
  }

  function loadQuotaState() {
    const raw = safeStorageGet(STORAGE_KEY_QUOTA);
    if (!raw) {
      quotaState = cloneQuotaState(QUOTA_DEFAULT_STATE);
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      quotaState = normalizeQuotaState(parsed);
    } catch (_) {
      quotaState = cloneQuotaState(QUOTA_DEFAULT_STATE);
    }
  }

  function saveQuotaState() {
    safeStorageSet(STORAGE_KEY_QUOTA, JSON.stringify(quotaState));
  }

  function getApiUsageSafe() {
    const client = global.AIClient;
    if (client && typeof client.getApiUsage === 'function') {
      try {
        const usage = client.getApiUsage();
        if (usage && typeof usage === 'object') {
          return {
            ptDate: String(usage.ptDate || ''),
            count: Math.max(0, Math.floor(Number(usage.count) || 0))
          };
        }
      } catch (_) {
        // Fallback below
      }
    }

    const raw = safeStorageGet('bibi_api_rpd_usage');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            ptDate: String(parsed.ptDate || ''),
            count: Math.max(0, Math.floor(Number(parsed.count) || 0))
          };
        }
      } catch (_) {
        // Ignore malformed usage JSON
      }
    }
    return { ptDate: '', count: 0 };
  }

  function setApiUsageSafe(nextCount) {
    const safeCount = Math.max(0, Math.floor(Number(nextCount) || 0));
    const client = global.AIClient;
    if (client && typeof client.resetApiUsage === 'function') {
      try {
        return client.resetApiUsage(safeCount);
      } catch (_) {
        // Fallback below
      }
    }

    const fallback = { ptDate: '', count: safeCount };
    safeStorageSet('bibi_api_rpd_usage', JSON.stringify(fallback));
    return fallback;
  }

  function getMsUntilPacificMidnightSafe() {
    const client = global.AIClient;
    if (client && typeof client.getMsUntilPacificMidnight === 'function') {
      try {
        const ms = Number(client.getMsUntilPacificMidnight());
        if (Number.isFinite(ms) && ms >= 0) {
          return ms;
        }
      } catch (_) {
        // Fallback below
      }
    }
    const utcMinus8Ms = Date.now() - 8 * 3600000;
    const nextMidnightUtc = (Math.floor(utcMinus8Ms / 86400000) + 1) * 86400000 + 8 * 3600000;
    return Math.max(0, nextMidnightUtc - Date.now());
  }

  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
    const hours = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hours > 0) {
      return `${hours}h ${pad2(mins)}m`;
    }
    return `${mins}m ${pad2(secs)}s`;
  }

  function formatClockTime(ts) {
    const d = new Date(ts);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function applyBarTierClass(barEl, pct) {
    if (!barEl || !barEl.classList) {
      return;
    }
    barEl.classList.remove('tier-ok', 'tier-warn', 'tier-crit');
    if (pct > 50) {
      barEl.classList.add('tier-ok');
    } else if (pct >= 21) {
      barEl.classList.add('tier-warn');
    } else {
      barEl.classList.add('tier-crit');
    }
  }

  function setQuotaStatusOverride(text, durationMs = 7000) {
    quotaStatusOverride = {
      text: String(text || ''),
      expiresAt: durationMs > 0 ? Date.now() + durationMs : 0
    };
  }

  function clearQuotaStatusOverride() {
    quotaStatusOverride = { text: '', expiresAt: 0 };
  }

  function hasAnyActiveQuotaReset() {
    return ['agy_gemini', 'agy_claude', 'extra_ai'].some((key) => {
      const pool = quotaState.pools[key];
      return Boolean(pool && pool.resetAt > 0);
    });
  }

  function buildRemoteQuotaPayload() {
    const cloned = cloneQuotaState(quotaState);
    // Include top-level pool mirrors for seamless interoperability with backend/sync-agy-quota.sh
    return {
      ...cloned,
      agy_gemini: { ...cloned.pools.agy_gemini },
      agy_claude: { ...cloned.pools.agy_claude },
      extra: { ...cloned.pools.extra_ai }
    };
  }

  function mergeRemoteQuota(remoteObj) {
    const localSelected = quotaState.selectedPool;
    const normalized = normalizeQuotaState(remoteObj);
    quotaState = {
      selectedPool: QUOTA_POOLS_ORDER.indexOf(localSelected) !== -1
        ? localSelected
        : normalized.selectedPool,
      updatedAt: normalized.updatedAt,
      pools: normalized.pools
    };
    saveQuotaState();
  }

  function cancelPendingQuotaPush() {
    if (quotaPushDebounceId !== null) {
      clearTimeout(quotaPushDebounceId);
      quotaPushDebounceId = null;
    }
  }

  function scheduleDebouncedQuotaPush() {
    cancelPendingQuotaPush();
    const client = global.AIClient;
    if (
      !client ||
      typeof client.hasValidConfig !== 'function' ||
      !client.hasValidConfig() ||
      typeof client.pushRemoteQuota !== 'function'
    ) {
      return;
    }

    quotaPushDebounceId = setTimeout(() => {
      quotaPushDebounceId = null;
      const c = global.AIClient;
      if (
        !c ||
        typeof c.hasValidConfig !== 'function' ||
        !c.hasValidConfig() ||
        typeof c.pushRemoteQuota !== 'function' ||
        quotaSyncInFlight
      ) {
        return;
      }
      Promise.resolve(c.pushRemoteQuota(buildRemoteQuotaPayload())).catch(() => {
        // Silent background push ignores transient offline/network errors
      });
    }, QUOTA_PUSH_DEBOUNCE_MS);

    if (quotaPushDebounceId && typeof quotaPushDebounceId.unref === 'function') {
      quotaPushDebounceId.unref();
    }
  }

  function checkQuotaExpirations(options = {}) {
    const now = Date.now();
    const silent = Boolean(options && options.silent);
    const refilledLabels = [];

    ['agy_gemini', 'agy_claude', 'extra_ai'].forEach((key) => {
      const pool = quotaState.pools[key];
      if (pool && pool.resetAt > 0 && now >= pool.resetAt) {
        pool.pct = 100;
        pool.resetAt = 0;
        refilledLabels.push(pool.label);
      }
    });

    if (refilledLabels.length > 0) {
      quotaState.updatedAt = now;
      saveQuotaState();
      setQuotaStatusOverride(
        `🎉 โควตา ${refilledLabels.join(', ')} รีเฟรชครบ 100% แล้ว! ลุยต่อได้เลย เมี๊ยว~`,
        8000
      );
      if (!silent) {
        callVoice('playQuestComplete');
        triggerMascotJumpAndHearts();
      }
      scheduleDebouncedQuotaPush();
      return true;
    }

    return false;
  }

  function stopQuotaTickTimer() {
    if (quotaTickIntervalId !== null) {
      clearInterval(quotaTickIntervalId);
      quotaTickIntervalId = null;
    }
  }

  function ensureQuotaTickTimer() {
    const shouldTick = activeModule === 'quota' || hasAnyActiveQuotaReset();
    if (!shouldTick) {
      stopQuotaTickTimer();
      return;
    }
    if (quotaTickIntervalId !== null) {
      return;
    }
    quotaTickIntervalId = setInterval(() => {
      const expired = checkQuotaExpirations({ silent: false });
      if (activeModule === 'quota' || expired) {
        renderQuotaUI();
      }
      if (activeModule !== 'quota' && !hasAnyActiveQuotaReset()) {
        stopQuotaTickTimer();
      }
    }, 1000);

    if (quotaTickIntervalId && typeof quotaTickIntervalId.unref === 'function') {
      quotaTickIntervalId.unref();
    }
  }

  function renderQuotaUI() {
    const now = Date.now();
    const usage = getApiUsageSafe();
    const ptMidnightMs = getMsUntilPacificMidnightSafe();

    const bibiPool = quotaState.pools.bibi_api;
    const bibiLimit = Math.max(1, Number(bibiPool.dailyLimit) || 250);
    const bibiUsed = Math.max(0, Number(usage.count) || 0);
    const bibiRemaining = Math.max(0, bibiLimit - bibiUsed);
    const bibiPct = clamp(Math.round((bibiRemaining / bibiLimit) * 100), 0, 100);

    QUOTA_POOLS_ORDER.forEach((poolKey) => {
      const pool = quotaState.pools[poolKey];
      const cardEl = quotaCards[poolKey];
      const valEl = quotaVals[poolKey];
      const barEl = quotaBars[poolKey];
      const metaEl = quotaMetas[poolKey];
      const isSelected = quotaState.selectedPool === poolKey;

      if (cardEl) {
        if (cardEl.classList) {
          cardEl.classList.toggle('selected', isSelected);
        }
        if (typeof cardEl.setAttribute === 'function') {
          cardEl.setAttribute('aria-pressed', String(isSelected));
        }
      }

      if (poolKey === 'bibi_api') {
        if (valEl) {
          valEl.textContent = `${bibiPct}%`;
        }
        if (barEl) {
          barEl.style.width = `${bibiPct}%`;
          if (typeof barEl.setAttribute === 'function') {
            barEl.setAttribute('aria-valuenow', String(bibiPct));
          }
          applyBarTierClass(barEl, bibiPct);
        }
        if (metaEl) {
          metaEl.textContent = `${bibiUsed}/${bibiLimit} • PT ${formatCountdown(ptMidnightMs)}`;
        }
        return;
      }

      const pct = clamp(Math.round(Number(pool.pct)), 0, 100);
      const weeklyPct = clamp(Math.round(Number(pool.weeklyPct)), 0, 100);

      if (poolKey === 'extra_ai' && quotaExtraTitleEl) {
        quotaExtraTitleEl.textContent = pool.label;
      }
      if (valEl) {
        valEl.textContent = `${pct}%`;
      }
      if (barEl) {
        barEl.style.width = `${pct}%`;
        if (typeof barEl.setAttribute === 'function') {
          barEl.setAttribute('aria-valuenow', String(pct));
        }
        applyBarTierClass(barEl, pct);
      }
      if (metaEl) {
        if (pool.resetAt > 0 && pool.resetAt > now) {
          metaEl.textContent = `WK ${weeklyPct}% • ⏱ ${formatCountdown(pool.resetAt - now)}`;
        } else {
          metaEl.textContent = `WK ${weeklyPct}% • READY`;
        }
      }
    });

    const selectedKey = quotaState.selectedPool;
    const selectedPool = quotaState.pools[selectedKey] || quotaState.pools.agy_gemini;

    if (quotaSelectedLabelEl) {
      quotaSelectedLabelEl.textContent = selectedPool.label;
    }

    if (selectedKey === 'bibi_api') {
      setButtonLabel(quotaBtnWeekly, `LIM ${bibiLimit}`);
      setButtonLabel(quotaBtnTimer, '↺ RST 0');
    } else {
      setButtonLabel(quotaBtnWeekly, `WK ${selectedPool.weeklyPct}%`);
      if (selectedPool.resetAt > 0 && selectedPool.resetAt > now) {
        setButtonLabel(quotaBtnTimer, `⏱ ${formatCountdown(selectedPool.resetAt - now)}`);
      } else {
        setButtonLabel(quotaBtnTimer, '⏱ OFF');
      }
    }

    if (quotaStatusTextEl) {
      const hasOverride = Boolean(
        quotaStatusOverride.text &&
        (quotaStatusOverride.expiresAt === 0 || now < quotaStatusOverride.expiresAt)
      );
      if (hasOverride) {
        quotaStatusTextEl.textContent = quotaStatusOverride.text;
      } else {
        if (quotaStatusOverride.text) {
          clearQuotaStatusOverride();
        }
        if (selectedKey === 'bibi_api') {
          quotaStatusTextEl.textContent =
            `GEMINI API: ใช้ไป ${bibiUsed}/${bibiLimit} RPD (เหลือ ${bibiPct}%) • รีเซ็ต ${formatCountdown(ptMidnightMs)} (PT)`;
        } else if (selectedPool.resetAt > 0 && selectedPool.resetAt > now) {
          quotaStatusTextEl.textContent =
            `${selectedPool.label}: คงเหลือ ${selectedPool.pct}% (สัปดาห์ ${selectedPool.weeklyPct}%) • รีเซ็ตใน ${formatCountdown(selectedPool.resetAt - now)}`;
        } else if (selectedPool.pct <= 20) {
          quotaStatusTextEl.textContent =
            `⚠️ ${selectedPool.label} ใกล้หมดแล้ว (${selectedPool.pct}%)! กดปุ่ม ⏱ เพื่อตั้งเวลารอรีเซ็ตนะ เมี๊ยว~`;
        } else {
          quotaStatusTextEl.textContent =
            `${selectedPool.label}: คงเหลือ ${selectedPool.pct}% • สัปดาห์ ${selectedPool.weeklyPct}%`;
        }
      }
    }

    updateQuotaBadge();
    if (activeModule === 'quota') {
      updateMascotPose();
    }
  }

  function selectQuotaPool(poolKey) {
    if (QUOTA_POOLS_ORDER.indexOf(poolKey) === -1) {
      return;
    }
    unlockVoiceOnInteraction();
    callVoice('playMenuSelect');
    quotaState.selectedPool = poolKey;
    saveQuotaState();
    clearQuotaStatusOverride();
    renderQuotaUI();
  }

  function cycleExtraAiLabel() {
    const extra = quotaState.pools.extra_ai;
    const idx = QUOTA_EXTRA_LABELS.indexOf(extra.label);
    const nextLabel = QUOTA_EXTRA_LABELS[(idx + 1) % QUOTA_EXTRA_LABELS.length];
    extra.label = nextLabel;
    quotaState.updatedAt = Date.now();
    saveQuotaState();
    clearQuotaStatusOverride();
    renderQuotaUI();
    scheduleDebouncedQuotaPush();
  }

  function adjustSelectedQuotaPct(deltaPct) {
    unlockVoiceOnInteraction();
    callVoice('playBlip');

    const selectedKey = quotaState.selectedPool;
    if (selectedKey === 'bibi_api') {
      const limit = Math.max(1, Number(quotaState.pools.bibi_api.dailyLimit) || 250);
      const step = Math.max(1, Math.round(limit * 0.1));
      const currentCount = getApiUsageSafe().count;
      const nextCount = deltaPct < 0
        ? Math.min(Math.max(limit, currentCount), currentCount + step)
        : Math.max(0, currentCount - step);
      clearQuotaStatusOverride();
      setApiUsageSafe(nextCount);
      renderQuotaUI();
      return;
    }

    const pool = quotaState.pools[selectedKey];
    if (!pool) {
      return;
    }
    pool.pct = clamp(pool.pct + deltaPct, 0, 100);
    quotaState.updatedAt = Date.now();
    saveQuotaState();
    clearQuotaStatusOverride();
    renderQuotaUI();
    scheduleDebouncedQuotaPush();
  }

  function handleQuotaFullClick() {
    unlockVoiceOnInteraction();
    callVoice('playMenuSelect');

    const selectedKey = quotaState.selectedPool;
    if (selectedKey === 'bibi_api') {
      setQuotaStatusOverride('✨ รีเซ็ตยอดใช้ GEMINI API วันนี้เป็น 0 RPD แล้ว เมี๊ยว~', 5000);
      setApiUsageSafe(0);
      renderQuotaUI();
      return;
    }

    const pool = quotaState.pools[selectedKey];
    if (!pool) {
      return;
    }
    pool.pct = 100;
    pool.resetAt = 0;
    quotaState.updatedAt = Date.now();
    saveQuotaState();
    setQuotaStatusOverride(`✨ เติมโควตา ${pool.label} เต็ม 100% แล้ว เมี๊ยว~`, 5000);
    ensureQuotaTickTimer();
    renderQuotaUI();
    scheduleDebouncedQuotaPush();
  }

  function handleQuotaWeeklyClick() {
    unlockVoiceOnInteraction();
    callVoice('playBlip');

    const selectedKey = quotaState.selectedPool;
    if (selectedKey === 'bibi_api') {
      const pool = quotaState.pools.bibi_api;
      const idx = QUOTA_DAILY_LIMIT_PRESETS.indexOf(pool.dailyLimit);
      const nextLimit = QUOTA_DAILY_LIMIT_PRESETS[(idx + 1) % QUOTA_DAILY_LIMIT_PRESETS.length];
      pool.dailyLimit = nextLimit;
      quotaState.updatedAt = Date.now();
      saveQuotaState();
      const tierName = QUOTA_DAILY_LIMIT_TIERS[nextLimit] || 'Custom';
      setQuotaStatusOverride(`ตั้งขีดจำกัด GEMINI API เป็น ${nextLimit} RPD (${tierName}) แล้ว เมี๊ยว~`, 5000);
      renderQuotaUI();
      scheduleDebouncedQuotaPush();
      return;
    }

    const pool = quotaState.pools[selectedKey];
    if (!pool) {
      return;
    }
    pool.weeklyPct = pool.weeklyPct <= 0 ? 100 : Math.max(0, pool.weeklyPct - 10);
    quotaState.updatedAt = Date.now();
    saveQuotaState();
    clearQuotaStatusOverride();
    renderQuotaUI();
    scheduleDebouncedQuotaPush();
  }

  function handleQuotaTimerClick() {
    unlockVoiceOnInteraction();
    callVoice('playBlip');

    const selectedKey = quotaState.selectedPool;
    if (selectedKey === 'bibi_api') {
      setQuotaStatusOverride('↺ รีเซ็ตยอดใช้ GEMINI API วันนี้เป็น 0 RPD แล้ว เมี๊ยว~', 5000);
      setApiUsageSafe(0);
      renderQuotaUI();
      return;
    }

    const pool = quotaState.pools[selectedKey];
    if (!pool) {
      return;
    }

    const now = Date.now();
    let nextHours;
    if (!pool.resetAt || pool.resetAt <= now) {
      nextHours = 5;
    } else {
      const remainingMs = pool.resetAt - now;
      const currentBucket = Math.min(5, Math.max(1, Math.ceil(remainingMs / 3600000)));
      nextHours = currentBucket > 1 ? currentBucket - 1 : 0;
    }

    pool.resetAt = nextHours > 0 ? now + nextHours * 3600000 : 0;
    quotaState.updatedAt = now;
    saveQuotaState();
    clearQuotaStatusOverride();
    ensureQuotaTickTimer();
    renderQuotaUI();
    scheduleDebouncedQuotaPush();
  }

  async function runSilentBackgroundPull() {
    const client = global.AIClient;
    if (
      !client ||
      typeof client.hasValidConfig !== 'function' ||
      !client.hasValidConfig() ||
      typeof client.fetchRemoteQuota !== 'function' ||
      quotaSyncInFlight
    ) {
      return false;
    }

    try {
      const remote = await client.fetchRemoteQuota();
      const remoteUpdatedAt = remote && Number.isFinite(Number(remote.updatedAt))
        ? Number(remote.updatedAt)
        : 0;
      if (remote && remoteUpdatedAt > quotaState.updatedAt) {
        mergeRemoteQuota(remote);
        checkQuotaExpirations({ silent: true });
        ensureQuotaTickTimer();
        renderQuotaUI();
        return true;
      }
    } catch (_) {
      // Ignore silent background sync errors when offline or unconfigured
    }
    return false;
  }

  async function handleQuotaSyncClick() {
    unlockVoiceOnInteraction();
    callVoice('playMenuSelect');

    const client = global.AIClient;
    if (!client || typeof client.hasValidConfig !== 'function' || !client.hasValidConfig()) {
      setQuotaStatusOverride(
        'ยังไม่ได้ตั้งค่า Proxy URL — กดปุ่ม SETUP เพื่อซิงก์ข้ามเครื่อง หรือปรับค่าบนเครื่องนี้ได้เลย เมี๊ยว~',
        7000
      );
      renderQuotaUI();
      return;
    }

    if (quotaSyncInFlight) {
      return;
    }

    cancelPendingQuotaPush();
    quotaSyncInFlight = true;
    if (quotaBtnSync) {
      quotaBtnSync.disabled = true;
    }
    setQuotaStatusOverride('กำลังซิงก์โควตากับ Cloud...', 0);
    renderQuotaUI();

    try {
      const remote = typeof client.fetchRemoteQuota === 'function'
        ? await client.fetchRemoteQuota()
        : null;
      const remoteUpdatedAt = remote && Number.isFinite(Number(remote.updatedAt))
        ? Number(remote.updatedAt)
        : 0;

      if (remote && remoteUpdatedAt > quotaState.updatedAt) {
        mergeRemoteQuota(remote);
        checkQuotaExpirations({ silent: false });
        ensureQuotaTickTimer();
        setQuotaStatusOverride(
          `☁ ดึงโควตาล่าสุดจาก Cloud แล้ว (${formatClockTime(Date.now())}) เมี๊ยว~`,
          7000
        );
      } else {
        if (quotaState.updatedAt === 0) {
          quotaState.updatedAt = Date.now();
          saveQuotaState();
        }
        if (typeof client.pushRemoteQuota === 'function') {
          await client.pushRemoteQuota(buildRemoteQuotaPayload());
        }
        setQuotaStatusOverride(
          `☁ ซิงก์ขึ้น Cloud เรียบร้อย (${formatClockTime(Date.now())}) เมี๊ยว~`,
          7000
        );
      }
      renderQuotaUI();
    } catch (err) {
      const msg = err && err.message
        ? err.message
        : 'ซิงก์ข้อมูลไม่สำเร็จ ลองใหม่อีกครั้งนะ เมี๊ยว~';
      setQuotaStatusOverride(`⚠️ ${msg}`, 7000);
      renderQuotaUI();
    } finally {
      quotaSyncInFlight = false;
      if (quotaBtnSync) {
        quotaBtnSync.disabled = false;
      }
    }
  }

  function handleApiUsageEvent() {
    renderQuotaUI();
  }

  function bindQuota() {
    loadQuotaState();
    checkQuotaExpirations({ silent: true });
    renderQuotaUI();
    ensureQuotaTickTimer();

    QUOTA_POOLS_ORDER.forEach((poolKey) => {
      const cardEl = quotaCards[poolKey];
      if (!cardEl) {
        return;
      }
      const activateCard = () => {
        if (poolKey === 'extra_ai' && quotaState.selectedPool === 'extra_ai') {
          unlockVoiceOnInteraction();
          callVoice('playBlip');
          cycleExtraAiLabel();
          return;
        }
        selectQuotaPool(poolKey);
      };

      cardEl.addEventListener('click', activateCard);
      cardEl.addEventListener('keydown', (event) => {
        if (event && (event.key === 'Enter' || event.key === ' ')) {
          if (typeof event.preventDefault === 'function') {
            event.preventDefault();
          }
          activateCard();
        }
      });

      if (poolKey === 'extra_ai') {
        cardEl.addEventListener('dblclick', (event) => {
          if (event && event.detail >= 2) {
            return;
          }
          unlockVoiceOnInteraction();
          callVoice('playBlip');
          quotaState.selectedPool = 'extra_ai';
          cycleExtraAiLabel();
        });
      }
    });

    if (quotaBtnMinus) {
      quotaBtnMinus.addEventListener('click', () => adjustSelectedQuotaPct(-10));
    }
    if (quotaBtnPlus) {
      quotaBtnPlus.addEventListener('click', () => adjustSelectedQuotaPct(10));
    }
    if (quotaBtnFull) {
      quotaBtnFull.addEventListener('click', handleQuotaFullClick);
    }
    if (quotaBtnWeekly) {
      quotaBtnWeekly.addEventListener('click', handleQuotaWeeklyClick);
    }
    if (quotaBtnTimer) {
      quotaBtnTimer.addEventListener('click', handleQuotaTimerClick);
    }
    if (quotaBtnSync) {
      quotaBtnSync.addEventListener('click', () => {
        handleQuotaSyncClick();
      });
    }

    if (global && typeof global.addEventListener === 'function') {
      global.addEventListener('bibi:api-usage', handleApiUsageEvent);
    }

    if (quotaSyncIntervalId !== null) {
      clearInterval(quotaSyncIntervalId);
    }
    quotaSyncIntervalId = setInterval(() => {
      runSilentBackgroundPull();
    }, QUOTA_SYNC_INTERVAL_MS);
    if (quotaSyncIntervalId && typeof quotaSyncIntervalId.unref === 'function') {
      quotaSyncIntervalId.unref();
    }

    runSilentBackgroundPull();
  }

  // --- Initialization & Public API ---

  function init() {
    queryElements();

    if (!initialized) {
      initialized = true;
      bindNavigation();
      bindPomodoro();
      bindQuests();
      bindMixer();
      bindPetCare();
      bindQuota();
    } else {
      syncMixerFromVoice();
      renderQuotaUI();
    }

    switchModule('chat', { silent: true });
  }

  function getActiveModule() {
    return activeModule;
  }

  function getQuotaState() {
    return cloneQuotaState(quotaState);
  }

  const MenuModules = {
    init,
    switchModule,
    getActiveModule,
    awardExp,
    syncZenClock,
    syncMixerFromVoice,
    getQuotaState,
    syncQuota: handleQuotaSyncClick,
    refreshQuotaUI: renderQuotaUI
  };

  global.MenuModules = MenuModules;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MenuModules;
  }
})(
  typeof window !== 'undefined' ? window : globalThis,
  typeof document !== 'undefined' ? document : null
);
