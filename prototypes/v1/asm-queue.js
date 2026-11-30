// คิวแจ้ง อสม. (FEAT-ASM-04) — ข้อมูลจริงจาก Worker (/asm/queue) แทนตารางจำลองเดิม — 3 ครั้งต่อเคสไข้เลือดออก:
// ครั้งที่ 1 รับแจ้งเคสใหม่ (ส่งจากหน้า Case Intake ตอนกดยืนยัน), ครั้งที่ 2-3 พ่นยา Day 1 / Day 7
// (Worker ส่งอัตโนมัติทุกวัน 17:00 น. ก่อนวันพ่น 1 วัน) ปุ่ม "ส่งตอนนี้" ใช้กับรอบที่พ่นวันนี้/ส่งซ้ำ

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

function roundCell(row, r) {
  const st = STATUS[r.status] || [r.status, "badge-neutral"];
  const canSend = row.community && row.bound && (r.status === "pending" || r.status === "sent");
  return '<td><div class="geo-cell">' +
    "<span>พ่น " + esc(thaiDate(r.date)) + "</span>" +
    '<span class="cell-secondary">แจ้ง ' + esc(thaiDate(r.notifyOn)) + " 17:00 น.</span>" +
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
    rows = r.rows || [];
    render();
    setStatus(rows.length + " จุดพ่น · ส่งอัตโนมัติทุกวัน 17:00 น. ก่อนวันพ่น 1 วัน", false);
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
els.refresh.addEventListener("click", load);

load();
