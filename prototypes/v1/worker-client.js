// เรียก Cloudflare Worker ตัวเดียวกับ OCR/LINE (workers/ocr-proxy) พร้อม Firebase ID token ของผู้ใช้ที่ล็อกอิน
import { auth } from "./firebase-init.js";
import { AI_OCR_URL } from "./ocr-config.js";

const WORKER_ORIGIN = AI_OCR_URL ? new URL(AI_OCR_URL).origin : "";

export async function callWorker(path, payload) {
  if (!WORKER_ORIGIN) throw new Error("ยังไม่ได้ตั้งค่า Worker (ocr-config.js)");
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error("ต้องเข้าสู่ระบบก่อน");
  const res = await fetch(WORKER_ORIGIN + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + (await user.getIdToken()) },
    body: JSON.stringify(payload || {})
  });
  const body = await res.json().catch(function () { return {}; });
  if (!res.ok || !body.ok) throw new Error(body.error || ("เรียก Worker ไม่สำเร็จ (" + res.status + ")"));
  return body;
}
