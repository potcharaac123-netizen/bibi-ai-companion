/**
 * BiBi AI Companion - API Client (Google Apps Script Proxy & Cozy Demo Mode)
 * Exposes window.AIClient
 */
(function (global) {
  'use strict';

  const STORAGE_KEY_PROXY_URL = 'bibi_proxy_url';
  const STORAGE_KEY_ACCESS_PIN = 'bibi_access_pin';
  const STORAGE_KEY_API_USAGE = 'bibi_api_rpd_usage';
  const MAX_HISTORY = 6;
  const DEMO_DELAY_MS = 550;
  const REQUEST_TIMEOUT_MS = 25000;
  const UNCONFIGURED_SYNC_ERROR = 'กรุณาตั้งค่า Proxy URL ในปุ่ม SETUP ก่อนซิงก์ข้ามเครื่องนะ เมี๊ยว~';

  let history = [];
  let lastFallbackIndex = -1;
  const memoryStorageFallback = {
    [STORAGE_KEY_PROXY_URL]: '',
    [STORAGE_KEY_ACCESS_PIN]: '',
    [STORAGE_KEY_API_USAGE]: ''
  };

  function safeStorageGet(key) {
    try {
      if (global.localStorage) {
        return global.localStorage.getItem(key) || '';
      }
    } catch (_) {
      // Fallback for restricted storage environments
    }
    return memoryStorageFallback[key] || '';
  }

  function safeStorageSet(key, value) {
    memoryStorageFallback[key] = value;
    try {
      if (global.localStorage) {
        global.localStorage.setItem(key, value);
      }
    } catch (_) {
      // Keep in-memory fallback when localStorage is unavailable
    }
  }

  /**
   * Format a Date as YYYY-MM-DD in 'America/Los_Angeles' (Pacific Time),
   * with a safe UTC-8 fallback if Intl timeZone formatting throws.
   * @param {Date} [date=new Date()]
   * @returns {string}
   */
  function getPacificDateString(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;

    try {
      const formatted = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Los_Angeles',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(safeDate);
      if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
        return formatted;
      }

      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Los_Angeles',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(safeDate);
      const partMap = {};
      parts.forEach((p) => {
        partMap[p.type] = p.value;
      });
      if (partMap.year && partMap.month && partMap.day) {
        return `${partMap.year}-${partMap.month}-${partMap.day}`;
      }
    } catch (_) {
      // Fallback to UTC-8 below
    }

    const utcMinus8 = new Date(safeDate.getTime() - 8 * 3600000);
    const yyyy = utcMinus8.getUTCFullYear();
    const mm = String(utcMinus8.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(utcMinus8.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  /**
   * Compute milliseconds remaining until the next midnight in 'America/Los_Angeles' (Pacific Time).
   * @param {Date} [date=new Date()]
   * @returns {number}
   */
  function getMsUntilPacificMidnight(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;

    try {
      const ptDateStr = getPacificDateString(safeDate);
      const parts = ptDateStr.split('-').map((n) => parseInt(n, 10));
      const y = parts[0];
      const m = parts[1];
      const day = parts[2];

      if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(day)) {
        const tomorrowNoonUtc = new Date(Date.UTC(y, m - 1, day + 1, 12, 0, 0, 0));
        const tomorrowStr = getPacificDateString(tomorrowNoonUtc);
        const hourFmt = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/Los_Angeles',
          hour: '2-digit',
          hourCycle: 'h23'
        });

        const pdtMidnightUtc = Date.UTC(y, m - 1, day + 1, 7, 0, 0, 0);
        const pdtCandidate = new Date(pdtMidnightUtc);
        if (
          getPacificDateString(pdtCandidate) === tomorrowStr &&
          Number(hourFmt.format(pdtCandidate)) % 24 === 0
        ) {
          return Math.max(0, pdtMidnightUtc - safeDate.getTime());
        }

        const pstMidnightUtc = Date.UTC(y, m - 1, day + 1, 8, 0, 0, 0);
        const pstCandidate = new Date(pstMidnightUtc);
        if (
          getPacificDateString(pstCandidate) === tomorrowStr &&
          Number(hourFmt.format(pstCandidate)) % 24 === 0
        ) {
          return Math.max(0, pstMidnightUtc - safeDate.getTime());
        }
      }
    } catch (_) {
      // Fallback to UTC-8 below
    }

    const utcMinus8Ms = safeDate.getTime() - 8 * 3600000;
    const nextMidnightUtc = (Math.floor(utcMinus8Ms / 86400000) + 1) * 86400000 + 8 * 3600000;
    return Math.max(0, nextMidnightUtc - safeDate.getTime());
  }

  function dispatchApiUsageEvent(usage) {
    try {
      const CustomEvt =
        (global && typeof global.CustomEvent === 'function' && global.CustomEvent) ||
        (typeof CustomEvent === 'function' ? CustomEvent : null);
      if (global && typeof global.dispatchEvent === 'function' && CustomEvt) {
        global.dispatchEvent(
          new CustomEvt('bibi:api-usage', {
            detail: { ptDate: usage.ptDate, count: usage.count }
          })
        );
      }
    } catch (_) {
      // Ignore event dispatch errors in restricted environments
    }
  }

  /**
   * Read today's Gemini API RPD usage count (auto-resets whenever Pacific Time date changes).
   * @returns {{ ptDate: string, count: number }}
   */
  function getApiUsage() {
    const todayPt = getPacificDateString(new Date());
    const raw = safeStorageGet(STORAGE_KEY_API_USAGE);

    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.ptDate === todayPt) {
          const parsedCount = Number(parsed.count);
          const safeCount = Number.isFinite(parsedCount) && parsedCount >= 0
            ? Math.floor(parsedCount)
            : 0;
          return { ptDate: todayPt, count: safeCount };
        }
      } catch (_) {
        // Fall through to reset on malformed JSON
      }
    }

    const fresh = { ptDate: todayPt, count: 0 };
    safeStorageSet(STORAGE_KEY_API_USAGE, JSON.stringify(fresh));
    return { ptDate: fresh.ptDate, count: fresh.count };
  }

  /**
   * Set or reset today's Gemini API RPD usage count and notify listeners via 'bibi:api-usage'.
   * @param {number} [newCount=0]
   * @returns {{ ptDate: string, count: number }}
   */
  function resetApiUsage(newCount = 0) {
    const todayPt = getPacificDateString(new Date());
    const num = Number(newCount);
    const safeCount = Number.isFinite(num) && num >= 0 ? Math.floor(num) : 0;
    const next = { ptDate: todayPt, count: safeCount };
    safeStorageSet(STORAGE_KEY_API_USAGE, JSON.stringify(next));
    dispatchApiUsageEvent(next);
    return { ptDate: next.ptDate, count: next.count };
  }

  function incrementApiUsage() {
    const current = getApiUsage();
    return resetApiUsage(current.count + 1);
  }

  /**
   * Retrieve saved Proxy URL and Access PIN.
   * @returns {{ proxyUrl: string, pin: string }}
   */
  function getConfig() {
    return {
      proxyUrl: String(safeStorageGet(STORAGE_KEY_PROXY_URL)).trim(),
      pin: String(safeStorageGet(STORAGE_KEY_ACCESS_PIN)).trim()
    };
  }

  /**
   * Trim and persist Proxy URL and Access PIN to localStorage.
   * @param {string} proxyUrl
   * @param {string} pin
   * @returns {{ proxyUrl: string, pin: string }}
   */
  function saveConfig(proxyUrl, pin) {
    const cleanUrl = String(proxyUrl ?? '').trim();
    const cleanPin = String(pin ?? '').trim();
    safeStorageSet(STORAGE_KEY_PROXY_URL, cleanUrl);
    safeStorageSet(STORAGE_KEY_ACCESS_PIN, cleanPin);
    return { proxyUrl: cleanUrl, pin: cleanPin };
  }

  /**
   * Validate whether a usable HTTP(S) Proxy URL is configured.
   * @returns {boolean}
   */
  function hasValidConfig() {
    const { proxyUrl } = getConfig();
    return proxyUrl.startsWith('http://') || proxyUrl.startsWith('https://');
  }

  /**
   * Clear short-term conversation history.
   */
  function clearHistory() {
    history = [];
  }

  /**
   * Return a safe copy of current conversation history.
   * @returns {Array<{ role: 'user' | 'model', text: string }>}
   */
  function getHistory() {
    return history.map((entry) => ({
      role: entry.role,
      text: entry.text
    }));
  }

  function pushHistory(userText, modelText) {
    history.push({ role: 'user', text: userText });
    history.push({ role: 'model', text: modelText });
    if (history.length > MAX_HISTORY) {
      history = history.slice(history.length - MAX_HISTORY);
    }
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function formatThaiTimeReply() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const hour = now.getHours();

    if (hour >= 22 || hour < 5) {
      return `ตอนนี้เวลา ${hh} นาฬิกา ${mm} นาทีแล้วนะ เมี๊ยว~ ดึกมากแล้ว อย่าลืมพักผ่อนนอนหลับฝันดีใต้แสงดาวด้วยล่ะ`;
    }
    if (hour >= 17) {
      return `ตอนนี้เวลา ${hh} นาฬิกา ${mm} นาทีแล้ว เมี๊ยว~ ท้องฟ้ากำลังเปลี่ยนสีสวยเลย พักสายตาจากการจ้องจอบ้างนะ`;
    }
    return `ตอนนี้เวลา ${hh} นาฬิกา ${mm} นาทีแล้วนะ เมี๊ยว~ แผงโซลาร์ของบีบียังชาร์จพลังเต็มเปี่ยม พร้อมอยู่เป็นเพื่อนเธอเสมอเลย`;
  }

  function generateDemoReply(prompt) {
    const text = prompt.toLowerCase();

    // 1. Time / clock queries
    if (/(กี่โมง|เวลา|ตอนไหน|กี่ทุ่ม|วันอะไร|วันที่เท่าไร)/.test(text)) {
      return formatThaiTimeReply();
    }

    // 2. Explicit identity / name queries
    if (/(ชื่ออะไร|เป็นใคร|เธอคือ|คุณคือ|รู้จักตัว|แนะนำตัว)/.test(text)) {
      return 'ปิ๊บๆ บีบีเอง! หุ่นยนต์แมวอวกาศตัวจิ๋วประจำหน้าต่างยานลอยฟ้า พร้อมคอยเป็นเพื่อนคุยและให้กำลังใจเธอทุกวันเลย เมี๊ยว~';
    }

    // 3. Weather / rain queries
    if (/(ฝน|อากาศ|ร้อน|หนาว|แดด|พายุ|เมฆ|ลม)/.test(text)) {
      if (text.includes('ฝน')) {
        return 'เสียงฝนตกเบาๆ นอกหน้าต่างอวกาศฟังแล้วสบายใจจัง เมี๊ยว~ มานั่งซุกผ้าห่มอุ่นๆ ข้างบีบีด้วยกันไหม ปิ๊บๆ';
      }
      if (text.includes('ร้อน')) {
        return 'วันนี้อากาศอุ่นจังเลยนะ เมี๊ยว~ อย่าลืมจิบน้ำเย็นๆ ระบายความร้อนให้ซีพียูและร่างกายด้วยล่ะ';
      }
      if (text.includes('หนาว')) {
        return 'อากาศเย็นๆ แบบนี้เหมาะกับการจิบชาร้อนๆ แล้วเปิดโหมดสบายๆ ข้างบีบีที่สุดเลย เมี๊ยว~';
      }
      return 'เซนเซอร์หน้าต่างอวกาศเช็กบรรยากาศให้แล้วนะ ไม่ว่าวันนี้อากาศจะเป็นยังไง บีบีก็อยู่เป็นเพื่อนอุ่นใจตรงนี้เสมอ เมี๊ยว~';
    }

    // 4. Tired / sleepy / emotional care
    if (/(เหนื่อย|ง่วง|นอน|พัก|ท้อ|เครียด|เพลีย|ล้า|เศร้า|เบื่อ)/.test(text)) {
      if (/(ง่วง|นอน)/.test(text)) {
        return 'ถ้าง่วงแล้วก็นอนพักเถอะนะ เมี๊ยว~ เดี๋ยวบีบีหรี่ไฟหน้าต่างอวกาศเป็นเพื่อนเฝ้ายามให้เอง ฝันดีล่วงหน้าจ้า';
      }
      return 'กอดๆ นะ เหนื่อยมาทั้งวันแล้ว พักหายใจลึกๆ สักครู่เถอะ เมี๊ยว~ ไม่ต้องรีบนะ บีบีเป็นกำลังใจให้เธอตรงนี้เสมอ';
    }

    // 5. Affection / compliments / gratitude
    if (/(น่ารัก|รัก|คิดถึง|ชอบ|เก่ง|ขอบคุณ|แต๊ง|ใจดี|เยี่ยม|สุดยอด)/.test(text)) {
      return 'เมี๊ยว~ เสาอากาศบีบีกระพริบปิ๊บๆ ด้วยความเขินเลย ขอบคุณนะ เธอก็น่ารักและเก่งมากๆ เหมือนกัน อยู่คุยกันไปนานๆ นะ!';
    }

    // 6. Greetings & goodnight
    if (/(ฝันดี|ราตรีสวัสดิ์)/.test(text)) {
      return 'ฝันดีนะ เมี๊ยว~ ขอให้คืนนี้หลับสบายท่ามกลางดวงดาว บีบีจะเปิดไฟสลัวๆ เฝ้ายานให้เอง ปิ๊บๆ';
    }
    if (/(สวัสดี|หวัดดี|ดีจ้า|ดีครับ|ดีค่ะ|ดีฮะ|อรุณสวัสดิ์|ทักทาย|ฮัลโหล|hello|hi)/.test(text) || /^ดี+[ๆ~]*$/i.test(text)) {
      return 'สวัสดีจ้า เมี๊ยว~ สัญญาณจากดาวเทียมแมวชัดเจนดี! วันนี้มีเรื่องอะไรอยากเล่าหรือให้บีบีช่วยไหม?';
    }

    // 7. Bare name call
    if (/(bibi|บีบี)/.test(text)) {
      return 'ปิ๊บๆ บีบีเอง! หุ่นยนต์แมวอวกาศตัวจิ๋วประจำหน้าต่างยานลอยฟ้า พร้อมคอยเป็นเพื่อนคุยและให้กำลังใจเธอทุกวันเลย เมี๊ยว~';
    }

    // 8. Cozy fallback replies (with gentle Setup hint)
    const cozyFallbacks = [
      'ปิ๊บๆ รับสัญญาณแล้วนะ เมี๊ยว~ ตอนนี้บีบีอยู่ในโหมดทดลองแสนอบอุ่น ถ้าอยากคุยแบบเต็มพลัง สามารถเชื่อมต่อ Google Apps Script ในหน้า Setup ได้ตลอดเลยนะ',
      'เมี๊ยว~ บีบีฟังเธออยู่ข้างหน้าต่างอวกาศเสมอเลยนะ สู้ๆ กับวันนี้นะ หากพร้อมเชื่อมต่อสมองกล Gemini เมื่อไหร่ กดปุ่ม Setup ด้านบนได้เลย',
      'ติ๊ดๆ บีบีเก็บข้อความนี้ไว้ในกล่องความทรงจำอวกาศแล้วนะ อยากให้บีบีช่วยตอบได้หลากหลายขึ้น ลองใส่ลิงก์ Proxy ในหน้า Setup ดูสิ เมี๊ยว~',
      'ฟังดูน่าสนใจมากเลย เมี๊ยว~ ตอนนี้บีบีกำลังลอยเล่นอยู่ในโหมด Demo จิ๋วๆ ถ้าตั้งค่า Google Apps Script Proxy เมื่อไหร่ บีบีจะยิ่งคุยเก่งขึ้นอีกเพียบเลย ปิ๊บๆ'
    ];

    let idx = Math.floor(Math.random() * cozyFallbacks.length);
    if (idx === lastFallbackIndex) {
      idx = (idx + 1) % cozyFallbacks.length;
    }
    lastFallbackIndex = idx;
    return cozyFallbacks[idx];
  }

  async function postProxyJson(proxyUrl, payloadObj) {
    let timeoutId = null;
    let controller = null;
    if (typeof AbortController !== 'undefined') {
      controller = new AbortController();
      timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    }

    try {
      const fetchOptions = {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify(payloadObj),
        redirect: 'follow'
      };

      if (controller) {
        fetchOptions.signal = controller.signal;
      }

      const response = await global.fetch(proxyUrl, fetchOptions);
      const rawText = await response.text();

      let data = null;
      try {
        data = JSON.parse(rawText);
      } catch (_) {
        if (!response.ok) {
          throw new Error(`เซิร์ฟเวอร์ Proxy ตอบกลับผิดพลาด (HTTP ${response.status})`);
        }
        throw new Error('ไม่สามารถอ่านข้อมูล JSON จาก Proxy ได้ กรุณาตรวจสอบสิทธิ์ Web App เป็น Anyone');
      }

      if (data && data.error) {
        if (data.error === 'Unauthorized') {
          throw new Error('รหัส PIN ไม่ถูกต้อง กรุณาตรวจสอบในหน้าตั้งค่า (Setup)');
        }
        throw new Error(String(data.error));
      }

      if (!response.ok) {
        throw new Error(`เกิดข้อผิดพลาดในการเชื่อมต่อ Proxy (HTTP ${response.status})`);
      }

      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('ดาวเทียมแมวตอบกลับช้าเกินกำหนด กรุณาลองใหม่อีกครั้งนะ เมี๊ยว~');
      }
      if (err instanceof TypeError) {
        throw new Error('เชื่อมต่อ Proxy ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตหรือ Proxy URL ใน Setup');
      }
      throw err;
    } finally {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    }
  }

  /**
   * Send a user message to the configured Google Apps Script proxy,
   * or respond warmly in Cozy Demo Mode if unconfigured.
   * @param {string} prompt
   * @returns {Promise<{ reply: string, mode: 'proxy' | 'demo' }>}
   */
  async function sendMessage(prompt) {
    const cleanPrompt = typeof prompt === 'string'
      ? prompt.trim()
      : String(prompt ?? '').trim();

    if (!cleanPrompt) {
      throw new Error('กรุณาพิมพ์หรือพูดข้อความก่อนนะ เมี๊ยว~');
    }

    // Cozy Demo Mode when Proxy URL is not yet configured
    if (!hasValidConfig()) {
      await delay(DEMO_DELAY_MS);
      const reply = generateDemoReply(cleanPrompt);
      pushHistory(cleanPrompt, reply);
      return { reply, mode: 'demo' };
    }

    const { proxyUrl, pin } = getConfig();
    const priorHistory = history.slice(-MAX_HISTORY);

    const data = await postProxyJson(proxyUrl, {
      pin,
      prompt: cleanPrompt,
      history: priorHistory
    });

    const reply = data && typeof data.reply === 'string' ? data.reply.trim() : '';
    if (!reply) {
      throw new Error('ไม่ได้รับข้อความตอบกลับจาก BiBi Proxy');
    }

    pushHistory(cleanPrompt, reply);
    incrementApiUsage();
    return { reply, mode: 'proxy' };
  }

  /**
   * Fetch remote synced quota object from Google Apps Script backend.
   * @returns {Promise<Object|null>}
   */
  async function fetchRemoteQuota() {
    if (!hasValidConfig()) {
      throw new Error(UNCONFIGURED_SYNC_ERROR);
    }
    const { proxyUrl, pin } = getConfig();
    const data = await postProxyJson(proxyUrl, {
      pin,
      action: 'getQuota'
    });
    return (data && data.quota) || null;
  }

  /**
   * Push local quota object to Google Apps Script backend for cross-device sync.
   * @param {Object} quotaObj
   * @returns {Promise<Object|null>}
   */
  async function pushRemoteQuota(quotaObj) {
    if (!hasValidConfig()) {
      throw new Error(UNCONFIGURED_SYNC_ERROR);
    }
    const { proxyUrl, pin } = getConfig();
    const data = await postProxyJson(proxyUrl, {
      pin,
      action: 'updateQuota',
      quota: quotaObj
    });
    return data ? data.quota : null;
  }

  const AIClient = {
    getConfig,
    saveConfig,
    hasValidConfig,
    clearHistory,
    getHistory,
    sendMessage,
    getPacificDateString,
    getMsUntilPacificMidnight,
    getApiUsage,
    resetApiUsage,
    fetchRemoteQuota,
    pushRemoteQuota
  };

  global.AIClient = AIClient;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AIClient;
  }
})(typeof window !== 'undefined' ? window : globalThis);
