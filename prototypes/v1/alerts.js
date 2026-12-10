/* =========================================================
   AI Disease Surveillance & Response Platform
   Alerts — Alert & Response Management (มอบหมายทีม / อัปเดตสถานะ / ปิดเคส)

   ข้อมูลจริงจากแท็บ "ทะเบียนผู้ป่วย" (Google Sheet) ผ่าน sheet-cases.js (event aidsrp:cases-ready)
   — ผู้ใช้กำหนด 2026-12-10:
     - ผู้ป่วย 1 ราย = แจ้งเตือนระดับ "เฝ้าระวัง" 1 รายการ (alertId = "CASE-<Case ID>")
     - กลุ่มเคส (≥2 ราย บ้านห่างกัน ≤100 ม. เริ่มป่วยห่างกัน ≤14 วัน) = ระดับ "วิกฤต" 1 รายการ
       (alertId = Cluster ID "CL-<Case ID แรก>" ซึ่งคงที่เมื่อมีเคสใหม่มาสมทบ)
     - ทีม/สถานะ/บันทึกปิดเคส เก็บในแท็บ "การแจ้งเตือน" (state tab "alerts") ผ่าน aidsrp:save-state
   ต้องโหลด register-fields.js และ team-routing.js ก่อนไฟล์นี้
   ========================================================= */
(function () {
  "use strict";

  function escapeHtml(value) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  var THAI_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function formatThaiDate(d) { return d.getDate() + " " + THAI_MONTHS[d.getMonth()] + " " + (d.getFullYear() + 543); }
  function formatThaiDateTime(date) { return formatThaiDate(date) + ", " + pad2(date.getHours()) + ":" + pad2(date.getMinutes()) + " น."; }
  function startOfDay(d) { var x = new Date(d.getTime()); x.setHours(0, 0, 0, 0); return x; }
  function daysAgoLabel(d) {
    var n = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000);
    return n <= 0 ? "วันนี้" : (n === 1 ? "เมื่อวาน" : n + " วันที่แล้ว");
  }

  var TEAMS = ["ทีมสอบสวนโรค เขต 1", "ทีมสอบสวนโรค เขต 2", "ทีมสอบสวนโรค เขต 3", "ทีมสอบสวนโรค เขต 4", "ทีมสอบสวนโรค เขต 5",
    "ทีมพ่น 1", "ทีมพ่น 2", "ทีมพ่น 3", "ทีมพ่น 4", "ทีมพ่น 5"];
  var DENGUE_CODES = ["26", "27", "66"];
  var STATUS_LABEL = { new: "ใหม่", in_progress: "กำลังดำเนินการ", closed: "ปิดเคสแล้ว" };
  var STATUS_BADGE_CLASS = { new: "badge-neutral", in_progress: "badge-inprogress", closed: "badge-confirmed" };
  var SEVERITY_LABEL = { warning: "เฝ้าระวัง", danger: "วิกฤต" };
  var REPORT_MAX_BYTES = 10 * 1024 * 1024;
  var REPORT_ACCEPT = ".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png";
  var REPORT_EXT_MIME = { pdf: "application/pdf", doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
  // ชนิดไฟล์จากนามสกุล (เบราว์เซอร์บางตัวไม่บอก type ของไฟล์ Word) — คืน "" ถ้าไม่รองรับ
  function reportMime(f) {
    var ext = String(f.name || "").split(".").pop().toLowerCase();
    return REPORT_EXT_MIME[ext] || "";
  }
  function formatSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }

  /* ---------- State ---------- */
  var state = { status: "all", severity: "all" };
  var data = { loaded: false, error: null, alerts: [] };
  var ui = {}; // alertId -> { closing, saving, error, team }

  var els = {
    filterStatus: document.getElementById("filter-status"),
    filterSeverity: document.getElementById("filter-severity"),
    btnReset: document.getElementById("btn-reset-filters"),
    resultNote: document.getElementById("filter-result-note"),
    loadStatus: document.getElementById("alerts-load-status"),
    tableBody: document.getElementById("alerts-table-body")
  };

  /* ---------- Build alerts from the register ---------- */
  function diseaseLabel(c) {
    return DENGUE_CODES.indexOf(String(c.diseaseId)) !== -1
      ? "ไข้เลือดออก" + (c.diseaseName ? " (" + c.diseaseName + ")" : "")
      : (c.diseaseName || ("รหัสโรค " + c.diseaseId));
  }

  // ชุมชน/ทีมที่รับผิดชอบ: ชุมชน (ที่อยู่) ก่อน ถ้าอยู่นอกพื้นที่ใช้ชุมชน (ที่ทำงาน) — เหมือน Case Intake
  function placeOf(c) {
    var row = c.row || {};
    var T = window.AidsrpTeams;
    var home = T ? T.match({ community: c.community }) : null;
    var work = !home && T ? T.match({ community: row.workCommunity }) : null;
    var m = home || work;
    return {
      community: m ? m.community : "",
      teamId: m ? m.team : 0,
      outside: !home,
      text: m ? "ชุมชน" + m.community + (work ? " (ที่ทำงาน)" : "") : (c.community ? c.community + " (นอกพื้นที่)" : "ไม่ระบุชุมชน"),
      sub: [c.subdistrict ? "ต." + c.subdistrict : "", home ? "" : "ที่อยู่นอกพื้นที่เทศบาล"].filter(Boolean).join(" · ")
    };
  }

  function suggestedTeam(c, place) {
    var t = (c.row && c.row.team) || c.team || "";
    if (TEAMS.indexOf(t) !== -1) return t;
    return place.teamId ? "ทีมสอบสวนโรค เขต " + place.teamId : "";
  }

  function buildAlerts(detail) {
    var saved = {};
    ((detail.state && detail.state.alerts) || []).forEach(function (r) { if (r.alertId) saved[r.alertId] = r; });
    var list = [];
    (detail.cases || []).forEach(function (c) {
      var place = placeOf(c);
      var when = c.received || c.found || c.onset;
      list.push({
        alertId: "CASE-" + c.caseId, type: "case", caseIds: [c.caseId], severity: "warning",
        disease: diseaseLabel(c), place: place.text, placeSub: place.sub, date: when,
        message: "ผู้ป่วยรายใหม่ ลำดับที่ " + (c.seq || c.caseId) +
          (c.onset ? " · เริ่มป่วย " + formatThaiDate(c.onset) : "") + (c.clusterId ? " · อยู่ในกลุ่มเคส " + c.clusterId : ""),
        team: suggestedTeam(c, place)
      });
    });
    (detail.clusters || []).forEach(function (cl) {
      var communities = {}, teamCount = {}, latest = null;
      cl.cases.forEach(function (c) {
        var p = placeOf(c);
        if (p.community) communities[p.community] = true;
        if (p.teamId) teamCount[p.teamId] = (teamCount[p.teamId] || 0) + 1;
        var w = c.received || c.found || c.onset;
        if (w && (!latest || w > latest)) latest = w;
      });
      var topTeam = Object.keys(teamCount).sort(function (a, b) { return teamCount[b] - teamCount[a]; })[0];
      list.push({
        alertId: cl.clusterId, type: "cluster", caseIds: cl.cases.map(function (c) { return c.caseId; }), severity: "danger",
        disease: cl.disease, place: Object.keys(communities).length ? "ชุมชน" + Object.keys(communities).join(", ") : "ไม่ระบุชุมชน",
        placeSub: cl.subdistrict ? "ต." + cl.subdistrict : "", date: latest || cl.lastOnset,
        message: "พบกลุ่มเคส " + cl.cases.length + " ราย บ้านห่างกันสูงสุด " + cl.maxDistanceM + " ม. เริ่มป่วย " +
          formatThaiDate(cl.firstOnset) + " – " + formatThaiDate(cl.lastOnset),
        team: topTeam ? "ทีมสอบสวนโรค เขต " + topTeam : ""
      });
    });
    list.forEach(function (a) {
      var s = saved[a.alertId] || {};
      a.status = s.status === "in_progress" || s.status === "closed" ? s.status : "new";
      a.assignedTeam = s.assignedTeam || "";
      a.assignedAt = s.assignedAt || "";
      a.closeNote = s.closeNote || "";
      a.closedAt = s.closedAt || "";
      a.reportFileName = s.reportFileName || "";
      a.reportFileUrl = s.reportFileUrl || "";
      a.updatedBy = s.updatedBy || "";
    });
    // วิกฤตก่อน แล้วเรียงวันที่ล่าสุดก่อน
    list.sort(function (a, b) {
      return (b.severity === "danger") - (a.severity === "danger") || ((b.date || 0) - (a.date || 0));
    });
    return list;
  }

  function findAlert(id) {
    for (var i = 0; i < data.alerts.length; i++) if (data.alerts[i].alertId === id) return data.alerts[i];
    return null;
  }
  function uiOf(id) { return ui[id] || (ui[id] = {}); }

  /* ---------- Save ---------- */
  function baseRecord(a, fields) {
    return Object.assign({ alertId: a.alertId, type: a.type === "cluster" ? "กลุ่มเคส" : "ผู้ป่วยรายใหม่",
      caseIds: a.caseIds.join(", "), disease: a.disease, place: a.place,
      severity: SEVERITY_LABEL[a.severity] }, fields);
  }

  function save(a, fields, revert) {
    var u = uiOf(a.alertId);
    u.saving = true; u.error = "";
    u.revert = revert;
    var rec = baseRecord(a, fields);
    document.dispatchEvent(new CustomEvent("aidsrp:save-state", { detail: { tab: "alerts", records: [rec], requestId: "alert:" + a.alertId } }));
    renderTable();
  }

  /* ---------- Rendering ---------- */
  function teamOptionsHtml(selected) {
    return ['<option value="">เลือกทีม...</option>'].concat(TEAMS.map(function (t) {
      return '<option value="' + escapeHtml(t) + '"' + (t === selected ? " selected" : "") + ">" + escapeHtml(t) + "</option>";
    })).join("");
  }

  function buildActionCellHtml(a) {
    var u = uiOf(a.alertId), id = escapeHtml(a.alertId);
    var busy = u.saving ? " disabled" : "";
    var note = u.saving ? '<span class="cell-secondary">' + (u.uploading ? "กำลังอัปโหลดไฟล์รายงานและบันทึกลงชีต..." : "กำลังบันทึกลงชีต...") + "</span>" : (u.error ? '<span class="cell-secondary upload-ocr-status-error">' + escapeHtml(u.error) + "</span>" : "");
    if (a.status === "new") {
      var team = u.team !== undefined ? u.team : a.team;
      return '<div class="assign-controls">' +
        '<select class="input-inline team-select" data-action="team-select" data-id="' + id + '" aria-label="เลือกทีมที่จะมอบหมาย"' + busy + ">" + teamOptionsHtml(team) + "</select>" +
        '<button type="button" class="btn btn-primary btn-sm" data-action="assign" data-id="' + id + '"' + (team && !u.saving ? "" : " disabled") + ">มอบหมาย</button>" +
        note + "</div>";
    }
    if (a.status === "in_progress" && !u.closing) {
      return '<div class="assign-controls"><span class="cell-primary">' + escapeHtml(a.assignedTeam) + "</span>" +
        '<span class="cell-secondary">มอบหมายเมื่อ ' + escapeHtml(a.assignedAt) + "</span>" +
        '<button type="button" class="btn btn-outline btn-sm" data-action="start-close" data-id="' + id + '"' + busy + ">ปิดเคส</button>" + note + "</div>";
    }
    if (a.status === "in_progress") {
      return '<div class="close-editor"><span class="cell-primary">' + escapeHtml(a.assignedTeam) + "</span>" +
        '<textarea class="input-inline close-note-textarea" data-action="close-note-input" data-id="' + id + '" rows="3" placeholder="บันทึกสรุปผลก่อนปิดเคส (จำเป็นต้องกรอก)"' + busy + ">" + escapeHtml(u.note || "") + "</textarea>" +
        '<label class="cell-secondary">แนบไฟล์รายงานสอบสวนโรค (จำเป็น · PDF, Word, JPEG, PNG ไม่เกิน 10 MB)' +
          '<input type="file" class="input-inline" data-action="report-file" data-id="' + id + '" accept="' + REPORT_ACCEPT + '"' + busy + "></label>" +
        (u.file ? '<span class="cell-secondary">ไฟล์ที่เลือก: ' + escapeHtml(u.file.name) + " (" + formatSize(u.file.size) + ")</span>" : "") +
        (u.fileError ? '<span class="cell-secondary upload-ocr-status-error">' + escapeHtml(u.fileError) + "</span>" : "") +
        '<div class="row-actions"><button type="button" class="btn btn-primary btn-sm" data-action="confirm-close" data-id="' + id + '"' + (canClose(u) ? "" : " disabled") + ">ยืนยันปิดเคส</button>" +
        '<button type="button" class="btn btn-outline btn-sm" data-action="cancel-close" data-id="' + id + '"' + busy + ">ยกเลิก</button></div>" + note + "</div>";
    }
    return '<div class="assign-controls"><span class="cell-primary">' + escapeHtml(a.assignedTeam) + "</span>" +
      '<span class="cell-secondary">ปิดเคสเมื่อ ' + escapeHtml(a.closedAt) + "</span>" + note + "</div>";
  }

  function buildRowHtml(a) {
    return '<td><span class="cell-primary">' + escapeHtml(a.disease) + '</span><span class="cell-secondary">' + escapeHtml(a.alertId) + "</span></td>" +
      '<td><span class="cell-primary">' + escapeHtml(a.place) + "</span>" + (a.placeSub ? '<span class="cell-secondary">' + escapeHtml(a.placeSub) + "</span>" : "") + "</td>" +
      '<td><span class="badge badge-' + a.severity + '">' + escapeHtml(SEVERITY_LABEL[a.severity]) + "</span></td>" +
      "<td>" + (a.date ? escapeHtml(formatThaiDate(a.date)) + '<span class="cell-secondary">' + escapeHtml(daysAgoLabel(a.date)) + "</span>" : "-") + "</td>" +
      "<td>" + escapeHtml(a.message) + "</td>" +
      '<td><span class="badge ' + STATUS_BADGE_CLASS[a.status] + '">' + escapeHtml(STATUS_LABEL[a.status]) + "</span></td>" +
      "<td>" + buildActionCellHtml(a) + "</td>";
  }

  function renderLoadStatus() {
    if (!els.loadStatus) return;
    if (!data.loaded) { els.loadStatus.className = "body-secondary"; els.loadStatus.textContent = "กำลังโหลดข้อมูลจากทะเบียนผู้ป่วย (Google Sheet)..."; return; }
    if (data.error) { els.loadStatus.className = "body-secondary upload-ocr-status-error"; els.loadStatus.textContent = data.error; return; }
    var nCase = data.alerts.filter(function (a) { return a.type === "case"; }).length;
    els.loadStatus.className = "body-secondary";
    els.loadStatus.textContent = "ข้อมูลจริงจากแท็บ \"ทะเบียนผู้ป่วย\" — ผู้ป่วย " + nCase + " ราย · กลุ่มเคส " + (data.alerts.length - nCase) +
      " กลุ่ม · ทีม/สถานะ/บันทึกปิดเคส เก็บในแท็บ \"การแจ้งเตือน\"";
  }

  function renderTable() {
    renderLoadStatus();
    var filtered = data.alerts.filter(function (a) {
      return (state.status === "all" || a.status === state.status) && (state.severity === "all" || a.severity === state.severity);
    });
    els.resultNote.textContent = "แสดง " + filtered.length + " จาก " + data.alerts.length + " รายการ";
    if (!data.loaded || !filtered.length) {
      els.tableBody.innerHTML = '<tr><td colspan="7"><div class="empty-state">' +
        (!data.loaded ? "กำลังโหลด..." : (data.alerts.length ? "ไม่พบการแจ้งเตือนตามเงื่อนไขตัวกรองที่เลือก" : "ยังไม่มีผู้ป่วยในทะเบียน")) + "</div></td></tr>";
      return;
    }
    els.tableBody.innerHTML = filtered.map(function (a) {
      var html = '<tr data-row-id="' + escapeHtml(a.alertId) + '">' + buildRowHtml(a) + "</tr>";
      if (a.status === "closed" && a.closeNote) {
        html += '<tr class="row-preview"><td colspan="7"><div class="line-preview-box">' +
          '<div class="line-preview-label">บันทึกสรุปการปิดเคส &middot; ' + escapeHtml(a.closedAt) + (a.updatedBy ? " &middot; " + escapeHtml(a.updatedBy) : "") + "</div>" +
          '<p class="line-preview-text">' + escapeHtml(a.closeNote) + "</p>" +
          (a.reportFileUrl && /^https:\/\//.test(a.reportFileUrl)
            ? '<p class="line-preview-text">รายงานสอบสวนโรค: <a href="' + escapeHtml(a.reportFileUrl) + '" target="_blank" rel="noopener">' + escapeHtml(a.reportFileName || "เปิดไฟล์") + "</a></p>" : "") +
          "</div></td></tr>";
      }
      return html;
    }).join("");
  }

  /* ---------- Row actions ---------- */
  function handleTableClick(evt) {
    var target = evt.target.closest("[data-action]");
    if (!target || target.disabled) return;
    var action = target.getAttribute("data-action");
    var a = findAlert(target.getAttribute("data-id"));
    if (!a) return;
    var u = uiOf(a.alertId);
    var row = target.closest("tr");

    if (action === "assign") {
      var select = row.querySelector('[data-action="team-select"]');
      var team = select ? select.value : "";
      if (!team) return;
      var prev = { status: a.status, assignedTeam: a.assignedTeam, assignedAt: a.assignedAt };
      a.status = "in_progress"; a.assignedTeam = team; a.assignedAt = formatThaiDateTime(new Date());
      save(a, { status: "in_progress", assignedTeam: team, assignedAt: a.assignedAt }, prev);
    } else if (action === "start-close") {
      u.closing = true; renderTable();
    } else if (action === "cancel-close") {
      u.closing = false; renderTable();
    } else if (action === "confirm-close") {
      var textarea = row.querySelector('[data-action="close-note-input"]');
      u.note = textarea ? textarea.value : u.note;
      if (!canClose(u)) return;
      closeWithReport(a, u);
    }
  }

  function handleTableChange(evt) {
    var t = evt.target;
    if (t.getAttribute && t.getAttribute("data-action") === "report-file") {
      var uf = uiOf(t.getAttribute("data-id"));
      var ta = t.closest("tr").querySelector('[data-action="close-note-input"]');
      if (ta) uf.note = ta.value;
      var f = t.files && t.files[0];
      uf.file = null; uf.fileError = "";
      if (f) {
        if (!reportMime(f)) uf.fileError = "รองรับเฉพาะไฟล์ PDF, Word (DOC/DOCX), JPEG, PNG";
        else if (f.size > REPORT_MAX_BYTES) uf.fileError = "ไฟล์ใหญ่เกิน 10 MB";
        else uf.file = f;
      }
      renderTable();
      return;
    }
    if (t.getAttribute && t.getAttribute("data-action") === "team-select") {
      uiOf(t.getAttribute("data-id")).team = t.value;
      var btn = t.closest("tr").querySelector('[data-action="assign"]');
      if (btn) btn.disabled = !t.value;
    }
  }

  function handleTableInput(evt) {
    var t = evt.target;
    if (t.getAttribute && t.getAttribute("data-action") === "close-note-input") {
      var ui2 = uiOf(t.getAttribute("data-id"));
      ui2.note = t.value;
      var btn = t.closest("tr").querySelector('[data-action="confirm-close"]');
      if (btn) btn.disabled = !canClose(ui2);
    }
  }

  /* ---------- ปิดเคส: บังคับแนบไฟล์รายงานสอบสวนโรค (ผู้ใช้กำหนด 2026-12-10) ---------- */
  function canClose(u) { return !!(u && u.file && String(u.note || "").trim() && !u.saving); }

  function closeWithReport(a, u) {
    var note = String(u.note).trim(), file = u.file;
    u.saving = true; u.uploading = true; u.error = "";
    renderTable();
    var reader = new FileReader();
    reader.onload = function () {
      var data = String(reader.result).split(",")[1] || "";
      var closedAt = formatThaiDateTime(new Date());
      u.pendingClosedAt = closedAt;
      document.dispatchEvent(new CustomEvent("aidsrp:alert-close", { detail: {
        record: baseRecord(a, { status: "closed", assignedTeam: a.assignedTeam, assignedAt: a.assignedAt, closeNote: note, closedAt: closedAt }),
        file: { name: file.name, mimeType: reportMime(file), data: data }
      } }));
    };
    reader.onerror = function () {
      u.saving = false; u.uploading = false; u.error = "อ่านไฟล์ไม่สำเร็จ";
      renderTable();
    };
    reader.readAsDataURL(file);
  }

  function onAlertClosed(e) {
    var d = e.detail || {};
    var a = findAlert(d.alertId), u = uiOf(d.alertId);
    u.saving = false; u.uploading = false;
    if (!a) return;
    if (d.ok) {
      a.status = "closed"; a.closeNote = String(u.note || "").trim(); a.closedAt = u.pendingClosedAt || formatThaiDateTime(new Date());
      a.reportFileName = d.reportFileName; a.reportFileUrl = d.reportFileUrl;
      u.closing = false; u.note = ""; u.file = null; u.error = "";
    } else {
      u.error = "ปิดเคสไม่สำเร็จ: " + (d.error || "ไม่ทราบสาเหตุ");
    }
    renderTable();
  }

  function onCasesReady(detail) {
    data.loaded = true;
    data.error = detail.error || null;
    data.alerts = buildAlerts(detail);
    renderTable();
  }

  function onStateSaved(e) {
    var d = e.detail || {};
    if (d.tab !== "alerts" || String(d.requestId || "").indexOf("alert:") !== 0) return;
    var id = d.requestId.slice(6), a = findAlert(id), u = uiOf(id);
    u.saving = false;
    if (!d.ok && a) {
      Object.assign(a, u.revert || {});
      u.error = "บันทึกไม่สำเร็จ: " + (d.error || "ไม่ทราบสาเหตุ");
    } else {
      u.error = "";
      if (a && a.status === "in_progress" && !u.closing) delete u.team;
    }
    u.revert = null;
    renderTable();
  }

  function init() {
    els.filterStatus.addEventListener("change", function () { state.status = els.filterStatus.value; renderTable(); });
    els.filterSeverity.addEventListener("change", function () { state.severity = els.filterSeverity.value; renderTable(); });
    els.btnReset.addEventListener("click", function () {
      state.status = "all"; state.severity = "all";
      els.filterStatus.value = state.status; els.filterSeverity.value = state.severity;
      renderTable();
    });
    els.tableBody.addEventListener("click", handleTableClick);
    els.tableBody.addEventListener("change", handleTableChange);
    els.tableBody.addEventListener("input", handleTableInput);
    document.addEventListener("aidsrp:cases-loading", function () { data.loaded = false; renderTable(); });
    document.addEventListener("aidsrp:cases-ready", function (e) { onCasesReady(e.detail || {}); });
    document.addEventListener("aidsrp:state-saved", onStateSaved);
    document.addEventListener("aidsrp:alert-closed", onAlertClosed);
    renderTable();
    if (window.AidsrpCases && window.AidsrpCases.last) onCasesReady(window.AidsrpCases.last);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
