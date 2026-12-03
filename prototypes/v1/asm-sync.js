// หน้า Control Plan <-> Worker สำหรับแจ้ง อสม. (FEAT-ASM-04, workers/ocr-proxy/src/asm.js)
// control-plan.js (classic script) คุยผ่าน CustomEvent:
//   "aidsrp:asm-schedule" { entries, remove }        -> ส่งตารางพ่น        -> "aidsrp:asm-synced" { ok, error }
//   "aidsrp:asm-dates-request" { planKeys }          -> ขอวันพ่นที่ถูกเลื่อน -> "aidsrp:asm-dates" { ok, dates, error }
//   "aidsrp:asm-reschedule" { planKey, round, date } -> เลื่อน/คืนวันพ่น   -> "aidsrp:asm-rescheduled" { ok, planKey, dates, error }
//   (หลังขอวันพ่น ส่ง "aidsrp:asm-queue" { ok, rows } ตามมาด้วย — ใช้ติ๊ก ปร.อสม. ในร่างแผนปฏิบัติงาน)
//   "aidsrp:asm-confirm-plan" { items }              -> ยืนยันแผนปฏิบัติงาน -> "aidsrp:asm-plan-confirmed" { ok, updated, resent, errors }
// วันพ่นที่เลื่อนเก็บที่ Worker ที่เดียว — หน้า ASM Coordination แก้ได้เหมือนกัน
// ส่งแค่ชุมชน/วันพบเคส/รอบพ่น/เวลา/รัศมี/จุดศูนย์กลาง — ไม่มีชื่อผู้ป่วย/โรค/ที่อยู่

import { callWorker } from "./worker-client.js";

function emit(name, detail) {
  document.dispatchEvent(new CustomEvent(name, { detail: detail }));
}

// ส่งตารางก่อน แล้วค่อยขอ/แก้วันพ่น (จุดต้องมีใน Worker ก่อนถึงจะเลื่อนวันได้)
let scheduleDone = Promise.resolve();

document.addEventListener("aidsrp:asm-schedule", function (e) {
  const d = e.detail || {};
  scheduleDone = (async function () {
    try {
      const r = await callWorker("/asm/schedule", { entries: d.entries || [], remove: d.remove || [] });
      emit("aidsrp:asm-synced", { ok: true, saved: r.saved, removed: r.removed });
    } catch (err) {
      emit("aidsrp:asm-synced", { ok: false, error: err.message });
    }
  })();
});

document.addEventListener("aidsrp:asm-dates-request", async function (e) {
  const d = e.detail || {};
  await scheduleDone;
  try {
    const r = await callWorker("/asm/dates", { planKeys: d.planKeys || [] });
    emit("aidsrp:asm-dates", { ok: true, dates: r.dates || {} });
  } catch (err) {
    emit("aidsrp:asm-dates", { ok: false, error: err.message });
  }
  try {
    const q = await callWorker("/asm/queue", {});
    emit("aidsrp:asm-queue", { ok: true, rows: q.rows || [] });
  } catch (err) {
    emit("aidsrp:asm-queue", { ok: false, error: err.message });
  }
});

document.addEventListener("aidsrp:asm-reschedule", async function (e) {
  const d = e.detail || {};
  await scheduleDone;
  try {
    const r = await callWorker("/asm/reschedule", { planKey: d.planKey, round: d.round, date: d.date || "" });
    emit("aidsrp:asm-rescheduled", { ok: true, planKey: d.planKey, round: d.round, date: r.date, dates: r.dates || {} });
  } catch (err) {
    emit("aidsrp:asm-rescheduled", { ok: false, planKey: d.planKey, round: d.round, error: err.message });
  }
});

// ยืนยันแผนปฏิบัติงาน: คิวแจ้ง อสม. ใช้วัน/เวลาตามแผน (รอบที่แจ้งไปแล้วแต่เปลี่ยน -> Worker ส่งข้อความแก้ไข)
document.addEventListener("aidsrp:asm-confirm-plan", async function (e) {
  const d = e.detail || {};
  await scheduleDone;
  try {
    const r = await callWorker("/asm/confirm-plan", { items: d.items || [] });
    emit("aidsrp:asm-plan-confirmed", { ok: true, updated: r.updated, resent: r.resent, errors: r.errors || [] });
  } catch (err) {
    emit("aidsrp:asm-plan-confirmed", { ok: false, error: err.message });
  }
});
