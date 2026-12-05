/**
 * BiBi AI Companion - Widgets & Hardware Bridge (Cozy Lo-Fi / 16-Bit RPG Edition)
 * Exposes `window.Widgets` for clock, dynamic time/weather themes, battery status,
 * and screen wake lock management.
 */
(function (global) {
  'use strict';

  var DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var THEME_MODES = ['auto', 'day', 'sunset', 'night'];
  var THEME_CLASSES = ['theme-day', 'theme-sunset', 'theme-night'];
  var STORAGE_KEY_UI_THEME = 'bibi_ui_theme';
  var UI_THEMES = ['blackcat', 'pixel16'];
  var DEFAULT_UI_THEME = 'blackcat';
  var RAIN_WEATHER_CODES = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99];
  var WEATHER_REFRESH_MS = 15 * 60 * 1000;
  var DEFAULT_LAT = 13.7563;
  var DEFAULT_LON = 100.5018;

  var clockIntervalId = null;
  var weatherIntervalId = null;
  var themeMode = 'auto';
  var uiTheme = DEFAULT_UI_THEME;
  var uiThemeStorageFailed = false;

  var manualRainOverride = false;
  var manualRainState = false;
  var weatherCoords = { lat: DEFAULT_LAT, lon: DEFAULT_LON };

  var batteryRef = null;
  var batteryListenerAttached = false;

  var wakeLockEnabled = false;
  var wakeLockSentinel = null;
  var wakeLockListenerAttached = false;

  function getDoc() {
    if (typeof document !== 'undefined' && document) {
      return document;
    }
    if (global && global.document) {
      return global.document;
    }
    return null;
  }

  function getStorage() {
    try {
      if (global && global.localStorage) {
        return global.localStorage;
      }
    } catch (_err) {
      // Ignore restricted storage access
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        return localStorage;
      }
    } catch (_err2) {
      // Ignore restricted storage access
    }
    return null;
  }

  function getEl(id) {
    var doc = getDoc();
    if (!doc || typeof doc.getElementById !== 'function') {
      return null;
    }
    return doc.getElementById(id);
  }

  function pad2(num) {
    return num < 10 ? '0' + num : String(num);
  }

  function getAutoThemeForHour(hour) {
    if (hour >= 6 && hour <= 16) {
      return 'day';
    }
    if (hour >= 17 && hour <= 18) {
      return 'sunset';
    }
    return 'night';
  }

  function resolveActiveTheme(date) {
    if (themeMode !== 'auto') {
      return themeMode;
    }
    var now = date instanceof Date ? date : new Date();
    return getAutoThemeForHour(now.getHours());
  }

  function applySceneTheme(activeTheme) {
    var sceneBg = getEl('scene-bg');
    var targetClass = 'theme-' + activeTheme;

    if (!sceneBg || !sceneBg.classList) {
      return activeTheme;
    }

    for (var i = 0; i < THEME_CLASSES.length; i += 1) {
      var cls = THEME_CLASSES[i];
      if (cls !== targetClass) {
        sceneBg.classList.remove(cls);
      }
    }

    if (!sceneBg.classList.contains(targetClass)) {
      sceneBg.classList.add(targetClass);
    }

    return activeTheme;
  }

  function updateClockDisplay() {
    var now = new Date();
    var timeStr = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    var dateStr =
      DAYS[now.getDay()] +
      ' ' +
      now.getDate() +
      ' ' +
      MONTHS[now.getMonth()] +
      ' ' +
      now.getFullYear();

    var timeEl = getEl('clock-time');
    if (timeEl && timeEl.textContent !== timeStr) {
      timeEl.textContent = timeStr;
    }

    var dateEl = getEl('clock-date');
    if (dateEl && dateEl.textContent !== dateStr) {
      dateEl.textContent = dateStr;
    }

    applySceneTheme(resolveActiveTheme(now));
  }

  /**
   * Initializes the 24-hour clock, uppercase date, and automatic time-of-day scene theme.
   */
  function initClock() {
    updateClockDisplay();
    if (clockIntervalId !== null) {
      clearInterval(clockIntervalId);
    }
    clockIntervalId = setInterval(updateClockDisplay, 1000);
  }

  /**
   * Sets theme mode ('auto' | 'day' | 'sunset' | 'night') and updates #scene-bg immediately.
   * @param {string} mode
   * @returns {'day'|'sunset'|'night'}
   */
  function setThemeMode(mode) {
    var normalized = typeof mode === 'string' ? mode.toLowerCase().trim() : 'auto';
    if (THEME_MODES.indexOf(normalized) === -1) {
      normalized = 'auto';
    }
    themeMode = normalized;
    return applySceneTheme(resolveActiveTheme(new Date()));
  }

  /**
   * Returns current theme override mode ('auto' | 'day' | 'sunset' | 'night').
   * @returns {'auto'|'day'|'sunset'|'night'}
   */
  function getThemeMode() {
    return themeMode;
  }

  function normalizeUiTheme(theme) {
    if (typeof theme !== 'string') {
      return DEFAULT_UI_THEME;
    }
    var normalized = theme.toLowerCase().trim();
    return UI_THEMES.indexOf(normalized) !== -1 ? normalized : DEFAULT_UI_THEME;
  }

  function applyUiThemeClasses(targetEl, nextTheme) {
    if (!targetEl || !targetEl.classList) {
      return;
    }
    for (var i = 0; i < UI_THEMES.length; i += 1) {
      targetEl.classList.remove('ui-theme-' + UI_THEMES[i]);
    }
    targetEl.classList.add('ui-theme-' + nextTheme);
  }

  /**
   * Reads saved UI visual theme ('blackcat' | 'pixel16') from localStorage safely.
   * @returns {'blackcat'|'pixel16'}
   */
  function getUiTheme() {
    var storage = getStorage();
    if (storage && typeof storage.getItem === 'function') {
      try {
        var saved = storage.getItem(STORAGE_KEY_UI_THEME);
        if (saved !== null && saved !== undefined && saved !== '') {
          uiTheme = normalizeUiTheme(saved);
          return uiTheme;
        }
        return uiThemeStorageFailed ? uiTheme : DEFAULT_UI_THEME;
      } catch (_err) {
        // Fall through to in-memory theme state
      }
    }
    return uiTheme;
  }

  /**
   * Sets UI visual theme ('blackcat' | 'pixel16'), persists it, updates DOM classes/nameplate,
   * and dispatches 'bibi:ui-theme-change'.
   * @param {string} theme
   * @returns {'blackcat'|'pixel16'}
   */
  function setUiTheme(theme) {
    var nextTheme = normalizeUiTheme(theme);
    uiTheme = nextTheme;

    var storage = getStorage();
    if (storage && typeof storage.setItem === 'function') {
      try {
        storage.setItem(STORAGE_KEY_UI_THEME, nextTheme);
        uiThemeStorageFailed = false;
      } catch (_err) {
        uiThemeStorageFailed = true;
      }
    } else {
      uiThemeStorageFailed = true;
    }

    var doc = getDoc();
    if (doc) {
      var appEl = typeof doc.getElementById === 'function' ? doc.getElementById('app-container') : null;
      applyUiThemeClasses(appEl, nextTheme);
      applyUiThemeClasses(doc.body, nextTheme);

      var nameplateEl = null;
      if (typeof doc.querySelector === 'function') {
        nameplateEl = doc.querySelector('#rpg-dialog-box .rpg-nameplate');
      }
      if (!nameplateEl && typeof doc.getElementById === 'function') {
        var dialogBox = doc.getElementById('rpg-dialog-box');
        if (dialogBox && typeof dialogBox.querySelector === 'function') {
          nameplateEl = dialogBox.querySelector('.rpg-nameplate');
        }
      }
      if (nameplateEl) {
        nameplateEl.textContent =
          nextTheme === 'pixel16' ? '[ BIBI - SPACE CAT ]' : '[ BIBI • BLACK CAT ]';
      }
    }

    try {
      var CustomEvt =
        (global && typeof global.CustomEvent === 'function' && global.CustomEvent) ||
        (typeof CustomEvent === 'function' ? CustomEvent : null);
      if (global && typeof global.dispatchEvent === 'function' && CustomEvt) {
        global.dispatchEvent(
          new CustomEvt('bibi:ui-theme-change', {
            detail: { theme: nextTheme }
          })
        );
      }
    } catch (_err) {
      // Ignore event dispatch errors in restricted environments
    }

    return nextTheme;
  }

  /**
   * Initializes UI visual theme from localStorage (defaults to 'blackcat').
   * @returns {'blackcat'|'pixel16'}
   */
  function initUiTheme() {
    return setUiTheme(getUiTheme());
  }

  /**
   * Toggles UI visual theme between 'blackcat' and 'pixel16'.
   * @returns {'blackcat'|'pixel16'}
   */
  function toggleUiTheme() {
    var current = getUiTheme();
    var nextTheme = current === 'blackcat' ? 'pixel16' : 'blackcat';
    return setUiTheme(nextTheme);
  }

  function mapWeatherCode(code) {
    var numericCode = Number(code);
    switch (numericCode) {
      case 0:
        return { label: 'Clear', icon: '☀' };
      case 1:
        return { label: 'Clear', icon: '🌤' };
      case 2:
        return { label: 'Cloudy', icon: '⛅' };
      case 3:
        return { label: 'Cloudy', icon: '☁' };
      case 45:
      case 48:
        return { label: 'Foggy', icon: '🌫' };
      case 51:
      case 53:
      case 55:
      case 56:
      case 57:
        return { label: 'Drizzle', icon: '🌦' };
      case 61:
      case 63:
      case 65:
      case 66:
      case 67:
      case 80:
      case 81:
      case 82:
        return { label: 'Rain', icon: '🌧' };
      case 71:
      case 73:
      case 75:
      case 77:
      case 85:
      case 86:
        return { label: 'Snow', icon: '❄' };
      case 95:
      case 96:
      case 99:
        return { label: 'Storm', icon: '⛈' };
      default:
        return { label: 'Clear', icon: '✦' };
    }
  }

  function notifyVoiceRain(isRaining) {
    if (
      global.VoiceSystem &&
      typeof global.VoiceSystem.setAmbientRain === 'function'
    ) {
      try {
        global.VoiceSystem.setAmbientRain(Boolean(isRaining));
      } catch (_err) {
        // Ignore downstream audio errors
      }
    }
  }

  function applyRainEffect(isRaining) {
    var active = Boolean(isRaining);
    var sceneBg = getEl('scene-bg');
    if (sceneBg && sceneBg.classList) {
      if (active) {
        sceneBg.classList.add('weather-rain');
      } else {
        sceneBg.classList.remove('weather-rain');
      }
    }
    notifyVoiceRain(active);
    return active;
  }

  function setWeatherFallback() {
    var weatherEl = getEl('weather-info');
    if (weatherEl) {
      weatherEl.textContent = '--°C Space Station';
    }
  }

  function fetchAndUpdateWeather() {
    if (typeof global.fetch !== 'function') {
      setWeatherFallback();
      return Promise.resolve({ ok: false, fallback: true });
    }

    var url =
      'https://api.open-meteo.com/v1/forecast?latitude=' +
      encodeURIComponent(weatherCoords.lat) +
      '&longitude=' +
      encodeURIComponent(weatherCoords.lon) +
      '&current_weather=true';

    return global
      .fetch(url)
      .then(function (response) {
        if (!response || !response.ok) {
          throw new Error('Weather API response not ok');
        }
        return response.json();
      })
      .then(function (data) {
        if (!data || !data.current_weather) {
          throw new Error('Malformed Open-Meteo payload');
        }

        var cw = data.current_weather;
        var temp =
          typeof cw.temperature === 'number' && !isNaN(cw.temperature)
            ? Math.round(cw.temperature)
            : '--';
        var code = Number(cw.weathercode);
        var mapped = mapWeatherCode(code);
        var isRaining = RAIN_WEATHER_CODES.indexOf(code) !== -1;

        var weatherEl = getEl('weather-info');
        if (weatherEl) {
          weatherEl.textContent = temp + '°C ' + mapped.label + ' ' + mapped.icon;
        }

        if (!manualRainOverride) {
          applyRainEffect(isRaining);
        }

        return {
          ok: true,
          temperature: temp,
          weathercode: code,
          status: mapped.label,
          raining: isRaining
        };
      })
      .catch(function () {
        setWeatherFallback();
        return { ok: false, fallback: true };
      });
  }

  /**
   * Fetches Open-Meteo current weather and refreshes every 15 minutes.
   * @param {number} [lat=13.7563]
   * @param {number} [lon=100.5018]
   * @returns {Promise<object>}
   */
  function initWeather(lat, lon) {
    var parsedLat = typeof lat === 'number' && !isNaN(lat) ? lat : Number(lat);
    var parsedLon = typeof lon === 'number' && !isNaN(lon) ? lon : Number(lon);

    weatherCoords.lat =
      lat !== undefined && lat !== null && !isNaN(parsedLat) ? parsedLat : DEFAULT_LAT;
    weatherCoords.lon =
      lon !== undefined && lon !== null && !isNaN(parsedLon) ? parsedLon : DEFAULT_LON;

    if (weatherIntervalId !== null) {
      clearInterval(weatherIntervalId);
    }
    weatherIntervalId = setInterval(fetchAndUpdateWeather, WEATHER_REFRESH_MS);

    return fetchAndUpdateWeather();
  }

  /**
   * Manually toggles `.weather-rain` on `#scene-bg` for preview/testing.
   * @returns {boolean} New rain active state
   */
  function toggleRainOverride() {
    manualRainOverride = true;
    var sceneBg = getEl('scene-bg');
    var nextState;

    if (sceneBg && sceneBg.classList) {
      nextState = !sceneBg.classList.contains('weather-rain');
    } else {
      nextState = !manualRainState;
    }

    manualRainState = nextState;
    applyRainEffect(nextState);
    return nextState;
  }

  function updateBatteryDisplay(battery) {
    var batteryEl = getEl('battery-level');
    if (!batteryEl || !battery) {
      return;
    }
    var rawLevel = typeof battery.level === 'number' && !isNaN(battery.level) ? battery.level : 1;
    var pct = Math.max(0, Math.min(100, Math.round(rawLevel * 100)));
    batteryEl.textContent = battery.charging ? pct + '% ⚡' : pct + '%';
  }

  function setBatteryFallback() {
    var batteryEl = getEl('battery-level');
    if (batteryEl) {
      batteryEl.textContent = 'PWR 100%';
    }
  }

  function handleBatteryChange() {
    if (batteryRef) {
      updateBatteryDisplay(batteryRef);
    }
  }

  /**
   * Initializes battery monitor via navigator.getBattery() with graceful AC fallback.
   * @returns {Promise<void>}
   */
  function initBattery() {
    if (
      typeof navigator === 'undefined' ||
      typeof navigator.getBattery !== 'function'
    ) {
      setBatteryFallback();
      return Promise.resolve();
    }

    try {
      return Promise.resolve(navigator.getBattery())
        .then(function (battery) {
          if (!battery || typeof battery.level !== 'number') {
            setBatteryFallback();
            return;
          }

          if (
            batteryRef &&
            batteryRef !== battery &&
            batteryListenerAttached &&
            typeof batteryRef.removeEventListener === 'function'
          ) {
            batteryRef.removeEventListener('levelchange', handleBatteryChange);
            batteryRef.removeEventListener('chargingchange', handleBatteryChange);
            batteryListenerAttached = false;
          }

          batteryRef = battery;
          updateBatteryDisplay(battery);

          if (!batteryListenerAttached && typeof battery.addEventListener === 'function') {
            battery.addEventListener('levelchange', handleBatteryChange);
            battery.addEventListener('chargingchange', handleBatteryChange);
            batteryListenerAttached = true;
          }
        })
        .catch(function () {
          setBatteryFallback();
        });
    } catch (_err) {
      setBatteryFallback();
      return Promise.resolve();
    }
  }

  function requestScreenWakeLock() {
    if (
      typeof navigator === 'undefined' ||
      !('wakeLock' in navigator) ||
      !navigator.wakeLock ||
      typeof navigator.wakeLock.request !== 'function'
    ) {
      return Promise.resolve(false);
    }

    if (wakeLockSentinel && wakeLockSentinel.released === false) {
      return Promise.resolve(true);
    }

    try {
      return Promise.resolve(navigator.wakeLock.request('screen'))
        .then(function (sentinel) {
          wakeLockSentinel = sentinel || null;
          if (wakeLockSentinel && typeof wakeLockSentinel.addEventListener === 'function') {
            wakeLockSentinel.addEventListener('release', function () {
              if (wakeLockSentinel === sentinel) {
                wakeLockSentinel = null;
              }
            });
          }
          return true;
        })
        .catch(function () {
          return false;
        });
    } catch (_err) {
      return Promise.resolve(false);
    }
  }

  function handleVisibilityChange() {
    if (
      wakeLockEnabled &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
    ) {
      requestScreenWakeLock();
    }
  }

  /**
   * Safely requests a screen WakeLock and re-acquires when tab returns to visible state.
   * @returns {Promise<boolean>}
   */
  function enableWakeLock() {
    wakeLockEnabled = true;

    if (
      !wakeLockListenerAttached &&
      typeof document !== 'undefined' &&
      typeof document.addEventListener === 'function'
    ) {
      document.addEventListener('visibilitychange', handleVisibilityChange);
      wakeLockListenerAttached = true;
    }

    return requestScreenWakeLock();
  }

  var Widgets = {
    initClock: initClock,
    setThemeMode: setThemeMode,
    getThemeMode: getThemeMode,
    initUiTheme: initUiTheme,
    setUiTheme: setUiTheme,
    toggleUiTheme: toggleUiTheme,
    getUiTheme: getUiTheme,
    initWeather: initWeather,
    toggleRainOverride: toggleRainOverride,
    initBattery: initBattery,
    enableWakeLock: enableWakeLock
  };

  global.Widgets = Widgets;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Widgets;
  }
})(typeof window !== 'undefined' ? window : globalThis);
