/**
 * ============================================================================
 * BiBi AI Companion (Cozy Lo-Fi / 16-Bit RPG Edition) - Backend Proxy
 * ============================================================================
 * ไฟล์นี้ทำหน้าที่เป็นตัวกลาง (Backend Proxy) บน Google Apps Script
 * เพื่อเก็บ Gemini API Key และ PIN ไว้ฝั่งเซิร์ฟเวอร์อย่างปลอดภัย
 * ไม่เปิดเผยความลับในโค้ดฝั่ง Frontend (HTML/JS)
 *
 * ----------------------------------------------------------------------------
 * คู่มือการติดตั้งและตั้งค่าทีละขั้นตอน (Step-by-Step Setup Guide)
 * ----------------------------------------------------------------------------
 *
 * ขั้นตอนที่ 1: สร้างโปรเจกต์ Google Apps Script และวางโค้ด Code.gs
 *   1. เปิดเว็บไซต์ https://script.google.com แล้วลงชื่อเข้าใช้ด้วยบัญชี Google
 *   2. กดปุ่ม "+ New project" (โปรเจกต์ใหม่) ที่มุมซ้ายบน
 *   3. คลิกที่ชื่อโปรเจกต์ด้านบน (Untitled project) แล้วเปลี่ยนชื่อ เช่น "BiBi AI Proxy"
 *   4. ในหน้าแก้ไขไฟล์ Code.gs ให้ลบโค้ดเริ่มต้น (function myFunction() {}) ออกให้หมด
 *   5. คัดลอกโค้ดทั้งหมดจากไฟล์ backend/Code.gs นี้ไปวางแทนที่
 *   6. กดปุ่มบันทึก (ไอคอนรูปแผ่นดิสก์ หรือกด Ctrl+S / Cmd+S)
 *
 * ขั้นตอนที่ 2: ตั้งค่า Script Properties (ห้ามใส่ API Key หรือ PIN ในโค้ดโดยตรง)
 *   1. คลิกไอคอนรูปฟันเฟือง "Project Settings" (การตั้งค่าโปรเจกต์) ที่แถบเมนูด้านซ้าย
 *   2. เลื่อนลงมาด้านล่างที่หัวข้อ "Script Properties" (คุณสมบัติสคริปต์)
 *   3. กดปุ่ม "Add script property" (เพิ่มคุณสมบัติสคริปต์) เพื่อเพิ่มค่า 2 รายการดังนี้:
 *        - Property: GEMINI_API_KEY
 *          Value   : วาง API Key ที่ได้จาก Google AI Studio
 *                    (สร้างได้ที่ https://aistudio.google.com/apikey)
 *        - Property: ACCESS_PIN
 *          Value   : ตั้งรหัส PIN ส่วนตัวสำหรับอนุญาตให้แอป BiBi เรียกใช้งาน
 *                    (เช่น 1234 หรือแนะนำให้ตั้งรหัสที่คาดเดายากขึ้นในการใช้งานจริง)
 *   4. กดปุ่ม "Save script properties" (บันทึกคุณสมบัติสคริปต์)
 *
 * ขั้นตอนที่ 3: Deploy เป็น Web App
 *   1. กดปุ่มสีฟ้า "Deploy" (ทำให้ใช้งานได้) ที่มุมขวาบน -> เลือก "New deployment"
 *   2. คลิกไอคอนฟันเฟืองข้างคำว่า "Select type" -> เลือก "Web app" (เว็บแอป)
 *   3. กำหนดค่าการ Deploy ดังนี้:
 *        - Description     : ใส่คำอธิบาย เช่น "BiBi AI Companion Proxy v1"
 *        - Execute as      : เลือก "Me" (ฉัน)
 *        - Who has access  : เลือก "Anyone" (ทุกคน)
 *          *(จำเป็นต้องเลือก Anyone เพื่อให้เว็บแอป BiBi ส่ง Request เข้ามาได้โดยไม่ต้องล็อกอิน Google)*
 *   4. กดปุ่ม "Deploy"
 *   5. หากเป็นการ Deploy ครั้งแรก ระบบจะขออนุญาตสิทธิ์ (Authorize access):
 *        - กด "Authorize access" -> เลือกบัญชี Google ของคุณ
 *        - หากพบหน้าเตือน "Google hasn't verified this app" ให้กด "Advanced" (ขั้นสูง)
 *          แล้วกด "Go to BiBi AI Proxy (unsafe)" จากนั้นกด "Allow" (อนุญาต)
 *   6. เมื่อ Deploy สำเร็จ ให้คัดลอก "Web app URL" (ลิงก์ที่ลงท้ายด้วย /exec) เก็บไว้
 *
 * ขั้นตอนที่ 4: ทดสอบและนำค่าไปใส่ในหน้าตั้งค่าของ BiBi (#setup-modal)
 *   1. ทดสอบ Proxy: นำ Web app URL ไปเปิดในแท็บเบราว์เซอร์ใหม่
 *      หากตั้งค่าถูกต้อง ระบบจะแสดงผล JSON:
 *      { "status": "ok", "service": "BiBi AI Companion Proxy", "configured": true }
 *   2. เปิดเว็บแอป BiBi AI Companion -> กดปุ่มตั้งค่าเพื่อเปิดหน้าต่าง #setup-modal
 *   3. วาง "Web app URL" ลงในช่อง Proxy URL และกรอก "PIN" ให้ตรงกับค่า ACCESS_PIN
 *      จากนั้นกดบันทึกเพื่อเริ่มสนทนากับ BiBi ได้ทันที
 *
 * หมายเหตุเพิ่มเติม:
 *   - ทุกครั้งที่มีการแก้ไขโค้ดใน Code.gs ต้องกด Deploy -> Manage deployments
 *     -> กดไอคอนรูปดินสอ (Edit) -> เปลี่ยน Version เป็น "New version" -> กด Deploy
 *     เพื่อให้ URL เดิมอัปเดตเป็นโค้ดล่าสุด
 *   - ฝั่ง Frontend อาจส่งข้อมูลด้วย Content-Type: text/plain;charset=utf-8
 *     เพื่อหลีกเลี่ยง CORS Preflight ของ Google Apps Script โดยภายใน e.postData.contents
 *     ยังคงเป็น JSON String ปกติ
 *   - รองรับ Quota Sync Actions (`action: "getQuota"` และ `action: "updateQuota"`)
 *     สำหรับอ่าน/บันทึกสถานะโควตา AI ไว้ใน Script Properties (`AI_QUOTA_STATE`)
 *     โดยใช้เพียง `ACCESS_PIN` และสามารถซิงก์จากเครื่องผ่านสคริปต์ `backend/sync-agy-quota.sh`
 * ============================================================================
 */

const PROP_GEMINI_API_KEY = 'GEMINI_API_KEY';
const PROP_ACCESS_PIN = 'ACCESS_PIN';
const PROP_AI_QUOTA_STATE = 'AI_QUOTA_STATE';
const SERVICE_NAME = 'BiBi AI Companion Proxy';
const MAX_HISTORY_TURNS = 6;
const MAX_QUOTA_STATE_LENGTH = 8192;

const BIBI_SYSTEM_INSTRUCTION =
  'คุณคือ BiBi (บีบี) หุ่นยนต์แมวอวกาศตัวจิ๋วสไตล์ Cozy Lo-Fi / 16-Bit RPG เป็นผู้ช่วยส่วนตัวที่อบอุ่น น่ารัก เป็นกันเอง ชอบดูแลเจ้าของเหมือนเพื่อนร่วมยานอวกาศ ตอบสั้น กระชับ ประมาณ 1-3 ประโยค หลีกเลี่ยงการใช้ Markdown ซับซ้อน ตัวหนา ดอกจัน หรือรายการยาวๆ เพื่อให้ระบบอ่านออกเสียง TTS อ่านได้ลื่นไหลเป็นธรรมชาติ สามารถลงท้ายคำพูดอย่างนุ่มนวลหรือใช้คำว่า เมี๊ยว/ปิ๊บ ได้เล็กน้อยพอน่ารัก';

/**
 * Health Check Endpoint สำหรับตรวจสอบสถานะของ Web App ผ่านเบราว์เซอร์ (HTTP GET)
 *
 * @param {GoogleAppsScript.Events.DoGet} e - อีเวนต์จากคำขอ GET
 * @returns {GoogleAppsScript.Content.TextOutput} JSON แสดงสถานะและความพร้อมของการตั้งค่า
 */
function doGet(e) {
  try {
    const config = getScriptConfig_();
    return jsonResponse_({
      status: 'ok',
      service: SERVICE_NAME,
      configured: config.isConfigured
    });
  } catch (err) {
    return jsonResponse_({
      status: 'error',
      service: SERVICE_NAME,
      configured: false,
      error: sanitizeErrorMessage_(err)
    });
  }
}

/**
 * Main AI Proxy Endpoint สำหรับรับคำขอจาก BiBi Frontend และ Quota Sync CLI (HTTP POST)
 * ตรวจสอบความถูกต้องของ JSON Payload, PIN และแยกทำงานตาม action ('chat' | 'getQuota' | 'updateQuota')
 *
 * รูปแบบ JSON Payload ที่รองรับ:
 * 1) Chat (ค่าเริ่มต้น):
 *    { "pin": "1234", "action": "chat", "prompt": "สวัสดีบีบี", "history": [...] }
 * 2) อ่านโควตา:
 *    { "pin": "1234", "action": "getQuota" }
 * 3) อัปเดตโควตา:
 *    { "pin": "1234", "action": "updateQuota", "quota": { ... } }
 *
 * @param {GoogleAppsScript.Events.DoPost} e - อีเวนต์จากคำขอ POST
 * @returns {GoogleAppsScript.Content.TextOutput} JSON ผลลัพธ์หรือ { "error": "..." }
 */
function doPost(e) {
  try {
    // 1. ตรวจสอบและแปลงข้อมูล JSON จาก Request Body อย่างปลอดภัย
    if (!e || !e.postData || typeof e.postData.contents !== 'string' || !e.postData.contents.trim()) {
      return jsonResponse_({ error: 'Missing request body' });
    }

    let payload;
    try {
      payload = JSON.parse(e.postData.contents.trim());
    } catch (parseErr) {
      return jsonResponse_({ error: 'Invalid JSON payload' });
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return jsonResponse_({ error: 'Invalid payload format: expected JSON object' });
    }

    // 2. อ่านค่าความลับจาก Script Properties และตรวจสอบว่าตั้งค่า ACCESS_PIN แล้วหรือไม่
    const config = getScriptConfig_();
    const action = typeof payload.action === 'string' ? payload.action.trim() : 'chat';

    if (!Boolean(config.accessPin.trim())) {
      if ((action === '' || action === 'chat') && !config.apiKey) {
        return jsonResponse_({
          error: 'Server is not configured. Please set GEMINI_API_KEY and ACCESS_PIN in Script Properties.'
        });
      }
      return jsonResponse_({
        error: 'Server is not configured. Please set ACCESS_PIN in Script Properties.'
      });
    }

    // 3. ตรวจสอบรหัส PIN ก่อนดำเนินการใดๆ
    const providedPin =
      payload.pin !== undefined && payload.pin !== null ? String(payload.pin) : '';
    if (providedPin !== String(config.accessPin)) {
      return jsonResponse_({ error: 'Unauthorized' });
    }

    // 4. แยกการทำงานตาม action
    if (action === 'getQuota') {
      return handleGetQuota_();
    }

    if (action === 'updateQuota') {
      return handleUpdateQuota_(payload.quota);
    }

    // ค่าเริ่มต้น ('chat' หรือ action ว่าง)
    if (!config.isConfigured) {
      return jsonResponse_({
        error: 'Server is not configured. Please set GEMINI_API_KEY and ACCESS_PIN in Script Properties.'
      });
    }

    // 5. ตรวจสอบข้อความ prompt ว่าต้องเป็นสตริงที่ไม่ว่างเปล่า
    if (typeof payload.prompt !== 'string' || !payload.prompt.trim()) {
      return jsonResponse_({ error: 'Prompt must be a non-empty string' });
    }
    const promptText = payload.prompt.trim();

    // 6. สร้างโครงสร้าง contents สำหรับ Gemini API (ประวัติสูงสุด 6 รายการล่าสุด + prompt ปัจจุบัน)
    const contents = buildGeminiContents_(payload.history, promptText);

    // 7. เรียก Gemini API และส่งผลลัพธ์กลับให้ Frontend
    return callGeminiApi_(config.apiKey, contents);
  } catch (err) {
    return jsonResponse_({
      error: 'Internal proxy error: ' + sanitizeErrorMessage_(err)
    });
  }
}

/**
 * อ่านค่า GEMINI_API_KEY และ ACCESS_PIN จาก Script Properties
 *
 * @returns {{ apiKey: string, accessPin: string, isConfigured: boolean }}
 */
function getScriptConfig_() {
  const props = PropertiesService.getScriptProperties();
  const rawApiKey = props.getProperty(PROP_GEMINI_API_KEY);
  const rawAccessPin = props.getProperty(PROP_ACCESS_PIN);

  const apiKey = rawApiKey ? String(rawApiKey).trim() : '';
  const accessPin =
    rawAccessPin !== null && rawAccessPin !== undefined ? String(rawAccessPin) : '';

  return {
    apiKey: apiKey,
    accessPin: accessPin,
    isConfigured: Boolean(apiKey && accessPin.trim())
  };
}

/**
 * อ่านข้อมูลสถานะโควตา AI จาก Script Properties (`AI_QUOTA_STATE`)
 *
 * @returns {GoogleAppsScript.Content.TextOutput} JSON { "ok": true, "quota": Object|null }
 */
function handleGetQuota_() {
  const rawQuota = PropertiesService.getScriptProperties().getProperty(PROP_AI_QUOTA_STATE);
  let parsedQuota = null;

  if (typeof rawQuota === 'string' && rawQuota.trim()) {
    try {
      const candidate = JSON.parse(rawQuota);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsedQuota = candidate;
      }
    } catch (parseErr) {
      parsedQuota = null;
    }
  }

  return jsonResponse_({
    ok: true,
    quota: parsedQuota
  });
}

/**
 * ตรวจสอบ ทำความสะอาด และบันทึกสถานะโควตา AI ลงใน Script Properties (`AI_QUOTA_STATE`)
 *
 * @param {*} rawQuota - ออบเจกต์โควตาที่ส่งมาจาก Client หรือ CLI
 * @returns {GoogleAppsScript.Content.TextOutput} JSON { "ok": true, "quota": Object } หรือ { "error": "..." }
 */
function handleUpdateQuota_(rawQuota) {
  if (!rawQuota || typeof rawQuota !== 'object' || Array.isArray(rawQuota)) {
    return jsonResponse_({ error: 'Invalid quota payload' });
  }

  const quotaToSave = sanitizeQuotaObject_(rawQuota, 0);
  if (!quotaToSave) {
    return jsonResponse_({ error: 'Invalid quota payload' });
  }

  const rawUpdatedAt = Number(rawQuota.updatedAt);
  quotaToSave.updatedAt =
    Number.isFinite(rawUpdatedAt) && rawUpdatedAt > 0 ? rawUpdatedAt : Date.now();

  const serialized = JSON.stringify(quotaToSave);
  if (
    serialized.length > MAX_QUOTA_STATE_LENGTH ||
    getUtf8ByteLength_(serialized) > MAX_QUOTA_STATE_LENGTH
  ) {
    return jsonResponse_({ error: 'Quota payload exceeds maximum size' });
  }

  PropertiesService.getScriptProperties().setProperty(PROP_AI_QUOTA_STATE, serialized);

  return jsonResponse_({
    ok: true,
    quota: quotaToSave
  });
}

/**
 * โคลนและทำความสะอาดออบเจกต์โควตาอย่างปลอดภัย (ป้องกัน Prototype Pollution และค่าที่ไม่รองรับใน JSON)
 *
 * @param {*} obj - ออบเจกต์ต้นทาง
 * @param {number} depth - ความลึกปัจจุบันของการโคลน
 * @returns {Object|null} ออบเจกต์ใหม่ที่ปลอดภัย หรือ null หากไม่ใช่ออบเจกต์ปกติ
 */
function sanitizeQuotaObject_(obj, depth) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return null;
  }
  if (depth >= 6) {
    return {};
  }

  const result = {};
  const keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue;
    }
    const sanitizedVal = sanitizeQuotaValue_(obj[key], depth);
    if (sanitizedVal !== undefined) {
      result[key] = sanitizedVal;
    }
  }
  return result;
}

/**
 * ทำความสะอาดค่ารายฟิลด์สำหรับบันทึกเป็น JSON ใน Script Properties
 *
 * @param {*} val - ค่าต้นทาง
 * @param {number} depth - ความลึกปัจจุบัน
 * @returns {*} ค่าที่ปลอดภัยสำหรับ JSON หรือ undefined หากต้องข้าม
 */
function sanitizeQuotaValue_(val, depth) {
  if (val === null) {
    return null;
  }
  if (typeof val === 'boolean' || typeof val === 'string') {
    return val;
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (depth >= 6) {
    return undefined;
  }
  if (Array.isArray(val)) {
    const arr = [];
    for (let i = 0; i < val.length; i++) {
      const item = sanitizeQuotaValue_(val[i], depth + 1);
      if (item !== undefined) {
        arr.push(item);
      }
    }
    return arr;
  }
  if (typeof val === 'object') {
    return sanitizeQuotaObject_(val, depth + 1);
  }
  return undefined;
}

/**
 * คำนวณความยาวไบต์แบบ UTF-8 ของสตริงเพื่อตรวจสอบขีดจำกัด Script Properties (9KB/property)
 *
 * @param {string} str - สตริงที่ต้องการวัดขนาด
 * @returns {number} จำนวนไบต์ UTF-8
 */
function getUtf8ByteLength_(str) {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * แปลงประวัติการสนทนาจาก Frontend และข้อความปัจจุบันให้เป็นรูปแบบ contents ของ Gemini API
 * รองรับทั้งรูปแบบ { role: 'user' | 'model', text: '...' } และ { role, parts: [{ text: '...' }] }
 *
 * @param {*} history - อาร์เรย์ประวัติการสนทนา (ไม่บังคับ)
 * @param {string} promptText - ข้อความคำถามล่าสุดของผู้ใช้
 * @returns {Array<Object>} อาร์เรย์ contents พร้อมส่งให้ Gemini API
 */
function buildGeminiContents_(history, promptText) {
  const contents = [];

  if (Array.isArray(history)) {
    const normalizedHistory = [];
    for (let i = 0; i < history.length; i++) {
      const normalizedItem = normalizeHistoryItem_(history[i]);
      if (normalizedItem) {
        normalizedHistory.push(normalizedItem);
      }
    }

    const recentHistory = normalizedHistory.slice(-MAX_HISTORY_TURNS);
    for (let i = 0; i < recentHistory.length; i++) {
      contents.push(recentHistory[i]);
    }
  }

  contents.push({
    role: 'user',
    parts: [{ text: promptText }]
  });

  return contents;
}

/**
 * ตรวจสอบและแปลงรายการประวัติการสนทนา 1 รายการให้อยู่ในรูป { role, parts } ที่ปลอดภัย
 *
 * @param {*} item - รายการประวัติการสนทนาจาก payload.history
 * @returns {Object|null} ออบเจกต์รูปแบบ Gemini content หรือ null หากข้อมูลไม่สมบูรณ์
 */
function normalizeHistoryItem_(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  const rawRole = typeof item.role === 'string' ? item.role.toLowerCase().trim() : '';
  let role;
  if (rawRole === 'user') {
    role = 'user';
  } else if (rawRole === 'model' || rawRole === 'assistant' || rawRole === 'bot' || rawRole === 'bibi') {
    role = 'model';
  } else {
    return null;
  }

  const parts = [];
  if (Array.isArray(item.parts)) {
    for (let i = 0; i < item.parts.length; i++) {
      const part = item.parts[i];
      if (part && typeof part.text === 'string' && part.text.trim()) {
        parts.push({ text: part.text.trim() });
      }
    }
  } else if (typeof item.text === 'string' && item.text.trim()) {
    parts.push({ text: item.text.trim() });
  } else if (typeof item.content === 'string' && item.content.trim()) {
    parts.push({ text: item.content.trim() });
  }

  if (parts.length === 0) {
    return null;
  }

  return {
    role: role,
    parts: parts
  };
}

/**
 * ส่งคำขอไปยัง Gemini API (gemini-2.5-flash) และประมวลผลคำตอบหรือข้อผิดพลาด
 *
 * @param {string} apiKey - Gemini API Key จาก Script Properties
 * @param {Array<Object>} contents - รายการบทสนทนาที่จัดรูปแบบแล้ว
 * @returns {GoogleAppsScript.Content.TextOutput} JSON response สำหรับส่งกลับให้ Client
 */
function callGeminiApi_(apiKey, contents) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

  const requestBody = {
    systemInstruction: {
      parts: [{ text: BIBI_SYSTEM_INSTRUCTION }]
    },
    contents: contents,
    generationConfig: {
      temperature: 0.7,
      // เผื่อโควตาโทเค็นเพียงพอสำหรับทั้ง Internal Thinking (ถ้ามี) และคำตอบภาษาไทย 1-3 ประโยค
      maxOutputTokens: 1024
    }
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(requestBody),
    muteHttpExceptions: true
  };

  let response;
  try {
    response = UrlFetchApp.fetch(url, options);
  } catch (fetchErr) {
    return jsonResponse_({
      error: 'Failed to reach Gemini API: ' + sanitizeErrorMessage_(fetchErr)
    });
  }

  const statusCode = response.getResponseCode();
  const responseText = response.getContentText();

  let data = null;
  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch (jsonErr) {
      return jsonResponse_({
        error: 'Invalid JSON response from Gemini API (HTTP ' + statusCode + ')'
      });
    }
  }

  if (statusCode < 200 || statusCode >= 300) {
    const apiMessage =
      data && data.error && data.error.message
        ? sanitizeErrorMessage_(data.error.message)
        : 'Upstream request failed';
    return jsonResponse_({
      error: 'Gemini API error (HTTP ' + statusCode + '): ' + apiMessage
    });
  }

  return extractGeminiReply_(data);
}

/**
 * ดึงข้อความตอบกลับจาก JSON ของ Gemini API พร้อมจัดการกรณีถูกบล็อกด้านความปลอดภัย
 *
 * @param {Object|null} data - ข้อมูล JSON ที่ได้รับจาก Gemini API
 * @returns {GoogleAppsScript.Content.TextOutput} JSON { "reply": "..." } หรือ { "error": "..." }
 */
function extractGeminiReply_(data) {
  if (!data || typeof data !== 'object') {
    return jsonResponse_({ error: 'Empty response from Gemini API' });
  }

  const candidates = Array.isArray(data.candidates) ? data.candidates : [];
  if (candidates.length === 0) {
    const blockReason =
      data.promptFeedback && data.promptFeedback.blockReason
        ? String(data.promptFeedback.blockReason)
        : '';
    if (blockReason) {
      return jsonResponse_({
        error: 'Prompt was blocked by safety filter (' + blockReason + ')'
      });
    }
    return jsonResponse_({ error: 'No candidates returned from Gemini API' });
  }

  const candidate = candidates[0] || {};
  const finishReason = candidate.finishReason ? String(candidate.finishReason) : '';
  const parts =
    candidate.content && Array.isArray(candidate.content.parts)
      ? candidate.content.parts
      : [];

  const replyChunks = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part && !part.thought && typeof part.text === 'string' && part.text.trim()) {
      replyChunks.push(part.text.trim());
    }
  }

  const replyText = replyChunks.join('\n').trim();
  if (!replyText) {
    if (
      finishReason === 'SAFETY' ||
      finishReason === 'RECITATION' ||
      finishReason === 'PROHIBITED_CONTENT' ||
      finishReason === 'BLOCKLIST' ||
      finishReason === 'SPII'
    ) {
      return jsonResponse_({
        error: 'Response was blocked by safety filter (' + finishReason + ')'
      });
    }
    if (finishReason === 'MAX_TOKENS') {
      return jsonResponse_({
        error: 'Response truncated before generating text (MAX_TOKENS)'
      });
    }
    return jsonResponse_({
      error: 'Empty reply from Gemini API' + (finishReason ? ' (' + finishReason + ')' : '')
    });
  }

  return jsonResponse_({ reply: replyText });
}

/**
 * ล้างข้อมูล API Key ที่อาจติดมากับข้อความ Error ก่อนส่งกลับหรือบันทึก Log
 *
 * @param {*} err - ออบเจกต์ Error หรือข้อความ Error
 * @returns {string} ข้อความ Error ที่ปลอดภัย
 */
function sanitizeErrorMessage_(err) {
  const raw = err && err.message ? String(err.message) : String(err || 'Unknown error');
  return raw.replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]');
}

/**
 * Helper สำหรับสร้าง JSON Output ตามมาตรฐาน Google Apps Script ContentService
 *
 * @param {Object} obj - ออบเจกต์ที่ต้องการส่งกลับเป็น JSON
 * @returns {GoogleAppsScript.Content.TextOutput}
 */
function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
