#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# BiBi AI Companion - Antigravity / AI Quota Sync CLI
# ==============================================================================
# สคริปต์สำหรับซิงก์สถานะโควตา AI (เช่น Antigravity Gemini, Antigravity Claude
# และ Extra Slot) จากเครื่องของคุณขึ้นไปยัง Google Apps Script Proxy
# เพื่อให้หน้าปัด BiBi AI Companion บนอุปกรณ์อื่นแสดงผลตรงกันแบบเรียลไทม์
#
# วิธีตั้งค่าเบื้องต้น (เลือกตั้งค่าผ่าน Environment Variable หรือส่ง via Flags):
#   export BIBI_PROXY_URL="https://script.google.com/macros/s/YOUR_DEPLOY_ID/exec"
#   export BIBI_ACCESS_PIN="1234"
#
# ตัวอย่างการใช้งาน:
#   ./backend/sync-agy-quota.sh --gemini 85 --gemini-wk 70 --gemini-reset 4.5
#   ./backend/sync-agy-quota.sh --claude 60 --claude-reset 2.0
#   ./backend/sync-agy-quota.sh --extra-label "Codex" --extra 90 --extra-wk 80
#   ./backend/sync-agy-quota.sh --gemini-reset 0   # ล้างเวลา Reset ของ Gemini
#   ./backend/sync-agy-quota.sh --url "https://..." --pin "1234" --gemini 50
#
# หมายเหตุ: สคริปต์จะดึงค่าโควตาล่าสุดจากเซิร์ฟเวอร์ (getQuota) มาก่อนเสมอ
# แล้วผสานเฉพาะฟิลด์ที่คุณระบุในคำสั่ง (ฟิลด์อื่นที่ไม่ได้ส่งจะถูกคงค่าเดิมไว้)
# ==============================================================================

print_usage() {
  cat <<'EOF'
BiBi AI Companion - Quota Sync CLI (sync-agy-quota.sh)

วิธีใช้งาน:
  sync-agy-quota.sh [OPTIONS]

การตั้งค่าการเชื่อมต่อ (จำเป็นต้องมี URL และ PIN):
  ตั้งค่า Environment Variables:
    export BIBI_PROXY_URL="https://script.google.com/macros/s/.../exec"
    export BIBI_ACCESS_PIN="your-pin"

  หรือส่งผ่าน Flags:
    --url <proxyUrl>           URL ของ Google Apps Script Web App (/exec)
    --pin <accessPin>          รหัส PIN สำหรับยืนยันตัวตน (ACCESS_PIN)

ตัวเลือกสำหรับอัปเดตโควตา (ระบุอย่างน้อย 1 ตัวเลือก):
  Antigravity Gemini (agy_gemini):
    --gemini <0..100>          เปอร์เซ็นต์โควตาหลักที่เหลือ (agy_gemini.pct)
    --gemini-wk <0..100>       เปอร์เซ็นต์โควตารายสัปดาห์ (agy_gemini.weeklyPct)
    --gemini-reset <hours>     ชั่วโมงจนกว่าระบบจะรีเซ็ต (เช่น 4.5 หรือ 0 เพื่อล้าง)

  Antigravity Claude (agy_claude):
    --claude <0..100>          เปอร์เซ็นต์โควตาหลักที่เหลือ (agy_claude.pct)
    --claude-wk <0..100>       เปอร์เซ็นต์โควตารายสัปดาห์ (agy_claude.weeklyPct)
    --claude-reset <hours>     ชั่วโมงจนกว่าระบบจะรีเซ็ต (เช่น 3.2 หรือ 0 เพื่อล้าง)

  สล็อตเพิ่มเติม (extra):
    --extra <0..100>           เปอร์เซ็นต์โควตาหลักที่เหลือ (extra.pct)
    --extra-wk <0..100>        เปอร์เซ็นต์โควตารายสัปดาห์ (extra.weeklyPct)
    --extra-label <name>       ชื่อสล็อตแสดงผล (extra.label เช่น "Codex")
    --extra-reset <hours>      ชั่วโมงจนกว่าระบบจะรีเซ็ต (หรือ 0 เพื่อล้าง)

  อื่นๆ:
    -h, --help                 แสดงคู่มือการใช้งานนี้

ตัวอย่าง:
  ./backend/sync-agy-quota.sh --gemini 85 --gemini-wk 70 --gemini-reset 4.5
  ./backend/sync-agy-quota.sh --claude 40 --claude-reset 0
  ./backend/sync-agy-quota.sh --extra-label "Claude Code" --extra 95
EOF
}

err_exit() {
  echo "❌ $*" >&2
  exit 1
}

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    err_exit "ไม่พบคำสั่ง '$1' กรุณาติดตั้งก่อนใช้งาน"
  fi
}

PROXY_URL="${BIBI_PROXY_URL:-}"
ACCESS_PIN="${BIBI_ACCESS_PIN:-}"

HAS_GEMINI_PCT=0
GEMINI_PCT=""
HAS_GEMINI_WK=0
GEMINI_WK=""
HAS_GEMINI_RESET=0
GEMINI_RESET=""

HAS_CLAUDE_PCT=0
CLAUDE_PCT=""
HAS_CLAUDE_WK=0
CLAUDE_WK=""
HAS_CLAUDE_RESET=0
CLAUDE_RESET=""

HAS_EXTRA_PCT=0
EXTRA_PCT=""
HAS_EXTRA_WK=0
EXTRA_WK=""
HAS_EXTRA_LABEL=0
EXTRA_LABEL=""
HAS_EXTRA_RESET=0
EXTRA_RESET=""

HAS_ANY_UPDATE=0

while [[ $# -gt 0 ]]; do
  arg="$1"
  opt="$arg"
  has_inline_val=0
  inline_val=""

  if [[ "$arg" == --*=* ]]; then
    opt="${arg%%=*}"
    inline_val="${arg#*=}"
    has_inline_val=1
  fi

  case "$opt" in
    -h|--help)
      print_usage
      exit 0
      ;;
    --url)
      if [[ "$has_inline_val" -eq 1 ]]; then
        PROXY_URL="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุค่าหลัง $opt"
        PROXY_URL="$2"
        shift 2
      fi
      ;;
    --pin)
      if [[ "$has_inline_val" -eq 1 ]]; then
        ACCESS_PIN="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุค่าหลัง $opt"
        ACCESS_PIN="$2"
        shift 2
      fi
      ;;
    --gemini)
      if [[ "$has_inline_val" -eq 1 ]]; then
        GEMINI_PCT="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุตัวเลข 0..100 หลัง $opt"
        GEMINI_PCT="$2"
        shift 2
      fi
      HAS_GEMINI_PCT=1
      HAS_ANY_UPDATE=1
      ;;
    --gemini-wk)
      if [[ "$has_inline_val" -eq 1 ]]; then
        GEMINI_WK="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุตัวเลข 0..100 หลัง $opt"
        GEMINI_WK="$2"
        shift 2
      fi
      HAS_GEMINI_WK=1
      HAS_ANY_UPDATE=1
      ;;
    --gemini-reset)
      if [[ "$has_inline_val" -eq 1 ]]; then
        GEMINI_RESET="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุจำนวนชั่วโมง (>= 0) หลัง $opt"
        GEMINI_RESET="$2"
        shift 2
      fi
      HAS_GEMINI_RESET=1
      HAS_ANY_UPDATE=1
      ;;
    --claude)
      if [[ "$has_inline_val" -eq 1 ]]; then
        CLAUDE_PCT="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุตัวเลข 0..100 หลัง $opt"
        CLAUDE_PCT="$2"
        shift 2
      fi
      HAS_CLAUDE_PCT=1
      HAS_ANY_UPDATE=1
      ;;
    --claude-wk)
      if [[ "$has_inline_val" -eq 1 ]]; then
        CLAUDE_WK="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุตัวเลข 0..100 หลัง $opt"
        CLAUDE_WK="$2"
        shift 2
      fi
      HAS_CLAUDE_WK=1
      HAS_ANY_UPDATE=1
      ;;
    --claude-reset)
      if [[ "$has_inline_val" -eq 1 ]]; then
        CLAUDE_RESET="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุจำนวนชั่วโมง (>= 0) หลัง $opt"
        CLAUDE_RESET="$2"
        shift 2
      fi
      HAS_CLAUDE_RESET=1
      HAS_ANY_UPDATE=1
      ;;
    --extra)
      if [[ "$has_inline_val" -eq 1 ]]; then
        EXTRA_PCT="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุตัวเลข 0..100 หลัง $opt"
        EXTRA_PCT="$2"
        shift 2
      fi
      HAS_EXTRA_PCT=1
      HAS_ANY_UPDATE=1
      ;;
    --extra-wk)
      if [[ "$has_inline_val" -eq 1 ]]; then
        EXTRA_WK="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุตัวเลข 0..100 หลัง $opt"
        EXTRA_WK="$2"
        shift 2
      fi
      HAS_EXTRA_WK=1
      HAS_ANY_UPDATE=1
      ;;
    --extra-label)
      if [[ "$has_inline_val" -eq 1 ]]; then
        EXTRA_LABEL="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุชื่อหลัง $opt"
        EXTRA_LABEL="$2"
        shift 2
      fi
      HAS_EXTRA_LABEL=1
      HAS_ANY_UPDATE=1
      ;;
    --extra-reset)
      if [[ "$has_inline_val" -eq 1 ]]; then
        EXTRA_RESET="$inline_val"
        shift
      else
        [[ $# -ge 2 ]] || err_exit "กรุณาระบุจำนวนชั่วโมง (>= 0) หลัง $opt"
        EXTRA_RESET="$2"
        shift 2
      fi
      HAS_EXTRA_RESET=1
      HAS_ANY_UPDATE=1
      ;;
    *)
      echo "❌ ไม่รู้จักตัวเลือก: $arg" >&2
      echo "   ใช้ --help เพื่อดูรายการคำสั่งที่รองรับ" >&2
      exit 1
      ;;
  esac
done

require_cmd curl
require_cmd python3

if [[ "$HAS_ANY_UPDATE" -eq 0 ]]; then
  echo "❌ กรุณาระบุอย่างน้อย 1 ค่าที่ต้องการอัปเดต (เช่น --gemini 85)" >&2
  echo "   ใช้ --help เพื่อดูตัวอย่างการใช้งานทั้งหมด" >&2
  exit 1
fi

if [[ -z "${PROXY_URL// }" ]]; then
  err_exit "ยังไม่ได้ตั้งค่า Proxy URL: กรุณา export BIBI_PROXY_URL=\"...\" หรือส่ง --url \"...\""
fi

if [[ "$PROXY_URL" != http://* && "$PROXY_URL" != https://* ]]; then
  err_exit "Proxy URL ไม่ถูกต้อง (ต้องขึ้นต้นด้วย http:// หรือ https://)"
fi

if [[ -z "${ACCESS_PIN// }" ]]; then
  err_exit "ยังไม่ได้ตั้งค่า Access PIN: กรุณา export BIBI_ACCESS_PIN=\"...\" หรือส่ง --pin \"...\""
fi

# 1. ตรวจสอบความถูกต้องของค่าตัวเลขก่อนเรียก API และสร้าง JSON payload สำหรับ getQuota
GET_PAYLOAD=$(
  BIBI_PIN="$ACCESS_PIN" \
  HAS_GEMINI_PCT="$HAS_GEMINI_PCT" GEMINI_PCT="$GEMINI_PCT" \
  HAS_GEMINI_WK="$HAS_GEMINI_WK" GEMINI_WK="$GEMINI_WK" \
  HAS_GEMINI_RESET="$HAS_GEMINI_RESET" GEMINI_RESET="$GEMINI_RESET" \
  HAS_CLAUDE_PCT="$HAS_CLAUDE_PCT" CLAUDE_PCT="$CLAUDE_PCT" \
  HAS_CLAUDE_WK="$HAS_CLAUDE_WK" CLAUDE_WK="$CLAUDE_WK" \
  HAS_CLAUDE_RESET="$HAS_CLAUDE_RESET" CLAUDE_RESET="$CLAUDE_RESET" \
  HAS_EXTRA_PCT="$HAS_EXTRA_PCT" EXTRA_PCT="$EXTRA_PCT" \
  HAS_EXTRA_WK="$HAS_EXTRA_WK" EXTRA_WK="$EXTRA_WK" \
  HAS_EXTRA_RESET="$HAS_EXTRA_RESET" EXTRA_RESET="$EXTRA_RESET" \
  python3 - <<'PY'
import json
import math
import os
import sys


def parse_pct(flag_name, raw_val):
    try:
        val = float(raw_val)
    except ValueError:
        sys.stderr.write(f"❌ ค่าของ {flag_name} ต้องเป็นตัวเลข 0..100 (ได้รับ '{raw_val}')\n")
        sys.exit(1)
    if not math.isfinite(val) or val < 0 or val > 100:
        sys.stderr.write(f"❌ ค่าของ {flag_name} ต้องอยู่ระหว่าง 0 ถึง 100 (ได้รับ '{raw_val}')\n")
        sys.exit(1)


def parse_hours(flag_name, raw_val):
    try:
        val = float(raw_val)
    except ValueError:
        sys.stderr.write(f"❌ ค่าของ {flag_name} ต้องเป็นจำนวนชั่วโมง >= 0 (ได้รับ '{raw_val}')\n")
        sys.exit(1)
    if not math.isfinite(val) or val < 0:
        sys.stderr.write(f"❌ ค่าของ {flag_name} ต้องมากกว่าหรือเท่ากับ 0 (ได้รับ '{raw_val}')\n")
        sys.exit(1)


checks = [
    ("HAS_GEMINI_PCT", "--gemini", "GEMINI_PCT", parse_pct),
    ("HAS_GEMINI_WK", "--gemini-wk", "GEMINI_WK", parse_pct),
    ("HAS_GEMINI_RESET", "--gemini-reset", "GEMINI_RESET", parse_hours),
    ("HAS_CLAUDE_PCT", "--claude", "CLAUDE_PCT", parse_pct),
    ("HAS_CLAUDE_WK", "--claude-wk", "CLAUDE_WK", parse_pct),
    ("HAS_CLAUDE_RESET", "--claude-reset", "CLAUDE_RESET", parse_hours),
    ("HAS_EXTRA_PCT", "--extra", "EXTRA_PCT", parse_pct),
    ("HAS_EXTRA_WK", "--extra-wk", "EXTRA_WK", parse_pct),
    ("HAS_EXTRA_RESET", "--extra-reset", "EXTRA_RESET", parse_hours),
]

for has_key, flag, val_key, fn in checks:
    if os.environ.get(has_key) == "1":
        fn(flag, os.environ.get(val_key, ""))

print(json.dumps({"pin": os.environ["BIBI_PIN"], "action": "getQuota"}, ensure_ascii=False))
PY
)

# 2. ดึงสถานะโควตาล่าสุดจาก Proxy ก่อน เพื่อคงค่าเดิมของฟิลด์ที่ไม่ได้ส่งมา
#    หมายเหตุ: ใช้ -d โดยไม่ใส่ -X POST เพื่อให้ curl -L เปลี่ยนเป็น GET ตอนตาม 302 Redirect
#    ของ Google Apps Script (script.googleusercontent.com/macros/echo) ได้อย่างถูกต้อง
echo "📡 กำลังดึงข้อมูลโควตาปัจจุบันจาก BiBi Proxy..."
if ! GET_RESPONSE=$(curl -sSL --max-time 25 -H "Content-Type: text/plain;charset=utf-8" -d "$GET_PAYLOAD" "$PROXY_URL"); then
  err_exit "เชื่อมต่อ BiBi Proxy ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตหรือ Proxy URL"
fi

# 3. ผสานข้อมูลเดิมเข้ากับค่าที่ต้องการอัปเดต และสร้าง JSON payload สำหรับ updateQuota
UPDATE_PAYLOAD=$(
  BIBI_PIN="$ACCESS_PIN" \
  GET_RESPONSE="$GET_RESPONSE" \
  HAS_GEMINI_PCT="$HAS_GEMINI_PCT" GEMINI_PCT="$GEMINI_PCT" \
  HAS_GEMINI_WK="$HAS_GEMINI_WK" GEMINI_WK="$GEMINI_WK" \
  HAS_GEMINI_RESET="$HAS_GEMINI_RESET" GEMINI_RESET="$GEMINI_RESET" \
  HAS_CLAUDE_PCT="$HAS_CLAUDE_PCT" CLAUDE_PCT="$CLAUDE_PCT" \
  HAS_CLAUDE_WK="$HAS_CLAUDE_WK" CLAUDE_WK="$CLAUDE_WK" \
  HAS_CLAUDE_RESET="$HAS_CLAUDE_RESET" CLAUDE_RESET="$CLAUDE_RESET" \
  HAS_EXTRA_PCT="$HAS_EXTRA_PCT" EXTRA_PCT="$EXTRA_PCT" \
  HAS_EXTRA_WK="$HAS_EXTRA_WK" EXTRA_WK="$EXTRA_WK" \
  HAS_EXTRA_LABEL="$HAS_EXTRA_LABEL" EXTRA_LABEL="$EXTRA_LABEL" \
  HAS_EXTRA_RESET="$HAS_EXTRA_RESET" EXTRA_RESET="$EXTRA_RESET" \
  python3 - <<'PY'
import copy
import json
import os
import sys
import time

raw_resp = os.environ.get("GET_RESPONSE", "").strip()
if not raw_resp:
    sys.stderr.write("❌ ไม่ได้รับข้อมูลตอบกลับจาก BiBi Proxy (getQuota)\n")
    sys.exit(1)

try:
    resp = json.loads(raw_resp)
except json.JSONDecodeError:
    preview = raw_resp[:160].replace("\n", " ")
    sys.stderr.write(
        "❌ ข้อมูลตอบกลับจาก Proxy (getQuota) ไม่ใช่ JSON ที่ถูกต้อง "
        "(กรุณาตรวจสอบ URL และสิทธิ์ Web App เป็น Anyone)\n"
        f"   ตัวอย่างผลลัพธ์: {preview}\n"
    )
    sys.exit(1)

if not isinstance(resp, dict):
    sys.stderr.write("❌ รูปแบบ JSON จาก getQuota ไม่ถูกต้อง\n")
    sys.exit(1)

if resp.get("error"):
    sys.stderr.write(f"❌ Proxy ตอบกลับข้อผิดพลาด (getQuota): {resp['error']}\n")
    sys.exit(1)

if not resp.get("ok"):
    sys.stderr.write(f"❌ Proxy ตอบกลับไม่สำเร็จ (getQuota): {raw_resp}\n")
    sys.exit(1)

remote_quota = resp.get("quota")
merged = copy.deepcopy(remote_quota) if isinstance(remote_quota, dict) else {}


def clean_num(raw_val):
    val = float(raw_val)
    return int(val) if val.is_integer() else round(val, 2)


def compute_reset_ms(raw_hours, now_sec):
    hours = float(raw_hours)
    if hours == 0:
        return 0
    return int(round((now_sec + hours * 3600.0) * 1000.0))


now_sec = time.time()

if (
    os.environ.get("HAS_GEMINI_PCT") == "1"
    or os.environ.get("HAS_GEMINI_WK") == "1"
    or os.environ.get("HAS_GEMINI_RESET") == "1"
):
    slot = merged.get("agy_gemini")
    if not isinstance(slot, dict):
        slot = {}
    if os.environ.get("HAS_GEMINI_PCT") == "1":
        slot["pct"] = clean_num(os.environ["GEMINI_PCT"])
    if os.environ.get("HAS_GEMINI_WK") == "1":
        slot["weeklyPct"] = clean_num(os.environ["GEMINI_WK"])
    if os.environ.get("HAS_GEMINI_RESET") == "1":
        slot["resetAt"] = compute_reset_ms(os.environ["GEMINI_RESET"], now_sec)
    merged["agy_gemini"] = slot

if (
    os.environ.get("HAS_CLAUDE_PCT") == "1"
    or os.environ.get("HAS_CLAUDE_WK") == "1"
    or os.environ.get("HAS_CLAUDE_RESET") == "1"
):
    slot = merged.get("agy_claude")
    if not isinstance(slot, dict):
        slot = {}
    if os.environ.get("HAS_CLAUDE_PCT") == "1":
        slot["pct"] = clean_num(os.environ["CLAUDE_PCT"])
    if os.environ.get("HAS_CLAUDE_WK") == "1":
        slot["weeklyPct"] = clean_num(os.environ["CLAUDE_WK"])
    if os.environ.get("HAS_CLAUDE_RESET") == "1":
        slot["resetAt"] = compute_reset_ms(os.environ["CLAUDE_RESET"], now_sec)
    merged["agy_claude"] = slot

if (
    os.environ.get("HAS_EXTRA_PCT") == "1"
    or os.environ.get("HAS_EXTRA_WK") == "1"
    or os.environ.get("HAS_EXTRA_LABEL") == "1"
    or os.environ.get("HAS_EXTRA_RESET") == "1"
):
    slot = merged.get("extra")
    if not isinstance(slot, dict):
        slot = {}
    if os.environ.get("HAS_EXTRA_LABEL") == "1":
        slot["label"] = os.environ["EXTRA_LABEL"]
    if os.environ.get("HAS_EXTRA_PCT") == "1":
        slot["pct"] = clean_num(os.environ["EXTRA_PCT"])
    if os.environ.get("HAS_EXTRA_WK") == "1":
        slot["weeklyPct"] = clean_num(os.environ["EXTRA_WK"])
    if os.environ.get("HAS_EXTRA_RESET") == "1":
        slot["resetAt"] = compute_reset_ms(os.environ["EXTRA_RESET"], now_sec)
    merged["extra"] = slot

merged["updatedAt"] = int(round(now_sec * 1000.0))

payload = {
    "pin": os.environ["BIBI_PIN"],
    "action": "updateQuota",
    "quota": merged,
}
print(json.dumps(payload, ensure_ascii=False))
PY
)

# 4. ส่งข้อมูลที่ผสานแล้วกลับไปบันทึกบน Google Apps Script Proxy
echo "🚀 กำลังอัปเดตโควตาขึ้นสู่ BiBi Proxy..."
if ! UPDATE_RESPONSE=$(curl -sSL --max-time 25 -H "Content-Type: text/plain;charset=utf-8" -d "$UPDATE_PAYLOAD" "$PROXY_URL"); then
  err_exit "ส่งคำขอ updateQuota ไปยัง BiBi Proxy ไม่สำเร็จ"
fi

# 5. ตรวจสอบผลลัพธ์ (เช็ก "error") และพิมพ์สรุปผลเป็นภาษาไทย/อังกฤษ
UPDATE_RESPONSE="$UPDATE_RESPONSE" python3 - <<'PY'
import datetime
import json
import os
import sys
import time

raw_resp = os.environ.get("UPDATE_RESPONSE", "").strip()
if not raw_resp:
    sys.stderr.write("❌ ไม่ได้รับข้อมูลตอบกลับจาก BiBi Proxy (updateQuota)\n")
    sys.exit(1)

try:
    resp = json.loads(raw_resp)
except json.JSONDecodeError:
    preview = raw_resp[:160].replace("\n", " ")
    sys.stderr.write(
        "❌ ข้อมูลตอบกลับจาก Proxy (updateQuota) ไม่ใช่ JSON ที่ถูกต้อง\n"
        f"   ตัวอย่างผลลัพธ์: {preview}\n"
    )
    sys.exit(1)

if not isinstance(resp, dict):
    sys.stderr.write("❌ รูปแบบ JSON จาก updateQuota ไม่ถูกต้อง\n")
    sys.exit(1)

if resp.get("error"):
    sys.stderr.write(f"❌ อัปเดตโควตาไม่สำเร็จ: {resp['error']}\n")
    sys.exit(1)

if not resp.get("ok"):
    sys.stderr.write(f"❌ อัปเดตโควตาไม่สำเร็จ (Unexpected response): {raw_resp}\n")
    sys.exit(1)

quota = resp.get("quota") or {}
now_ms = time.time() * 1000.0


def fmt_reset(reset_at):
    if reset_at is None or reset_at == 0:
        return "cleared (0)"
    try:
        ms = float(reset_at)
    except (TypeError, ValueError):
        return str(reset_at)
    diff_h = max(0.0, (ms - now_ms) / 3600000.0)
    dt_str = datetime.datetime.fromtimestamp(ms / 1000.0).strftime("%Y-%m-%d %H:%M")
    return f"in {diff_h:.2f}h ({dt_str})"


def fmt_slot(title, slot):
    if not isinstance(slot, dict):
        return None
    parts = []
    if "label" in slot and slot["label"] != "":
        parts.append(f"label={slot['label']}")
    if "pct" in slot:
        parts.append(f"pct={slot['pct']}%")
    if "weeklyPct" in slot:
        parts.append(f"weekly={slot['weeklyPct']}%")
    if "resetAt" in slot:
        parts.append(f"reset={fmt_reset(slot['resetAt'])}")
    return f"  - {title}: " + (", ".join(parts) if parts else "(empty)")


print("✅ ซิงก์โควตาขึ้น BiBi AI Proxy สำเร็จ! (Quota Sync Complete)")
updated_at = quota.get("updatedAt")
if updated_at:
    ts_str = datetime.datetime.fromtimestamp(float(updated_at) / 1000.0).strftime("%Y-%m-%d %H:%M:%S")
    print(f"  - updatedAt: {ts_str} ({updated_at})")

for key, title in [
    ("agy_gemini", "Antigravity Gemini (agy_gemini)"),
    ("agy_claude", "Antigravity Claude (agy_claude)"),
    ("extra", "Extra Slot (extra)"),
]:
    line = fmt_slot(title, quota.get(key))
    if line:
        print(line)
PY
