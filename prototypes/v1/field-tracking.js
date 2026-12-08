/* =========================================================
   AI Disease Surveillance & Response Platform
   Field Tracking — ติดตามทีมพ่นจากแผนปฏิบัติงานที่ยืนยันแล้ว (ข้อมูลจริงจาก Google Sheet ผ่าน sheet-cases.js)
   + ตรวจสอบภาพถ่ายภาคสนามด้วย AI Vision (ยังเป็นข้อมูลจำลอง — FEAT-CONTROL-05 Phase 3)
   ========================================================= */
(function () {
  "use strict";

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------------------------------------------------------
     Thai date/time formatting for "now" timestamps
     --------------------------------------------------------- */
  var THAI_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

  function pad2(n) { return n < 10 ? "0" + n : String(n); }

  function formatThaiDateTime(date) {
    var d = date.getDate();
    var m = THAI_MONTHS[date.getMonth()];
    var y = date.getFullYear() + 543;
    return d + " " + m + " " + y + ", " + pad2(date.getHours()) + ":" + pad2(date.getMinutes()) + " น.";
  }

  var ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>';
  var ICON_REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6"></path><path d="M1 20v-6h6"></path><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"></path><path d="M20.49 15a9 9 0 0 1-14.85 3.36L1 14"></path></svg>';
  var ICON_CAMERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z"></path><circle cx="12" cy="13" r="4"></circle></svg>';

  /* ---------------------------------------------------------
     Mock field photos — AI vision QC results (location/time match
     against the planned spray zone & workplan schedule). 6 pass,
     2 fail, matching BUILD-PLAN.md assumption ("รูปเป็น placeholder
     icon ไม่ใช่ไฟล์รูปจริง").
     --------------------------------------------------------- */
  var PHOTOS = [
    { id: 1, team: "ทีมพ่น 1", timeLabel: "20 ส.ค. 2569, 09:15 น.", area: "ต.หนองบัว หมู่ 4 บ้านโนนสวรรค์", locationMatch: true, timeMatch: true, manualChecked: false },
    { id: 2, team: "ทีมพ่น 1", timeLabel: "20 ส.ค. 2569, 09:42 น.", area: "ต.หนองบัว หมู่ 4 บ้านโนนสวรรค์", locationMatch: true, timeMatch: true, manualChecked: false },
    { id: 3, team: "ทีมพ่น 2", timeLabel: "20 ส.ค. 2569, 10:05 น.", area: "ต.หนองบัว หมู่ 5 บ้านหนองบัวพัฒนา", locationMatch: false, locationNote: "พิกัดภาพห่างจากขอบเขตพื้นที่ที่วางแผน ~850 เมตร", timeMatch: true, manualChecked: false },
    { id: 4, team: "ทีมพ่น 3", timeLabel: "19 ส.ค. 2569, 14:20 น.", area: "ต.บ้านเป็ด หมู่ 3 บ้านเป็ดใหม่", locationMatch: true, timeMatch: true, manualChecked: false },
    { id: 5, team: "ทีมพ่น 3", timeLabel: "19 ส.ค. 2569, 14:55 น.", area: "ต.บ้านเป็ด หมู่ 3 บ้านเป็ดใหม่", locationMatch: true, timeMatch: true, manualChecked: false },
    { id: 6, team: "ทีมพ่น 4", timeLabel: "20 ส.ค. 2569, 08:50 น.", area: "ต.เกาะแก้ว หมู่ 5 บ้านหาดทราย", locationMatch: true, timeMatch: false, timeNote: "ถ่ายก่อนเวลาปฏิบัติงานที่แจ้งไว้ประมาณ 40 นาที", manualChecked: false },
    { id: 7, team: "ทีมพ่น 4", timeLabel: "20 ส.ค. 2569, 09:30 น.", area: "ต.เกาะแก้ว หมู่ 5 บ้านหาดทราย", locationMatch: true, timeMatch: true, manualChecked: false },
    { id: 8, team: "ทีมพ่น 2", timeLabel: "20 ส.ค. 2569, 10:30 น.", area: "ต.หนองบัว หมู่ 5 บ้านหนองบัวพัฒนา", locationMatch: true, timeMatch: true, manualChecked: false }
  ];

  function getPhotoById(id) {
    for (var i = 0; i < PHOTOS.length; i++) {
      if (PHOTOS[i].id === id) return PHOTOS[i];
    }
    return null;
  }

  /* ---------------------------------------------------------
     ติดตามทีมพ่นจากแผนปฏิบัติงานที่ยืนยันแล้ว (2026-12-08) — แทนข้อมูลจำลองเดิม
     จุดพ่นของวันที่เลือก = แถวในแท็บ "แผนควบคุมโรค" (ใช้ในแผน = Y) ที่รอบ Day 1 / Day 7 ตรงกับวันนั้น
     (วันพบเคส + Day หรือวันที่เลื่อนไว้ในคิวแจ้ง อสม.) — ทีม/เวลา/รัศมีจากแผน พิกัดจากทะเบียนผู้ป่วย
     สถานะต่อจุด ยังไม่ถึง / กำลังพ่น / พ่นแล้ว บันทึกลงคอลัมน์ "พ่นแล้ว Day 1/7" ของแท็บเดียวกัน
     ("Y" = พ่นแล้ว — ตรงกับช่องติ๊กพ่นแล้วในหน้า Control Plan, "กำลังพ่น", ว่าง = ยังไม่ถึง)
     ไม่ใช่ตำแหน่ง GPS สด — เป็นสถานะที่ทีม/เจ้าหน้าที่กดอัปเดต
     --------------------------------------------------------- */
  var STATUS_LABEL = { not_arrived: "ยังไม่ถึงพื้นที่", spraying: "กำลังพ่น", done: "พ่นแล้ว" };
  var STATUS_BADGE_CLASS = { not_arrived: "badge-neutral", spraying: "badge-inprogress", done: "badge-success" };
  var STATUS_TO_SHEET = { not_arrived: "", spraying: "กำลังพ่น", done: "Y" };
  var PIN_COLORS = { not_arrived: "#B3A996", spraying: "#C9A66B", done: "#6B8E5A" };
  var ROUNDS = [1, 7]; // รอบที่ 1 = Day 1, รอบที่ 2 = Day 7

  var live = { detail: null, dates: {}, points: [], day: null, error: "" };

  function startOfDay(d) { var x = new Date(d.getTime()); x.setHours(0, 0, 0, 0); return x; }
  function ymd(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function parseYmd(s) { var p = String(s).split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  var THAI_MONTHS_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  function thaiDateFull(d) { return d.getDate() + " " + THAI_MONTHS_FULL[d.getMonth()] + " " + (d.getFullYear() + 543); }

  function statusFromSheet(v) { return v === "Y" ? "done" : (v === "กำลังพ่น" ? "spraying" : "not_arrived"); }

  function communityOf(c, locType) {
    if (!window.AidsrpTeams) return "";
    var m = locType === "home"
      ? window.AidsrpTeams.match({ community: c.community, address: c.address })
      : window.AidsrpTeams.match({ community: c.row && c.row.workCommunity, address: c.workplace });
    return m ? m.community : (locType === "home" ? c.community : (c.row && c.row.workCommunity)) || "";
  }

  function buildPoints() {
    var d = live.detail;
    live.points = [];
    if (!d) return;
    var plan = (d.state && d.state.controlPlan) || [];
    var byCase = {};
    d.cases.forEach(function (c) { byCase[c.caseId] = c; });
    plan.forEach(function (row) {
      if (row.active !== "Y" || !row.planKey) return;
      var parts = String(row.planKey).split(":");
      var c = byCase[parts[0]];
      if (!c) return;
      var locType = parts[1] === "work" ? "work" : "home";
      var found = startOfDay(c.found || c.onset);
      ROUNDS.forEach(function (r) {
        var o = live.dates[row.planKey];
        var date = o && o[r] ? parseYmd(o[r]) : addDays(found, r);
        if (ymd(date) !== ymd(live.day)) return;
        var coords = locType === "home" ? c.home : c.work;
        live.points.push({
          planKey: row.planKey, round: r, roundNo: ROUNDS.indexOf(r) + 1,
          team: parseInt(row.team, 10) || 0, time: row.time || "",
          patientName: c.patientName || "", community: communityOf(c, locType),
          place: row.place || (locType === "home" ? c.address : c.workplace) || "",
          locLabel: locType === "home" ? "ที่อยู่" : "ที่ทำงาน/เรียน",
          radius: parseInt(row.radius, 10) || 100,
          lat: coords ? coords.lat : null, lng: coords ? coords.lng : null,
          status: statusFromSheet(row["day" + r + "Done"]),
          updatedAt: row.updatedAt || "", saving: false
        });
      });
    });
    live.points.sort(function (a, b) { return (a.team - b.team) || a.time.localeCompare(b.time); });
  }

  /* ---------- DOM ---------- */
  var els = {
    trackingMapSubtitle: document.getElementById("tracking-map-subtitle"),
    trackingMapWrap: document.getElementById("tracking-map-wrap"),
    teamListSubtitle: document.getElementById("team-list-subtitle"),
    teamList: document.getElementById("team-list"),
    photoGridSubtitle: document.getElementById("photo-grid-subtitle"),
    photoGrid: document.getElementById("photo-grid"),
    dayInput: document.getElementById("field-day"),
    btnToday: document.getElementById("btn-field-today"),
    status: document.getElementById("field-status")
  };

  /* ---------- map ---------- */
  var trackingMap = null;
  function renderTrackingMap() {
    if (!trackingMap) trackingMap = window.AidsrpMap.create(els.trackingMapWrap);
    if (!trackingMap) return;
    trackingMap.layer.clearLayers();
    var pts = [];
    live.points.forEach(function (p) {
      if (typeof p.lat !== "number") return;
      var color = PIN_COLORS[p.status];
      L.circle([p.lat, p.lng], { radius: p.radius, color: color, weight: 1.5, fillColor: color, fillOpacity: 0.12, dashArray: "6 5" })
        .addTo(trackingMap.layer);
      L.circleMarker([p.lat, p.lng], { radius: 7, color: "#FFFFFF", weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip("ทีมพ่น " + p.team + " · " + escapeHtml(p.time), { direction: "top", offset: [0, -6] })
        .bindPopup("<strong>ทีมพ่น " + p.team + "</strong> — " + STATUS_LABEL[p.status] + "<br>" +
          escapeHtml(p.time) + " น. · รอบที่ " + p.roundNo + " (Day " + p.round + ")<br>ชุมชน" + escapeHtml(p.community || "-") + " · " +
          escapeHtml(p.locLabel) + ": " + escapeHtml(p.place) + "<br>รัศมี " + p.radius + " ม.")
        .addTo(trackingMap.layer);
      pts.push([p.lat, p.lng]);
    });
    if (pts.length) window.AidsrpMap.fit(trackingMap.map, pts, 16);
    var done = live.points.filter(function (p) { return p.status === "done"; }).length;
    var noCoords = live.points.filter(function (p) { return typeof p.lat !== "number"; }).length;
    els.trackingMapSubtitle.textContent = live.points.length + " จุดพ่น · พ่นแล้ว " + done + " จุด" +
      (noCoords ? " · ไม่มีพิกัด " + noCoords + " จุด (ไม่แสดงบนแผนที่)" : "");
  }

  /* ---------- list grouped by team ---------- */
  function renderTeamList() {
    if (live.error) { els.teamList.innerHTML = '<p class="body-secondary upload-ocr-status-error">' + escapeHtml(live.error) + "</p>"; return; }
    if (!live.detail) { els.teamList.innerHTML = '<p class="body-secondary">กำลังโหลดแผนจาก Google Sheet...</p>'; return; }
    var done = live.points.filter(function (p) { return p.status === "done"; }).length;
    els.teamListSubtitle.textContent = "พ่นแล้ว " + done + " จาก " + live.points.length + " จุด · วันที่ " + thaiDateFull(live.day);
    if (!live.points.length) {
      els.teamList.innerHTML = '<p class="body-secondary">ไม่มีจุดพ่นรอบ Day 1 / Day 7 ในวันที่ ' + escapeHtml(thaiDateFull(live.day)) +
        ' — จุดพ่นมาจากแผนปฏิบัติงานที่ยืนยันแล้วในหน้า Control Plan</p>';
      return;
    }
    var html = "", lastTeam = null;
    live.points.forEach(function (p, i) {
      if (p.team !== lastTeam) {
        var teamPts = live.points.filter(function (x) { return x.team === p.team; });
        var teamDone = teamPts.filter(function (x) { return x.status === "done"; }).length;
        html += '<div class="team-name" style="margin-top:' + (lastTeam === null ? 0 : 12) + 'px">ทีมพ่น ' + p.team +
          ' <span class="body-secondary">· พ่นแล้ว ' + teamDone + "/" + teamPts.length + "</span></div>";
        lastTeam = p.team;
      }
      var btns = ["not_arrived", "spraying", "done"].map(function (s) {
        return '<button type="button" class="btn btn-sm ' + (p.status === s ? "btn-primary" : "btn-outline") + ' btn-field-status" data-i="' + i +
          '" data-status="' + s + '"' + (p.saving ? " disabled" : "") + ">" + STATUS_LABEL[s] + "</button>";
      }).join(" ");
      html += '<div class="team-item">' +
        '<div class="team-item-top"><span class="team-name">' + escapeHtml(p.time || "--:--") + " น. · " + escapeHtml(p.patientName) + "</span>" +
          '<span class="badge ' + STATUS_BADGE_CLASS[p.status] + '">' + STATUS_LABEL[p.status] + "</span></div>" +
        '<div class="team-meta"><span>ชุมชน' + escapeHtml(p.community || " -") + " · " + escapeHtml(p.locLabel) + ": " + escapeHtml(p.place) + "</span>" +
          "<span>รอบที่ " + p.roundNo + " (Day " + p.round + ") · รัศมี " + p.radius + " ม." + (p.updatedAt ? " · อัปเดตล่าสุด " + escapeHtml(p.updatedAt) : "") + "</span></div>" +
        '<div class="team-actions">' + btns +
          (typeof p.lat === "number" ? ' <button type="button" class="btn btn-outline btn-sm btn-zoom-point" data-i="' + i + '">ดูบนแผนที่</button>' : "") +
        "</div></div>";
    });
    els.teamList.innerHTML = html;
  }

  function renderLive() { buildPoints(); renderTrackingMap(); renderTeamList(); }

  function setStatus(i, status) {
    var p = live.points[i];
    if (!p || p.status === status) return;
    p.status = status;
    p.saving = true;
    var field = "day" + p.round + "Done";
    // อัปเดตแถวในข้อมูลที่โหลดมาด้วย เพื่อให้ render ใหม่ยังเห็นค่าล่าสุด
    ((live.detail.state && live.detail.state.controlPlan) || []).forEach(function (row) {
      if (row.planKey === p.planKey) { row[field] = STATUS_TO_SHEET[status]; row.updatedAt = formatThaiDateTime(new Date()); }
    });
    var rec = { planKey: p.planKey };
    rec[field] = STATUS_TO_SHEET[status];
    els.status.textContent = "กำลังบันทึกสถานะ...";
    document.dispatchEvent(new CustomEvent("aidsrp:save-state", { detail: { tab: "controlPlan", records: [rec], requestId: "field:" + p.planKey + ":" + p.round } }));
    renderLive();
  }

  /* ---------------------------------------------------------
     Render: AI vision QC photo grid
     --------------------------------------------------------- */
  function matchBadgeHtml(isMatch, label) {
    return isMatch
      ? '<span class="badge badge-success">' + escapeHtml(label) + 'ตรง</span>'
      : '<span class="badge badge-warning">' + escapeHtml(label) + 'ไม่ตรง</span>';
  }

  function renderPhotoGrid() {
    var failCount = PHOTOS.filter(function (p) { return !p.locationMatch || !p.timeMatch; }).length;
    els.photoGridSubtitle.textContent = "(ข้อมูลจำลอง) " + PHOTOS.length + " รูป · ผ่านการตรวจสอบอัตโนมัติ " + (PHOTOS.length - failCount) + " รูป · ต้องตรวจสอบเพิ่มเติม " + failCount + " รูป";

    els.photoGrid.innerHTML = "";
    PHOTOS.forEach(function (p) {
      var needsCheck = !p.locationMatch || !p.timeMatch;
      var card = document.createElement("div");
      card.className = "photo-card";

      var badgesHtml =
        matchBadgeHtml(p.locationMatch, "พิกัด") +
        (!p.locationMatch && p.locationNote ? '<span class="photo-card-badge-note">' + escapeHtml(p.locationNote) + '</span>' : "") +
        matchBadgeHtml(p.timeMatch, "เวลา") +
        (!p.timeMatch && p.timeNote ? '<span class="photo-card-badge-note">' + escapeHtml(p.timeNote) + '</span>' : "");

      var actionHtml = "";
      if (needsCheck) {
        actionHtml = p.manualChecked
          ? '<span class="badge badge-success">' + ICON_CHECK + 'ตรวจสอบแล้ว</span>'
          : '<button type="button" class="btn btn-outline btn-sm btn-manual-check" data-photo-id="' + p.id + '">ตรวจสอบด้วยมือ</button>';
      }

      card.innerHTML =
        '<div class="photo-card-thumb">' + ICON_CAMERA + '</div>' +
        '<div class="photo-card-body">' +
          '<span class="photo-card-team">' + escapeHtml(p.team) + '</span>' +
          '<span class="photo-card-meta">' +
            '<span>ถ่ายเมื่อ ' + escapeHtml(p.timeLabel) + '</span>' +
            '<span>พื้นที่ที่ควรพ่น: ' + escapeHtml(p.area) + '</span>' +
          '</span>' +
          '<span class="photo-card-badges">' + badgesHtml + '</span>' +
          (actionHtml ? '<span class="photo-card-actions">' + actionHtml + '</span>' : "") +
        '</div>';
      els.photoGrid.appendChild(card);
    });
  }

  function manualCheckPhoto(id) {
    var photo = getPhotoById(id);
    if (!photo || photo.manualChecked) return;
    photo.manualChecked = true;
    renderPhotoGrid();
  }

  /* ---------------------------------------------------------
     Event wiring
     --------------------------------------------------------- */
  function initEvents() {
    els.teamList.addEventListener("click", function (e) {
      var sb = e.target.closest(".btn-field-status");
      if (sb) { setStatus(parseInt(sb.getAttribute("data-i"), 10), sb.getAttribute("data-status")); return; }
      var zb = e.target.closest(".btn-zoom-point");
      if (zb && trackingMap) {
        var p = live.points[parseInt(zb.getAttribute("data-i"), 10)];
        trackingMap.map.fitBounds(L.latLng(p.lat, p.lng).toBounds(p.radius * 3), { padding: [30, 30] });
        els.trackingMapWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    els.photoGrid.addEventListener("click", function (e) {
      var btn = e.target.closest(".btn-manual-check");
      if (btn) manualCheckPhoto(parseInt(btn.getAttribute("data-photo-id"), 10));
    });
    els.dayInput.addEventListener("change", function () {
      if (!els.dayInput.value) return;
      live.day = parseYmd(els.dayInput.value);
      renderLive();
    });
    els.btnToday.addEventListener("click", function () {
      live.day = startOfDay(new Date());
      els.dayInput.value = ymd(live.day);
      renderLive();
    });
    document.addEventListener("aidsrp:cases-loading", function () { live.detail = null; renderTeamList(); });
    document.addEventListener("aidsrp:cases-ready", function (e) {
      live.detail = e.detail; live.error = e.detail.error || "";
      renderLive();
      // วันพ่นที่เลื่อนไว้ (คิวแจ้ง อสม.) — asm-sync.js
      var keys = ((e.detail.state && e.detail.state.controlPlan) || []).map(function (r) { return r.planKey; }).filter(Boolean);
      if (keys.length) document.dispatchEvent(new CustomEvent("aidsrp:asm-dates-request", { detail: { planKeys: keys } }));
    });
    document.addEventListener("aidsrp:asm-dates", function (e) {
      if (e.detail && e.detail.ok) { live.dates = e.detail.dates || {}; renderLive(); }
    });
    document.addEventListener("aidsrp:state-saved", function (e) {
      var d = e.detail || {};
      if (String(d.requestId || "").indexOf("field:") !== 0) return;
      live.points.forEach(function (p) { p.saving = false; });
      els.status.textContent = d.ok ? "บันทึกสถานะลงชีตแล้ว " + formatThaiDateTime(new Date()) : "บันทึกสถานะไม่สำเร็จ: " + (d.error || "");
      els.status.className = "body-secondary" + (d.ok ? "" : " upload-ocr-status-error");
      renderTeamList();
    });
  }

  function init() {
    live.day = startOfDay(new Date());
    els.dayInput.value = ymd(live.day);
    if (window.AidsrpCases && window.AidsrpCases.last) { live.detail = window.AidsrpCases.last; live.error = live.detail.error || ""; }
    renderLive();
    renderPhotoGrid();
    initEvents();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
