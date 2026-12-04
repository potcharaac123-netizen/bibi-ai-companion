# Project Specification: BiBi AI Companion (Cozy Lo-Fi / 16-Bit RPG Edition)

## 1. ภาพรวมโปรเจกต์ (Project Overview)
สร้างเว็บแอปพลิเคชันผู้ช่วย AI ส่วนตัวสไตล์ **Cozy Lo-Fi / 16-Bit RPG** (แรงบันดาลใจจากเกม RPG ยุค 16-Bit และ Lo-Fi Aesthetics) ที่รันได้ทุกอุปกรณ์ (Huawei Mate 10 Pro, มือถือ, แท็บเล็ต, PC) ในรูปแบบ Progressive Web App (PWA) พร้อมระบบความปลอดภัยสูงสุดด้วยการซ่อน API Key ไว้หลังบ้านผ่าน **Google Apps Script Proxy** และระบบถนอมจอ OLED

---

## 2. สถาปัตยกรรมระบบ (System Architecture)
```text
[Client Device: Mate 10 Pro / PC / Mobile]
       │  (ส่งข้อความ + รหัส PIN ผ่าน HTTPS POST)
       ▼
[Backend Proxy: Google Apps Script Web App] ◄── (เก็บ Gemini API Key & PIN ใน Script Properties)
       │  (ตรวจสอบ PIN -> ยิงคำขอไปหา AI)
       ▼
[Google Gemini API (gemini-2.5-flash)]
```

---

## 3. โครงสร้างไฟล์โปรเจกต์ (Directory Structure)
ออกแบบให้แต่ละไฟล์แยกหน้าที่กันชัดเจน เพื่อให้ Sub-agents ใน `agy` ทำงานแบบคู่ขนานโดยไม่เขียนโค้ดทับกัน:

```text
bibi-ai-companion/
├── SPEC.md                 # เอกสารสเปกกลางฉบับอัปเดต
├── index.html              # โครงสร้าง UI, ฉาก SVG Pixel Art, กล่องข้อความ RPG, Setup Modal
├── manifest.json           # ตั้งค่า PWA (Full-screen, ไอคอน, ธีมสีเข้ม)
├── sw.js                   # Service Worker สำหรับแคชไฟล์และรันแบบแอป
├── css/
│   └── pixel-ui.css        # ธีม Cozy 16-Bit RPG, Dynamic Sky/Weather, OLED Pixel-Shift
├── js/
│   ├── app.js              # ตัวควบคุมหลัก (Controller) เชื่อม Event, ฉาก และสถานะตัวละคร
│   ├── widgets.js          # นาฬิกา, สภาพอากาศ (Open-Meteo), สถานะแบต, โหมดฉากตามเวลาจริง
│   ├── voice.js            # ระบบรับเสียง (STT), พูดตอบ (TTS) และเสียง RPG Blip (Web Audio API)
│   └── api-client.js       # ตัวส่ง Request ไปยัง Google Apps Script Proxy
└── backend/
    └── Code.gs             # โค้ดสำหรับนำไปวางใน Google Apps Script (Backend Proxy)
```

---

## 4. รายละเอียดแต่ละส่วน & Contract สำหรับ Sub-agents

### ส่วนที่ 1: Backend Proxy (`backend/Code.gs`) — *ความปลอดภัยสูงสุด*
* **การเก็บความลับ:** ห้าม Hardcode API Key ในโค้ด ให้ใช้ `PropertiesService.getScriptProperties()` เก็บค่า `GEMINI_API_KEY` และ `ACCESS_PIN`
* **ฟังก์ชันหลัก:** `doPost(e)`
  * รับ JSON Payload: `{ "pin": "1234", "prompt": "สวัสดี", "history": [...] }`
  * ตรวจสอบ `pin` ว่าตรงกับ `ACCESS_PIN` หรือไม่ (ถ้าผิด ให้ส่งกลับ `{ "error": "Unauthorized" }`)
  * ยิง `UrlFetchApp.fetch()` ไปที่ `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`
  * แนบ `systemInstruction`: ให้สวมบทบาทเป็นผู้ช่วย **Cat Space Robot** (หุ่นยนต์แมวอวกาศตัวจิ๋ว) ตอบสั้น กระชับ อบอุ่น เป็นกันเอง (หลีกเลี่ยง Markdown ซับซ้อนเพื่อให้ระบบ TTS อ่านได้ลื่นไหล)
  * ส่งผลลัพธ์กลับในรูปแบบ JSON: `{ "reply": "ข้อความตอบกลับ" }`

### ส่วนที่ 2: Cozy Lo-Fi / 16-Bit RPG UI & Mascot (`index.html`, `css/pixel-ui.css`)
* **Art Direction & Color Palette:**
  * โทนสีอบอุ่นสบายตา เหมาะกับจอ OLED: พื้นหลังอวกาศ/กลางคืนลึก `#0D0B14`, ม่วงเข้ม `#1A1625`, สีไฟอบอุ่น `#FF9E64`, สีเขียวมินต์พาสเทล `#73DACA`, ขอบหน้าต่างเกม RPG สีขาวนวล `#F0EAD6`
  * ฟอนต์: ใช้ Google Fonts `Press Start 2P` สำหรับตัวเลขและภาษาอังกฤษ คู่กับ `Noto Sans Thai` / ฟอนต์พิกเซลไทยที่อ่านง่ายคมชัด
* **Dynamic Cozy Scene (ฉากหลังมีชีวิต):**
  * วาดฉากด้วย Inline SVG (`shape-rendering="crispEdges"`) เช่น หน้าต่างยานอวกาศ/ห้องทำงานที่มองเห็นดวงดาวและกลุ่มดาวเนบิวลาลอยช้าๆ
  * **Dynamic Time & Weather:** รองรับ Class บน `#scene-bg` เช่น `.theme-day`, `.theme-sunset`, `.theme-night`, `.weather-rain` (มีแอนิเมชันเม็ดฝนตกเฉียงเบาๆ เมื่อสภาพอากาศจริงมีฝน)
* **Mascot Placeholder (`Cat Space Robot`):**
  * สร้าง Container `#mascot-container` ขนาดชัดเจน (เช่น `96x96px` หรือ `128x128px`) ตรงกลางฉาก
  * ใส่ **Placeholder SVG แบบ Pixel Art** รูปหุ่นยนต์แมวอวกาศเบื้องต้น (ใส่หมวกนักบินอวกาศแก้วใส มีหูแมวและเสาอากาศกระพริบ) โดยแยกโครงสร้างให้เปลี่ยน/อัปเกรดไฟล์กราฟิกในอนาคตได้ง่าย
  * รองรับการแตะ/คลิก (`#mascot-container` click event) เพื่อให้ตัวละครกระโดดดีใจและมีอิโมจิหัวใจลอยขึ้น
  * รองรับ State Class: `.state-idle` (ลอยตัว/หายใจเบาๆ), `.state-listening` (เสาอากาศกระพริบถี่), `.state-thinking` (มีฟองความคิด `...`), `.state-speaking` (ขยับปาก/ท่าทางคุย)
* **16-Bit RPG Dialog Box (`#rpg-dialog-box`):**
  * กล่องข้อความสไตล์เกม RPG คลาสสิก (พื้นหลังน้ำเงินเข้มไล่เฉด ขอบขาว 2 ชั้นมุมมน) ด้านล่างหน้าจอ แสดงชื่อตัวละคร `[ BIBI - SPACE CAT ]` และข้อความที่ค่อยๆ พิมพ์ทีละตัวอักษร
* **OLED Burn-in Protection & Idle Dimming:**
  * `@keyframes oledShift`: ขยับตำแหน่ง `#app-container` ทีละ `1px - 2px` ทุกๆ 3 นาที
  * โหมดพักจออัตโนมัติ (เพิ่ม class `.oled-sleep` เมื่อไม่มีการกดเกิน 10 นาที) ลดความสว่างฉากหลังให้มืดลง เหลือเพียงนาฬิกาสีส้มอุ่นๆ และดวงดาว/หุ่นยนต์สลัวๆ
* **DOM Element IDs (Contract กลางสำหรับไฟล์ JS):**
  * `#app-container` : กล่องหลักสำหรับทำ Pixel Shift
  * `#scene-bg` : พื้นหลังฉาก Lo-Fi / Space Window
  * `#clock-time` : แสดงเวลา `HH:MM`
  * `#clock-date` : แสดงวันที่ เช่น `FRI 4 DEC 2026`
  * `#weather-info` : แสดงอุณหภูมิและสภาพอากาศ (เช่น `32° Bangkok`)
  * `#battery-level` : แสดงเปอร์เซ็นต์แบตของอุปกรณ์
  * `#mascot-container` : กล่องตัวละคร Cat Space Robot (กดเล่นได้)
  * `#rpg-dialog-text` : ข้อความภายในกล่องคำพูด RPG (รองรับ Typewriter effect)
  * `#btn-talk` : ปุ่มหลักสำหรับกดพูดคุย
  * `#btn-sfx` : ปุ่มเปิด/ปิดเสียง RPG Blip และเสียงดนตรี/ฝน Lo-Fi
  * `#btn-setup` : ปุ่มเปิดหน้าต่างตั้งค่า
  * `#setup-modal` : หน้าต่าง Pop-up สำหรับกรอก **Proxy URL** และ **PIN** (บันทึกลง `localStorage`)

### ส่วนที่ 3: Widgets, Weather Sync & Hardware Bridge (`js/widgets.js`, `manifest.json`, `sw.js`)
* **ฟังก์ชันที่ต้องเปิดให้เรียกใช้ (`window.Widgets`):**
  * `initClock()` : อัปเดตเวลา/วันที่ทุกวินาที พร้อมปรับธีมฉาก (`theme-day` / `theme-sunset` / `theme-night`) ตามช่วงเวลาจริงของวันอัตโนมัติ
  * `initWeather(lat, lon)` : ดึงข้อมูลจาก `https://api.open-meteo.com/v1/forecast` (พิกัดเริ่มต้นกรุงเทพฯ `13.7563, 100.5018`) หาก Weather code เป็นฝนตก ให้เปิดเอฟเฟกต์ `.weather-rain` บนฉากหลังอัตโนมัติ
  * `initBattery()` : ใช้ `navigator.getBattery()` ดึงระดับแบตเตอรี่และสถานะชาร์จมาอัปเดต `#battery-level`
  * `enableWakeLock()` : ใช้ `navigator.wakeLock.request('screen')` ป้องกันหน้าจอดับขณะตั้งโต๊ะ

### ส่วนที่ 4: Voice & 16-Bit RPG Audio System (`js/voice.js`)
* **ฟังก์ชันที่ต้องเปิดให้เรียกใช้ (`window.VoiceSystem`):**
  * `startListening(onResultCallback, onStateChange)` : ใช้ `window.SpeechRecognition || window.webkitSpeechRecognition` ตั้งค่าภาษา `th-TH`
  * `speak(text, onEndCallback)` : ใช้ `window.speechSynthesis` อ่านออกเสียงคำตอบ (กรองอักขระพิเศษ/Emoji ออกก่อนอ่าน)
  * `playBlip()` : ใช้ **Web Audio API** สังเคราะห์เสียง *ติ๊ด* สั้นๆ ความถี่ต่ำนุ่มนวล (สไตล์เสียงตัวละครพูดในเกม RPG 16-Bit) ทุกครั้งที่ตัวอักษรวิ่งในกล่องข้อความ RPG (ทำงานเมื่อเปิดเสียง `#btn-sfx`)
  * `stopSpeaking()` : สั่งหยุดพูดทันทีเมื่อผู้ใช้กดขัดจังหวะ

### ส่วนที่ 5: API Client & Controller (`js/api-client.js`, `js/app.js`)
* **`js/api-client.js` (`window.AIClient`):**
  * ดึง `proxyUrl` และ `pin` จาก `localStorage`
  * `sendMessage(prompt)` : ส่ง `POST` ไปที่ `proxyUrl` พร้อมเก็บประวัติการคุยสั้นๆ (6 ข้อความล่าสุด)
* **`js/app.js`:**
  * ควบคุมวงจรการคุย: กด `#btn-talk` -> `state-listening` -> ส่งไป Proxy (`state-thinking`) -> แสดงข้อความแบบพิมพ์ดีดทีละตัวอักษรใน `#rpg-dialog-text` พร้อม `playBlip()` + พูดตอบ (`state-speaking`) -> กลับสู่ `state-idle`
  * จัดการตัวจับเวลา Idle (10 นาที) เพื่อเข้าสู่โหมด `.oled-sleep` และปลุกทันทีเมื่อแตะหน้าจอ
  * จัดการเปิด/ปิด `#setup-modal`

---

## 5. คำสั่ง Prompt สำหรับรันใน `agy` (Swarm Execution Plan)
เมื่อนำไฟล์ `SPEC.md` นี้ไปวางในโฟลเดอร์โปรเจกต์แล้ว สามารถพิมพ์คำสั่งนี้ใน `agy` เพื่อแบ่งงานให้ Sub-agents 4 ตัวทำพร้อมกัน:

> **"อ่านไฟล์ SPEC.md (ฉบับ Cozy Lo-Fi / 16-Bit RPG) แล้วแบ่งงานให้ Sub-agents 4 ตัวทำงานพร้อมกันตามโครงสร้างไฟล์ที่กำหนด:**
> **- Agent 1: สร้าง `backend/Code.gs` สำหรับ Google Apps Script Proxy ที่ตรวจสอบ PIN และเรียก Gemini API พร้อมคอมเมนต์วิธีตั้งค่า Script Properties**
> **- Agent 2: สร้าง `index.html`, `css/pixel-ui.css`, `manifest.json` และ `sw.js` ในสไตล์ Cozy Lo-Fi / 16-Bit RPG มีฉากหน้าต่างอวกาศ/ฝนตก กล่องข้อความ RPG และตัวละคร Placeholder รูป Cat Space Robot (SVG Pixel Art) ที่แยกส่วนไว้แก้ไขง่าย รองรับจอ Mate 10 Pro และ OLED Burn-in protection**
> **- Agent 3: สร้าง `js/widgets.js` และ `js/voice.js` (รวมระบบเสียงสังเคราะห์ RPG Blip ด้วย Web Audio API และเปลี่ยนฉากตามเวลา/อากาศจริง) ตาม Contract ใน SPEC.md**
> **- Agent 4: สร้าง `js/api-client.js` และ `js/app.js` (รวม Typewriter effect ในกล่องข้อความ RPG และระบบ OLED sleep timer) เพื่อเชื่อมทุกระบบเข้าด้วยกัน จากนั้นตรวจสอบ DOM IDs ทั้งหมดให้ตรงกัน"**