/* =========================================================
   AI Disease Surveillance & Response Platform
   Reports — รายงานสรุปผู้บริหาร (รายวัน / รายสัปดาห์)

   ข้อมูลจริงจาก Google Sheet ผ่าน sheet-cases.js (event aidsrp:cases-ready) — ผู้ใช้กำหนด 2026-12-10:
     - จำนวนเคส: แท็บ "ทะเบียนผู้ป่วย" นับตามวันที่รับแจ้ง (ไม่มีค่าใช้วันพบผู้ป่วย) ในช่วงรายงาน เหมือน Dashboard
       เทียบกับช่วงก่อนหน้าที่ยาวเท่ากัน
     - พ่นแล้ว: แท็บ "แผนควบคุมโรค" (จุดที่ใช้ในแผน × รอบ Day 0/1/7 ที่ติ๊กพ่นแล้ว) — สถานะปัจจุบัน
     - รูปผ่าน QC: แท็บ "รูปภาคสนาม" ที่ถ่ายในช่วงรายงาน (พิกัดและเวลาตรง หรือตรวจสอบด้วยมือแล้ว)
     - HI/CI และรายงานสอบสวนที่ส่งแล้ว ยังไม่มีข้อมูลจริง จึงไม่แสดง
     - ข้อความรายงาน: ยอดรวม + แยกย่อย (ทีม/ชุมชน/โรค/กลุ่มเคส) ไม่มีชื่อผู้ป่วย
   ต้องโหลด register-fields.js และ team-routing.js ก่อนไฟล์นี้
   ========================================================= */
(function () {
  "use strict";

  function escapeHtml(value) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  var THAI_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function thaiDate(d) { return d.getDate() + " " + THAI_MONTHS[d.getMonth()] + " " + (d.getFullYear() + 543); }
  function formatThaiDateTime(date) { return thaiDate(date) + ", " + pad2(date.getHours()) + ":" + pad2(date.getMinutes()) + " น."; }
  function startOfDay(d) { var x = new Date(d.getTime()); x.setHours(0, 0, 0, 0); return x; }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function rangeText(from, to) {
    if (from.getTime() === to.getTime()) return thaiDate(from);
    if (from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear()) return from.getDate() + "–" + thaiDate(to);
    return thaiDate(from) + " – " + thaiDate(to);
  }
  // ค่าวันที่จากชีต อาจเป็น "yyyy-MM-dd HH:mm" หรือข้อความวันที่แบบอื่น
  function parseSheetDate(v) {
    if (!v) return null;
    if (v instanceof Date) return v;
    var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    var d = new Date(v);
    return isNaN(d) ? null : d;
  }

  var ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"></path><path d="M22 2 15 22l-4-9-9-4 20-7Z"></path></svg>';
  var ICON_DOWNLOAD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v13"></path><path d="M7 12l5 5 5-5"></path><path d="M4 21h16"></path></svg>';

  var PERIODS = {
    daily: { label: "รายวัน", days: 1, compare: "เทียบเมื่อวาน" },
    weekly: { label: "รายสัปดาห์", days: 7, compare: "เทียบ 7 วันก่อนหน้า" }
  };

  var state = { period: "daily" };
  var data = { loaded: false, error: null, cases: [], clusters: [], state: {} };
  var lineSentAtLabel = "";
  var pdfDownloadedAtLabel = "";

  var els = {
    btnPeriodDaily: document.getElementById("btn-period-daily"),
    btnPeriodWeekly: document.getElementById("btn-period-weekly"),
    periodRangeNote: document.getElementById("period-range-note"),
    loadStatus: document.getElementById("reports-load-status"),
    kpiTotalCases: document.getElementById("kpi-total-cases"),
    kpiTotalCasesTrend: document.getElementById("kpi-total-cases-trend"),
    kpiSprayedPct: document.getElementById("kpi-sprayed-pct"),
    kpiSprayedPctNote: document.getElementById("kpi-sprayed-pct-note"),
    kpiQcPct: document.getElementById("kpi-qc-pct"),
    kpiQcPctNote: document.getElementById("kpi-qc-pct-note"),
    btnGenerateSummary: document.getElementById("btn-generate-summary"),
    summaryTextarea: document.getElementById("summary-textarea"),
    btnSendLine: document.getElementById("btn-send-line"),
    btnDownloadPdf: document.getElementById("btn-download-pdf"),
    summaryStatus: document.getElementById("summary-status")
  };

  /* ---------- Period ---------- */
  function periodRange() {
    var p = PERIODS[state.period];
    var to = startOfDay(new Date());
    var from = addDays(to, -(p.days - 1));
    return { from: from, to: to, prevFrom: addDays(from, -p.days), prevTo: addDays(from, -1) };
  }
  function inRange(d, from, to) {
    if (!d) return false;
    var x = startOfDay(d);
    return x >= from && x <= to;
  }
  // วันที่รับแจ้ง (ไม่มีค่า -> วันพบผู้ป่วย) — เหมือนหน้า Dashboard (ผู้ใช้กำหนด 2026-12-10)
  function reportedDate(c) { return c.received || c.found || null; }

  /* ---------- Metrics ---------- */
  function placeOf(c) {
    var T = window.AidsrpTeams;
    var home = T ? T.match({ community: c.community }) : null;
    var work = !home && T ? T.match({ community: (c.row || {}).workCommunity }) : null;
    var m = home || work;
    return { inArea: !!home, community: m ? m.community : "", teamId: m ? m.team : 0 };
  }

  function diseaseOf(c) {
    var code = String(c.diseaseId || "");
    if (["26", "27", "66"].indexOf(code) !== -1) return "ไข้เลือดออก" + (c.diseaseName ? " " + c.diseaseName : "");
    return c.diseaseName || ("รหัสโรค " + code);
  }

  function countBy(list, fn) {
    var out = {};
    list.forEach(function (x) { var k = fn(x); if (k) out[k] = (out[k] || 0) + 1; });
    return Object.keys(out).map(function (k) { return { key: k, n: out[k] }; })
      .sort(function (a, b) { return b.n - a.n || a.key.localeCompare(b.key, "th"); });
  }

  function computeMetrics() {
    var r = periodRange();
    var cases = data.cases.filter(function (c) { return inRange(reportedDate(c), r.from, r.to); });
    var prev = data.cases.filter(function (c) { return inRange(reportedDate(c), r.prevFrom, r.prevTo); }).length;
    var places = cases.map(function (c) { return { c: c, p: placeOf(c) }; });

    var clusters = data.clusters.filter(function (cl) {
      return cl.cases.some(function (c) { return inRange(reportedDate(c), r.from, r.to); });
    });

    var plan = ((data.state && data.state.controlPlan) || []).filter(function (row) { return row.active === "Y"; });
    var roundsDone = 0;
    plan.forEach(function (row) { ["day0Done", "day1Done", "day7Done"].forEach(function (k) { if (row[k] === "Y") roundsDone++; }); });

    var photos = ((data.state && data.state.fieldPhotos) || []).filter(function (ph) { return inRange(parseSheetDate(ph.takenAt), r.from, r.to); });
    var qcPass = photos.filter(function (ph) { return (ph.locationOk === "Y" && ph.timeOk === "Y") || ph.checked === "Y"; }).length;
    var qcWait = photos.filter(function (ph) { return !(ph.locationOk === "Y" && ph.timeOk === "Y") && ph.checked !== "Y"; }).length;

    var alertRows = {};
    ((data.state && data.state.alerts) || []).forEach(function (a) { if (a.alertId) alertRows[a.alertId] = a.status; });
    var alertCount = { new: 0, in_progress: 0, closed: 0 };
    cases.forEach(function (c) { alertCount[alertRows["CASE-" + c.caseId] || "new"]++; });
    clusters.forEach(function (cl) { alertCount[alertRows[cl.clusterId] || "new"]++; });

    return {
      range: r, total: cases.length, prev: prev,
      inArea: places.filter(function (x) { return x.p.inArea; }).length,
      byTeam: countBy(places, function (x) { return x.p.teamId ? "ทีมสอบสวนโรค เขต " + x.p.teamId : "นอกพื้นที่ / ไม่ระบุชุมชน"; }),
      byCommunity: countBy(places, function (x) { return x.p.community ? "ชุมชน" + x.p.community : ""; }),
      byDisease: countBy(cases, diseaseOf),
      clusters: clusters,
      planPoints: plan.length, roundsDone: roundsDone, roundsTotal: plan.length * 3,
      photos: photos.length, qcPass: qcPass, qcWait: qcWait,
      alerts: alertCount
    };
  }

  function pct(part, total) { return total === 0 ? 0 : Math.round((part / total) * 100); }
  function trendInfo(now, prev) {
    if (prev === 0) return { cls: now > 0 ? "up-bad" : "neutral", text: now > 0 ? "▲ เพิ่มจาก 0 ราย" : "– ไม่มีเคสทั้งสองช่วง", word: now > 0 ? "เพิ่มขึ้นจาก 0 ราย" : "ทรงตัว" };
    var ch = Math.round(((now - prev) / prev) * 100);
    var word = ch > 0 ? "เพิ่มขึ้น " + ch + "%" : (ch < 0 ? "ลดลง " + Math.abs(ch) + "%" : "ทรงตัว");
    return { cls: ch > 0 ? "up-bad" : (ch < 0 ? "down-good" : "neutral"), text: (ch > 0 ? "▲ " : ch < 0 ? "▼ " : "– ") + Math.abs(ch) + "% (เดิม " + prev + " ราย)", word: word + " จาก " + prev + " ราย" };
  }

  /* ---------- Render ---------- */
  function renderPeriodToggle() {
    var isDaily = state.period === "daily";
    els.btnPeriodDaily.className = "btn " + (isDaily ? "btn-primary" : "btn-outline") + " period-toggle-btn";
    els.btnPeriodDaily.setAttribute("aria-pressed", isDaily ? "true" : "false");
    els.btnPeriodWeekly.className = "btn " + (!isDaily ? "btn-primary" : "btn-outline") + " period-toggle-btn";
    els.btnPeriodWeekly.setAttribute("aria-pressed", !isDaily ? "true" : "false");
    var r = periodRange();
    els.periodRangeNote.textContent = (isDaily ? "ข้อมูล ณ วันที่ " : "ข้อมูลสะสม ") + rangeText(r.from, r.to) + " (ตามวันที่รับแจ้ง)";
  }

  function renderLoadStatus() {
    if (!els.loadStatus) return;
    if (!data.loaded) { els.loadStatus.className = "body-secondary"; els.loadStatus.textContent = "กำลังโหลดข้อมูลจากทะเบียนผู้ป่วย (Google Sheet)..."; return; }
    if (data.error) { els.loadStatus.className = "body-secondary upload-ocr-status-error"; els.loadStatus.textContent = data.error; return; }
    els.loadStatus.className = "body-secondary";
    els.loadStatus.textContent = "ข้อมูลจริงจากแท็บ \"ทะเบียนผู้ป่วย\" " + data.cases.length + " ราย · แผนควบคุมโรค · รูปภาคสนาม · การแจ้งเตือน";
  }

  function renderKPIs() {
    renderLoadStatus();
    btnGenerateEnabled();
    if (!data.loaded) {
      [els.kpiTotalCases, els.kpiSprayedPct, els.kpiQcPct].forEach(function (el) { el.textContent = "--"; });
      return;
    }
    var m = computeMetrics(), p = PERIODS[state.period];
    els.kpiTotalCases.textContent = m.total.toLocaleString("th-TH") + " ราย";
    var t = trendInfo(m.total, m.prev);
    els.kpiTotalCasesTrend.className = "kpi-trend " + t.cls;
    els.kpiTotalCasesTrend.textContent = t.text + " " + p.compare;

    els.kpiSprayedPct.textContent = m.roundsTotal ? pct(m.roundsDone, m.roundsTotal) + "%" : "--";
    els.kpiSprayedPctNote.className = "kpi-trend neutral";
    els.kpiSprayedPctNote.textContent = m.roundsTotal
      ? "พ่นแล้ว " + m.roundsDone + " จาก " + m.roundsTotal + " รอบ (" + m.planPoints + " จุดในแผน · สถานะปัจจุบัน)"
      : "ยังไม่มีจุดพ่นในแผนควบคุมโรค";

    els.kpiQcPct.textContent = m.photos ? pct(m.qcPass, m.photos) + "%" : "--";
    els.kpiQcPctNote.className = "kpi-trend " + (!m.photos ? "neutral" : (m.qcWait > 0 ? "badge-warning" : "badge-success"));
    els.kpiQcPctNote.textContent = m.photos
      ? m.qcPass + " จาก " + m.photos + " รูป" + (m.qcWait > 0 ? " · รอตรวจสอบด้วยมือ " + m.qcWait + " รูป" : " · ผ่านทั้งหมด")
      : "ไม่มีรูปภาคสนามในช่วงนี้";
  }

  function btnGenerateEnabled() { els.btnGenerateSummary.disabled = !data.loaded || !!data.error; }

  function listLine(items, max) {
    if (!items.length) return "-";
    var shown = items.slice(0, max).map(function (x) { return x.key + " " + x.n + " ราย"; });
    return shown.join(", ") + (items.length > max ? " และอื่นๆ อีก " + (items.length - max) + " รายการ" : "");
  }

  function buildSummaryText() {
    var m = computeMetrics(), p = PERIODS[state.period], t = trendInfo(m.total, m.prev);
    var clusterLines = m.clusters.map(function (cl) {
      var comm = {};
      cl.cases.forEach(function (c) { var x = placeOf(c); if (x.community) comm[x.community] = true; });
      return "   - " + cl.clusterId + " " + cl.disease + " " + cl.cases.length + " ราย" +
        (Object.keys(comm).length ? " ชุมชน" + Object.keys(comm).join(", ") : "") +
        " (เริ่มป่วย " + rangeText(startOfDay(cl.firstOnset), startOfDay(cl.lastOnset)) + ")";
    });
    var recs = [];
    if (m.clusters.length) recs.push("เร่งควบคุมโรคในพื้นที่กลุ่มเคส " + m.clusters.length + " กลุ่มให้ครบรอบ Day 0/1/7");
    if (m.alerts.new) recs.push("มอบหมายทีมรับผิดชอบการแจ้งเตือนที่ยังไม่มอบหมาย " + m.alerts.new + " รายการ");
    if (m.roundsTotal && m.roundsDone < m.roundsTotal) recs.push("ติดตามรอบพ่นที่ยังไม่ทำอีก " + (m.roundsTotal - m.roundsDone) + " รอบ");
    if (m.qcWait) recs.push("ตรวจสอบรูปภาคสนามที่พิกัด/เวลาไม่ตรงด้วยมือ " + m.qcWait + " รูป");
    if (!recs.length) recs.push("เฝ้าระวังต่อเนื่องตามปกติ");

    var lines = [
      "รายงานสรุปสถานการณ์เฝ้าระวังและควบคุมโรค (" + p.label + ")",
      "ช่วงเวลา: " + rangeText(m.range.from, m.range.to) + " (นับตามวันที่รับแจ้ง)",
      "สร้างเมื่อ: " + formatThaiDateTime(new Date()),
      "",
      "1. ภาพรวมผู้ป่วย",
      "   ผู้ป่วยรายใหม่: " + m.total + " ราย (" + t.word + " " + p.compare + ")",
      "   ในพื้นที่เทศบาล " + m.inArea + " ราย · นอกพื้นที่ " + (m.total - m.inArea) + " ราย",
      "   แยกตามโรค: " + listLine(m.byDisease, 5),
      "   แยกตามทีมรับผิดชอบ: " + listLine(m.byTeam, 6),
      "   ชุมชนที่พบผู้ป่วยมากที่สุด: " + listLine(m.byCommunity, 5),
      "",
      "2. กลุ่มเคส (บ้านห่างกันไม่เกิน 100 ม. เริ่มป่วยห่างกันไม่เกิน 14 วัน): " + m.clusters.length + " กลุ่ม"
    ].concat(clusterLines).concat([
      "",
      "3. การแจ้งเตือนและการตอบสนอง (ผู้ป่วย/กลุ่มเคสในช่วงนี้)",
      "   ยังไม่มอบหมาย " + m.alerts.new + " · กำลังดำเนินการ " + m.alerts.in_progress + " · ปิดเคสแล้ว " + m.alerts.closed,
      "",
      "4. การควบคุมโรค (พ่นสารเคมีกำจัดยุงลาย) — สถานะปัจจุบันของแผน",
      m.roundsTotal
        ? "   พ่นแล้ว " + m.roundsDone + " จาก " + m.roundsTotal + " รอบ (" + pct(m.roundsDone, m.roundsTotal) + "%) จาก " + m.planPoints + " จุดในแผน"
        : "   ยังไม่มีจุดพ่นในแผนควบคุมโรค",
      "",
      "5. รูปถ่ายยืนยันภาคสนามในช่วงนี้",
      m.photos
        ? "   ผ่านการตรวจสอบ " + m.qcPass + " จาก " + m.photos + " รูป (" + pct(m.qcPass, m.photos) + "%)" + (m.qcWait ? " — รอตรวจสอบด้วยมือ " + m.qcWait + " รูป" : "")
        : "   ไม่มีรูปถ่ายในช่วงนี้",
      "",
      "ข้อเสนอแนะ: " + recs.join(" · "),
      "",
      "หมายเหตุ: สร้างจากข้อมูลในทะเบียนผู้ป่วยและแท็บที่เกี่ยวข้อง (ไม่มีชื่อผู้ป่วย) โปรดตรวจสอบก่อนส่งผู้บริหาร"
    ]);
    return lines.join("\n");
  }

  function resetDraft() {
    els.summaryTextarea.value = "";
    els.btnSendLine.disabled = true;
    els.btnDownloadPdf.disabled = true;
    lineSentAtLabel = ""; pdfDownloadedAtLabel = "";
    renderSummaryStatus();
  }

  function generateSummary() {
    if (!data.loaded) return;
    els.summaryTextarea.value = buildSummaryText();
    lineSentAtLabel = ""; pdfDownloadedAtLabel = "";
    els.btnSendLine.disabled = false;
    els.btnDownloadPdf.disabled = false;
    renderSummaryStatus();
  }

  function renderSummaryStatus() {
    var parts = [];
    if (lineSentAtLabel) parts.push('<span class="badge badge-confirmed">' + ICON_SEND + "ส่งผ่าน LINE แล้ว &middot; " + escapeHtml(lineSentAtLabel) + "</span>");
    if (pdfDownloadedAtLabel) parts.push('<span class="badge badge-confirmed">' + ICON_DOWNLOAD + "ดาวน์โหลด PDF แล้ว &middot; " + escapeHtml(pdfDownloadedAtLabel) + "</span>");
    els.summaryStatus.innerHTML = parts.join("");
  }

  function sendViaLine() {
    if (!els.summaryTextarea.value.trim()) return;
    lineSentAtLabel = formatThaiDateTime(new Date());
    renderSummaryStatus();
  }

  function downloadPdf() {
    if (!els.summaryTextarea.value.trim()) return;
    pdfDownloadedAtLabel = formatThaiDateTime(new Date());
    renderSummaryStatus();
  }

  function setPeriod(period) {
    if (state.period === period) return;
    state.period = period;
    resetDraft();
    renderPeriodToggle();
    renderKPIs();
  }

  function onCasesReady(detail) {
    data.loaded = true;
    data.error = detail.error || null;
    data.cases = detail.cases || [];
    data.clusters = detail.clusters || [];
    data.state = detail.state || {};
    renderKPIs();
  }

  function init() {
    els.btnPeriodDaily.addEventListener("click", function () { setPeriod("daily"); });
    els.btnPeriodWeekly.addEventListener("click", function () { setPeriod("weekly"); });
    els.btnGenerateSummary.addEventListener("click", generateSummary);
    els.btnSendLine.addEventListener("click", sendViaLine);
    els.btnDownloadPdf.addEventListener("click", downloadPdf);
    document.addEventListener("aidsrp:cases-loading", function () { data.loaded = false; renderKPIs(); });
    document.addEventListener("aidsrp:cases-ready", function (e) { onCasesReady(e.detail || {}); });
    renderPeriodToggle();
    renderKPIs();
    if (window.AidsrpCases && window.AidsrpCases.last) onCasesReady(window.AidsrpCases.last);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
