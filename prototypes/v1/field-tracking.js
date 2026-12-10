/* =========================================================
   AI Disease Surveillance & Response Platform
   Field Tracking — ติดตามทีมพ่นจากแผนปฏิบัติงานที่ยืนยันแล้ว (ข้อมูลจริงจาก Google Sheet ผ่าน sheet-cases.js)
   + ตรวจสอบภาพถ่ายภาคสนามด้วย AI Vision (ยังไม่เปิดใช้ — FEAT-CONTROL-05 Phase 3, ล้างข้อมูลจำลองแล้ว)
   เปิดจากหน้า Control Plan หลังยืนยันแผนได้ด้วย ?date=YYYY-MM-DD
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
     ติดตามทีมพ่นจากแผนปฏิบัติงานที่ยืนยันแล้ว (2026-12-08) — แทนข้อมูลจำลองเดิม
     จุดพ่นของวันที่เลือก = แถวในแท็บ "แผนควบคุมโรค" (ใช้ในแผน = Y) ที่รอบ Day 1 / Day 7 ตรงกับวันนั้น
     (วันพบเคส + Day หรือวันที่เลื่อนไว้ในคิวแจ้ง อสม.) — ทีม/เวลา/รัศมีจากแผน พิกัดจากทะเบียนผู้ป่วย
     สถานะต่อจุด ยังไม่ถึง / กำลังพ่น / พ่นแล้ว บันทึกลงคอลัมน์ "พ่นแล้ว Day 1/7" ของแท็บเดียวกัน
     ("Y" = พ่นแล้ว — ตรงกับช่องติ๊กพ่นแล้วในหน้า Control Plan, "กำลังพ่น", ว่าง = ยังไม่ถึง)
     ไม่ใช่ตำแหน่ง GPS สด — เป็นสถานะที่ทีม/เจ้าหน้าที่กดอัปเดต
     --------------------------------------------------------- */
  var STATUS_LABEL = { not_arrived: "ยังไม่ถึงพื้นที่", spraying: "กำลังพ่น", done: "พ่นแล้ว" };
  var STATUS_BADGE_CLASS = { not_arrived: "badge-neutral ft-red", spraying: "badge-inprogress ft-yellow", done: "badge-success ft-green" }; // จุดสีตรงกับหมุดบนแผนที่
  var STATUS_TO_SHEET = { not_arrived: "", spraying: "กำลังพ่น", done: "Y" };
  var PIN_COLORS = { not_arrived: "#D93636", spraying: "#F2C230", done: "#2E9E4F" }; // แดง ยังไม่ถึง · เหลือง กำลังพ่น · เขียว พ่นแล้ว
  var ROUNDS = [1, 7]; // รอบที่ 1 = Day 1, รอบที่ 2 = Day 7

  var live = { detail: null, dates: {}, points: [], day: null, error: "" };

  function startOfDay(d) { var x = new Date(d.getTime()); x.setHours(0, 0, 0, 0); return x; }
  function ymd(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function parseYmd(s) { var p = String(s).split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  var THAI_MONTHS_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  function thaiDateFull(d) { return d.getDate() + " " + THAI_MONTHS_FULL[d.getMonth()] + " " + (d.getFullYear() + 543); }

  function statusFromSheet(v) { return v === "Y" ? "done" : (v === "กำลังพ่น" ? "spraying" : "not_arrived"); }

  // จุดพ่นของเคส: ที่อยู่ / ที่ทำงาน-เรียน — ใช้เฉพาะจุดที่อยู่ใน 63 ชุมชนของเทศบาล (ผู้ใช้กำหนด 2026-12-10: ไม่แสดงจุดนอกพื้นที่)
  function locationsOf(c) {
    var T = window.AidsrpTeams, row = c.row || {}, out = [];
    if (!T) return out;
    var home = T.match({ community: c.community, address: c.address });
    if (home) out.push({ type: "home", match: home, coords: c.home, place: c.address });
    var hasWork = c.work || c.workplace || row.workCommunity;
    var work = hasWork ? T.match({ community: row.workCommunity, address: c.workplace }) : null;
    if (work) out.push({ type: "work", match: work, coords: c.work, place: c.workplace });
    return out;
  }

  // ทุกเคสในทะเบียน (ผู้ใช้กำหนด 2026-12-10 แทนกฎ "เฉพาะแผนที่ยืนยันแล้ว" เมื่อ 2026-12-08)
  // วันพ่น Day 1 / Day 7 = วันที่รับแจ้ง (Day 0) + Day (หรือวันที่เลื่อนไว้ในคิวแจ้ง อสม.)
  // มีแถวในแผนควบคุมโรค -> ใช้ทีม/เวลา/รัศมีจากแผน (ถ้าแผนตั้ง "ไม่ใช้ในแผน" จะไม่แสดง)
  // ไม่มีแผน -> ทีมตามเขตของชุมชน, ป้าย "ยังไม่ยืนยันแผน"
  function buildPoints() {
    var d = live.detail;
    live.points = [];
    if (!d) return;
    var planByKey = {};
    ((d.state && d.state.controlPlan) || []).forEach(function (row) { if (row.planKey) planByKey[row.planKey] = row; });
    d.cases.forEach(function (c) {
      var base = c.received || c.found || c.onset; // Day 0 = วันที่รับแจ้ง
      if (!base) return;
      var found = startOfDay(base);
      locationsOf(c).forEach(function (loc) {
        var planKey = c.caseId + ":" + loc.type;
        var row = planByKey[planKey];
        if (row && row.active === "N") return;
        ROUNDS.forEach(function (r) {
          var o = live.dates[planKey];
          var date = o && o[r] ? parseYmd(o[r]) : addDays(found, r);
          if (ymd(date) !== ymd(live.day)) return;
          live.points.push({
            planKey: planKey, caseId: c.caseId, locType: loc.type, round: r, roundNo: ROUNDS.indexOf(r) + 1,
            team: (row && parseInt(row.team, 10)) || loc.match.team || 0, teamFromPlan: !!(row && parseInt(row.team, 10)),
            time: (row && row.time) || "",
            confirmed: !!row && row["day" + r + "Confirmed"] === ymd(date), hasPlan: !!row,
            patientName: c.patientName || "", community: loc.match.community,
            place: (row && row.place) || loc.place || "",
            locLabel: loc.type === "home" ? "ที่อยู่" : "ที่ทำงาน/เรียน",
            radius: (row && parseInt(row.radius, 10)) || 100,
            lat: loc.coords ? loc.coords.lat : null, lng: loc.coords ? loc.coords.lng : null,
            status: statusFromSheet(row ? row["day" + r + "Done"] : ""),
            updatedAt: (row && row.updatedAt) || "", saving: false, sprayDate: ymd(date)
          });
        });
      });
    });
    live.points.sort(function (a, b) { return (a.team - b.team) || a.time.localeCompare(b.time) || a.planKey.localeCompare(b.planKey); });
  }

  function allPlanKeys() {
    var keys = [];
    ((live.detail && live.detail.cases) || []).forEach(function (c) { locationsOf(c).forEach(function (loc) { keys.push(c.caseId + ":" + loc.type); }); });
    return keys;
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
        ' — จุดพ่นมาจากทุกเคสในทะเบียนผู้ป่วยที่อยู่ในพื้นที่เทศบาล (วันที่รับแจ้ง + 1 / + 7 วัน)</p>';
      return;
    }
    var html = "", lastTeam = null;
    live.points.forEach(function (p, i) {
      if (p.team !== lastTeam) {
        var teamPts = live.points.filter(function (x) { return x.team === p.team; });
        var teamDone = teamPts.filter(function (x) { return x.status === "done"; }).length;
        html += '<div class="team-name" style="margin-top:' + (lastTeam === null ? 0 : 12) + 'px">' + (p.team ? "ทีมพ่น " + p.team : "ยังไม่ระบุทีม") +
          ' <span class="body-secondary">· พ่นแล้ว ' + teamDone + "/" + teamPts.length + "</span></div>";
        lastTeam = p.team;
      }
      var btns = ["not_arrived", "spraying", "done"].map(function (s) {
        return '<button type="button" class="btn btn-sm ' + (p.status === s ? "btn-primary" : "btn-outline") + ' btn-field-status" data-i="' + i +
          '" data-status="' + s + '"' + (p.saving ? " disabled" : "") + ">" + STATUS_LABEL[s] + "</button>";
      }).join(" ");
      html += '<div class="team-item">' +
        '<div class="team-item-top"><span class="team-name">' + escapeHtml(p.time || "--:--") + " น. · " + escapeHtml(p.patientName) + "</span>" +
          '<span class="badge ' + STATUS_BADGE_CLASS[p.status] + '">' + STATUS_LABEL[p.status] + "</span>" +
          (p.confirmed ? "" : ' <span class="badge badge-warning">' + (p.hasPlan ? "ยังไม่ยืนยันแผน" : "ยังไม่มีแผน") + "</span>") + "</div>" +
        '<div class="team-meta"><span>ชุมชน' + escapeHtml(p.community || " -") + " · " + escapeHtml(p.locLabel) + ": " + escapeHtml(p.place) + "</span>" +
          "<span>รอบที่ " + p.roundNo + " (Day " + p.round + ") · รัศมี " + p.radius + " ม." + (p.teamFromPlan ? "" : " · ทีมตามเขตชุมชน") + (p.updatedAt ? " · อัปเดตล่าสุด " + escapeHtml(p.updatedAt) : "") + "</span></div>" +
        '<div class="team-actions">' + btns +
          (typeof p.lat === "number" ? ' <button type="button" class="btn btn-outline btn-sm btn-zoom-point" data-i="' + i + '">ดูบนแผนที่</button>' : "") +
          ' <button type="button" class="btn btn-outline btn-sm btn-take-photo" data-i="' + i + '"' + (photo.busy ? " disabled" : "") + ">" + ICON_CAMERA + " ถ่ายรูปยืนยัน" +
            (photosOfPoint(p).length ? " (" + photosOfPoint(p).length + ")" : "") + "</button>" +
        "</div></div>";
    });
    els.teamList.innerHTML = html;
  }

  function renderLive() { buildPoints(); renderTrackingMap(); renderTeamList(); renderPhotoGrid(); }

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
    if (!p.hasPlan) {
      // เคสที่ยังไม่มีแถวในแผนควบคุมโรค — สร้างแถวใหม่พร้อมข้อมูลจุดพ่น
      Object.assign(rec, { caseId: p.caseId, patientName: p.patientName, locType: p.locType === "home" ? "บ้าน" : "ที่ทำงาน/เรียน", place: p.place, active: "Y", radius: String(p.radius), team: p.team ? String(p.team) : "" });
      live.detail.state = live.detail.state || {};
      live.detail.state.controlPlan = (live.detail.state.controlPlan || []).concat([Object.assign({}, rec, { updatedAt: formatThaiDateTime(new Date()) })]);
    }
    els.status.textContent = "กำลังบันทึกสถานะ...";
    document.dispatchEvent(new CustomEvent("aidsrp:save-state", { detail: { tab: "controlPlan", records: [rec], requestId: "field:" + p.planKey + ":" + p.round } }));
    renderLive();
  }

  /* ---------------------------------------------------------
     Render: AI vision QC photo grid
     --------------------------------------------------------- */
  /* ---------------------------------------------------------
     รูปยืนยันการพ่น (ทางเลือก 1, 2026-12-08) — ถ่ายจากมือถือในหน้านี้ เบราว์เซอร์เก็บพิกัด GPS + เวลาตอนถ่าย
     (ไม่ใช้ EXIF ของไฟล์) ย่อรูปให้ด้านยาวไม่เกิน 1600 px แล้วส่งไป Drive + แท็บ "รูปภาคสนาม" (field-photos.js)
     ตรวจอัตโนมัติ (ไม่ใช้ AI): พิกัดตรง = ห่างจากจุดพ่นไม่เกิน รัศมี + 50 ม. (เผื่อ GPS คลาดเคลื่อน)
                              เวลาตรง = ถ่ายในวันพ่นตามแผน และไม่ก่อนเวลานัดเกิน 1 ชั่วโมง
     เจ้าหน้าที่กด "ตรวจสอบด้วยมือแล้ว" ได้ทุกรูป
     --------------------------------------------------------- */
  var GPS_TOLERANCE_M = 50;
  var EARLY_MINUTES = 60;
  var photo = { busy: false, pointIndex: null, position: null };
  var fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.setAttribute("capture", "environment");
  fileInput.style.display = "none";
  document.body.appendChild(fileInput);

  function allPhotos() { return (live.detail && live.detail.state && live.detail.state.fieldPhotos) || []; }
  function photosOfPoint(p) {
    return allPhotos().filter(function (ph) { return ph.planKey === p.planKey && String(ph.round) === String(p.round) && ph.sprayDate === p.sprayDate; });
  }

  function distanceM(lat1, lng1, lat2, lng2) {
    var R = 6371000, toRad = Math.PI / 180;
    var dLat = (lat2 - lat1) * toRad, dLng = (lng2 - lng1) * toRad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  function getPosition() {
    return new Promise(function (resolve) {
      if (!navigator.geolocation) { resolve({ error: "เบราว์เซอร์นี้หาตำแหน่งไม่ได้" }); return; }
      navigator.geolocation.getCurrentPosition(
        function (pos) { resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy || 0) }); },
        function (err) { resolve({ error: err.code === 1 ? "ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง" : "หาตำแหน่งไม่ได้" }); },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
      );
    });
  }

  // ย่อรูปเป็น JPEG ด้านยาวไม่เกิน 1600 px -> { data(base64), dataUrl }
  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var dataUrl = c.toDataURL("image/jpeg", 0.82);
        resolve({ data: dataUrl.split(",")[1], dataUrl: dataUrl });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("อ่านไฟล์รูปไม่ได้")); };
      img.src = url;
    });
  }

  function checkPhoto(p, pos, takenAt) {
    var out = { distanceM: "", locationOk: "N", timeOk: "N", notes: [] };
    if (pos.error) out.notes.push(pos.error);
    else if (typeof p.lat !== "number") out.notes.push("จุดพ่นไม่มีพิกัดในทะเบียน เทียบระยะไม่ได้");
    else {
      out.distanceM = distanceM(pos.lat, pos.lng, p.lat, p.lng);
      if (out.distanceM <= p.radius + GPS_TOLERANCE_M) out.locationOk = "Y";
      else out.notes.push("ห่างจากจุดพ่น " + out.distanceM + " ม. (รัศมี " + p.radius + " ม.)");
    }
    var sameDay = ymd(takenAt) === p.sprayDate;
    var hm = /^(\d{1,2}):(\d{2})/.exec(p.time || "");
    var early = false;
    if (sameDay && hm) {
      var planAt = parseYmd(p.sprayDate);
      planAt.setHours(parseInt(hm[1], 10), parseInt(hm[2], 10), 0, 0);
      early = takenAt.getTime() < planAt.getTime() - EARLY_MINUTES * 60000;
    }
    if (sameDay && !early) out.timeOk = "Y";
    else out.notes.push(!sameDay ? "ถ่ายคนละวันกับวันพ่นตามแผน" : "ถ่ายก่อนเวลานัด " + p.time + " น. เกิน 1 ชั่วโมง");
    return out;
  }

  function startPhoto(i) {
    if (photo.busy) return;
    photo.pointIndex = i;
    photo.position = getPosition(); // ขอตำแหน่งตั้งแต่กดปุ่ม (ระหว่างเปิดกล้อง)
    fileInput.value = "";
    fileInput.click();
  }

  fileInput.addEventListener("change", async function () {
    var file = fileInput.files && fileInput.files[0];
    var p = live.points[photo.pointIndex];
    if (!file || !p) return;
    var takenAt = new Date();
    photo.busy = true;
    els.status.textContent = "กำลังหาตำแหน่งและเตรียมรูป...";
    renderTeamList();
    try {
      var pos = await photo.position;
      var img = await compressImage(file);
      var chk = checkPhoto(p, pos, takenAt);
      var record = {
        photoId: p.planKey + ":" + p.round + ":" + takenAt.getTime(), planKey: p.planKey, round: String(p.round), team: String(p.team),
        sprayDate: p.sprayDate, planTime: p.time, takenAt: ymd(takenAt) + " " + pad2(takenAt.getHours()) + ":" + pad2(takenAt.getMinutes()),
        lat: pos.error ? "" : pos.lat.toFixed(6), lng: pos.error ? "" : pos.lng.toFixed(6), accuracyM: pos.error ? "" : String(pos.accuracy),
        distanceM: String(chk.distanceM), locationOk: chk.locationOk, timeOk: chk.timeOk, note: chk.notes.join(" · "), checked: ""
      };
      photo.pending = { record: record, dataUrl: img.dataUrl };
      els.status.textContent = "กำลังอัปโหลดรูป...";
      document.dispatchEvent(new CustomEvent("aidsrp:photo-save", { detail: { record: record, file: { name: "photo.jpg", mimeType: "image/jpeg", data: img.data } } }));
    } catch (err) {
      photo.busy = false;
      els.status.textContent = "ถ่ายรูปไม่สำเร็จ: " + err.message;
      renderTeamList();
    }
  });

  var localPreview = {}; // photoId -> dataUrl ของรูปที่เพิ่งถ่ายในเครื่องนี้ (แสดงได้ทันทีโดยไม่ต้องโหลดจาก Drive)

  function matchBadgeHtml(ok, label, note) {
    return ok
      ? '<span class="badge badge-success ft-green">' + escapeHtml(label) + "ตรง</span>"
      : '<span class="badge badge-warning ft-red">' + escapeHtml(label) + "ไม่ตรง</span>" + (note ? '<span class="photo-card-badge-note">' + escapeHtml(note) + "</span>" : "");
  }

  function renderPhotoGrid() {
    var dayKey = live.day ? ymd(live.day) : "";
    var byKey = {};
    live.points.forEach(function (p) { byKey[p.planKey + "|" + p.round] = p; });
    var photos = allPhotos().filter(function (ph) { return ph.sprayDate === dayKey; })
      .sort(function (a, b) { return String(b.takenAt).localeCompare(String(a.takenAt)); });
    if (!photos.length) {
      els.photoGridSubtitle.textContent = "ยังไม่มีรูปของวันนี้";
      els.photoGrid.innerHTML = '<p class="body-secondary">ยังไม่มีรูปยืนยันการพ่นของวันที่ ' + escapeHtml(live.day ? thaiDateFull(live.day) : "") +
        ' — กดปุ่ม "ถ่ายรูปยืนยัน" ที่จุดพ่นในรายการทีมพ่น (ใช้บนมือถือ และอนุญาตให้เข้าถึงตำแหน่ง)</p>';
      return;
    }
    var fail = photos.filter(function (ph) { return ph.locationOk !== "Y" || ph.timeOk !== "Y"; }).length;
    els.photoGridSubtitle.textContent = photos.length + " รูป · ผ่านการตรวจอัตโนมัติ " + (photos.length - fail) + " รูป · ต้องตรวจเพิ่ม " + fail + " รูป";
    els.photoGrid.innerHTML = photos.map(function (ph) {
      var pt = byKey[ph.planKey + "|" + ph.round];
      var notes = String(ph.note || "").split(" · ");
      var locNote = notes.filter(function (n) { return /ห่าง|ตำแหน่ง|พิกัด/.test(n); }).join(" · ");
      var timeNote = notes.filter(function (n) { return /ถ่าย/.test(n); }).join(" · ");
      var thumb = localPreview[ph.photoId]
        ? '<img src="' + localPreview[ph.photoId] + '" alt="รูปยืนยันการพ่น" style="width:100%;height:100%;object-fit:cover">'
        : (ph.fileId ? '<img src="https://drive.google.com/thumbnail?id=' + encodeURIComponent(ph.fileId) + '&sz=w400" alt="รูปยืนยันการพ่น" style="width:100%;height:100%;object-fit:cover" onerror="this.replaceWith(document.createTextNode(\'\'))">' : "");
      var needsCheck = ph.locationOk !== "Y" || ph.timeOk !== "Y";
      var action = ph.checked === "Y"
        ? '<span class="badge badge-success ft-green">' + ICON_CHECK + "ตรวจสอบด้วยมือแล้ว</span>"
        : '<button type="button" class="btn ' + (needsCheck ? "btn-primary" : "btn-outline") + ' btn-sm btn-manual-check" data-photo-id="' + escapeHtml(ph.photoId) + '">ตรวจสอบด้วยมือแล้ว</button>';
      return '<div class="photo-card">' +
        '<div class="photo-card-thumb">' + (thumb || ICON_CAMERA) + "</div>" +
        '<div class="photo-card-body">' +
          '<span class="photo-card-team">ทีมพ่น ' + escapeHtml(ph.team) + " · รอบที่ " + (String(ph.round) === "7" ? 2 : 1) + " (Day " + escapeHtml(ph.round) + ")</span>" +
          '<span class="photo-card-meta">' +
            "<span>ถ่ายเมื่อ " + escapeHtml(ph.takenAt) + (ph.planTime ? " · นัด " + escapeHtml(ph.planTime) + " น." : "") + "</span>" +
            "<span>จุดพ่น: " + escapeHtml(pt ? ("ชุมชน" + (pt.community || "-") + " · " + pt.place) : ph.planKey) + "</span>" +
            (ph.distanceM !== "" && ph.distanceM != null ? "<span>ห่างจากจุดพ่น " + escapeHtml(ph.distanceM) + " ม." + (ph.accuracyM ? " (GPS ±" + escapeHtml(ph.accuracyM) + " ม.)" : "") + "</span>" : "") +
          "</span>" +
          '<span class="photo-card-badges">' + matchBadgeHtml(ph.locationOk === "Y", "พิกัด", locNote) + matchBadgeHtml(ph.timeOk === "Y", "เวลา", timeNote) + "</span>" +
          '<span class="photo-card-actions">' + action +
            (ph.fileUrl ? ' <a class="btn btn-outline btn-sm" href="' + escapeHtml(ph.fileUrl) + '" target="_blank" rel="noopener">เปิดรูป</a>' : "") + "</span>" +
        "</div></div>";
    }).join("");
  }

  function manualCheckPhoto(photoId) {
    var ph = allPhotos().filter(function (x) { return x.photoId === photoId; })[0];
    if (!ph || ph.checked === "Y") return;
    ph.checked = "Y";
    document.dispatchEvent(new CustomEvent("aidsrp:save-state", { detail: { tab: "fieldPhotos", records: [{ photoId: photoId, checked: "Y" }], requestId: "photo-check:" + photoId } }));
    renderPhotoGrid();
  }

  /* ---------------------------------------------------------
     Event wiring
     --------------------------------------------------------- */
  function initEvents() {
    els.teamList.addEventListener("click", function (e) {
      var sb = e.target.closest(".btn-field-status");
      if (sb) { setStatus(parseInt(sb.getAttribute("data-i"), 10), sb.getAttribute("data-status")); return; }
      var tp = e.target.closest(".btn-take-photo");
      if (tp) { startPhoto(parseInt(tp.getAttribute("data-i"), 10)); return; }
      var zb = e.target.closest(".btn-zoom-point");
      if (zb && trackingMap) {
        var p = live.points[parseInt(zb.getAttribute("data-i"), 10)];
        trackingMap.map.fitBounds(L.latLng(p.lat, p.lng).toBounds(p.radius * 3), { padding: [30, 30] });
        els.trackingMapWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    els.photoGrid.addEventListener("click", function (e) {
      var btn = e.target.closest(".btn-manual-check");
      if (btn) manualCheckPhoto(btn.getAttribute("data-photo-id"));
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
      var keys = allPlanKeys();
      if (keys.length) document.dispatchEvent(new CustomEvent("aidsrp:asm-dates-request", { detail: { planKeys: keys } }));
    });
    document.addEventListener("aidsrp:photo-saved", function (e) {
      var d = e.detail || {};
      var pend = photo.pending;
      photo.busy = false;
      photo.pending = null;
      if (!d.ok || !pend) {
        els.status.textContent = "อัปโหลดรูปไม่สำเร็จ: " + (d.error || "");
        els.status.className = "body-secondary upload-ocr-status-error";
        renderTeamList();
        return;
      }
      pend.record.fileUrl = d.fileUrl;
      pend.record.fileId = d.fileId;
      localPreview[pend.record.photoId] = pend.dataUrl;
      if (live.detail) {
        live.detail.state = live.detail.state || {};
        live.detail.state.fieldPhotos = (live.detail.state.fieldPhotos || []).concat([pend.record]);
      }
      els.status.className = "body-secondary";
      els.status.textContent = "บันทึกรูปแล้ว — พิกัด" + (pend.record.locationOk === "Y" ? "ตรง" : "ไม่ตรง") + " · เวลา" + (pend.record.timeOk === "Y" ? "ตรง" : "ไม่ตรง");
      renderTeamList();
      renderPhotoGrid();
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
    var qd = new URLSearchParams(location.search).get("date");
    live.day = /^\d{4}-\d{2}-\d{2}$/.test(qd || "") ? parseYmd(qd) : startOfDay(new Date());
    els.dayInput.value = ymd(live.day);
    if (window.AidsrpCases && window.AidsrpCases.last) { live.detail = window.AidsrpCases.last; live.error = live.detail.error || ""; }
    renderLive();
    renderPhotoGrid();
    initEvents();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
