// คิวแจ้ง อสม. (FEAT-ASM-04) — ข้อมูลจริงจาก Worker (/asm/queue) แทนตารางจำลองเดิม — ต่อเคสไข้เลือดออก:
// แจ้งเคสใหม่ (ไม่นับครั้ง — ส่งจากหน้า Case Intake ตอนกดยืนยัน), ครั้งที่ 1 พ่นยา Day 1, ครั้งที่ 2 พ่นยา Day 7
// (Worker ส่งอัตโนมัติทุกวัน 16:00 น. ก่อนวันพ่น 1 วัน) ปุ่ม "ส่งตอนนี้" ใช้กับรอบที่พ่นวันนี้/ส่งซ้ำ
// "แก้วันที่" เลื่อนวันพ่นของรอบได้ (เผื่อเลื่อนกำหนด) — ปกติคงวันเดิม = วันที่รับแจ้ง (Day 0) + Day
// เปิดหน้านี้แล้วอัปเดตคิวจากทะเบียนผู้ป่วยเอง (sheet-cases.js -> aidsrp:cases-ready)

import { callWorker } from "./worker-client.js";

const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const STATUS = {
  done: ["พ่นแล้ว", "badge-success"],
  sent: ["แจ้งแล้ว", "badge-success"],
  pending: ["รอส่ง", "badge-neutral"],
  unbound: ["ชุมชนยังไม่ผูกกลุ่ม", "badge-warning"],
  past: ["เลยกำหนด", "badge-neutral"]
};

const els = {
  body: document.getElementById("asm-queue-body"),
  status: document.getElementById("asm-queue-status"),
  refresh: document.getElementById("btn-asm-queue-refresh")
};
const expanded = {};
let rows = [];

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function thaiDate(ymd) {
  const p = String(ymd).split("-").map(Number);
  return p.length === 3 ? p[2] + " " + TH_MONTHS[p[1] - 1] + " " + (p[0] + 543) : ymd;
}

function setStatus(text, isError) {
  els.status.textContent = text;
  els.status.className = "body-secondary" + (isError ? " upload-ocr-status-error" : "");
}

function addDays(ymd, n) {
  const p = ymd.split("-").map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2]) + n * 86400000).toISOString().slice(0, 10);
}

// เลื่อนวันพ่น (เผื่อเลื่อนกำหนด) — ปกติใช้ค่าเดิม วันพบเคส + Day; เลือกได้ตั้งแต่วันพบเคสถึง 30 วันหลังจากนั้น
const editing = {};
function dateEditorHtml(row, r) {
  const opts = [];
  for (let i = 0; i <= 30; i++) {
    const d = addDays(row.foundDate, i);
    opts.push('<option value="' + d + '"' + (d === r.date ? " selected" : "") + ">" + esc(thaiDate(d)) +
      (d === r.defaultDate ? " (ค่าปกติ)" : "") + "</option>");
  }
  return '<select class="input-inline asm-date-select" aria-label="วันพ่น Day ' + r.round + '">' + opts.join("") + "</select>" +
    '<span class="geo-cell-actions">' +
      '<button type="button" class="btn btn-primary btn-sm btn-asm-date-save" data-plan="' + esc(row.planKey) + '" data-round="' + r.round + '">บันทึก</button>' +
      '<button type="button" class="btn btn-outline btn-sm btn-asm-date-cancel" data-plan="' + esc(row.planKey) + '" data-round="' + r.round + '">ยกเลิก</button>' +
    "</span>";
}

function roundCell(row, r) {
  const st = STATUS[r.status] || [r.status, "badge-neutral"];
  const canSend = row.community && row.bound && (r.status === "pending" || r.status === "sent");
  const key = row.planKey + "|" + r.round;
  const canEdit = r.status !== "done";
  return '<td><div class="geo-cell">' +
    (editing[key] ? dateEditorHtml(row, r) :
      "<span>พ่น " + esc(thaiDate(r.date)) + (r.time ? " " + esc(r.time) + " น." : "") + "</span>" +
      (r.moved ? '<span class="cell-secondary">เลื่อนจากเดิม ' + esc(thaiDate(r.defaultDate)) + "</span>" : "") +
      (canEdit ? '<span class="geo-cell-actions">' +
        '<button type="button" class="btn btn-outline btn-sm btn-asm-date-edit" data-plan="' + esc(row.planKey) + '" data-round="' + r.round + '">แก้วันที่</button>' +
        (r.moved ? '<button type="button" class="btn btn-outline btn-sm btn-asm-date-reset" data-plan="' + esc(row.planKey) + '" data-round="' + r.round + '">ใช้วันเดิม</button>' : "") +
        "</span>" : "")) +
    '<span class="cell-secondary">แจ้ง ' + esc(thaiDate(r.notifyOn)) + " 16:00 น.</span>" +
    '<span class="badge ' + st[1] + '">' + esc(st[0]) + "</span>" +
    (canSend ? '<button type="button" class="btn btn-outline btn-sm btn-asm-send" data-plan="' + esc(row.planKey) + '" data-round="' + r.round + '">' +
      (r.status === "sent" ? "ส่งซ้ำ" : "ส่งตอนนี้") + "</button>" : "") +
    "</div></td>";
}

function newCaseCell(row) {
  const sent = !!row.newCaseSentAt;
  return '<td><div class="geo-cell">' +
    '<span class="cell-secondary">ส่งตอนกดยืนยันเคสใน Case Intake</span>' +
    '<span class="badge ' + (sent ? "badge-success" : "badge-neutral") + '">' + (sent ? "แจ้งแล้ว" : "ยังไม่ได้แจ้ง") + "</span>" +
    "</div></td>";
}

function render() {
  if (!rows.length) {
    els.body.innerHTML = '<tr><td colspan="6" class="body-secondary">ยังไม่มีจุดพ่นในคิว — เปิดหน้า Control Plan เพื่อส่งตารางพ่นของเคสไข้เลือดออกเข้ามา</td></tr>';
    return;
  }
  els.body.innerHTML = rows.map(function (row) {
    const r = {};
    row.rounds.forEach(function (x) { r[x.round] = x; });
    const area = row.community
      ? '<span class="cell-primary">ชุมชน' + esc(row.community) + "</span>" +
        '<span class="cell-secondary">' + esc(row.place) + " · รัศมี " + esc(row.radius) + " ม." + (row.bound ? "" : " · ยังไม่ผูกกลุ่ม อสม. (พิมพ์ \"ผูกชุมชน " + esc(row.community) + "\" ในกลุ่ม)") + "</span>"
      : '<span class="cell-primary">ไม่ทราบชุมชน</span><span class="cell-secondary upload-ocr-status-error">กรอกช่อง "ชุมชน (ที่อยู่)" ของเคสในทะเบียน</span>';
    let html = "<tr><td>" + area + "</td>" +
      "<td>" + esc(thaiDate(row.foundDate)) + "</td>" +
      newCaseCell(row) + roundCell(row, r[1]) + roundCell(row, r[7]) +
      '<td><button type="button" class="btn btn-outline btn-sm btn-asm-preview" data-plan="' + esc(row.planKey) + '">' +
      (expanded[row.planKey] ? "ซ่อนข้อความ" : "ดูข้อความ") + "</button></td></tr>";
    if (expanded[row.planKey]) {
      html += '<tr class="row-preview"><td colspan="6"><div class="line-preview-box">' +
        '<div class="line-preview-label">ข้อความที่จะส่งเข้ากลุ่ม อสม. (รอบถัดไป)</div>' +
        '<p class="line-preview-text">' + esc(row.preview) + "</p></div></td></tr>";
    }
    return html;
  }).join("");
}

async function load() {
  setStatus("กำลังโหลดคิว...", false);
  try {
    const r = await callWorker("/asm/queue", {});
    // วันพบเคส (Day 0) ล่าสุดอยู่บนสุด — วันเดียวกันเรียงตามชุมชน
    rows = (r.rows || []).slice().sort(function (a, b) {
      return String(b.foundDate || "").localeCompare(String(a.foundDate || "")) ||
        String(a.community || "").localeCompare(String(b.community || ""), "th");
    });
    render();
    setStatus(rows.length + " จุดพ่น · ส่งอัตโนมัติทุกวัน 16:00 น. ก่อนวันพ่น 1 วัน", false);
  } catch (err) {
    setStatus("โหลดคิวไม่สำเร็จ: " + err.message, true);
  }
}

els.body.addEventListener("click", async function (e) {
  const prev = e.target.closest(".btn-asm-preview");
  if (prev) {
    const k = prev.getAttribute("data-plan");
    expanded[k] = !expanded[k];
    render();
    return;
  }
  const dateBtn = e.target.closest(".btn-asm-date-edit, .btn-asm-date-cancel, .btn-asm-date-save, .btn-asm-date-reset");
  if (dateBtn) {
    const plan = dateBtn.getAttribute("data-plan"), round = parseInt(dateBtn.getAttribute("data-round"), 10);
    const key = plan + "|" + round;
    if (dateBtn.classList.contains("btn-asm-date-edit")) { editing[key] = true; render(); return; }
    if (dateBtn.classList.contains("btn-asm-date-cancel")) { delete editing[key]; render(); return; }
    const date = dateBtn.classList.contains("btn-asm-date-save") ? dateBtn.closest(".geo-cell").querySelector(".asm-date-select").value : "";
    dateBtn.disabled = true;
    try {
      await callWorker("/asm/reschedule", { planKey: plan, round: round, date: date });
      delete editing[key];
      await load();
      setStatus(date ? "เลื่อนวันพ่น Day " + round + " เป็น " + thaiDate(date) + " แล้ว — จะแจ้ง อสม. ก่อนวันพ่นใหม่ 1 วัน 16:00 น."
        : "คืนวันพ่น Day " + round + " เป็นค่าเดิมแล้ว", false);
    } catch (err) {
      setStatus("แก้วันที่ไม่สำเร็จ: " + err.message, true);
      dateBtn.disabled = false;
    }
    return;
  }
  const btn = e.target.closest(".btn-asm-send");
  if (!btn) return;
  btn.disabled = true;
  btn.textContent = "กำลังส่ง...";
  try {
    await callWorker("/asm/send", { planKey: btn.getAttribute("data-plan"), round: parseInt(btn.getAttribute("data-round"), 10) });
    await load();
    setStatus("ส่งข้อความเข้ากลุ่ม อสม. แล้ว", false);
  } catch (err) {
    setStatus("ส่งไม่สำเร็จ: " + err.message, true);
    btn.disabled = false;
    btn.textContent = "ส่งตอนนี้";
  }
});
els.refresh.addEventListener("click", function () {
  if (window.AidsrpCases && window.AidsrpCases.reload) window.AidsrpCases.reload(); else load();
});

/* ---------------------------------------------------------
   อัปเดตคิวจากทะเบียนผู้ป่วยโดยตรง (ผู้ใช้กำหนด 2026-12-10) — ไม่ต้องรอเปิดหน้า Control Plan
   กฎเดียวกับ syncAsmSchedule() ใน control-plan.js: เคสไข้เลือดออก (26/27/66), Day 0 = วันที่รับแจ้ง,
   จุดที่ใช้ในแผน (ยังไม่เคยบันทึกแผน = ทุกจุด), ยังพ่นไม่ครบ Day 0/1/7 — นอกนั้นสั่งลบออกจากคิว
   จุดที่พ้น Day 7 แล้วไม่ส่งและไม่ลบ (Worker ลบเองตามวันพ่นจริง)
   --------------------------------------------------------- */
const ASM_SPRAY_DISEASES = ["26", "27", "66"];
function ymdOf(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function scheduleFromRegister(detail) {
  const T = window.AidsrpTeams;
  const planByKey = {};
  ((detail.state && detail.state.controlPlan) || []).forEach(function (r) { if (r.planKey) planByKey[r.planKey] = r; });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const entries = [], remove = [];
  (detail.cases || []).forEach(function (c) {
    const row = c.row || {};
    const base = c.received || c.found || c.onset;
    const day0 = base ? new Date(base.getFullYear(), base.getMonth(), base.getDate()) : null;
    if (day0 && new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() + 7) < today) return;
    const workCommunity = row.workCommunity || "";
    const hasWork = !!(c.workplace || c.work || workCommunity);
    const h = String(c.community || "").trim();
    const homeOutside = !!(h && T && !T.match({ community: h }));
    const locs = (homeOutside && hasWork) ? [] : ["home"];
    if (hasWork) locs.push("work");
    let active = locs.filter(function (t) { const s = planByKey[c.caseId + ":" + t]; return !s || s.active === "Y"; });
    if (!active.length && locs.length) active = [locs[0]];
    locs.forEach(function (t) {
      const planKey = c.caseId + ":" + t;
      const saved = planByKey[planKey];
      const done = { 0: !!saved && saved.day0Done === "Y", 1: !!saved && saved.day1Done === "Y", 7: !!saved && saved.day7Done === "Y" };
      if (!day0 || ASM_SPRAY_DISEASES.indexOf(String(c.diseaseId || "")) === -1 || active.indexOf(t) === -1 || (done[0] && done[1] && done[7])) {
        remove.push(planKey);
        return;
      }
      const place = saved && saved.place;
      const m = !T ? null : (t === "home"
        ? T.match({ community: c.community, address: place || c.address })
        : T.match({ community: workCommunity, address: place || c.workplace }));
      const tm = String((saved && saved.time) || "08:00").split(":");
      const coords = t === "home" ? c.home : c.work;
      entries.push({
        planKey: planKey,
        community: m ? m.community : "",
        place: t === "home" ? "บ้าน" : "ที่ทำงาน/เรียน",
        foundDate: ymdOf(day0),
        dayOffset: saved && saved.team ? (saved.dayOffset || "0") : "",
        time: saved && saved.team ? (tm[0] || "08") + ":" + (tm[1] || "00") : "",
        radius: (saved && parseInt(saved.radius, 10)) || 100,
        lat: coords ? coords.lat : null, lng: coords ? coords.lng : null,
        done: done
      });
    });
  });
  return { entries: entries, remove: remove };
}

let syncing = false;
async function syncFromRegister(detail) {
  if (syncing) return;
  if (detail.error) { setStatus(detail.error, true); return; }
  syncing = true;
  setStatus("กำลังอัปเดตคิวจากทะเบียนผู้ป่วย...", false);
  try {
    const s = scheduleFromRegister(detail);
    if (s.entries.length || s.remove.length) await callWorker("/asm/schedule", s);
    await load();
    setStatus(rows.length + " จุดพ่น · อัปเดตจากทะเบียนผู้ป่วยแล้ว (เคสไข้เลือดออก " + s.entries.length + " จุดที่ยังต้องแจ้ง) · ส่งอัตโนมัติทุกวัน 16:00 น. ก่อนวันพ่น 1 วัน", false);
  } catch (err) {
    setStatus("อัปเดตคิวจากทะเบียนผู้ป่วยไม่สำเร็จ: " + err.message, true);
  } finally {
    syncing = false;
  }
}

document.addEventListener("aidsrp:cases-ready", function (e) { syncFromRegister(e.detail || {}); });

load();
if (window.AidsrpCases && window.AidsrpCases.last) syncFromRegister(window.AidsrpCases.last);
