// ส่งตารางพ่นจากหน้า Control Plan ไปเก็บที่ Worker เพื่อแจ้ง อสม. ล่วงหน้า (FEAT-ASM-04, workers/ocr-proxy/src/asm.js)
// control-plan.js (classic script) ส่ง "aidsrp:asm-schedule" { entries, remove } แล้วรับผลทาง "aidsrp:asm-synced" { ok, error }
// ส่งแค่ชุมชน/วันพบเคส/รอบพ่น/เวลา/รัศมี/จุดศูนย์กลาง — ไม่มีชื่อผู้ป่วย/โรค/ที่อยู่

import { callWorker } from "./worker-client.js";

document.addEventListener("aidsrp:asm-schedule", async function (e) {
  const d = e.detail || {};
  let result;
  try {
    const r = await callWorker("/asm/schedule", { entries: d.entries || [], remove: d.remove || [] });
    result = { ok: true, saved: r.saved, removed: r.removed };
  } catch (err) {
    result = { ok: false, error: err.message };
  }
  document.dispatchEvent(new CustomEvent("aidsrp:asm-synced", { detail: result }));
});
