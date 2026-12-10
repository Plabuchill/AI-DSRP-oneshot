/* =========================================================
   AI Disease Surveillance & Response Platform
   Outbreak Dashboard — ข้อมูลจริงจากแท็บ "ทะเบียนผู้ป่วย" (Google Sheet)
   โหลดผ่าน sheet-cases.js (event aidsrp:cases-ready) — ต้องโหลด register-fields.js ก่อน
   ========================================================= */
(function () {
  "use strict";

  // เขตบริการของเทศบาล 4 เขต แต่ละเขตประกอบด้วยชุมชนย่อย (รวม 63 ชุมชน)
  // และทีมสอบสวนโรคที่รับผิดชอบแต่ละชุมชน (เขต 1-5 — ชื่อทีมตรงกับ convention
  // ที่ใช้อยู่แล้วใน case-intake.js/alerts.js: "ทีมสอบสวนโรค เขต N")
  // รอบ 21 (2026-08-23): แทนที่ REGIONS เดิม (6 ภาคทั่วประเทศ) ด้วยโครงสร้าง
  // เขตบริการ/ชุมชนของเทศบาลเดียว ให้ตรงกับหน้าอื่นทั้งหมดในระบบ
  // population เดิมเป็นตัวเลขสมมติ — ยังไม่ใช้ (ซ่อนอัตราป่วยต่อแสนจนกว่าจะมีจำนวนประชากรจริง)
  var ZONES = [
    {
      id: "zone1",
      name: "เขตบริการ 1",
      population: 21000,
      communities: [
        { name: "ราชเดชดำรง", teamId: 1 },
        { name: "วัดพระแก้ว", teamId: 1 },
        { name: "ดอยทอง", teamId: 1 },
        { name: "น้ำลัด", teamId: 1 },
        { name: "ทวีรัตน์", teamId: 1 },
        { name: "เทิดพระเกียรติ", teamId: 1 },
        { name: "เกาะลอย", teamId: 1 },
        { name: "วัดใหม่หน้าค่าย", teamId: 5 },
        { name: "ป่างิ้ว", teamId: 5 },
        { name: "ฮ่องลี่", teamId: 5 },
        { name: "หนองเหียงสันโค้งสามัคคี", teamId: 5 },
        { name: "รั้วเหล็กเหนือ", teamId: 5 },
        { name: "รั้วเหล็กใต้", teamId: 5 },
        { name: "กองยาว", teamId: 5 }
      ]
    },
    {
      id: "zone2",
      name: "เขตบริการ 2",
      population: 24000,
      communities: [
        { name: "ร่องเสือเต้น", teamId: 2 },
        { name: "บ้านใหม่", teamId: 2 },
        { name: "สามัคคีมั่นคง", teamId: 2 },
        { name: "ป่าตึงริมกก", teamId: 2 },
        { name: "สันต้นเปา", teamId: 2 },
        { name: "สันตาลเหลือง", teamId: 2 },
        { name: "ฝั่งหมิ่น", teamId: 2 },
        { name: "ป่าแดง", teamId: 2 },
        { name: "เอื้ออาทรริมกก", teamId: 2 },
        { name: "แควหวาย", teamId: 5 },
        { name: "ริมน้ำกก", teamId: 5 },
        { name: "กกโท้งใต้", teamId: 5 },
        { name: "มุสลิมกกโท้ง", teamId: 5 },
        { name: "บ้านไร่", teamId: 5 },
        { name: "เกาะทอง", teamId: 5 },
        { name: "วังดิน", teamId: 5 }
      ]
    },
    {
      id: "zone3",
      name: "เขตบริการ 3",
      population: 23500,
      communities: [
        { name: "หน้าสนามกีฬาฯ", teamId: 5 },
        { name: "ร่องปลาค้าว", teamId: 3 },
        { name: "หนองบัว", teamId: 3 },
        { name: "สันติสุข", teamId: 3 },
        { name: "สันหนอง", teamId: 3 },
        { name: "ดอยสะเก็น", teamId: 3 },
        { name: "ศรีทรายมูล", teamId: 3 },
        { name: "สันสลี", teamId: 3 },
        { name: "สันป่าก๊อ", teamId: 3 },
        { name: "สันขี้เบ้า", teamId: 3 },
        { name: "สันคอกช้าง", teamId: 5 },
        { name: "สันกลาง", teamId: 5 },
        { name: "สันป่าหนาด", teamId: 5 },
        { name: "ศรีเกิด", teamId: 5 },
        { name: "เจ็ดยอด", teamId: 5 },
        { name: "สันสุด", teamId: 5 }
      ]
    },
    {
      id: "zone4",
      name: "เขตบริการ 4",
      population: 16000,
      communities: [
        { name: "หัวฝาย", teamId: 4 },
        { name: "หน้าศูนย์วิจัยพืชสวน", teamId: 4 },
        { name: "หนองปึ๋ง", teamId: 4 },
        { name: "ดอยเขาควาย", teamId: 5 },
        { name: "รอยพระพุทธบาท", teamId: 5 },
        { name: "ดอยพระบาท", teamId: 5 },
        { name: "แม่กรณ์", teamId: 5 },
        { name: "เด่นห้า", teamId: 5 },
        { name: "สันโค้งน้อย", teamId: 5 },
        { name: "สันโค้งหลวง", teamId: 5 },
        { name: "ประตูเชียงใหม่สามัคคี", teamId: 5 },
        { name: "ธารน้ำกรณ์", teamId: 5 },
        { name: "สันป่าก่อเหนือ", teamId: 5 },
        { name: "สันป่าก่อไทยใหญ่", teamId: 5 },
        { name: "ป่าตึง", teamId: 5 },
        { name: "สันเมืองเหล็ก", teamId: 5 },
        { name: "ป่าส้าน", teamId: 5 }
      ]
    }
  ];

  function teamLabel(teamId) {
    return "ทีมสอบสวนโรค เขต " + teamId;
  }


  /* ---------------------------------------------------------
     ข้อมูลจริงจากแท็บ "ทะเบียนผู้ป่วย" (Google Sheet) ผ่าน sheet-cases.js
     (event "aidsrp:cases-ready") — ผู้ใช้กำหนด 2026-12-10
     - นับเคสตาม "วันที่เริ่มป่วย" (ตรงกับเดือน/สัปดาห์ที่ในทะเบียน) ยกเว้น "รายใหม่วันนี้" นับตามวันที่รับแจ้ง/วันพบผู้ป่วย
     - เขตบริการของเคส: ชุมชน (ที่อยู่) ก่อน ถ้าที่อยู่นอกพื้นที่ใช้ชุมชน (ที่ทำงาน) — เหมือนการเลือกทีมสอบสวนโรค
     - "นอกพื้นที่" = ชุมชน (ที่อยู่) ไม่อยู่ใน 63 ชุมชนของเทศบาล
     - ระดับความเสี่ยงเขต: วิกฤต = มีกลุ่มเคส (≥2 ราย ห่างกัน ≤100 ม. เริ่มป่วยห่างกัน ≤14 วัน) ในช่วงที่เลือก,
       เฝ้าระวัง = มีเคส, ปกติ = ไม่มีเคส
     - อัตราป่วยต่อแสนประชากรซ่อนไว้จนกว่าจะมีจำนวนประชากรจริง
     --------------------------------------------------------- */
  var DENGUE_CODES = ["26", "27", "66"];
  var DX_LABEL = { "66": "DF (ไข้เดงกี)", "26": "DHF (ไข้เลือดออก)", "27": "DSS (ไข้เลือดออกช็อก)" };
  var DX_COLOR = { "66": "#8A9A5B", "26": "#C9A66B", "27": "#B5453A" };
  var AGE_BINS = [[0, 4], [5, 14], [15, 24], [25, 34], [35, 44], [45, 54], [55, 64], [65, 200]];
  var THAI_MONTHS_ABBR = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  var RISK_RANK = { success: 0, warning: 1, danger: 2 };
  var RISK_LABEL = { success: "ปกติ", warning: "เฝ้าระวัง", danger: "วิกฤต" };

  function normCommunity(s) { return String(s || "").replace(/ชุมชน/g, "").replace(/\s+/g, ""); }
  var COMMUNITY_INDEX = {};
  ZONES.forEach(function (z) {
    z.communities.forEach(function (c) { COMMUNITY_INDEX[normCommunity(c.name)] = { zoneId: z.id, zoneName: z.name, name: c.name, teamId: c.teamId }; });
  });
  function lookupCommunity(name) { return name ? COMMUNITY_INDEX[normCommunity(name)] || null : null; }

  function startOfDay(d) { var x = new Date(d.getTime()); x.setHours(0, 0, 0, 0); return x; }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function sameDay(a, b) { return a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }

  /* ---------- State ---------- */
  var data = { loaded: false, error: null, cases: [], excludedNoOnset: 0 };
  // range: 7/14/30 = วันล่าสุด, "custom" = ใช้ from/to (Date) ที่ผู้ใช้เลือกเอง
  var state = { disease: "all", zone: "all", range: 14, from: null, to: null, expandedZones: {} };

  // แถวทะเบียน -> เคสสำหรับ Dashboard
  function toDashCase(c) {
    var row = c.row || {};
    var home = lookupCommunity(c.community);
    var work = home ? null : lookupCommunity(row.workCommunity);
    var where = home || work;
    var age = parseInt(row.age, 10);
    var dengue = DENGUE_CODES.indexOf(String(c.diseaseId)) !== -1;
    return {
      caseId: c.caseId,
      onset: c.onset ? startOfDay(c.onset) : null,
      reported: c.found ? startOfDay(c.found) : null,
      diseaseKey: dengue ? "dengue" : "d" + c.diseaseId,
      diseaseName: dengue ? "ไข้เลือดออก" : (c.diseaseName || ("รหัสโรค " + c.diseaseId)),
      diseaseId: String(c.diseaseId || ""),
      inArea: !!home,
      zoneId: where ? where.zoneId : "",
      community: where ? where.name : "",
      teamId: where ? where.teamId : 0,
      gender: row.gender || "",
      age: isNaN(age) ? null : age,
      occupation: row.occupation || "",
      cause: row.causeText || "",
      clusterId: c.clusterId || null
    };
  }

  /* ---------- DOM refs ---------- */
  var els = {
    filterDisease: document.getElementById("filter-disease"),
    filterZone: document.getElementById("filter-zone"),
    filterRange: document.getElementById("filter-range"),
    btnReset: document.getElementById("btn-reset-filters"),
    dateRangeNote: document.getElementById("date-range-note"),
    loadStatus: document.getElementById("dashboard-load-status"),
    statNewTotal: document.getElementById("stat-new-total"),
    statNewOut: document.getElementById("stat-new-out"),
    statCumIn: document.getElementById("stat-cum-in"),
    statCumOut: document.getElementById("stat-cum-out"),
    statCumTotal: document.getElementById("stat-cum-total"),
    genderTableBody: document.getElementById("gender-table-body"),
    zoneGrid: document.getElementById("zone-grid"),
    zonePanelSubtitle: document.getElementById("zone-panel-subtitle"),
    zoneRiskSummary: document.getElementById("zone-risk-summary"),
    chartWrap: document.getElementById("chart-wrap"),
    chartPanelSubtitle: document.getElementById("chart-panel-subtitle"),
    weeklyChartWrap: document.getElementById("weekly-chart-wrap"),
    weeklyChartSubtitle: document.getElementById("weekly-chart-subtitle"),
    weeklyLegendPrior: document.getElementById("weekly-legend-prior"),
    weeklyLegendCurrent: document.getElementById("weekly-legend-current"),
    ageTableBody: document.getElementById("age-table-body"),
    ageOldest: document.getElementById("age-oldest"),
    ageMedian: document.getElementById("age-median"),
    ageYoungest: document.getElementById("age-youngest"),
    diagnosisPieWrap: document.getElementById("diagnosis-pie-wrap"),
    diagnosisPieNote: document.getElementById("diagnosis-pie-note"),
    diagnosisPieLegend: document.getElementById("diagnosis-pie-legend"),
    occupationTableBody: document.getElementById("occupation-table-body"),
    communityTableBody: document.getElementById("community-table-body"),
    serviceZoneTableBody: document.getElementById("service-zone-table-body"),
    outsideAreaTableBody: document.getElementById("outside-area-table-body"),
    alertList: document.getElementById("alert-list")
  };

  /* ---------- Formatting ---------- */
  function fmt(n) { return n.toLocaleString("th-TH"); }
  function fmt1(n) { return n.toLocaleString("th-TH", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function pct(n, total) { return total ? n / total * 100 : 0; }
  function escapeHtml(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function thaiDatePart(d) { return d.getDate() + " " + THAI_MONTHS_ABBR[d.getMonth()]; }
  function formatThaiDateRange(start, end) {
    var endBe = end.getFullYear() + 543, startBe = start.getFullYear() + 543;
    if (start.getMonth() === end.getMonth() && startBe === endBe) return start.getDate() + " – " + thaiDatePart(end) + " " + endBe;
    if (startBe === endBe) return thaiDatePart(start) + " – " + thaiDatePart(end) + " " + endBe;
    return thaiDatePart(start) + " " + startBe + " – " + thaiDatePart(end) + " " + endBe;
  }
  function emptyRow(cols, text) { return '<tr><td colspan="' + cols + '" class="table-empty-note">' + escapeHtml(text) + "</td></tr>"; }

  /* ---------- Filtering ---------- */
  function today() { return startOfDay(new Date()); }
  function isCustom() { return state.range === "custom" && state.from && state.to; }
  function rangeEnd() { return isCustom() ? state.to : today(); }
  function rangeStart() { return isCustom() ? state.from : addDays(today(), -(state.range - 1)); }
  function rangeDays() { return Math.round((rangeEnd() - rangeStart()) / 86400000) + 1; }
  function rangeText() { return isCustom() ? formatThaiDateRange(rangeStart(), rangeEnd()) : state.range + " วันล่าสุด"; }
  function parseYmd(v) { var m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function toYmd(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }

  function matchesDiseaseZone(c) {
    if (state.disease !== "all" && c.diseaseKey !== state.disease) return false;
    if (state.zone === "out") return !c.zoneId;
    if (state.zone !== "all" && c.zoneId !== state.zone) return false;
    return true;
  }
  // เคสในช่วงวันที่เลือก (ตามวันเริ่มป่วย)
  function inRange(c) { return c.onset && c.onset >= rangeStart() && c.onset <= rangeEnd(); }
  function rangeCases() { return data.cases.filter(function (c) { return matchesDiseaseZone(c) && inRange(c); }); }

  function countBy(list, keyFn) {
    var m = {};
    list.forEach(function (c) { var k = keyFn(c); m[k] = (m[k] || 0) + 1; });
    return m;
  }

  /* ---------- Filters ---------- */
  function populateFilters() {
    var diseases = [{ id: "all", name: "ทุกโรค (All Diseases)" }];
    var seen = {};
    data.cases.forEach(function (c) {
      if (seen[c.diseaseKey]) return;
      seen[c.diseaseKey] = true;
      diseases.push({ id: c.diseaseKey, name: c.diseaseName });
    });
    if (state.disease !== "all" && !seen[state.disease]) state.disease = "all";
    els.filterDisease.innerHTML = diseases.map(function (d) {
      return '<option value="' + escapeHtml(d.id) + '">' + escapeHtml(d.name) + "</option>";
    }).join("");
    els.filterDisease.value = state.disease;

    if (!els.filterZone.options.length) {
      els.filterZone.innerHTML = '<option value="all">ทุกเขตบริการ (All Zones)</option>' +
        ZONES.map(function (z) { return '<option value="' + z.id + '">' + escapeHtml(z.name) + "</option>"; }).join("") +
        '<option value="out">นอกพื้นที่ / ไม่ระบุชุมชน</option>';
    }
    els.filterZone.value = state.zone;
  }

  /* ---------- Renderers ---------- */
  function renderDateRangeNote() {
    els.dateRangeNote.textContent = "ช่วงข้อมูล: " + formatThaiDateRange(rangeStart(), rangeEnd()) + " (" + rangeDays() + " วัน ตามวันที่เริ่มป่วย)";
  }

  function renderLoadStatus() {
    if (!els.loadStatus) return;
    if (!data.loaded) { els.loadStatus.textContent = "กำลังโหลดข้อมูลจากทะเบียนผู้ป่วย (Google Sheet)..."; els.loadStatus.className = "body-secondary"; return; }
    if (data.error) { els.loadStatus.textContent = data.error; els.loadStatus.className = "body-secondary upload-ocr-status-error"; return; }
    els.loadStatus.textContent = "ข้อมูลจริงจากแท็บ \"ทะเบียนผู้ป่วย\" — ทั้งหมด " + fmt(data.cases.length) + " ราย" +
      (data.excludedNoOnset ? " (ไม่นับ " + fmt(data.excludedNoOnset) + " รายที่ยังไม่กรอกวันที่เริ่มป่วย)" : "");
    els.loadStatus.className = "body-secondary";
  }

  function renderStatTiles() {
    var base = data.cases.filter(matchesDiseaseZone);
    var newToday = base.filter(function (c) { return sameDay(c.reported, today()); });
    var cum = rangeCases();
    var cumIn = cum.filter(function (c) { return c.inArea; }).length;
    els.statNewTotal.textContent = fmt(newToday.length);
    els.statNewOut.textContent = fmt(newToday.filter(function (c) { return !c.inArea; }).length);
    els.statCumIn.textContent = fmt(cumIn);
    els.statCumOut.textContent = fmt(cum.length - cumIn);
    els.statCumTotal.textContent = fmt(cum.length);
  }

  function renderGenderTable() {
    var list = rangeCases();
    var by = countBy(list, function (c) { return c.gender || "ไม่ระบุ"; });
    var rows = ["ชาย", "หญิง"].concat(by["ไม่ระบุ"] ? ["ไม่ระบุ"] : []);
    var colors = { "ชาย": "var(--color-primary)", "หญิง": "var(--color-secondary)", "ไม่ระบุ": "var(--color-border)" };
    els.genderTableBody.innerHTML = rows.map(function (g) {
      var n = by[g] || 0, p = pct(n, list.length);
      return "<tr><td>" + g + "</td><td>" + fmt(n) + "</td><td>" + fmt1(p) + "%</td>" +
        '<td><div class="cluster-confidence-bar"><div class="cluster-confidence-fill" style="width:' + p + "%;background:" + colors[g] + '"></div></div></td></tr>';
    }).join("");
  }

  function zoneStats(zoneId) {
    var list = data.cases.filter(function (c) {
      return (state.disease === "all" || c.diseaseKey === state.disease) && c.zoneId === zoneId && inRange(c);
    });
    var clusters = {};
    list.forEach(function (c) { if (c.clusterId) clusters[c.clusterId] = true; });
    var nClusters = Object.keys(clusters).length;
    return { cases: list.length, clusters: nClusters, risk: nClusters ? "danger" : (list.length ? "warning" : "success") };
  }

  function renderZoneGrid() {
    var rangeLabel = rangeDays() + " วัน";
    els.zonePanelSubtitle.textContent = "เคสตามวันเริ่มป่วย ช่วง" + rangeText();
    els.zoneGrid.innerHTML = "";
    var shown = 0, worst = "success";
    ZONES.forEach(function (zone) {
      var s = zoneStats(zone.id);
      var isDimmed = state.zone !== "all" && state.zone !== zone.id;
      if (!isDimmed) { if (s.risk !== "success") shown++; if (RISK_RANK[s.risk] > RISK_RANK[worst]) worst = s.risk; }
      var isExpanded = !!state.expandedZones[zone.id];
      var listId = "zone-communities-" + zone.id;
      var cell = document.createElement("div");
      cell.className = "region-cell risk-" + s.risk + (isExpanded ? " expanded" : "");
      cell.dataset.zoneId = zone.id;
      if (isDimmed) cell.style.opacity = "0.35";
      var communityItemsHtml = zone.communities.map(function (c) {
        return '<div class="zone-community-item"><span class="zone-community-name">' + escapeHtml(c.name) + "</span>" +
          '<span class="badge badge-neutral">' + escapeHtml(teamLabel(c.teamId)) + "</span></div>";
      }).join("");
      cell.innerHTML =
        '<div class="region-cell-top"><span class="region-name">' + escapeHtml(zone.name) + '</span><span class="risk-dot risk-' + s.risk + '"></span></div>' +
        '<span class="region-cases">' + fmt(s.cases) + "</span>" +
        '<span class="region-cases-label">เคสใน ' + rangeLabel + (s.clusters ? " &middot; " + s.clusters + " กลุ่มเคส" : "") + " &middot; " + zone.communities.length + " ชุมชน</span>" +
        '<button type="button" class="zone-toggle-btn" aria-expanded="' + (isExpanded ? "true" : "false") + '" aria-controls="' + listId + '">' +
          '<span class="zone-toggle-label">' + (isExpanded ? "ซ่อนรายชื่อชุมชน" : "ดูรายชื่อชุมชน") + "</span>" +
          '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>' +
        "</button>" +
        '<div class="zone-community-list" id="' + listId + '"' + (isExpanded ? "" : " hidden") + ">" + communityItemsHtml + "</div>";
      els.zoneGrid.appendChild(cell);
    });
    var total = state.zone === "all" ? ZONES.length : (state.zone === "out" ? 0 : 1);
    els.zoneRiskSummary.textContent = total
      ? shown + " จาก " + total + " เขตบริการที่แสดงผลมีเคส · ระดับสูงสุด: " + RISK_LABEL[worst] + " (วิกฤต = พบกลุ่มเคสในช่วงที่เลือก)"
      : "กำลังดูเคสนอกพื้นที่ / ไม่ระบุชุมชน";
  }

  function onZoneGridClick(e) {
    var btn = e.target.closest(".zone-toggle-btn");
    if (!btn) return;
    var cell = btn.closest(".region-cell");
    var zoneId = cell.dataset.zoneId;
    var expanded = !state.expandedZones[zoneId];
    state.expandedZones[zoneId] = expanded;
    cell.querySelector(".zone-community-list").hidden = !expanded;
    btn.setAttribute("aria-expanded", expanded ? "true" : "false");
    btn.querySelector(".zone-toggle-label").textContent = expanded ? "ซ่อนรายชื่อชุมชน" : "ดูรายชื่อชุมชน";
    cell.classList.toggle("expanded", expanded);
  }

  function filterLabel() {
    var d = els.filterDisease.options[els.filterDisease.selectedIndex];
    var z = els.filterZone.options[els.filterZone.selectedIndex];
    return (d ? d.textContent : "ทุกโรค") + " · " + (z ? z.textContent : "ทุกเขตบริการ");
  }

  function renderChart() {
    els.chartPanelSubtitle.textContent = filterLabel() + " · " + rangeText() + " (ตามวันเริ่มป่วย)";
    var start = rangeStart();
    var data2 = [];
    for (var i = 0, n = rangeDays(); i < n; i++) data2.push(0);
    rangeCases().forEach(function (c) { data2[Math.round((c.onset - start) / 86400000)]++; });
    var movingAvg = data2.map(function (_, i) {
      var slice = data2.slice(Math.max(0, i - 2), i + 1);
      return slice.reduce(function (a, b) { return a + b; }, 0) / slice.length;
    });
    var width = Math.max(560, data2.length * 46), height = 260;
    var padTop = 20, padBottom = 34, padLeft = 40, padRight = 16;
    var chartW = width - padLeft - padRight, chartH = height - padTop - padBottom;
    var maxVal = Math.max.apply(null, data2.concat(movingAvg));
    var niceMax = maxVal <= 4 ? 4 : Math.ceil(maxVal * 1.15 / 4) * 4;
    var barSlot = chartW / data2.length, barWidth = Math.min(28, barSlot * 0.55);
    function xFor(i) { return padLeft + barSlot * i + barSlot / 2; }
    function yFor(v) { return padTop + chartH - (v / niceMax) * chartH; }
    var svg = ['<svg viewBox="0 0 ' + width + " " + height + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="กราฟจำนวนผู้ป่วยรายวัน">'];
    for (var s = 0; s <= 4; s++) {
      var val = (niceMax / 4) * s, y = yFor(val);
      svg.push('<line x1="' + padLeft + '" y1="' + y + '" x2="' + (width - padRight) + '" y2="' + y + '" stroke="#DCD3C4" stroke-width="1"></line>');
      svg.push('<text x="' + (padLeft - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="#6E6355" font-family="Inter, system-ui, sans-serif">' + val + "</text>");
    }
    data2.forEach(function (v, i) {
      if (!v) return;
      var y = yFor(v);
      svg.push('<rect x="' + (xFor(i) - barWidth / 2) + '" y="' + y + '" width="' + barWidth + '" height="' + (padTop + chartH - y) + '" rx="3" fill="#8A9A5B" fill-opacity="0.85"><title>' + v + " ราย</title></rect>");
    });
    svg.push('<polyline points="' + movingAvg.map(function (v, i) { return xFor(i) + "," + yFor(v); }).join(" ") + '" fill="none" stroke="#C9A66B" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></polyline>');
    var labelEvery = Math.max(1, Math.ceil(data2.length / 12));
    data2.forEach(function (v, i) {
      if (i % labelEvery !== 0 && i !== data2.length - 1) return;
      var d = addDays(start, i);
      var label = sameDay(d, today()) ? "วันนี้" : d.getDate() + " " + THAI_MONTHS_ABBR[d.getMonth()];
      svg.push('<text x="' + xFor(i) + '" y="' + (height - 10) + '" text-anchor="middle" font-size="11" fill="#6E6355" font-family="Inter, system-ui, sans-serif">' + label + "</text>");
    });
    svg.push("</svg>");
    els.chartWrap.innerHTML = svg.join("");
  }

  // สัปดาห์ที่ (สัปดาห์ระบาดวิทยา) จาก register-fields.js — ถ้าไม่มีใช้สัปดาห์นับจาก 1 ม.ค.
  function epiWeekOf(d) {
    var REG = window.AidsrpRegister;
    if (REG && REG.epiWeek) { var w = parseInt(REG.epiWeek(d), 10); if (w) return w; }
    return Math.floor((d - new Date(d.getFullYear(), 0, 1)) / (7 * 86400000)) + 1;
  }

  function renderWeeklyChart() {
    var year = today().getFullYear();
    var beYear = year + 543;
    var current = [], prior = [];
    for (var i = 0; i < 53; i++) { current.push(0); prior.push(0); }
    data.cases.filter(matchesDiseaseZone).forEach(function (c) {
      if (!c.onset) return;
      var w = Math.min(53, epiWeekOf(c.onset)) - 1;
      if (c.onset.getFullYear() === year && c.onset <= today()) current[w]++;
      else if (c.onset.getFullYear() === year - 1) prior[w]++;
    });
    var thisWeek = epiWeekOf(today());
    current = current.slice(0, thisWeek);
    var priorTotal = prior.reduce(function (a, b) { return a + b; }, 0);
    els.weeklyChartSubtitle.textContent = filterLabel() + " · รายสัปดาห์ (ตามวันเริ่มป่วย)";
    els.weeklyLegendCurrent.textContent = "ปี " + beYear + " (ถึงสัปดาห์ที่ " + thisWeek + ")";
    els.weeklyLegendPrior.textContent = "ปี " + (beYear - 1) + (priorTotal ? "" : " (ไม่มีข้อมูลในทะเบียน)");

    var WEEKS = 53, width = Math.max(720, WEEKS * 14), height = 240;
    var padTop = 20, padBottom = 30, padLeft = 40, padRight = 16;
    var chartW = width - padLeft - padRight, chartH = height - padTop - padBottom;
    var maxVal = Math.max.apply(null, current.concat(prior));
    var niceMax = maxVal <= 4 ? 4 : Math.ceil(maxVal * 1.15 / 4) * 4;
    function xFor(i) { return padLeft + (chartW / (WEEKS - 1)) * i; }
    function yFor(v) { return padTop + chartH - (v / niceMax) * chartH; }
    var svg = ['<svg viewBox="0 0 ' + width + " " + height + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="กราฟจำนวนผู้ป่วยรายสัปดาห์เทียบปีก่อน">'];
    for (var s = 0; s <= 4; s++) {
      var val = (niceMax / 4) * s, y = yFor(val);
      svg.push('<line x1="' + padLeft + '" y1="' + y + '" x2="' + (width - padRight) + '" y2="' + y + '" stroke="#DCD3C4" stroke-width="1"></line>');
      svg.push('<text x="' + (padLeft - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="#6E6355" font-family="Inter, system-ui, sans-serif">' + val + "</text>");
    }
    if (priorTotal) svg.push('<polyline points="' + prior.map(function (v, i) { return xFor(i) + "," + yFor(v); }).join(" ") + '" fill="none" stroke="#8A9A5B" stroke-opacity="0.55" stroke-width="2" stroke-linejoin="round"></polyline>');
    svg.push('<polyline points="' + current.map(function (v, i) { return xFor(i) + "," + yFor(v); }).join(" ") + '" fill="none" stroke="#7A6A53" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></polyline>');
    current.forEach(function (v, i) { if (v) svg.push('<circle cx="' + xFor(i) + '" cy="' + yFor(v) + '" r="3" fill="#7A6A53"><title>สัปดาห์ที่ ' + (i + 1) + ": " + v + " ราย</title></circle>"); });
    var lastMonth = -1;
    for (var w = 1; w <= WEEKS; w++) {
      var m = Math.min(11, Math.floor((w - 1) / WEEKS * 12));
      if (m !== lastMonth) {
        lastMonth = m;
        svg.push('<text x="' + xFor(w - 1) + '" y="' + (height - 10) + '" text-anchor="middle" font-size="11" fill="#6E6355" font-family="Inter, system-ui, sans-serif">' + THAI_MONTHS_ABBR[m] + "</text>");
      }
    }
    svg.push("</svg>");
    els.weeklyChartWrap.innerHTML = svg.join("");
  }

  function binLabel(b) {
    if (b[1] >= 200) return b[0] + " ปีขึ้นไป";
    return (b[0] < 10 ? "0" + b[0] : b[0]) + "-" + b[1] + " ปี";
  }

  function renderAgeSection() {
    var list = rangeCases();
    var ages = list.map(function (c) { return c.age; }).filter(function (a) { return a !== null; }).sort(function (a, b) { return a - b; });
    var unknown = list.length - ages.length;
    var rows = AGE_BINS.map(function (b) {
      var n = ages.filter(function (a) { return a >= b[0] && a <= b[1]; }).length;
      return "<tr><td>" + binLabel(b) + "</td><td>" + fmt(n) + "</td><td>" + fmt1(pct(n, list.length)) + "%</td></tr>";
    });
    if (unknown) rows.push("<tr><td>ไม่ระบุอายุ</td><td>" + fmt(unknown) + "</td><td>" + fmt1(pct(unknown, list.length)) + "%</td></tr>");
    els.ageTableBody.innerHTML = rows.join("");
    if (!ages.length) { els.ageOldest.textContent = els.ageMedian.textContent = els.ageYoungest.textContent = "-"; return; }
    var mid = ages.length / 2;
    var median = ages.length % 2 ? ages[Math.floor(mid)] : (ages[mid - 1] + ages[mid]) / 2;
    els.ageOldest.textContent = ages[ages.length - 1] + " ปี";
    els.ageMedian.textContent = (median % 1 ? fmt1(median) : median) + " ปี";
    els.ageYoungest.textContent = ages[0] + " ปี";
  }

  function buildDonutSvg(segments, centerLabel) {
    var total = segments.reduce(function (a, s) { return a + s.value; }, 0) || 1;
    var r = 54, cx = 66, cy = 66, sw = 24, circ = 2 * Math.PI * r, acc = 0;
    var parts = ['<svg width="132" height="132" viewBox="0 0 132 132" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="สัดส่วนการวินิจฉัย DF/DHF/DSS">',
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#DCD3C4" stroke-width="' + sw + '"></circle>'];
    segments.forEach(function (seg) {
      if (!seg.value) return;
      var dash = seg.value / total * circ;
      parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + seg.color + '" stroke-width="' + sw +
        '" stroke-dasharray="' + dash + " " + circ + '" stroke-dashoffset="' + (-acc) + '" transform="rotate(-90 ' + cx + " " + cy + ')"></circle>');
      acc += dash;
    });
    parts.push('<text x="' + cx + '" y="' + (cy + 5) + '" text-anchor="middle" font-size="16" font-weight="700" fill="#33291F" font-family="Inter, system-ui, sans-serif">' + centerLabel + "</text></svg>");
    return parts.join("");
  }

  function renderDiagnosisPie() {
    var show = state.disease === "all" || state.disease === "dengue";
    var list = rangeCases().filter(function (c) { return c.diseaseKey === "dengue"; });
    els.diagnosisPieWrap.hidden = !show;
    els.diagnosisPieLegend.hidden = !show;
    els.diagnosisPieNote.hidden = show;
    if (!show) return;
    var by = countBy(list, function (c) { return c.diseaseId; });
    var codes = ["66", "26", "27"];
    els.diagnosisPieWrap.innerHTML = buildDonutSvg(codes.map(function (k) { return { value: by[k] || 0, color: DX_COLOR[k] }; }), fmt(list.length));
    els.diagnosisPieLegend.innerHTML = codes.map(function (k) {
      var n = by[k] || 0;
      return '<div class="pie-legend-item"><span class="pie-legend-swatch" style="background:' + DX_COLOR[k] + '"></span>' +
        DX_LABEL[k] + " — " + fmt(n) + " ราย (" + fmt1(pct(n, list.length)) + "%)</div>";
    }).join("");
  }

  function renderCountTable(tbody, list, keyFn, emptyLabel) {
    var by = countBy(list, keyFn);
    var keys = Object.keys(by).sort(function (a, b) { return by[b] - by[a] || a.localeCompare(b, "th"); });
    if (!keys.length) { tbody.innerHTML = emptyRow(3, emptyLabel); return; }
    tbody.innerHTML = keys.map(function (k) {
      return "<tr><td>" + escapeHtml(k) + "</td><td>" + fmt(by[k]) + "</td><td>" + fmt1(pct(by[k], list.length)) + "%</td></tr>";
    }).join("");
  }

  function renderOccupationTable() {
    renderCountTable(els.occupationTableBody, rangeCases(), function (c) { return c.occupation || "ไม่ระบุ"; }, "ไม่มีเคสในช่วงที่เลือก");
  }

  function renderCommunityTable() {
    var list = rangeCases();
    var by = {};
    list.forEach(function (c) {
      var key = c.community || "";
      if (!by[key]) by[key] = { name: c.community || "นอกพื้นที่ / ไม่ระบุชุมชน", zoneId: c.zoneId, teamId: c.teamId, cases: 0 };
      by[key].cases++;
    });
    var top = Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (a, b) { return b.cases - a.cases || a.name.localeCompare(b.name, "th"); }).slice(0, 8);
    if (!top.length) { els.communityTableBody.innerHTML = emptyRow(6, "ไม่มีเคสในช่วงที่เลือก"); return; }
    var zoneName = {};
    ZONES.forEach(function (z) { zoneName[z.id] = z.name; });
    els.communityTableBody.innerHTML = top.map(function (c, i) {
      return "<tr><td>" + (i + 1) + "</td><td>" + escapeHtml(c.name) + "</td><td>" + escapeHtml(zoneName[c.zoneId] || "-") + "</td>" +
        "<td>" + (c.teamId ? '<span class="badge badge-neutral">' + escapeHtml(teamLabel(c.teamId)) + "</span>" : "-") + "</td>" +
        "<td>" + fmt(c.cases) + "</td><td>" + fmt1(pct(c.cases, list.length)) + "%</td></tr>";
    }).join("");
  }

  function renderServiceZoneTable() {
    var list = rangeCases();
    var rows = ZONES.map(function (z) {
      return { name: z.name, cases: list.filter(function (c) { return c.zoneId === z.id; }).length };
    });
    var out = list.filter(function (c) { return !c.zoneId; }).length;
    if (out) rows.push({ name: "นอกพื้นที่ / ไม่ระบุชุมชน", cases: out });
    rows.sort(function (a, b) { return b.cases - a.cases; });
    els.serviceZoneTableBody.innerHTML = rows.map(function (r) {
      return "<tr><td>" + escapeHtml(r.name) + "</td><td>" + fmt(r.cases) + "</td><td>" + fmt1(pct(r.cases, list.length)) + "%</td></tr>";
    }).join("");
  }

  function renderOutsideAreaTable() {
    renderCountTable(els.outsideAreaTableBody, rangeCases(), function (c) { return c.cause || "ไม่ระบุ"; }, "ไม่มีเคสในช่วงที่เลือก");
  }

  // การแจ้งเตือน = กลุ่มเคสที่พบในช่วงที่เลือก (จากการจัดกลุ่มอัตโนมัติ) + เคสรายใหม่วันนี้
  function renderAlerts() {
    var list = rangeCases();
    var groups = {};
    list.forEach(function (c) { if (c.clusterId) (groups[c.clusterId] = groups[c.clusterId] || []).push(c); });
    var items = Object.keys(groups).map(function (id) {
      var members = groups[id];
      var last = members.reduce(function (m, c) { return c.onset > m ? c.onset : m; }, members[0].onset);
      var zones = {};
      members.forEach(function (c) { if (c.community) zones[c.community] = true; });
      return { severity: "danger", title: members[0].diseaseName, badge: "กลุ่มเคส",
        message: "พบกลุ่มเคส " + members.length + " ราย บ้านห่างกันไม่เกิน 100 ม. เริ่มป่วยห่างกันไม่เกิน 14 วัน",
        where: Object.keys(zones).length ? "ชุมชน" + Object.keys(zones).join(", ") : "นอกพื้นที่ / ไม่ระบุชุมชน", date: last };
    });
    data.cases.filter(function (c) { return matchesDiseaseZone(c) && sameDay(c.reported, today()); }).forEach(function (c) {
      items.push({ severity: "warning", title: c.diseaseName, badge: "รายใหม่วันนี้",
        message: "รับแจ้งผู้ป่วยรายใหม่" + (c.inArea ? "" : " (ที่อยู่นอกพื้นที่)"),
        where: c.community ? "ชุมชน" + c.community : "นอกพื้นที่ / ไม่ระบุชุมชน", date: c.reported });
    });
    items.sort(function (a, b) { return b.date - a.date; });
    if (!items.length) {
      els.alertList.innerHTML = '<div class="empty-state">ไม่พบกลุ่มเคสหรือผู้ป่วยรายใหม่วันนี้ตามตัวกรองที่เลือก</div>';
      return;
    }
    els.alertList.innerHTML = items.map(function (a) {
      var iconPath = a.severity === "danger"
        ? '<path d="M12 9v4M12 17h.01"></path><path d="M10.3 3.9 2.5 17a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"></path>'
        : '<path d="M12 8v5M12 17h.01"></path><circle cx="12" cy="12" r="9"></circle>';
      return '<div class="alert-item"><div class="alert-icon badge-' + a.severity + '">' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + iconPath + "</svg></div>" +
        '<div class="alert-body"><div class="alert-top-row"><span class="alert-title">' + escapeHtml(a.title) + "</span>" +
          '<span class="badge badge-' + a.severity + '">' + a.badge + "</span></div>" +
          '<p class="body-secondary" style="font-size:14px;color:var(--color-text-primary)">' + escapeHtml(a.message) + "</p>" +
          '<div class="alert-meta"><span>' + escapeHtml(a.where) + "</span><span>" + thaiDatePart(a.date) + " " + (a.date.getFullYear() + 543) + "</span></div>" +
        "</div></div>";
    }).join("");
  }

  function renderAll() {
    renderLoadStatus();
    renderDateRangeNote();
    renderStatTiles();
    renderGenderTable();
    renderZoneGrid();
    renderChart();
    renderWeeklyChart();
    renderAgeSection();
    renderDiagnosisPie();
    renderOccupationTable();
    renderCommunityTable();
    renderServiceZoneTable();
    renderOutsideAreaTable();
    renderAlerts();
  }

  function onCasesReady(detail) {
    data.loaded = true;
    data.error = detail.error || null;
    data.cases = (detail.cases || []).map(toDashCase);
    data.excludedNoOnset = detail.excludedNoOnset || 0;
    populateFilters();
    renderAll();
  }

  function init() {
    populateFilters();
    els.filterRange.value = String(state.range);
    var fromEl = document.getElementById("filter-from"), toEl = document.getElementById("filter-to");
    var customEl = document.getElementById("filter-custom-range"), rangeErr = document.getElementById("filter-range-error");
    // ช่วงกำหนดเอง: ค่าเริ่มต้น = 30 วันล่าสุด, ไม่ให้เลือกเกินวันนี้, วันเริ่มต้องไม่หลังวันสิ้นสุด
    function applyCustom() {
      var f = parseYmd(fromEl.value), t = parseYmd(toEl.value);
      if (!f || !t) { rangeErr.textContent = "เลือกวันที่เริ่มและวันที่สิ้นสุด"; return; }
      if (f > t) { rangeErr.textContent = "วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด"; return; }
      rangeErr.textContent = "";
      state.from = f; state.to = t;
      renderAll();
    }
    function showCustom(on) { customEl.hidden = !on; customEl.style.display = on ? "" : "none"; }
    fromEl.max = toEl.max = toYmd(today());
    fromEl.addEventListener("change", applyCustom);
    toEl.addEventListener("change", applyCustom);
    els.filterDisease.addEventListener("change", function () { state.disease = els.filterDisease.value; renderAll(); });
    els.filterZone.addEventListener("change", function () { state.zone = els.filterZone.value; renderAll(); });
    els.filterRange.addEventListener("change", function () {
      if (els.filterRange.value === "custom") {
        state.range = "custom";
        if (!fromEl.value || !toEl.value) { toEl.value = toYmd(today()); fromEl.value = toYmd(addDays(today(), -29)); }
        showCustom(true);
        applyCustom();
        return;
      }
      state.range = parseInt(els.filterRange.value, 10);
      showCustom(false);
      renderAll();
    });
    els.btnReset.addEventListener("click", function () {
      state.disease = "all"; state.zone = "all"; state.range = 14; state.from = state.to = null;
      fromEl.value = toEl.value = ""; rangeErr.textContent = ""; showCustom(false);
      els.filterDisease.value = state.disease; els.filterZone.value = state.zone; els.filterRange.value = String(state.range);
      renderAll();
    });
    els.zoneGrid.addEventListener("click", onZoneGridClick);
    document.addEventListener("aidsrp:cases-loading", function () { data.loaded = false; renderLoadStatus(); });
    document.addEventListener("aidsrp:cases-ready", function (e) { onCasesReady(e.detail || {}); });
    renderAll();
    if (window.AidsrpCases && window.AidsrpCases.last) onCasesReady(window.AidsrpCases.last);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
