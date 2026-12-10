/* =========================================================
   AI Disease Surveillance & Response Platform
   Control Plan — mock approval-request drafting / control workplan
   drafting (separate script: own DOM/state, no cross-page import;
   area names are kept consistent with case-analysis.js/case-intake.js
   mock data but not read from their live state, per BUILD-PLAN.md
   assumption for รอบ 4)

   รอบ 10 (2026-08-20): the workplan schedule table now has one row
   per currently-selected (area+location) pool item (not a fixed set
   of 4 team rows), with a user-editable team <select> per row (any
   team can be assigned to any number of rows). Rows are grouped by
   assigned team (1->4) first, then sorted soonest->latest by date+
   time within the same team. See getOrCreateWorkplanEntry(),
   getSortedWorkplanRows(), sortWorkplanRows() below.

   รอบ 12 (2026-08-20): each area/mock case now has a patientName
   (shown in the area-selection checklist) and a caseFoundDate
   ("Day 0" anchor). The workplan row date is no longer a free-form
   day/month/ปี(พ.ศ.) select trio — it's a single Day 0/1/7 <select>
   (dayOffset) added to the row's area.caseFoundDate, per the
   standard dengue vector-control spraying schedule. Also added:
   a "พิมพ์เป็น PDF" button (window.print(), shown once the approval
   request has been sent) and the two panels' HTML order in
   control-plan.html was swapped (workplan panel first).

   รอบ 13 (2026-08-21): the patient's name is now each case's primary
   heading everywhere (area-selection card, workplan table, approval
   document); the old "select home AND/OR work via checkbox" model
   (selectedKeys) is gone — every case is always in the plan, and each
   case's card instead has a 2-button tab pair to pick exactly ONE
   active location ("ชุมชน (ที่อยู่)" | "ชุมชน (ที่ทำงาน)") at a time,
   tracked in activeLocTypeByAreaId. Home locations gained real
   editable address/houseNo text inputs (previously just a static
   "ที่อยู่ (บ้าน)" label); work locations' name field is now editable
   too (previously static mock text). See getSelectedPool(),
   buildAreaGroup()/buildAreaFieldsHtml() below.

   รอบ 16 (2026-08-21): a case can now have BOTH locations active at
   once (some cases need vector control at home AND at work/school).
   activeLocTypeByAreaId (single string per case) was replaced with
   activeLocTypesByAreaId (array of 1-2 strings per case); the same
   2 tab buttons now toggle membership in that array instead of
   exclusive-selecting, and buildAreaGroup() renders one labeled
   field block per active location when there are 2. getSelectedPool()
   now returns one pool item per active location (so a case with both
   active contributes 2 items, e.g. keys "1-home" and "1-work").

   รอบ 17 (2026-08-21): the workplan schedule table gained a "สถานะ
   พ่นแล้ว" Day 0/1/7 checkbox group per row (state: sprayDoneByKey,
   keyed by the same pool-item `key` as workplanEntryByKey — so a
   case's home and work locations track spraying completion
   independently). Rows fully done (all 3 days checked) are filtered
   out of both the rendered table and buildWorkplanSheets() — see
   isSprayFullyDone(), renderWorkplanSchedule() below. This only
   affects the workplan schedule table, not the approval-request
   area-selection list/mini-map.

   รอบ 18 (2026-08-21): each AREAS[i] now has a mock sourceFile
   filename (fresh mock, same naming convention as case-intake.js's
   CASES[].fileName but not read from that page's live state — see
   the AREAS comment below). A ".file-link" (reusing case-intake.js's
   .file-link CSS class + ICON_FILE SVG markup, copied into this file
   as its own ICON_FILE constant — no cross-file import) is rendered
   once per case, right after the patientName heading, in
   buildAreaGroup() only (not in the workplan table or mini-map, per
   BUILD-PLAN.md รอบ 18 scope). Clicking it just preventDefault()s,
   same mock behaviour as case-intake.js.
   ========================================================= */
(function () {
  "use strict";

  /* ---------------------------------------------------------
     Mock areas eligible for chemical spraying / vector control —
     names/context align with the confirmed clusters in
     case-analysis.js (ต.หนองบัว, ต.บ้านเป็ด) and the dengue case
     seeded in case-intake.js (ต.เกาะแก้ว), kept as a fresh mock
     dataset here rather than importing cross-page state.

     รอบ 9 (2026-08-20): each area now has 2 selectable locations —
     "home" (ที่อยู่/บ้านผู้ป่วย) and "work" (สถานที่ทำงาน/เรียน) —
     each with its own fictional coordinate (lat/lng inside the stated
     area, not a real household — shown on the OpenStreetMap mini-map) and
     baseHouseholdsAt100m: a mock household-density figure at a
     100m radius, used to scale the "households affected" number
     as (radius/100)^2 when the user picks a wider radius. Home
     locations' baseHouseholdsAt100m is back-calculated so that,
     at each area's original default radius, the household count
     matches the figure hardcoded before this round (86/54/40/48).

     รอบ 18 (2026-08-21): each area also has a `sourceFile` — a fresh
     mock original-document filename (PDF/JPEG scan from the
     hospital), named with the same convention as case-intake.js's
     CASES[].fileName ("{หน่วยงาน}_{บริบท}_{เลข}.{pdf|jpg}"). This is
     a brand-new mock value per BUILD-PLAN.md รอบ 18 — it is NOT
     matched 1:1 against any CASES[] entry in case-intake.js (patient
     names/areas across the two files were never designed to line up
     — see the file-level comment above); it just gives each case
     here a plausible "ไฟล์ต้นฉบับ" link for UX continuity.
     --------------------------------------------------------- */
  // Mock "Day 0" anchor (วันพบเคส) per area, used by the workplan
  // schedule's Day 0/1/7 <select> (รอบ 12) — a fixed number of days
  // before "today" (varied per area for realism), normalized to
  // midnight so date-only arithmetic (+0/+1/+7 days) stays exact.
  function daysAgo(n) {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d;
  }

  /* ---------------------------------------------------------
     เคสจริงจากชีตทะเบียนผู้ป่วย — sheet-cases.js โหลด/จัดกลุ่มแล้วส่งมาทาง
     "aidsrp:cases-ready" (applyCases() ด้านล่างแปลงเป็น AREAS)
     หนึ่งเคส = หนึ่ง area, ตำแหน่ง "home" จากพิกัด/ที่อยู่บ้าน, "work" มีเมื่อทะเบียนมี
     สถานที่ทำงาน/เรียนหรือพิกัดที่ทำงาน — ค่าที่เลือกในหน้า (ตำแหน่งที่ใช้, รัศมี, ชนิดน้ำมัน,
     ทีม/วัน/เวลา, พ่นแล้ว Day 0/1/7) บันทึกลงแท็บ "แผนควบคุมโรค" (key = Case ID:ตำแหน่ง)
     --------------------------------------------------------- */
  var AREAS = [];
  var loadInfo = { loading: true, error: null, windowDays: 28 };
  // จำนวนหลังคาเรือนต่อรัศมี 100 ม. (ค่าประมาณคงที่ — ทะเบียนยังไม่มีข้อมูลความหนาแน่นบ้านจริง)
  var HOUSEHOLDS_PER_100M_ESTIMATE = 40;

  var RADIUS_OPTIONS = [100, 150, 200];

  // BUILD-PLAN.md รอบ 23: fuel/chemical type per (area+location) — matches
  // DATA-MODEL.md enum(gasoline, diesel, lubricant, chemical, other) for
  // APPROVAL_REQUEST_CASE.fuel_type. Rendered as one <select> per location
  // field block (see buildAreaFieldsHtml()), aggregated into the ☑/☐
  // checkboxes of buildApprovalText() below.
  var FUEL_TYPE_OPTIONS = [
    { value: "gasoline", label: "น้ำมันเบนซิน/แก๊สโซฮอล์" },
    { value: "diesel", label: "น้ำมันดีเซล" },
    { value: "lubricant", label: "น้ำมันหล่อลื่น" },
    { value: "chemical", label: "น้ำยาเคมี" },
    { value: "other", label: "อื่นๆ" }
  ];

  // รอบ 13 (2026-08-21): every mock case is always part of the plan now —
  // there is no more include/exclude selection. Instead each case (area)
  // has an active-location "tab" set — "home" (ที่อยู่/บ้าน) and/or "work"
  // (สถานที่ทำงาน/เรียน) — defaulting to just "home" to match the previous
  // default preselect.
  //
  // รอบ 16 (2026-08-21): a case can have BOTH locations active at once (it
  // used to be exactly one, exclusive) — so this is now an array of 1-2
  // location-type strings per case, not a single string. getSelectedPool()
  // below returns one pool item per active location, so it can return more
  // than AREAS.length items when any case has 2 active locations. Order is
  // normalized via LOC_TYPE_ORDER (home always listed/rendered before work)
  // regardless of which tab the user toggled on first.
  var LOC_TYPE_ORDER = ["home", "work"];
  var activeLocTypesByAreaId = {};

  // radius chosen per (area+location) key — lazily defaulted from
  // location.defaultRadius the first time a key is read.
  var radiusByKey = {};

  // BUILD-PLAN.md รอบ 23: fuel/chemical type chosen per (area+location)
  // key — same lazy-default caching pattern as radiusByKey above, keyed
  // by the same getLocationKey() string, so a location's chosen type
  // survives toggling its tab off/on and page re-renders. Matches the
  // DATA-MODEL.md enum(gasoline, diesel, lubricant, chemical, other) for
  // APPROVAL_REQUEST_CASE.fuel_type; default "diesel" per BUILD-PLAN.md
  // assumption (ensures the pool always has >=1 type selected).
  var fuelTypeByKey = {};

  function getFuelTypeForKey(key) {
    if (fuelTypeByKey[key] === undefined) fuelTypeByKey[key] = "diesel";
    return fuelTypeByKey[key];
  }

  function getAreaById(id) {
    for (var i = 0; i < AREAS.length; i++) {
      if (AREAS[i].id === id) return AREAS[i];
    }
    return null;
  }

  function getLocationKey(areaId, locType) {
    return areaId + "-" + locType;
  }

  function findLocation(areaId, locType) {
    var area = getAreaById(areaId);
    if (!area) return null;
    for (var i = 0; i < area.locations.length; i++) {
      if (area.locations[i].type === locType) return area.locations[i];
    }
    return null;
  }

  function getRadiusForKey(key, loc) {
    if (radiusByKey[key] === undefined) radiusByKey[key] = loc.defaultRadius || 100;
    return radiusByKey[key];
  }

  function computeHouseholds(loc, radius) {
    return Math.round(loc.baseHouseholdsAt100m * Math.pow(radius / 100, 2));
  }

  /* ---------------------------------------------------------
     Pool of every case's currently-active location(s) (home and/or
     work, per activeLocTypesByAreaId), each with the radius/household
     figures resolved from current state. At least AREAS.length items
     (one per case) — more when a case has both locations active
     (รอบ 16) — there is no more empty-selection state. Shared by both
     the approval-draft panel and the workplan schedule table below.
     --------------------------------------------------------- */
  function getSelectedPool() {
    var pool = [];
    AREAS.forEach(function (area) {
      var activeTypes = activeLocTypesByAreaId[area.id] || ["home"];
      LOC_TYPE_ORDER.filter(function (t) { return activeTypes.indexOf(t) !== -1; }).forEach(function (locType) {
        var loc = findLocation(area.id, locType);
        if (!loc) return;
        var key = getLocationKey(area.id, loc.type);
        var radius = getRadiusForKey(key, loc);
        pool.push({
          key: key,
          area: area,
          loc: loc,
          radius: radius,
          households: computeHouseholds(loc, radius),
          fuelType: getFuelTypeForKey(key)
        });
      });
    });
    return pool;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // รอบ 13: home locations now describe the real editable address+house
  // number fields instead of the generic "ที่อยู่ (บ้าน)" label; work
  // locations still describe the editable "name" field.
  function locDescriptor(loc) {
    var where = loc.type === "home"
      ? ("ที่อยู่: " + loc.address + (loc.houseNo ? " เลขที่ " + loc.houseNo : ""))
      : ("ที่ทำงาน/เรียน: " + loc.name);
    return (loc.community ? "ชุมชน" + loc.community + " · " : "") + where;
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

  function formatThaiDate(date) {
    var d = date.getDate();
    var m = THAI_MONTHS[date.getMonth()];
    var y = date.getFullYear() + 543;
    return d + " " + m + " " + y;
  }

  // Format the Thai date for a workplan row's "Day 0/1/7" <select>
  // (รอบ 12) — the row no longer stores its own day/month/year; the
  // actual calendar date is derived from the row's area.caseFoundDate
  // (mock "วันพบเคส") plus the chosen dayOffset (0, 1, or 7 days).
  /* ---------------------------------------------------------
     วันพ่นที่ถูกเลื่อน (เผื่อเลื่อนกำหนด) — เก็บที่ Worker ที่เดียวร่วมกับคิวแจ้ง อสม. ในหน้า ASM Coordination
     (asm-sync.js) ปกติใช้ค่าเดิม วันพบเคส + Day; เลื่อนได้เฉพาะ Day 1 / Day 7 ของเคสไข้เลือดออก
     sprayDateOverrides[planKey] = { 1: "YYYY-MM-DD", 7: "YYYY-MM-DD" }
     --------------------------------------------------------- */
  var sprayDateOverrides = {};
  var editingDateKey = null; // poolItem.key ของแถวที่เปิดตัวเลือกวันอยู่

  function planKeyOf(poolItem) {
    return poolItem.area.caseId + ":" + poolItem.loc.type;
  }

  function parseYMD(s) {
    var p = String(s).split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }

  function canMoveSprayDate(poolItem, dayOffset) {
    return (dayOffset === "1" || dayOffset === "7") && ASM_SPRAY_DISEASES.indexOf(poolItem.area.diseaseId) !== -1;
  }

  // วันพ่นจริงของแถว (Date, เที่ยงคืน) — ใช้แทน วันพบเคส + dayOffset ทุกจุด
  function rowSprayDate(poolItem, dayOffset) {
    var o = sprayDateOverrides[planKeyOf(poolItem)];
    if (o && o[dayOffset]) return parseYMD(o[dayOffset]);
    var base = poolItem.area.caseFoundDate;
    return new Date(base.getFullYear(), base.getMonth(), base.getDate() + parseInt(dayOffset, 10));
  }

  function isSprayDateMoved(poolItem, dayOffset) {
    var o = sprayDateOverrides[planKeyOf(poolItem)];
    return !!(o && o[dayOffset]);
  }

  function formatThaiDateFromOffset(caseFoundDate, dayOffset) {
    var offset = parseInt(dayOffset, 10);
    var d = new Date(caseFoundDate.getFullYear(), caseFoundDate.getMonth(), caseFoundDate.getDate() + offset);
    return formatThaiDate(d);
  }

  /* ---------------------------------------------------------
     รอบ 14: workplan date filter — lets the user pick a single
     calendar date and see which rows' computed Day 0/1/7 date falls
     on it. All helpers below only compare year/month/day (never the
     row's hour/minute).

     รอบ 15: the filter's input changed from a native <input
     type="date"> to a วัน/เดือน/ปี พ.ศ. <select> trio (#workplan-
     date-filter-day/-month/-year — see els below), since the native
     picker rendered/accepted dates per browser/OS locale, not
     guaranteed Thai. Because a <select> always has *some* option
     selected (unlike an empty date input), "ล้างตัวกรอง" can no
     longer represent "no date chosen" by clearing the control's
     value — instead a separate workplanDateFilterActive flag tracks
     whether the filter is currently "on" (see getWorkplanFilterDate()
     below and the button handlers in initEvents()).
     --------------------------------------------------------- */

  // Whether the due-date filter is currently active (รอบ 15, replacing
  // the รอบ 14 "input has a value" check, since the day/month/year
  // <select> trio always has some value selected). Starts true so the
  // default-to-today filter is immediately useful on page load (matches
  // รอบ 14's original default behaviour).
  var workplanDateFilterActive = true;

  function sameYMD(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  // A row's actual calendar date (year/month/day only, ignoring hour/
  // minute) — same base+offset arithmetic as formatThaiDateFromOffset(),
  // kept separate since callers here need a Date object, not text.
  function scheduleDateOnly(entry, poolItem) {
    return rowSprayDate(poolItem, entry.dayOffset);
  }

  // Current filter value as a Date (null when workplanDateFilterActive
  // is false, i.e. "ล้างตัวกรอง" was pressed) — read fresh every render
  // so it always reflects whatever the user currently has selected in
  // the day/month/year <select> trio (รอบ 15).
  function getWorkplanFilterDate() {
    if (!workplanDateFilterActive) return null;
    var day = parseInt(els.workplanDateFilterDay.value, 10);
    var month = parseInt(els.workplanDateFilterMonth.value, 10); // 0-11
    var year = parseInt(els.workplanDateFilterYear.value, 10); // ค.ศ. (stored value; +543 only when displayed)
    return new Date(year, month, day);
  }

  /* ---------------------------------------------------------
     24-hour time <select> options — guarantees a 24h display
     regardless of browser/OS locale (native <input type="time">
     can render an AM/PM picker on some locales).
     --------------------------------------------------------- */
  var HOUR_OPTIONS = [];
  for (var _h = 0; _h < 24; _h++) HOUR_OPTIONS.push(pad2(_h));
  var MINUTE_OPTIONS = ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"];

  /* ---------------------------------------------------------
     วัน/เดือน/ปี พ.ศ. <select> option lists for the workplan due-date
     filter (รอบ 15) — day 01-31 (fixed range regardless of month, same
     simplification as รอบ 10's original day/month/year trio); month
     reuses THAI_MONTHS (values 0-11); year spans "this year" (ค.ศ.,
     read at page load) through +2 years ahead, displayed as พ.ศ.
     (+543) only — see populateWorkplanDateFilterSelects() below.
     --------------------------------------------------------- */
  var WP_DAY_OPTIONS = [];
  for (var _d = 1; _d <= 31; _d++) WP_DAY_OPTIONS.push(pad2(_d));

  var WP_YEAR_OPTIONS = (function () {
    var years = [];
    var startYear = new Date().getFullYear();
    for (var i = 0; i <= 2; i++) years.push(startYear + i);
    return years;
  })();

  // "Day 0/1/7" <select> options for the workplan schedule table (รอบ 12)
  // — standard dengue vector-control spraying schedule: spray on the day
  // the case is found (Day 0), follow up the next day (Day 1), and once
  // more on Day 7. Values are day offsets added to the row's area's mock
  // caseFoundDate (see formatThaiDateFromOffset()/scheduleTimestamp()).
  var DAY_OFFSET_OPTIONS = [
    { value: 0, label: "Day 0 (วันที่รับแจ้ง)" },
    { value: 1, label: "Day 1" },
    { value: 7, label: "Day 7" }
  ];

  var TEAM_OPTIONS = [1, 2, 3, 4];

  var ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"></path><path d="M22 2 15 22l-4-9-9-4 20-7Z"></path></svg>';
  var ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>';

  // รอบ 18: same document icon markup as case-intake.js's ICON_FILE —
  // copied here as this file's own constant (no cross-file import, per
  // BUILD-PLAN.md รอบ 18 scope/this file's existing no-shared-state
  // convention).
  var ICON_FILE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2h6l1 4H8l1-4Z"></path><path d="M6 6h12l1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L6 6Z"></path></svg>';

  /* ---------------------------------------------------------
     DOM refs
     --------------------------------------------------------- */
  var els = {
    areaSelectList: document.getElementById("area-select-list"),
    areaSelectSummary: document.getElementById("area-select-summary"),
    miniMapWrap: document.getElementById("control-plan-mini-map-wrap"),
    btnGenerateApproval: document.getElementById("btn-generate-approval"),
    approvalForms: document.getElementById("approval-forms"),
    btnSendApproval: document.getElementById("btn-send-approval"),
    btnMockApprove: document.getElementById("btn-mock-approve"),
    btnMockReject: document.getElementById("btn-mock-reject"),
    btnPrintApproval: document.getElementById("btn-print-approval"),

    approvalStatus: document.getElementById("approval-status"),
    btnGenerateWorkplan: document.getElementById("btn-generate-workplan"),
    workplanSheets: document.getElementById("workplan-sheets"),
    btnPrintWorkplan: document.getElementById("btn-print-workplan"),
    btnConfirmWorkplan: document.getElementById("btn-confirm-workplan"),
    workplanStatus: document.getElementById("workplan-status"),
    workplanScheduleBody: document.getElementById("workplan-schedule-body"),
    workplanDateFilterDay: document.getElementById("workplan-date-filter-day"),
    workplanDateFilterMonth: document.getElementById("workplan-date-filter-month"),
    workplanDateFilterYear: document.getElementById("workplan-date-filter-year"),
    btnWorkplanDateToday: document.getElementById("btn-workplan-date-today"),
    btnWorkplanDateClear: document.getElementById("btn-workplan-date-clear"),
    workplanDueSummary: document.getElementById("workplan-due-summary"),
    workplanHiddenNote: document.getElementById("workplan-hidden-note")
  };

  /* ---------------------------------------------------------
     Control workplan schedule state (รอบ 10, dates reworked รอบ 12,
     selection model reworked รอบ 13, multi-location-per-case reworked
     รอบ 16) — one row per pool item (one per case, per
     activeLocTypesByAreaId/getSelectedPool() above — 2 rows for a case
     with both locations active), keyed by the same `key` used by
     radiusByKey above, instead of the old "4 fixed teamId rows" model.
     Each entry holds its own editable {assignedTeamId, dayOffset, hour,
     minute} and is created lazily the first time its key is seen (and
     never deleted when the user switches a case's active tab away from
     it — matches the radiusByKey caching pattern already used
     elsewhere in this file, so switching back restores its previous
     schedule).

     รอบ 12: the row's calendar date is no longer stored directly as
     {day, month, year} — instead `dayOffset` ("0" | "1" | "7", stored
     as a string like hour/minute) is added to the row's own
     poolItem.area.caseFoundDate (mock "วันพบเคส" per area) to derive
     the actual Thai date, matching the standard dengue Day 0/1/7
     spraying schedule. See formatThaiDateFromOffset()/
     scheduleTimestamp() below — both now need the row's poolItem
     (for its area.caseFoundDate), not just the entry.
     --------------------------------------------------------- */
  var workplanEntryByKey = {};

  function getOrCreateWorkplanEntry(key, indexInPool) {
    if (!workplanEntryByKey[key]) {
      workplanEntryByKey[key] = {
        assignedTeamId: (indexInPool % 4) + 1, // round-robin 1->4 by selection order
        dayOffset: "0", // "0" | "1" | "7" — Day 0 (วันพบเคส) by default
        hour: indexInPool % 2 === 0 ? "08" : "09",
        minute: "00"
      };
    }
    return workplanEntryByKey[key];
  }

  /* ---------------------------------------------------------
     รอบ 17: "สถานะพ่นแล้ว" (spray-completed) state — separate from
     workplanEntryByKey above, which tracks the *upcoming* scheduled
     spray (team/day/time), not whether each Day 0/1/7 has actually
     been sprayed yet. Keyed by the same pool-item `key` (e.g.
     "1-home" / "1-work") so a case's home and work locations track
     completion independently (รอบ 16 note in BUILD-PLAN.md). Default
     is false for all 3 days; never deleted when a row is hidden or a
     case's active-location tab is toggled off, so re-enabling a
     location later restores its previous spray-completion state.
     --------------------------------------------------------- */
  var sprayDoneByKey = {};
  // วันพ่นที่ยืนยันแล้วต่อรอบ { 1: "yyyy-mm-dd", 7: "..." } — บันทึกลงชีตตอนกด "ยืนยันใช้แผนนี้" (Field Tracking แสดงเฉพาะรอบที่ยืนยันแล้ว)
  var confirmedDateByKey = {};
  var fieldStatusByKey = {}; // ค่าดิบ day1Done/day7Done จากชีต — คง "กำลังพ่น" (หน้า Field Tracking) ไว้ตอนบันทึกแผน

  function getOrCreateSprayDone(key) {
    if (!sprayDoneByKey[key]) {
      sprayDoneByKey[key] = { 0: false, 1: false, 7: false };
    }
    return sprayDoneByKey[key];
  }

  // A row is fully done (and should be hidden from the workplan table /
  // buildWorkplanSheets()) once all 3 days are checked off.
  function isSprayFullyDone(sprayDone) {
    return !!(sprayDone && sprayDone[0] && sprayDone[1] && sprayDone[7]);
  }

  // Needs poolItem (not just entry) so it can read poolItem.area.caseFoundDate
  // — the Day 0 anchor that dayOffset is added to.
  function scheduleTimestamp(entry, poolItem) {
    var d = rowSprayDate(poolItem, entry.dayOffset);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), parseInt(entry.hour, 10), parseInt(entry.minute, 10)).getTime();
  }

  // Two-level sort: group by assigned team (1->4) first, then by
  // date+time (soonest -> latest) within the same team.
  function sortWorkplanRows(rows) {
    rows.sort(function (a, b) {
      if (a.entry.assignedTeamId !== b.entry.assignedTeamId) {
        return a.entry.assignedTeamId - b.entry.assignedTeamId;
      }
      return scheduleTimestamp(a.entry, a.poolItem) - scheduleTimestamp(b.entry, b.poolItem);
    });
    return rows;
  }

  // Builds the current {poolItem, entry, sprayDone} rows (one per selected
  // area+location), lazily creating any missing schedule entry / spray-done
  // record, then sorts them per sortWorkplanRows(). Shared by the table
  // renderer and buildWorkplanSheets() so both always agree on row order —
  // includes every row (done or not); callers that only want rows still
  // needing action must filter with isSprayFullyDone() themselves (รอบ 17).
  function getSortedWorkplanRows() {
    var pool = getSelectedPool();
    var rows = pool.map(function (item, i) {
      return {
        poolItem: item,
        entry: getOrCreateWorkplanEntry(item.key, i),
        sprayDone: getOrCreateSprayDone(item.key)
      };
    });
    return sortWorkplanRows(rows);
  }

  /* ---------------------------------------------------------
     Render: workplan schedule table, grouped by team (1->4) then
     sorted soonest -> latest within a team — team <select>, Day
     0/1/7 <select> (รอบ 12, replacing the day/month/ปี(พ.ศ.) select
     trio), 24h hour/minute <select> pair, and (รอบ 17) a "สถานะพ่นแล้ว"
     Day 0/1/7 checkbox group, all reuse .input-inline/native checkbox
     per DESIGN.md Input/Form guideline
     --------------------------------------------------------- */
  function buildWorkplanRowEl(poolItem, entry, isDue, sprayDone) {
    var rowLabel = escapeHtml(poolItem.area.patientName) + " — " + escapeHtml(locDescriptor(poolItem.loc));

    var teamOptionsHtml = TEAM_OPTIONS.map(function (t) {
      return '<option value="' + t + '"' + (t === entry.assignedTeamId ? " selected" : "") + '>ทีมพ่น ' + t + '</option>';
    }).join("");

    var dayOffsetOptionsHtml = DAY_OFFSET_OPTIONS.map(function (opt) {
      return '<option value="' + opt.value + '"' + (String(opt.value) === entry.dayOffset ? " selected" : "") + '>' + escapeHtml(opt.label) + '</option>';
    }).join("");
    var dayOffsetDateText = formatThaiDate(rowSprayDate(poolItem, entry.dayOffset)) +
      (isSprayDateMoved(poolItem, entry.dayOffset) ? " (เลื่อนจากเดิม " + formatThaiDateFromOffset(poolItem.area.caseFoundDate, entry.dayOffset) + ")" : "");
    var moveDateHtml = "";
    if (canMoveSprayDate(poolItem, entry.dayOffset)) {
      if (editingDateKey === poolItem.key) {
        var base = poolItem.area.caseFoundDate, current = rowSprayDate(poolItem, entry.dayOffset);
        var dateOpts = [];
        for (var i = 0; i <= 30; i++) {
          var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
          dateOpts.push('<option value="' + ymd(d) + '"' + (sameYMD(d, current) ? " selected" : "") + ">" + escapeHtml(formatThaiDate(d)) +
            (i === parseInt(entry.dayOffset, 10) ? " (ค่าปกติ)" : "") + "</option>");
        }
        moveDateHtml = '<span class="cell-secondary">' +
          '<select class="input-inline select-move-date" aria-label="วันพ่น Day ' + entry.dayOffset + " " + rowLabel + '">' + dateOpts.join("") + "</select> " +
          '<button type="button" class="btn btn-primary btn-sm btn-move-date-save">บันทึก</button> ' +
          '<button type="button" class="btn btn-outline btn-sm btn-move-date-cancel">ยกเลิก</button></span>';
      } else {
        moveDateHtml = '<span class="cell-secondary">' +
          '<button type="button" class="btn btn-outline btn-sm btn-move-date">เลื่อนวัน</button>' +
          (isSprayDateMoved(poolItem, entry.dayOffset) ? ' <button type="button" class="btn btn-outline btn-sm btn-move-date-reset">ใช้วันเดิม</button>' : "") +
          "</span>";
      }
    }

    var hourOptionsHtml = HOUR_OPTIONS.map(function (h) {
      return '<option value="' + h + '"' + (h === entry.hour ? " selected" : "") + '>' + h + '</option>';
    }).join("");
    var minuteList = MINUTE_OPTIONS.indexOf(entry.minute) === -1 ? MINUTE_OPTIONS.concat([entry.minute]).sort() : MINUTE_OPTIONS;
    var minuteOptionsHtml = minuteList.map(function (m) {
      return '<option value="' + m + '"' + (m === entry.minute ? " selected" : "") + '>' + m + '</option>';
    }).join("");

    var areaCellHtml =
      '<span class="cell-primary">' + escapeHtml(poolItem.area.patientName) + '</span>' +
      '<span class="cell-secondary">' + escapeHtml(locDescriptor(poolItem.loc)) + ' &middot; ' + poolItem.households + ' หลังคาเรือน (รัศมี ' + poolItem.radius + ' ม.) &middot; ' + escapeHtml(poolItem.area.clusterRef) + '</span>';

    // รอบ 14: "ครบกำหนด" badge, appended right after the computed date
    // text, only when this row's date matches the #workplan-date-filter
    // value — reuses .badge/.badge-warning (no new badge tone added).
    var dueBadgeHtml = isDue ? ' <span class="badge badge-warning">ครบกำหนด</span>' : "";

    // รอบ 17: 3 independent Day 0/1/7 "พ่นแล้ว" checkboxes — plain native
    // checkboxes (no new component), each labeled and bound to
    // sprayDoneByKey[poolItem.key][day] via data-field="sprayDone" +
    // data-day so the delegated change handler in initEvents() can tell
    // them apart from the team/dayOffset/hour/minute <select>s above.
    var sprayDoneHtml = [0, 1, 7].map(function (dayNum) {
      var checkedAttr = sprayDone && sprayDone[dayNum] ? " checked" : "";
      return (
        '<label class="spray-done-item">' +
          '<input type="checkbox" data-field="sprayDone" data-day="' + dayNum + '"' + checkedAttr + ' aria-label="พ่นแล้ว Day ' + dayNum + ' — ' + rowLabel + '">' +
          '<span>Day ' + dayNum + '</span>' +
        '</label>'
      );
    }).join("");

    var tr = document.createElement("tr");
    tr.setAttribute("data-key", poolItem.key);
    if (isDue) tr.className = "row-due-selected";
    tr.innerHTML =
      "<td><select class=\"input-inline\" data-field=\"team\" aria-label=\"ทีมพ่นที่รับผิดชอบ " + rowLabel + "\">" + teamOptionsHtml + "</select></td>" +
      "<td>" + areaCellHtml + "</td>" +
      "<td>" +
        "<select class=\"input-inline select-day-offset\" data-field=\"dayOffset\" aria-label=\"วันพ่น (Day 0/1/7) " + rowLabel + "\">" + dayOffsetOptionsHtml + "</select>" +
        "<span class=\"cell-secondary\">" + escapeHtml(dayOffsetDateText) + dueBadgeHtml + "</span>" +
        moveDateHtml +
      "</td>" +
      "<td><span class=\"time-select-group\">" +
        "<select class=\"input-inline select-hm\" data-field=\"hour\" aria-label=\"ชั่วโมงเริ่มปฏิบัติงาน (24 ชม.) " + rowLabel + "\">" + hourOptionsHtml + "</select>" +
        "<span class=\"time-select-sep\">:</span>" +
        "<select class=\"input-inline select-hm\" data-field=\"minute\" aria-label=\"นาทีเริ่มปฏิบัติงาน " + rowLabel + "\">" + minuteOptionsHtml + "</select>" +
      "</span></td>" +
      "<td><span class=\"spray-done-group\">" + sprayDoneHtml + "</span></td>";
    return tr;
  }

  // รอบ 14: renders #workplan-due-summary right below the date-filter
  // bar — text content depends on the filter state (see BUILD-PLAN.md
  // รอบ 14 ข้อ 2): no date chosen -> no message at all; date chosen but
  // nobody due -> "ไม่มีเคส..."; date chosen with matches -> named list.
  function renderWorkplanDueSummary(filterDate, dueList) {
    if (filterDate === null) {
      els.workplanDueSummary.textContent = "";
      return;
    }
    if (dueList.length === 0) {
      els.workplanDueSummary.textContent = "ไม่มีเคสครบกำหนดพ่นในวันที่เลือก";
      return;
    }
    var namesText = dueList.map(function (d) {
      return escapeHtml(d.patientName) + " (ทีมพ่น " + d.teamId + ")";
    }).join(", ");
    els.workplanDueSummary.innerHTML =
      "วันที่ " + escapeHtml(formatThaiDate(filterDate)) + " มีเคสครบกำหนดพ่น " + dueList.length + " ราย: " + namesText;
  }

  // รอบ 17: reports how many rows are currently hidden from the table
  // because they've been marked "พ่นแล้ว" for all of Day 0/1/7 — shown
  // regardless of whether the due-date filter above is active, so users
  // always know some rows aren't being displayed rather than assuming
  // there's simply nothing left to do.
  function renderWorkplanHiddenNote(hiddenCount) {
    els.workplanHiddenNote.textContent = hiddenCount > 0
      ? "(ซ่อน " + hiddenCount + " รายการที่พ่นครบ Day 0/1/7 แล้ว)"
      : "";
  }

  // Fills the day/month/year <select> option lists once at startup
  // (รอบ 15) — the options themselves never change during the session,
  // only which option is selected (see setWorkplanDateFilterSelects()).
  function populateWorkplanDateFilterSelects() {
    els.workplanDateFilterDay.innerHTML = WP_DAY_OPTIONS.map(function (d) {
      return '<option value="' + d + '">' + d + '</option>';
    }).join("");
    els.workplanDateFilterMonth.innerHTML = THAI_MONTHS.map(function (m, i) {
      return '<option value="' + i + '">' + escapeHtml(m) + '</option>';
    }).join("");
    els.workplanDateFilterYear.innerHTML = WP_YEAR_OPTIONS.map(function (y) {
      return '<option value="' + y + '">' + (y + 543) + '</option>'; // display พ.ศ., store ค.ศ.
    }).join("");
  }

  // Sets all 3 <select>s to match a given Date (used for the initial
  // "default to today" and the "วันนี้" button, รอบ 15).
  function setWorkplanDateFilterSelects(date) {
    els.workplanDateFilterDay.value = pad2(date.getDate());
    els.workplanDateFilterMonth.value = String(date.getMonth());
    els.workplanDateFilterYear.value = String(date.getFullYear());
  }

  // รอบ 17: rows that are fully "พ่นแล้ว" (Day 0/1/7 all checked) are
  // filtered out of the rendered table entirely — this filter runs after
  // team-grouping/sorting so the remaining rows keep their existing order.
  function renderWorkplanSchedule() {
    var allRows = getSortedWorkplanRows();
    var visibleRows = allRows.filter(function (row) { return !isSprayFullyDone(row.sprayDone); });
    var hiddenCount = allRows.length - visibleRows.length;
    var filterDate = getWorkplanFilterDate();
    var dueList = [];

    els.workplanScheduleBody.innerHTML = "";

    if (visibleRows.length === 0) {
      var emptyTr = document.createElement("tr");
      emptyTr.innerHTML = '<td colspan="5" class="table-empty-note">ทุกรายการพ่นควบคุมโรคครบ Day 0/1/7 แล้ว ไม่มีรายการที่ต้องดำเนินการเพิ่มเติม</td>';
      els.workplanScheduleBody.appendChild(emptyTr);
    } else {
      visibleRows.forEach(function (row) {
        var isDue = filterDate !== null && sameYMD(scheduleDateOnly(row.entry, row.poolItem), filterDate);
        if (isDue) {
          dueList.push({ patientName: row.poolItem.area.patientName, teamId: row.entry.assignedTeamId });
        }
        els.workplanScheduleBody.appendChild(buildWorkplanRowEl(row.poolItem, row.entry, isDue, row.sprayDone));
      });
    }

    renderWorkplanDueSummary(filterDate, dueList);
    renderWorkplanHiddenNote(hiddenCount);
  }

  /* ---------------------------------------------------------
     Approval request state machine: draft -> sent (รออนุมัติ) -> approved
     | rejected (BUILD-PLAN.md รอบ 23 — "rejected" added as a second
     terminal state alongside "approved", mutually exclusive with it)
     --------------------------------------------------------- */
  var approvalState = "draft"; // "draft" | "sent" | "approved" | "rejected"
  var approvalSentAtLabel = "";
  var approvalApprovedAtLabel = "";
  var approvalRejectedAtLabel = ""; // BUILD-PLAN.md รอบ 23

  /* ---------------------------------------------------------
     Render: mini-map — แผนที่จริง OpenStreetMap (osm-map.js) แสดง
     เฉพาะ (พื้นที่+ตำแหน่ง) ที่เลือกอยู่ พร้อมวงรัศมีพ่นจริงเป็นเมตร
     ตามรัศมีที่เลือกต่อรายการ
     --------------------------------------------------------- */
  var miniMap = null;
  var miniMapSelectionKey = null;

  function renderMiniMap(pool) {
    if (!miniMap) miniMap = window.AidsrpMap.create(els.miniMapWrap);
    if (!miniMap) return;
    miniMap.layer.clearLayers();

    var points = [];
    pool.forEach(function (item) {
      if (typeof item.loc.lat !== "number" || typeof item.loc.lng !== "number") return; // ไม่มีพิกัด -> ไม่ปักหมุด
      var isHome = item.loc.type === "home";
      var color = isHome ? "#8A9A5B" : "#7A6A53"; // secondary = home, primary = work/school, matches .pin-normal/.pin-adjusted
      var latlng = [item.loc.lat, item.loc.lng];
      L.circle(latlng, { radius: item.radius, color: color, weight: 1.5, fillColor: color, fillOpacity: 0.14 }).addTo(miniMap.layer);
      L.circleMarker(latlng, { radius: 6, color: "#FFFFFF", weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip((isHome ? "บ้าน" : "ที่ทำงาน/เรียน") + " · " + escapeHtml(item.area.patientName), { direction: "top", offset: [0, -6] })
        .bindPopup(
          "<strong>" + escapeHtml(item.area.patientName) + "</strong><br>" + escapeHtml(locDescriptor(item.loc)) +
          "<br>รัศมี " + item.radius + " ม. &middot; " + item.households + " หลังคาเรือน (ประมาณ)<br>" +
          item.loc.lat.toFixed(4) + ", " + item.loc.lng.toFixed(4)
        )
        .addTo(miniMap.layer);
      points.push(latlng);
    });

    // ซูมใหม่เฉพาะเมื่อชุดตำแหน่งที่เลือกเปลี่ยน — เปลี่ยนรัศมี/ชนิดน้ำมันไม่กระโดดมุมมอง
    var key = pool.map(function (item) { return item.area.id + ":" + item.loc.type; }).join(",");
    if (key !== miniMapSelectionKey) {
      window.AidsrpMap.fit(miniMap.map, points, 16);
      miniMapSelectionKey = key;
      renderMiniMapZoomButtons(pool, points);
    }
  }

  // พื้นที่อยู่คนละจังหวัด มุมมองรวมจึงซูมออกกว้าง — ปุ่มใต้แผนที่ซูมไปทีละพื้นที่ (ตำแหน่งที่เลือกของเคสนั้น)
  function renderMiniMapZoomButtons(pool, allPoints) {
    var bar = document.getElementById("control-plan-mini-map-zoom");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "control-plan-mini-map-zoom";
      bar.className = "map-zoom-bar";
      els.miniMapWrap.parentNode.insertBefore(bar, els.miniMapWrap.nextSibling);
    }
    var byArea = {};
    pool.forEach(function (item) {
      if (!byArea[item.area.id]) byArea[item.area.id] = { area: item.area, items: [] };
      byArea[item.area.id].items.push(item);
    });
    bar.innerHTML = '<span class="body-secondary">ซูมไปที่:</span>';
    var addButton = function (label, onClick) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-outline btn-sm";
      btn.textContent = label;
      btn.addEventListener("click", onClick);
      bar.appendChild(btn);
    };
    Object.keys(byArea).forEach(function (id) {
      var group = byArea[id];
      addButton(group.area.name, function () {
        var bounds = null;
        group.items.forEach(function (item) {
          if (typeof item.loc.lat !== "number") return;
          var b = L.latLng(item.loc.lat, item.loc.lng).toBounds(item.radius * 2);
          bounds = bounds ? bounds.extend(b) : b;
        });
        if (bounds) miniMap.map.fitBounds(bounds, { padding: [30, 30] });
      });
    });
    if (Object.keys(byArea).length > 1) {
      addButton("ทั้งหมด", function () { window.AidsrpMap.fit(miniMap.map, allPoints, 16); });
    }
  }

  /* ---------------------------------------------------------
     Render: area/location selection list + running summary +
     mini-map (รอบ 13 rewrite, toggle behaviour updated รอบ 16).
     Each case's card is headed by the patient's name; a 2-button
     tab pair ("ชุมชน (ที่อยู่)" / "ชุมชน (ที่ทำงาน)") toggles which
     location(s) are active per case (activeLocTypesByAreaId — 1 or
     both at once) — the fields shown below the tabs change to
     match: address+house-no text inputs for "home", a single
     workplace/school-name text input for "work" — both cases
     followed by the same radius <select> (100/150/200 m) driving a
     live household estimate = baseHouseholdsAt100m * (radius/100)^2.
     When both locations are active, each gets its own labeled field
     block (own address/name + own radius + own household count —
     never shared). All text inputs are directly editable (not
     read-only mock text) and sync back into AREAS[i].locations[j]
     immediately on "input".
     --------------------------------------------------------- */
  function buildAreaFieldsHtml(area, loc) {
    var key = getLocationKey(area.id, loc.type);
    var radius = getRadiusForKey(key, loc);
    var households = computeHouseholds(loc, radius);
    var fuelType = getFuelTypeForKey(key);

    var radiusOptionsHtml = RADIUS_OPTIONS.map(function (r) {
      return '<option value="' + r + '"' + (r === radius ? " selected" : "") + '>' + r + " เมตร</option>";
    }).join("");

    var fuelTypeOptionsHtml = FUEL_TYPE_OPTIONS.map(function (opt) {
      return '<option value="' + opt.value + '"' + (opt.value === fuelType ? " selected" : "") + '>' + escapeHtml(opt.label) + '</option>';
    }).join("");

    var communityHtml = ""; // ชุมชนแสดงในหัวการ์ดแล้ว (locCardTitle)
    var fieldsHtml = communityHtml + (loc.type === "home"
      ? (
          '<div class="area-select-field-row">' +
            '<label class="area-select-field-label">ที่อยู่' +
              '<input type="text" class="input-inline" data-area-id="' + area.id + '" data-loc-type="home" data-field="address" value="' + escapeHtml(loc.address) + '" aria-label="ที่อยู่ &mdash; ' + escapeHtml(area.patientName) + '">' +
            '</label>' +
            '<label class="area-select-field-label field-houseno">เลขที่' +
              '<input type="text" class="input-inline" data-area-id="' + area.id + '" data-loc-type="home" data-field="houseNo" value="' + escapeHtml(loc.houseNo) + '" aria-label="เลขที่บ้าน &mdash; ' + escapeHtml(area.patientName) + '">' +
            '</label>' +
          '</div>'
        )
      : (
          '<div class="area-select-field-row">' +
            '<label class="area-select-field-label">สถานที่ทำงาน/เรียน' +
              '<input type="text" class="input-inline" data-area-id="' + area.id + '" data-loc-type="work" data-field="name" value="' + escapeHtml(loc.name) + '" aria-label="สถานที่ทำงาน/เรียน &mdash; ' + escapeHtml(area.patientName) + '">' +
            '</label>' +
          '</div>'
        ));

    return (
      '<div class="area-select-fields">' +
        fieldsHtml +
        '<div class="area-select-controls">' +
          '<label class="area-select-radius-label">รัศมี ' +
            '<select class="input-inline input-inline-sm radius-select" data-area-id="' + area.id + '" data-loc-type="' + loc.type + '" aria-label="รัศมีที่ต้องพ่น &mdash; ' + escapeHtml(area.patientName) + '">' + radiusOptionsHtml + '</select>' +
          '</label>' +
          '<label class="area-select-radius-label">ชนิดน้ำมัน/น้ำยาเคมี ' +
            '<select class="input-inline input-inline-md fuel-type-select" data-area-id="' + area.id + '" data-loc-type="' + loc.type + '" aria-label="ชนิดน้ำมัน/น้ำยาเคมี &mdash; ' + escapeHtml(area.patientName) + '">' + fuelTypeOptionsHtml + '</select>' +
          '</label>' +
          '<span class="area-select-meta"><span>' + households + ' หลังคาเรือน (ประมาณจากรัศมีที่เลือก)</span></span>' +
        '</div>' +
      '</div>'
    );
  }

  // รอบ 16: the 2 tab buttons are now independent on/off toggles (not an
  // exclusive pair) — both can show active at once. When 2 locations are
  // active, the field block from buildAreaFieldsHtml() is rendered once
  // per active location (in home-then-work order), each preceded by a
  // sub-heading so the two stay visually distinct; with only 1 active
  // (the common case) it renders exactly as รอบ 13 did, with no heading.
  // การ์ดแยกตามจุด (ผู้ใช้กำหนด 2026-12-03): เคสที่มีทั้งที่อยู่และที่ทำงานได้ 2 การ์ด ชื่อผู้ป่วยซ้ำทุกการ์ด
  //   การ์ดที่ 1 — "ที่อยู่ <ชุมชน> <ที่อยู่>" · การ์ดที่ 2 — "ที่ทำงาน/เรียน: <ชุมชน> <สถานที่>"
  // ปุ่ม "ใช้ในแผน" ของแต่ละการ์ด (class loc-tab-btn — ตัวจัดการคลิกเดิม) เปิด/ปิดจุดนั้น ต้องเหลืออย่างน้อย 1 จุดต่อเคส
  function locCardTitle(loc) {
    return loc.type === "home"
      ? "ที่อยู่ " + [loc.community, loc.address + (loc.houseNo ? " เลขที่ " + loc.houseNo : "")].filter(Boolean).join(" ")
      : "ที่ทำงาน/เรียน: " + [loc.community, loc.name].filter(Boolean).join(" ");
  }

  function buildAreaGroup(area) {
    var activeTypes = activeLocTypesByAreaId[area.id] || [area.locations[0].type];
    var fileLinkHtml = area.sourceUrl
      ? '<a class="file-link" href="' + escapeHtml(area.sourceUrl) + '" target="_blank" rel="noopener" title="เปิดไฟล์ต้นฉบับใน Google Drive">' +
          ICON_FILE + "ไฟล์ต้นฉบับ" + '</a>'
      : '<span class="body-secondary">' + escapeHtml(area.caseId) + '</span>';
    var locs = LOC_TYPE_ORDER.map(function (t) { return findLocation(area.id, t); }).filter(Boolean);

    return locs.map(function (loc, idx) {
      var active = activeTypes.indexOf(loc.type) !== -1;
      var onlyActive = active && activeTypes.length === 1;
      var toggleHtml = '<button type="button" class="btn btn-sm loc-tab-btn ' + (active ? "btn-primary" : "btn-outline") + '" data-area-id="' + area.id +
        '" data-loc-type="' + loc.type + '" aria-pressed="' + active + '"' +
        (onlyActive ? ' title="ต้องมีอย่างน้อย 1 จุดต่อเคส"' : "") + ">" +
        (active ? "ใช้ในแผน ✓" : "ไม่ได้ใช้ในแผน — กดเพื่อใช้") + "</button>";
      return (
        '<div class="area-select-group' + (active ? "" : " area-select-group-off") + '">' +
          '<div class="area-select-group-head">' +
            '<span class="area-select-name-group">' +
              '<span class="area-select-name">' + escapeHtml(area.patientName) + '</span>' +
              fileLinkHtml +
            '</span>' +
            '<span class="badge badge-' + (area.riskLevel === "สูง" ? "warning" : "neutral") + '">ความเสี่ยง' + escapeHtml(area.riskLevel) + '</span>' +
          '</div>' +
          '<div class="area-select-subheading">การ์ดที่ ' + (idx + 1) + "</div>" +
          '<div class="area-select-group-meta"><strong>' + escapeHtml(locCardTitle(loc)) + "</strong> &middot; " + escapeHtml(area.clusterRef) +
            (loc.type === "work" && area.homeOutside ? " &middot; ที่อยู่ผู้ป่วยอยู่นอกพื้นที่" : "") + "</div>" +
          '<div class="loc-tab-group">' + toggleHtml + "</div>" +
          (active ? buildAreaFieldsHtml(area, loc) : "") +
        "</div>"
      );
    }).join("");
  }

  function renderAreaList() {
    if (!AREAS.length) {
      els.areaSelectList.innerHTML = '<p class="body-secondary">' + escapeHtml(loadInfo.loading
        ? "กำลังโหลดเคสจาก Google Sheet..."
        : (loadInfo.error || "ไม่มีเคสที่เริ่มป่วยในช่วงเวลาที่เลือก")) + "</p>";
    } else {
      els.areaSelectList.innerHTML = AREAS.map(buildAreaGroup).join("");
    }

    var pool = getSelectedPool();
    var totalHouseholds = pool.reduce(function (sum, item) { return sum + item.households; }, 0);
    // รอบ 16: pool.length can now exceed AREAS.length when a case has both
    // "home" and "work" active at once, so the summary counts "จุดควบคุมโรค"
    // (control-plan sites/pool items) alongside the underlying case count.
    els.areaSelectSummary.textContent =
      "ทุกเคสอยู่ในแผนเสมอ — ทั้งหมด " + pool.length + " จุดควบคุมโรค (จาก " + AREAS.length + " เคส) · รวม " + totalHouseholds + " หลังคาเรือน (ประมาณ)";

    // รอบ 13: every case is always in the plan, so the pool is never
    // empty — the "สร้างร่างเอกสาร" button no longer needs to be
    // disabled based on pool.length.
    els.btnGenerateApproval.disabled = !confirmedPlan; // ต้องยืนยันแผนปฏิบัติงานก่อน

    renderMiniMap(pool);
  }

  /* ---------------------------------------------------------
     Approval document generation — mirrors the real municipal
     paper form "บันทึกขออนุมัติจัดซื้อน้ำมันเชื้อเพลิง/แก๊ส"
     (ตัวอย่างจริงที่ผู้ใช้ให้มา 2026-08-20 รอบ 11) field-for-field,
     filled in from the selected (area+location+radius) pool's
     real computed mock data. App state (draft/sent/approved) is
     tracked separately via approvalState — this text only mirrors
     the paper form's blank signature lines, it isn't wired to them.
     --------------------------------------------------------- */
  /* ---------------------------------------------------------
     ร่างใบขออนุมัติเบิกน้ำมัน (แบบ "บันทึกขออนุมัติจัดซื้อน้ำมันเชื้อเพลิง/แก็ส" ของหน่วยงาน, 2026-12-03)
     สรุปจากแผนปฏิบัติงานที่ยืนยันแล้ว — 1 ใบต่อทีมพ่นต่อวัน: ทีม / วันที่ / จำนวนแห่ง และยอดดีเซล + แก๊สโซฮอล์ 95
     ทั้งช่องขออนุมัติเบิกจ่ายและช่องผู้อนุมัติ + น้ำยาเคมีในช่อง อื่นๆ (หน่วย ml) ช่องอื่น (ชื่อ เครื่อง เลขที่ ลงวันที่ ลงชื่อ)
     เว้นว่างไว้เขียนมือ — พิมพ์แนบแผนปฏิบัติงานของทีมนั้นท้ายใบ
     --------------------------------------------------------- */
  var AP_DOTS = "..........................................";
  // ตราเทศบาลนครเชียงราย (ผู้ใช้ส่งให้ 2026-12-03) — URL เต็มเพื่อให้หน้าต่างพิมพ์ (about:blank) โหลดได้
  var AP_LOGO_URL = new URL("img/chiangrai-municipality-logo.png", location.href).href;
  var AP_DOTS_SHORT = "..............................";

  function apFuelLines(t) {
    var box = function (on) { return '<span class="ap-box">' + (on ? "&#10003;" : "") + "</span>"; };
    var amt = function (n) { return n > 0 ? '<span class="ap-fill">' + escapeHtml(wpFormatTotal(n)) + "</span>" : "............"; };
    return '<table class="ap-fuel"><tr>' +
        "<td>" + box(t.diesel > 0) + " ดีเซล</td><td>จำนวน " + amt(t.diesel) + " ลิตร</td>" +
        "<td>" + box(t.gas > 0) + " แก็สโซฮอล์ 95</td><td>จำนวน " + amt(t.gas) + " ลิตร</td></tr><tr>" +
        "<td>" + box(false) + " น้ำมันหล่อลื่น</td><td>จำนวน ............ ลิตร</td>" +
        // อื่นๆ = น้ำยาเคมีจากแผน หน่วย ml ตามแผน (ผู้ใช้เลือก 2026-12-10)
        (t.chem > 0
          ? "<td>" + box(true) + ' อื่นๆ <span class="ap-fill">น้ำยาเคมี</span></td><td>จำนวน ' + amt(t.chem) + " ml</td></tr></table>"
          : "<td>" + box(false) + " อื่นๆ............................</td><td>จำนวน ......... ลิตร</td></tr></table>");
  }

  function apSign(role) {
    return '<div class="ap-sign">ลงชื่อ' + AP_DOTS_SHORT + role + "<br>(" + AP_DOTS_SHORT + ")</div>";
  }

  function approvalFormHtml(sheet, date) {
    var t = wpTotals(sheet);
    return '<div class="ap-form">' +
      '<div class="ap-bill">บิลที่ ' + AP_DOTS_SHORT + '<br>เล่มที่/เลขที่ ' + AP_DOTS_SHORT + "</div>" +
      '<img class="ap-logo" src="' + AP_LOGO_URL + '" alt="ตราเทศบาลนครเชียงราย">' +
      '<div class="ap-title">บันทึกขออนุมัติจัดซื้อน้ำมันเชื้อเพลิง/แก็ส</div>' +
      '<p class="ap-oneline"><b>ส่วนราชการ</b> <u>กองการแพทย์ กลุ่มงานเวชกรรมสังคม งานป้องกันและควบคุมโรคติดต่อและโรคไม่ติดต่อ โทร 0 5372 7189</u></p>' +
      "<p><b>ที่</b> ชร 52013.2/" + AP_DOTS + " <b>ลงวันที่</b> " + AP_DOTS + "</p>" +
      "<p><b>เรื่อง</b> ขออนุมัติจัดซื้อน้ำมันเชื้อเพลิงและหล่อลื่น โดยเฉพาะเจาะจง</p>" +
      "<p><b>เรียน</b> ผู้อำนวยการกองการแพทย์</p>" +
      '<p class="ap-fillrow">ข้าพเจ้า<span class="ap-dotfill"></span>พนักงานพ่นเคมี ได้ออกปฏิบัติงานพ่นเคมี</p>' +
      '<p class="ap-oneline">โดยใช้เครื่อง <span class="ap-box"></span> หมอกควัน หมายเลข <span class="ap-box"></span> ULV หมายเลข 022/ 023/ 024/ 025/ 026/ 027/ 029/ 030/ 031</p>' +
      '<p>ในการควบคุมการแพร่ระบาดของโรคไข้เลือดออก ทีม <span class="ap-fill">' + sheet.teamId + '</span> วันที่ <span class="ap-fill">' +
        escapeHtml(formatThaiDateFull(date)) + '</span> จำนวน <span class="ap-fill">' + sheet.rows.length + "</span> แห่ง</p>" +
      "<p>รายละเอียดตามแผนปฏิบัติงานแนบท้าย</p>" +
      '<p class="ap-ind">ขออนุมัติเบิกจ่ายน้ำมันเชื้อเพลิง ดังนี้</p>' + apFuelLines(t) +
      '<p class="ap-ind">จึงเรียนมาเพื่อโปรดพิจารณาอนุมัติ</p>' +
      apSign("พนักงานทีมพ่นเคมี") + apSign("หัวหน้างาน") +
      '<p class="ap-sec"><b>ผู้อนุมัติ</b></p>' + apFuelLines(t) + apSign("ผู้อนุมัติ") +
      '<p class="ap-sec"><b>กรรมการตรวจรับพัสดุ</b></p><p class="ap-ind">ได้ตรวจสอบปริมาณครบถ้วน ถูกต้องเรียบร้อยแล้ว</p>' +
      apSign("เจ้าหน้าที่ตรวจรับวัสดุเชื้อเพลิง") +
    "</div>";
  }

  function generateApproval() {
    if (!confirmedPlan || !confirmedPlan.sheets.length) {
      els.approvalForms.innerHTML = '<p class="area-select-summary">ยังไม่มีแผนปฏิบัติงานที่ยืนยันแล้ว — สร้างร่างแผนปฏิบัติงานด้านบนแล้วกด "ยืนยันใช้แผนนี้" ก่อน</p>';
      return;
    }
    els.approvalForms.innerHTML =
      '<p class="area-select-summary">สรุปจากแผนปฏิบัติงานที่ยืนยันแล้ว วันที่ ' + escapeHtml(formatThaiDateFull(confirmedPlan.date)) +
      " — " + confirmedPlan.sheets.length + " ใบ (1 ใบต่อทีมพ่น) · ช่องว่างไว้เขียนมือหลังพิมพ์</p>" +
      confirmedPlan.sheets.map(function (sh) { return approvalFormHtml(sh, confirmedPlan.date); }).join("");
    approvalState = "draft";
    els.btnSendApproval.disabled = false;
    els.btnMockApprove.style.display = "none";
    els.btnMockReject.style.display = "none";
    els.btnPrintApproval.style.display = "";
    els.approvalStatus.innerHTML = "";
  }

  function sendApproval() {
    if (!confirmedPlan || !els.approvalForms.querySelector(".ap-form")) return;

    approvalState = "sent";
    approvalSentAtLabel = formatThaiDateTime(new Date());
    els.approvalStatus.innerHTML = '<span class="badge badge-warning">รออนุมัติ &middot; ส่งเมื่อ ' + escapeHtml(approvalSentAtLabel) + "</span>";
    els.btnSendApproval.disabled = true;
    els.btnMockApprove.style.display = "";
    els.btnMockReject.style.display = "";
    els.btnPrintApproval.style.display = "";
  }

  function mockApprove() {
    if (approvalState !== "sent") return;

    approvalState = "approved";
    approvalApprovedAtLabel = formatThaiDateTime(new Date());
    els.approvalStatus.innerHTML = '<span class="badge badge-confirmed">' + ICON_CHECK + "อนุมัติแล้ว &middot; " + escapeHtml(approvalApprovedAtLabel) + "</span>";
    els.btnMockApprove.style.display = "none";
    els.btnMockReject.style.display = "none";
  }

  // BUILD-PLAN.md รอบ 23: "ไม่อนุมัติ" — terminal state alongside "approved"
  // above (mutually exclusive: reaching one hides both action buttons, same
  // as mockApprove() does). Only reachable from "sent", matching the state
  // machine note above the approvalState declaration.
  function mockReject() {
    if (approvalState !== "sent") return;

    approvalState = "rejected";
    approvalRejectedAtLabel = formatThaiDateTime(new Date());
    els.approvalStatus.innerHTML = '<span class="badge badge-danger">ไม่อนุมัติแล้ว &middot; ' + escapeHtml(approvalRejectedAtLabel) + "</span>";
    els.btnMockReject.style.display = "none";
    els.btnMockApprove.style.display = "none";
  }

  // พิมพ์ / บันทึก PDF — หน้าต่างใหม่ A4 แนวตั้ง: ใบขออนุมัติของแต่ละทีม ตามด้วยแผนปฏิบัติงานของทีมนั้น (แนบท้าย)
  // พื้นที่พิมพ์ A4 หลังหักขอบ (บน/ล่าง 1.5 ซม., ซ้าย 2 ซม., ขวา 3 ซม.) = 160 x 267 มม. — ย่อ (zoom) ใบที่ล้นให้พอดี 1 หน้า
  function fitApprovalFormsToPage(doc) {
    var probe = doc.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;width:160mm;height:267mm";
    doc.body.appendChild(probe);
    var maxW = probe.offsetWidth, maxH = probe.offsetHeight - 4;
    doc.body.removeChild(probe);
    // บรรทัด "ส่วนราชการ ..." ให้อยู่บรรทัดเดียว: ถ้ายาวเกินความกว้างพิมพ์ ลดขนาดตัวอักษรเฉพาะบรรทัดนี้ให้พอดี
    Array.prototype.forEach.call(doc.querySelectorAll(".ap-oneline"), function (el) {
      el.style.fontSize = "";
      var size = parseFloat(doc.defaultView.getComputedStyle(el).fontSize);
      if (el.scrollWidth > maxW) el.style.fontSize = (Math.floor(size * maxW / el.scrollWidth * 10) / 10) + "px";
    });
    Array.prototype.forEach.call(doc.querySelectorAll(".ap-form"), function (f) {
      f.style.zoom = "";
      var scale = Math.min(1, maxH / f.scrollHeight, maxW / f.scrollWidth);
      if (scale < 1) f.style.zoom = String(Math.floor(scale * 1000) / 1000);
    });
  }

  function printApproval() {
    if (!confirmedPlan || !confirmedPlan.sheets.length) return;
    var w = window.open("", "_blank");
    if (!w) { els.approvalStatus.textContent = "เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — อนุญาตป๊อปอัปสำหรับเว็บนี้แล้วลองอีกครั้ง"; return; }
    // หน้ากระดาษตามที่ผู้ใช้กำหนด (2026-12-10): A4 ขอบบน 1.5 ซม. ขวา 3 ซม. ล่าง 1.5 ซม. ซ้าย 2 ซม.
    // ตัวอักษร TH SarabunPSK 16 pt (ถ้าเครื่องไม่มี ใช้ TH Sarabun New / Sarabun แทน) — ใบขออนุมัติ 1 ใบต้องพอดี 1 หน้า
    var css =
      "@page{size:A4 portrait;margin:15mm 30mm 15mm 20mm}" +
      "body{font-family:'TH SarabunPSK','TH Sarabun New','Sarabun',Tahoma,sans-serif;color:#000;margin:0;font-size:16pt;line-height:1.3}" +
      ".ap-form,.wp-sheet{page-break-after:always;break-after:page}.wp-sheet:last-child{page-break-after:auto;break-after:auto}" +
      ".ap-form{position:relative;width:160mm;overflow:hidden}" +
      ".ap-logo{display:block;height:28mm;margin:0 auto 0}" +
      ".ap-bill{position:absolute;right:0;top:0;border:1px solid #000;padding:2px 8px;font-weight:700;font-size:16pt;line-height:1.25;white-space:nowrap}" +
      ".ap-oneline{white-space:nowrap}.ap-fillrow{display:flex;align-items:baseline;white-space:nowrap;padding-left:2.5em}" +
      ".ap-dotfill{flex:1;border-bottom:1.5px dotted #000;margin:0 4px;min-width:20mm}.ap-title{text-align:center;font-weight:700;font-size:16pt;margin:2mm 0 3mm}.ap-form p{margin:0}.ap-ind{text-indent:2.5em}" +
      ".ap-sec{margin-top:3mm!important}.ap-fill{font-weight:700;border-bottom:1px dotted #000;padding:0 4px}" +
      ".ap-box{display:inline-block;width:0.7em;height:0.7em;border:1.2px solid #000;line-height:0.7em;text-align:center;font-weight:700;vertical-align:-0.05em}" +
      ".ap-fuel{margin:0 0 0 2.5em;border-collapse:collapse}.ap-fuel td{padding:0 8px 0 0;white-space:nowrap}" +
      ".ap-sign{margin:4mm 0 0 32%;line-height:1.3;white-space:nowrap}" +
      ".wp-title{text-align:center;font-size:16pt;font-weight:700;border:1px solid #000;padding:4px;margin-bottom:4px}" +
      ".wp-head-row{display:flex;align-items:baseline;margin-bottom:4px}.wp-team{color:#c00;font-weight:700;flex:1}" +
      ".wp-date{font-weight:700;flex:2;text-align:center;padding-right:10%}" +
      ".wp-table{width:100%;border-collapse:collapse;font-size:14pt;line-height:1.15}.wp-table th,.wp-table td{border:1px solid #000;padding:2px 3px;vertical-align:middle}" +
      ".wp-table th{background:#dde8f6}.wp-c{text-align:center}.wp-sub{margin-top:2px}" +
      ".wp-box{display:inline-block;width:0.8em;height:0.8em;border:1.5px solid #000;line-height:0.8em;font-weight:700}.wp-note{color:#c00;margin-top:4px;font-size:14pt}";
    var body = confirmedPlan.sheets.map(function (sh, i) {
      return approvalFormHtml(sh, confirmedPlan.date) + wpSheetHtml(sh, i, false, confirmedPlan.date);
    }).join("");
    w.document.write('<!doctype html><html lang="th"><head><meta charset="utf-8">' +
      '<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap" rel="stylesheet"><title>ขออนุมัติเบิกน้ำมัน ' +
      escapeHtml(formatThaiDateFull(confirmedPlan.date)) + "</title><style>" + css + "</style></head><body>" + body + "</body></html>");
    w.document.close();
    w.focus();
    // รอตราเทศบาล + ฟอนต์โหลดก่อน แล้วย่อใบขออนุมัติที่ยาวเกิน 1 หน้าให้พอดีหน้าเดียว แล้วจึงสั่งพิมพ์
    var imgs = Array.prototype.slice.call(w.document.images);
    Promise.all(imgs.map(function (im) {
      return im.complete ? null : new Promise(function (res) { im.onload = im.onerror = res; });
    }).concat([w.document.fonts && w.document.fonts.ready ? w.document.fonts.ready : null])).then(function () {
      fitApprovalFormsToPage(w.document);
      setTimeout(function () { w.print(); }, 200);
    });
  }

  /* ---------------------------------------------------------
     Control workplan generation — template text filled in with
     mock spray-team assignments/dates/steps (not free-form AI
     generation, see BUILD-PLAN.md assumption)
     --------------------------------------------------------- */
  /* ---------------------------------------------------------
     ร่างแผนปฏิบัติงาน (แบบตารางของหน่วยงาน, 2026-11-30) — 1 แผ่นต่อทีมพ่นต่อวัน สำหรับวันที่เลือกในตัวกรอง
     "กรองดูวันครบกำหนดพ่น" (ล้างตัวกรอง = วันนี้) แถว = ทุกจุดที่มีรอบพ่น Day 1/7 (ยังไม่ติ๊กพ่นแล้ว) ตรงกับวันนั้น
     ใช้วันพ่นจริง (รวมวันที่เลื่อน) — รอบที่ 1 = Day 1, รอบที่ 2 = Day 7 (ผู้ใช้กำหนด 2026-11-30 — Day 0 ไม่อยู่ในแผนปฏิบัติงาน)
     วัสดุตั้งต้น ดีเซล 4 ลิตร / แก๊สฯ95 1 ลิตร / น้ำยาเคมี 333 ml ต่อจุด (แก้ได้) — ปธ.อสม. ติ๊กให้ถ้าระบบแจ้งกลุ่ม อสม.
     รอบนั้นแล้ว (แจ้ง อสม. ครั้งที่ 1 = Day 1, ครั้งที่ 2 = Day 7) ปธ.ชุมชนติ๊กเอง
     --------------------------------------------------------- */
  var WP_DEFAULT_MATERIALS = { diesel: 4, gas: 1, chem: 333 };
  var WP_ROUNDS = [1, 7]; // รอบที่ 1 = Day 1, รอบที่ 2 = Day 7
  var THAI_MONTHS_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  var asmSentByPlanRound = {}; // "planKey|round" -> true เมื่อแจ้งกลุ่ม อสม. รอบนั้นแล้ว (จาก asm-sync.js)
  var wpSheets = []; // [{ teamId, header, rows: [...] }]
  var wpDate = null;

  function formatThaiDateFull(d) {
    return d.getDate() + " " + THAI_MONTHS_FULL[d.getMonth()] + " " + (d.getFullYear() + 543);
  }

  function wpHeaderStorageKey(teamId) { return "aidsrp.workplanTeamHeader." + teamId; }

  function wpLoadHeader(teamId) {
    try { return localStorage.getItem(wpHeaderStorageKey(teamId)) || ""; } catch (e) { return ""; }
  }

  function wpSaveHeader(teamId, text) {
    try { localStorage.setItem(wpHeaderStorageKey(teamId), text); } catch (e) { /* ไม่มีที่เก็บก็ไม่เป็นไร */ }
  }

  function buildWorkplanSheets(date) {
    var byTeam = {};
    getSortedWorkplanRows().forEach(function (row) {
      var poolItem = row.poolItem, entry = row.entry;
      WP_ROUNDS.forEach(function (r) {
        if (row.sprayDone && row.sprayDone[r]) return;
        if (!sameYMD(rowSprayDate(poolItem, String(r)), date)) return;
        var planKey = planKeyOf(poolItem);
        var t = entry.assignedTeamId;
        (byTeam[t] = byTeam[t] || []).push({
          seq: poolItem.area.seq || "",
          name: poolItem.area.patientName || "",
          phone: poolItem.area.phone || "",
          time: entry.hour + "." + entry.minute + " น.",
          sortTime: entry.hour + entry.minute,
          community: communityOfLocation(poolItem.area, poolItem.loc) || poolItem.area.community || "",
          place: poolItem.loc.type === "home" ? (poolItem.loc.address || "") : (poolItem.loc.name || ""),
          round: WP_ROUNDS.indexOf(r) + 1,
          planKey: planKey, day: r, inAsmQueue: ASM_SPRAY_DISEASES.indexOf(poolItem.area.diseaseId) !== -1, key: poolItem.key,
          asm: !!asmSentByPlanRound[planKey + "|" + r],
          comm: false,
          diesel: WP_DEFAULT_MATERIALS.diesel, gas: WP_DEFAULT_MATERIALS.gas, chem: WP_DEFAULT_MATERIALS.chem
        });
      });
    });
    return Object.keys(byTeam).sort().map(function (t) {
      var rows = byTeam[t].sort(function (x, y) { return x.sortTime.localeCompare(y.sortTime); });
      return { teamId: parseInt(t, 10), header: wpLoadHeader(t) || ("ทีมพ่น " + t), rows: rows };
    });
  }

  function wpNum(v) {
    var n = parseFloat(String(v).replace(/,/g, ""));
    return isFinite(n) ? n : 0;
  }

  function wpTotals(sheet) {
    return sheet.rows.reduce(function (acc, r) {
      acc.diesel += wpNum(r.diesel); acc.gas += wpNum(r.gas); acc.chem += wpNum(r.chem);
      return acc;
    }, { diesel: 0, gas: 0, chem: 0 });
  }

  function wpFormatTotal(n) {
    return Math.round(n * 100) / 100 === Math.round(n) ? Math.round(n).toLocaleString("en-US") : (Math.round(n * 100) / 100).toLocaleString("en-US");
  }

  // editable = ตารางบนเว็บ (มีช่องกรอก), ไม่ editable = ฉบับพิมพ์ (ข้อความล้วน)
  function wpSheetHtml(sheet, si, editable, date) {
    date = date || wpDate;
    var totals = wpTotals(sheet);
    var cell = function (ri, field, value, cls) {
      return editable
        ? '<input type="text" class="wp-input ' + (cls || "") + '" data-sheet="' + si + '" data-row="' + ri + '" data-field="' + field + '" value="' + escapeHtml(value) + '">'
        : escapeHtml(value);
    };
    var check = function (ri, field, on) {
      return editable
        ? '<input type="checkbox" class="wp-check" data-sheet="' + si + '" data-row="' + ri + '" data-field="' + field + '"' + (on ? " checked" : "") + ' aria-label="' + (field === "asm" ? "ประสาน อสม." : "ประสานชุมชน") + '">'
        : '<span class="wp-box">' + (on ? "&#10003;" : "") + "</span>";
    };
    var rowsHtml = sheet.rows.length ? sheet.rows.map(function (r, ri) {
      return "<tr>" +
        '<td class="wp-c">' + (ri + 1) + "</td>" +
        '<td class="wp-c">' + escapeHtml(r.seq) + "</td>" +
        '<td><div>' + escapeHtml(r.name) + '</div><div class="wp-sub">' + escapeHtml(r.phone) + "</div></td>" +
        '<td class="wp-c">' + cell(ri, "time", r.time, "wp-time") + "</td>" +
        '<td class="wp-c">' + escapeHtml(r.community) + "</td>" +
        "<td>" + cell(ri, "place", r.place, "wp-place") + "</td>" +
        '<td class="wp-c">' + r.round + "</td>" +
        '<td class="wp-c">' + check(ri, "asm", r.asm) + "</td>" +
        '<td class="wp-c">' + check(ri, "comm", r.comm) + "</td>" +
        '<td class="wp-c">' + cell(ri, "diesel", r.diesel, "wp-num") + "</td>" +
        '<td class="wp-c">' + cell(ri, "gas", r.gas, "wp-num") + "</td>" +
        '<td class="wp-c">' + cell(ri, "chem", r.chem, "wp-num") + "</td>" +
        "</tr>";
    }).join("") : '<tr><td colspan="12" class="wp-c">ไม่มีจุดพ่นของทีมนี้ในวันที่เลือก</td></tr>';
    return '<div class="wp-sheet">' +
      '<div class="wp-title">แผนการปฏิบัติงานป้องกันและควบคุมโรคไข้เลือดออก พ.ศ.' + (date.getFullYear() + 543) + "</div>" +
      '<div class="wp-head-row">' +
        '<div class="wp-team">' + (editable
          ? '<input type="text" class="wp-input wp-team-input" data-sheet="' + si + '" data-field="header" value="' + escapeHtml(sheet.header) + '" placeholder="ทีมพ่น / หัวหน้าทีม / เบอร์โทร" aria-label="ชื่อทีมพ่น หัวหน้าทีม และเบอร์โทร">'
          : escapeHtml(sheet.header)) + "</div>" +
        '<div class="wp-date">วันที่ ' + escapeHtml(formatThaiDateFull(date)) + "</div>" +
      "</div>" +
      '<table class="wp-table">' +
        "<thead>" +
          '<tr><th rowspan="2">ลำดับ</th><th rowspan="2">รายที่</th><th rowspan="2">ชื่อ-สกุล</th><th rowspan="2">เวลา</th><th rowspan="2">ชุมชน</th>' +
          '<th rowspan="2">สถานที่</th><th rowspan="2">รอบที่</th><th colspan="2">ประสาน</th><th colspan="3">รายการวัสดุวิทยาศาสตร์ที่เบิก</th></tr>' +
          "<tr><th>ปธ.อสม.</th><th>ปธ.ชุมชน</th><th>ดีเซล<br>(ลิตร)</th><th>แก๊สฯ95<br>(ลิตร)</th><th>น้ำยาเคมี<br>(ml)</th></tr>" +
        "</thead>" +
        "<tbody>" + rowsHtml + "</tbody>" +
        '<tfoot><tr><td colspan="9" class="wp-c"><strong>รวม</strong></td>' +
          '<td class="wp-c" data-total="diesel"><strong>' + wpFormatTotal(totals.diesel) + "</strong></td>" +
          '<td class="wp-c" data-total="gas"><strong>' + wpFormatTotal(totals.gas) + "</strong></td>" +
          '<td class="wp-c" data-total="chem"><strong>' + wpFormatTotal(totals.chem) + "</strong></td></tr></tfoot>" +
      "</table>" +
      '<div class="wp-note">**เวลาอาจมีการเปลี่ยนแปลงเล็กน้อยตามสถานการณ์ในการออกพื้นที่</div>' +
    "</div>";
  }

  function renderWorkplanSheets() {
    if (!wpSheets.length) {
      els.workplanSheets.innerHTML = '<p class="area-select-summary">ไม่มีจุดพ่นในวันที่ ' + escapeHtml(formatThaiDateFull(wpDate)) +
        ' — เลือกวันอื่นที่ "กรองดูวันครบกำหนดพ่น" ด้านบน แล้วกดสร้างร่างแผนใหม่</p>';
      return;
    }
    els.workplanSheets.innerHTML = wpSheets.map(function (sh, i) { return wpSheetHtml(sh, i, true); }).join("");
  }

  function generateWorkplan() {
    wpDate = getWorkplanFilterDate() || startOfDay(new Date());
    wpSheets = buildWorkplanSheets(wpDate);
    renderWorkplanSheets();
    els.btnConfirmWorkplan.disabled = !wpSheets.length;
    els.btnPrintWorkplan.style.display = wpSheets.length ? "" : "none";
    els.workplanStatus.innerHTML = "";
  }

  // พิมพ์/บันทึก PDF — เปิดหน้าต่างใหม่ที่มีแค่ตาราง (ค่าที่แก้ล่าสุด) แล้วสั่งพิมพ์
  function printWorkplan() {
    if (!wpSheets.length) return;
    var w = window.open("", "_blank");
    if (!w) { els.workplanStatus.textContent = "เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — อนุญาตป๊อปอัปสำหรับเว็บนี้แล้วลองอีกครั้ง"; return; }
    var css =
      "@page{size:A4 portrait;margin:10mm}body{font-family:'Sarabun','TH Sarabun New',Tahoma,sans-serif;color:#000;margin:0}" +
      ".wp-sheet{page-break-after:always}.wp-sheet:last-child{page-break-after:auto}" +
      ".wp-title{text-align:center;font-size:16pt;font-weight:700;border:1px solid #000;padding:6px;margin-bottom:6px}" +
      ".wp-head-row{display:flex;align-items:baseline;margin-bottom:6px}.wp-team{color:#c00;font-weight:700;font-size:11pt;flex:1}" +
      ".wp-date{font-size:14pt;font-weight:700;flex:2;text-align:center;padding-right:10%}" +
      ".wp-table{width:100%;border-collapse:collapse;font-size:10pt}.wp-table th,.wp-table td{border:1px solid #000;padding:3px 4px;vertical-align:middle}" +
      ".wp-table th{background:#dde8f6}.wp-c{text-align:center}.wp-sub{margin-top:4px}" +
      ".wp-box{display:inline-block;width:16px;height:16px;border:1.5px solid #000;line-height:16px;font-weight:700}" +
      ".wp-note{color:#c00;margin-top:6px;font-size:11pt}";
    w.document.write('<!doctype html><html lang="th"><head><meta charset="utf-8"><title>แผนปฏิบัติงาน ' + escapeHtml(formatThaiDateFull(wpDate)) +
      "</title><style>" + css + "</style></head><body>" +
      wpSheets.map(function (sh, i) { return wpSheetHtml(sh, i, false); }).join("") + "</body></html>");
    w.document.close();
    w.focus();
    setTimeout(function () { w.print(); }, 300);
  }

  // "11.00 น." / "11:00" / "9.30" -> "11:00" (ไม่ใช่เวลา -> "")
  function wpParseTime(text) {
    var m = String(text || "").match(/(\d{1,2})\s*[.:]\s*(\d{2})/);
    if (!m || parseInt(m[1], 10) > 23 || parseInt(m[2], 10) > 59) return "";
    return pad2(parseInt(m[1], 10)) + ":" + m[2];
  }

  // ยืนยันแผน -> คิวแจ้ง อสม. ใช้วัน/เวลาตามแผนนี้ (asm-sync.js -> Worker /asm/confirm-plan)
  // รอบที่แจ้ง อสม. ไปแล้วแต่วัน/เวลาเปลี่ยน Worker ส่งข้อความแก้ไขทันที รอบที่ยังไม่แจ้งส่ง 16:00 น. วันก่อนพ่นตามเดิม
  var confirmedPlan = null; // { date, sheets } — สำเนาแผนตอนกดยืนยัน ใช้ร่างใบขออนุมัติเบิกน้ำมัน

  function confirmWorkplan() {
    if (!wpSheets.length) return;
    confirmedPlan = { date: new Date(wpDate.getTime()), sheets: JSON.parse(JSON.stringify(wpSheets)) };
    // บันทึกทุกเคสในแผนที่ยืนยันลงแท็บ "แผนควบคุมโรค" ทันที (รวมจุดที่ใช้ค่าเริ่มต้น ยังไม่เคยแก้) — หน้า Field Tracking อ่านจากแท็บนี้
    var confirmedAreaIds = {};
    wpSheets.forEach(function (sh) {
      sh.rows.forEach(function (row) {
        if (!row.key) return;
        confirmedAreaIds[parseInt(row.key, 10)] = true;
        if (row.day === 1 || row.day === 7) {
          confirmedDateByKey[row.key] = confirmedDateByKey[row.key] || {};
          confirmedDateByKey[row.key][row.day] = ymd(wpDate);
        }
      });
    });
    Object.keys(confirmedAreaIds).forEach(function (id) { persistArea(parseInt(id, 10)); });
    els.btnGenerateApproval.disabled = false;
    els.workplanStatus.innerHTML = '<span class="badge badge-confirmed">' + ICON_CHECK + "ยืนยันใช้แผนนี้แล้ว &middot; " + formatThaiDateTime(new Date()) + "</span>" +
      ' <a class="btn btn-outline btn-sm" href="field-tracking.html?date=' + ymd(wpDate) + '">ติดตามทีมพ่นวันที่ ' + escapeHtml(formatThaiDate(wpDate)) + ' (Field Tracking) →</a>';
    var items = [];
    wpSheets.forEach(function (sh) {
      sh.rows.forEach(function (row) {
        if (row.inAsmQueue) items.push({ planKey: row.planKey, round: row.day, date: ymd(wpDate), time: wpParseTime(row.time) });
      });
    });
    if (items.length) {
      els.workplanStatus.insertAdjacentHTML("beforeend", ' <span class="body-secondary" id="workplan-asm-status">กำลังอัปเดตคิวแจ้ง อสม....</span>');
      document.dispatchEvent(new CustomEvent("aidsrp:asm-confirm-plan", { detail: { items: items } }));
    }

    // รอบ 20: once the workplan is confirmed, carry the user straight on
    // to the next step (drafting the fuel/chemical approval request)
    // instead of leaving them to scroll down and find it themselves.
    var approvalPanel = document.getElementById("control-plan-approval-panel");
    if (approvalPanel) approvalPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ---------------------------------------------------------
     Event wiring
     --------------------------------------------------------- */
  function initEvents() {
    // Tab click (รอบ 16: independent on/off toggle, not exclusive-select) —
    // clicking a tab that's NOT active adds it to that case's active-location
    // set (so both "home" and "work" can be active together); clicking a tab
    // that IS active removes it, but only if the other location is also
    // active (a case must always keep at least 1 active location — clicking
    // the sole remaining active tab is a no-op). Re-renders the whole list
    // (fields shown depend on the active set) plus the workplan table/
    // mini-map that read from the same pool.
    // รอบ 18: "ไฟล์ต้นฉบับ" link click — mock only, same behaviour as
    // case-intake.js's .file-link handler (no real file to open in this
    // static prototype).
    els.areaSelectList.addEventListener("click", function (e) {
      var fileLink = e.target.closest(".file-link");
      if (fileLink && fileLink.getAttribute("href") === "#") {
        e.preventDefault();
      }
    });

    els.areaSelectList.addEventListener("click", function (e) {
      var tabBtn = e.target.closest(".loc-tab-btn");
      if (!tabBtn) return;
      var areaId = parseInt(tabBtn.getAttribute("data-area-id"), 10);
      var locType = tabBtn.getAttribute("data-loc-type");
      var activeTypes = activeLocTypesByAreaId[areaId] || ["home"];
      var idx = activeTypes.indexOf(locType);
      if (idx === -1) {
        activeTypes = activeTypes.concat([locType]);
      } else if (activeTypes.length > 1) {
        activeTypes = activeTypes.filter(function (t) { return t !== locType; });
      } // else: sole remaining active tab — no-op, keep at least 1 active
      activeLocTypesByAreaId[areaId] = activeTypes;
      renderAreaList();
      renderWorkplanSchedule();
      schedulePersist(areaId);
    });

    // Address / house-no / workplace-name text inputs — sync straight into
    // AREAS[i].locations[j] on every keystroke (no separate save step).
    // Deliberately does NOT re-render #area-select-list itself (that would
    // rebuild the input's innerHTML and steal focus/caret mid-typing) —
    // only the mini-map/workplan table, which live in separate containers,
    // are refreshed so their location-detail text stays in sync live.
    els.areaSelectList.addEventListener("input", function (e) {
      var fieldInput = e.target.closest("input[data-field]");
      if (!fieldInput) return;
      var areaId = parseInt(fieldInput.getAttribute("data-area-id"), 10);
      var locType = fieldInput.getAttribute("data-loc-type");
      var field = fieldInput.getAttribute("data-field"); // "address" | "houseNo" | "name"
      var loc = findLocation(areaId, locType);
      if (!loc) return;
      loc[field] = fieldInput.value;
      renderMiniMap(getSelectedPool());
      renderWorkplanSchedule();
      schedulePersist(areaId);
    });

    els.areaSelectList.addEventListener("change", function (e) {
      var radiusSelect = e.target.closest("select.radius-select");
      if (radiusSelect) {
        var rKey = getLocationKey(parseInt(radiusSelect.getAttribute("data-area-id"), 10), radiusSelect.getAttribute("data-loc-type"));
        radiusByKey[rKey] = parseInt(radiusSelect.value, 10);
        renderAreaList();
        renderWorkplanSchedule();
        schedulePersist(parseInt(radiusSelect.getAttribute("data-area-id"), 10));
        return;
      }

      var fuelTypeSelect = e.target.closest("select.fuel-type-select");
      if (fuelTypeSelect) {
        var fKey = getLocationKey(parseInt(fuelTypeSelect.getAttribute("data-area-id"), 10), fuelTypeSelect.getAttribute("data-loc-type"));
        fuelTypeByKey[fKey] = fuelTypeSelect.value;
        schedulePersist(parseInt(fuelTypeSelect.getAttribute("data-area-id"), 10));
        // No full renderAreaList()/renderWorkplanSchedule() needed — fuel
        // type doesn't affect the mini-map, household count, or workplan
        // table, only the aggregated ☑/☐ checkboxes computed at
        // buildApprovalText() generation time (from the pool's current
        // fuelType, read fresh via getSelectedPool() there).
        return;
      }
    });

    // เลื่อนวันพ่น Day 1/7 (เก็บที่ Worker ร่วมกับคิวแจ้ง อสม.)
    els.workplanScheduleBody.addEventListener("click", function (e) {
      var btn = e.target.closest(".btn-move-date, .btn-move-date-cancel, .btn-move-date-save, .btn-move-date-reset");
      if (!btn) return;
      var tr = btn.closest("tr[data-key]");
      var key = tr.getAttribute("data-key");
      if (btn.classList.contains("btn-move-date")) { editingDateKey = key; renderWorkplanSchedule(); return; }
      if (btn.classList.contains("btn-move-date-cancel")) { editingDateKey = null; renderWorkplanSchedule(); return; }
      var poolItem = getSelectedPool().filter(function (p) { return p.key === key; })[0];
      var entry = workplanEntryByKey[key];
      if (!poolItem || !entry) return;
      var date = btn.classList.contains("btn-move-date-save") ? tr.querySelector(".select-move-date").value : "";
      btn.disabled = true;
      setPlanSaveStatus("กำลังบันทึกวันพ่น...", false);
      document.dispatchEvent(new CustomEvent("aidsrp:asm-reschedule", { detail: { planKey: planKeyOf(poolItem), round: parseInt(entry.dayOffset, 10), date: date } }));
    });

    els.workplanScheduleBody.addEventListener("change", function (e) {
      var input = e.target.closest("[data-field]");
      if (!input) return;
      var tr = input.closest("tr[data-key]");
      if (!tr) return;
      var key = tr.getAttribute("data-key");
      var field = input.getAttribute("data-field"); // "team" | "dayOffset" | "hour" | "minute" | "sprayDone"

      // รอบ 17: "สถานะพ่นแล้ว" Day 0/1/7 checkboxes update sprayDoneByKey
      // (separate from workplanEntryByKey below) — re-rendering afterwards
      // may hide this row entirely if all 3 days are now checked.
      if (field === "sprayDone") {
        var sprayDone = getOrCreateSprayDone(key);
        var day = input.getAttribute("data-day");
        sprayDone[day] = input.checked;
        renderWorkplanSchedule();
        schedulePersist(parseInt(key, 10));
        return;
      }

      var entry = workplanEntryByKey[key];
      if (!entry) return;
      if (field === "team") {
        entry.assignedTeamId = parseInt(input.value, 10);
      } else {
        entry[field] = input.value; // dayOffset ("0"/"1"/"7") and hour/minute all stay as plain strings
      }
      renderWorkplanSchedule(); // re-sorts (team asc, then soonest -> latest) and re-renders the whole table
      schedulePersist(parseInt(key, 10));
    });

    // รอบ 14: date filter bar above the workplan table — every change
    // just re-runs renderWorkplanSchedule(), which already re-reads the
    // filter value on every call (see getWorkplanFilterDate() above), so
    // rows/badges/summary all stay in sync without any extra state.
    // รอบ 15: the native date input is now a day/month/year <select>
    // trio — changing any one of the 3 (re-)activates the filter (a
    // select always has some value chosen, so "active" is tracked
    // separately via workplanDateFilterActive rather than an empty
    // input value).
    [els.workplanDateFilterDay, els.workplanDateFilterMonth, els.workplanDateFilterYear].forEach(function (sel) {
      sel.addEventListener("change", function () {
        workplanDateFilterActive = true;
        renderWorkplanSchedule();
      });
    });
    els.btnWorkplanDateToday.addEventListener("click", function () {
      setWorkplanDateFilterSelects(new Date());
      workplanDateFilterActive = true;
      renderWorkplanSchedule();
    });
    els.btnWorkplanDateClear.addEventListener("click", function () {
      workplanDateFilterActive = false;
      renderWorkplanSchedule();
    });

    els.btnGenerateApproval.addEventListener("click", generateApproval);
    els.btnSendApproval.addEventListener("click", sendApproval);
    els.btnMockApprove.addEventListener("click", mockApprove);
    els.btnMockReject.addEventListener("click", mockReject);
    els.btnPrintApproval.addEventListener("click", printApproval);

    els.btnGenerateWorkplan.addEventListener("click", generateWorkplan);
    els.btnConfirmWorkplan.addEventListener("click", confirmWorkplan);
    els.btnPrintWorkplan.addEventListener("click", printWorkplan);
    // แก้ค่าในตารางร่างแผน (เวลา/สถานที่/วัสดุ/หัวทีม/ติ๊กประสาน) — เก็บไว้ใน wpSheets และคำนวณยอดรวมใหม่
    els.workplanSheets.addEventListener("input", function (e) {
      var el = e.target.closest("[data-sheet]");
      if (!el) return;
      var sh = wpSheets[parseInt(el.getAttribute("data-sheet"), 10)];
      var field = el.getAttribute("data-field");
      if (!sh) return;
      if (field === "header") { sh.header = el.value; wpSaveHeader(sh.teamId, el.value); return; }
      var row = sh.rows[parseInt(el.getAttribute("data-row"), 10)];
      if (!row) return;
      row[field] = el.type === "checkbox" ? el.checked : el.value;
      if (field === "diesel" || field === "gas" || field === "chem") {
        var t = wpTotals(sh);
        var foot = el.closest(".wp-sheet");
        ["diesel", "gas", "chem"].forEach(function (k) { foot.querySelector('[data-total="' + k + '"] strong').textContent = wpFormatTotal(t[k]); });
      }
    });
    els.workplanSheets.addEventListener("change", function (e) {
      if (e.target.classList.contains("wp-check")) { e.target.dispatchEvent(new Event("input", { bubbles: true })); return; }
      if (e.target.getAttribute("data-field") !== "time") return;
      var sh = wpSheets[parseInt(e.target.getAttribute("data-sheet"), 10)];
      var row = sh && sh.rows[parseInt(e.target.getAttribute("data-row"), 10)];
      if (!row) return;
      var hm = wpParseTime(e.target.value);
      if (!hm) {
        els.workplanStatus.textContent = "เวลาไม่ถูกต้อง — พิมพ์แบบ 9.30 หรือ 09:30";
        return;
      }
      row.time = hm.replace(":", ".") + " น.";
      row.sortTime = hm.replace(":", "");
      var entry = workplanEntryByKey[row.key];
      if (entry) {
        entry.hour = hm.slice(0, 2);
        entry.minute = hm.slice(3, 5);
        schedulePersist(parseInt(row.key, 10));
      }
      sh.rows.sort(function (x, y) { return x.sortTime.localeCompare(y.sortTime); });
      els.workplanStatus.textContent = "";
      renderWorkplanSheets();
      renderWorkplanSchedule();
    });
  }

  /* ---------------------------------------------------------
     เคสจริง -> AREAS + คืนค่าที่เคยเลือกจากแท็บ "แผนควบคุมโรค"
     --------------------------------------------------------- */
  function startOfDay(d) {
    var x = new Date(d.getTime());
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function applyCases(detail) {
    var clusterByKey = {};
    detail.clusters.forEach(function (cl) { clusterByKey[cl.clusterId] = cl; });
    var confirmed = {};
    (detail.state && detail.state.clusters || []).forEach(function (s) { if (s.status === "ยืนยันแล้ว") confirmed[s.clusterId] = true; });
    var planByKey = {};
    (detail.state && detail.state.controlPlan || []).forEach(function (r) { planByKey[r.planKey] = r; });

    AREAS = detail.cases.map(function (c, i) {
      var cl = c.clusterId ? clusterByKey[c.clusterId] : null;
      var workCommunity = (c.row && c.row.workCommunity) || "";
      // จุดพ่นของเคส (ผู้ใช้กำหนด 2026-12-03): ชุมชน (ที่อยู่) เป็นนอกพื้นที่ (กรอกไว้แต่ไม่อยู่ในตาราง 63 ชุมชน)
      // และมีที่ทำงาน -> ใช้เฉพาะจุดที่ทำงาน (ชุมชนที่ทำงาน + สถานที่ทำงาน/เรียน); มีทั้งที่อยู่และที่ทำงานในพื้นที่ -> ใช้ทั้ง 2 จุด
      var hasWork = !!(c.workplace || c.work || workCommunity);
      var homeOutside = homeCommunityOutside(c.community);
      var locations = (homeOutside && hasWork) ? [] : [{
        type: "home", label: "ที่อยู่ (บ้าน)", address: c.address || ("ต." + c.subdistrict), houseNo: "",
        lat: c.home ? c.home.lat : null, lng: c.home ? c.home.lng : null,
        baseHouseholdsAt100m: HOUSEHOLDS_PER_100M_ESTIMATE, defaultRadius: 100
      }];
      if (hasWork) {
        locations.push({
          type: "work", label: "สถานที่ทำงาน/เรียน", name: c.workplace || "สถานที่ทำงาน/เรียน",
          lat: c.work ? c.work.lat : null, lng: c.work ? c.work.lng : null,
          baseHouseholdsAt100m: HOUSEHOLDS_PER_100M_ESTIMATE, defaultRadius: 100
        });
      }
      return {
        id: i + 1, caseId: c.caseId,
        name: (homeOutside && hasWork)
          ? "ชุมชน" + (workCommunity || "-") + " (ที่ทำงาน/เรียน — ที่อยู่นอกพื้นที่)"
          : ((c.community ? c.community + " " : "") + (c.subdistrict ? "ต." + c.subdistrict : "")).trim() || c.address || "-",
        workCommunity: workCommunity, homeOutside: homeOutside && hasWork,
        clusterRef: cl ? cl.name + (confirmed[cl.clusterId] ? " (ยืนยันแล้ว)" : " (รอยืนยัน)") : "เคสเดี่ยว",
        riskLevel: cl ? "สูง" : "ปานกลาง",
        patientName: c.patientName,
        diseaseId: String(c.diseaseId || ""), community: c.community || "", address: c.address || "",
        seq: c.seq || "", phone: (c.row && c.row.phone) || "",
        caseFoundDate: startOfDay(c.received || c.found || c.onset), // Day 0 = วันที่รับแจ้ง (ผู้ใช้กำหนด 2026-12-10)
        sourceFile: c.caseId, sourceUrl: /^https:\/\//.test(c.fileUrl) ? c.fileUrl : "",
        locations: locations
      };
    });

    // ชุมชนของแต่ละจุด (ที่อยู่ / ที่ทำงาน) — แสดงคู่กับที่อยู่ในทุกแถบ/ตาราง
    AREAS.forEach(function (area) {
      area.locations.forEach(function (loc) {
        loc.community = communityOfLocation(area, loc) || (loc.type === "home" ? area.community : area.workCommunity) || "";
      });
    });

    activeLocTypesByAreaId = {}; radiusByKey = {}; fuelTypeByKey = {}; workplanEntryByKey = {}; sprayDoneByKey = {}; fieldStatusByKey = {};
    sprayDateOverrides = {}; editingDateKey = null;
    AREAS.forEach(function (area) {
      var active = [];
      area.locations.forEach(function (loc) {
        var saved = planByKey[area.caseId + ":" + loc.type];
        var key = getLocationKey(area.id, loc.type);
        if (!saved) { active.push(loc.type); return; } // ยังไม่เคยบันทึกแผน: ทุกจุดของเคสอยู่ในแผน (ที่อยู่ + ที่ทำงาน)
        if (saved.active === "Y") active.push(loc.type);
        if (saved.radius) radiusByKey[key] = parseInt(saved.radius, 10) || 100;
        if (saved.fuelType) fuelTypeByKey[key] = saved.fuelType;
        if (saved.place) { if (loc.type === "home") loc.address = saved.place; else loc.name = saved.place; }
        if (saved.team) {
          var t = String(saved.time || "08:00").split(":");
          workplanEntryByKey[key] = { assignedTeamId: parseInt(saved.team, 10) || 1, dayOffset: saved.dayOffset || "0", hour: t[0] || "08", minute: t[1] || "00" };
        }
        sprayDoneByKey[key] = { 0: saved.day0Done === "Y", 1: saved.day1Done === "Y", 7: saved.day7Done === "Y" };
        confirmedDateByKey[key] = { 1: saved.day1Confirmed || "", 7: saved.day7Confirmed || "" };
        fieldStatusByKey[key] = { 1: saved.day1Done || "", 7: saved.day7Done || "" }; // "กำลังพ่น" จากหน้า Field Tracking
      });
      activeLocTypesByAreaId[area.id] = active.length ? active : [area.locations[0].type];
    });

    loadInfo = { loading: false, error: detail.error, windowDays: detail.windowDays };
    renderAreaList();
    renderWorkplanSchedule();
    syncAsmSchedule(AREAS, true);
  }

  /* ---------------------------------------------------------
     แจ้ง อสม. ล่วงหน้า (FEAT-ASM-04) — ส่งตารางพ่น Day 0/1/7 ของแต่ละจุดไปที่ Worker (asm-sync.js)
     Worker แจ้งกลุ่ม LINE ของ อสม. ชุมชนนั้นทุกวัน 16:00 น. ก่อนวันพ่น 1 วัน
     เฉพาะเคสไข้เลือดออก (ยุงลาย) จุดที่ใช้ในแผน ยังพ่นไม่ครบ และ Day 7 ยังไม่ผ่านไป — นอกนั้นสั่งลบออกจากคิว
     --------------------------------------------------------- */
  var ASM_SPRAY_DISEASES = ["26", "27", "66"];

  function ymd(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function communityOfLocation(area, loc) {
    if (!window.AidsrpTeams) return "";
    var m = loc.type === "home"
      ? window.AidsrpTeams.match({ community: area.community, address: loc.address || area.address })
      : window.AidsrpTeams.match({ community: area.workCommunity, address: loc.name });
    return m ? m.community : "";
  }

  // ชุมชน (ที่อยู่) กรอกไว้แต่ไม่ใช่ชุมชนในเทศบาล = นอกพื้นที่ (ช่องว่าง = ไม่ทราบ ไม่นับเป็นนอกพื้นที่)
  function homeCommunityOutside(homeCommunity) {
    var h = String(homeCommunity || "").trim();
    return !!(h && window.AidsrpTeams && !window.AidsrpTeams.match({ community: h }));
  }

  function syncAsmSchedule(areas, fetchDates) {
    var entries = [], remove = [];
    var today = startOfDay(new Date());
    areas.forEach(function (area) {
      var active = activeLocTypesByAreaId[area.id] || ["home"];
      var day7 = new Date(area.caseFoundDate.getFullYear(), area.caseFoundDate.getMonth(), area.caseFoundDate.getDate() + 7);
      area.locations.forEach(function (loc) {
        var planKey = area.caseId + ":" + loc.type;
        var key = getLocationKey(area.id, loc.type);
        var done = sprayDoneByKey[key] || {};
        // พ้น Day 7 แล้ว: ไม่ส่งและไม่สั่งลบ — Worker ลบเองตามวันพ่นจริง (อาจถูกเลื่อนในหน้า ASM Coordination)
        if (day7 < today) return;
        if (ASM_SPRAY_DISEASES.indexOf(area.diseaseId) === -1 || active.indexOf(loc.type) === -1 ||
            isSprayFullyDone(done) || isNaN(area.caseFoundDate.getTime())) {
          remove.push(planKey);
          return;
        }
        var entry = workplanEntryByKey[key];
        entries.push({
          planKey: planKey,
          community: communityOfLocation(area, loc),
          place: loc.type === "home" ? "บ้าน" : "ที่ทำงาน/เรียน",
          foundDate: ymd(area.caseFoundDate),
          dayOffset: entry ? entry.dayOffset : "",
          time: entry ? entry.hour + ":" + entry.minute : "",
          radius: getRadiusForKey(key, loc),
          lat: loc.lat, lng: loc.lng,
          done: { 0: !!done[0], 1: !!done[1], 7: !!done[7] }
        });
      });
    });
    if (entries.length || remove.length) {
      document.dispatchEvent(new CustomEvent("aidsrp:asm-schedule", { detail: { entries: entries, remove: remove } }));
    }
    if (fetchDates && entries.length) {
      document.dispatchEvent(new CustomEvent("aidsrp:asm-dates-request", { detail: { planKeys: entries.map(function (x) { return x.planKey; }) } }));
    }
  }

  // บันทึกค่าที่เลือกของเคส (ทุกตำแหน่ง) ลงแท็บ "แผนควบคุมโรค" — รวบคำขอที่เกิดติดกันภายใน 0.8 วินาที
  var persistTimers = {};
  function schedulePersist(areaId) {
    if (!areaId) return;
    clearTimeout(persistTimers[areaId]);
    persistTimers[areaId] = setTimeout(function () { persistArea(areaId); }, 800);
  }

  function persistArea(areaId) {
    var area = getAreaById(areaId);
    if (!area) return;
    var active = activeLocTypesByAreaId[area.id] || ["home"];
    var records = area.locations.map(function (loc) {
      var key = getLocationKey(area.id, loc.type);
      var entry = workplanEntryByKey[key];
      var done = sprayDoneByKey[key] || {};
      return {
        planKey: area.caseId + ":" + loc.type, caseId: area.caseId, patientName: area.patientName,
        locType: loc.type === "home" ? "บ้าน" : "ที่ทำงาน/เรียน",
        place: loc.type === "home" ? loc.address : loc.name,
        active: active.indexOf(loc.type) !== -1 ? "Y" : "N",
        radius: String(getRadiusForKey(key, loc)), fuelType: getFuelTypeForKey(key),
        team: entry ? String(entry.assignedTeamId) : "", dayOffset: entry ? entry.dayOffset : "",
        time: entry ? entry.hour + ":" + entry.minute : "",
        day0Done: done[0] ? "Y" : "",
        day1Done: done[1] ? "Y" : (((fieldStatusByKey[key] || {})[1] === "กำลังพ่น") ? "กำลังพ่น" : ""),
        day7Done: done[7] ? "Y" : (((fieldStatusByKey[key] || {})[7] === "กำลังพ่น") ? "กำลังพ่น" : ""),
        day1Confirmed: (confirmedDateByKey[key] || {})[1] || "",
        day7Confirmed: (confirmedDateByKey[key] || {})[7] || ""
      };
    });
    setPlanSaveStatus("กำลังบันทึกแผนลงชีต...", false);
    syncAsmSchedule([area]);
    document.dispatchEvent(new CustomEvent("aidsrp:save-state", { detail: { tab: "controlPlan", records: records, requestId: "plan:" + area.caseId } }));
  }

  function setPlanSaveStatus(text, isError) {
    var el = document.getElementById("plan-save-status");
    if (!el) return;
    el.textContent = text;
    el.className = "body-secondary" + (isError ? " upload-ocr-status-error" : "");
  }

  document.addEventListener("aidsrp:state-saved", function (e) {
    var d = e.detail || {};
    if (String(d.requestId || "").indexOf("plan:") !== 0) return;
    setPlanSaveStatus(d.ok ? "บันทึกแผนลงชีตแล้ว " + formatThaiDateTime(new Date()) : "บันทึกแผนลงชีตไม่สำเร็จ: " + (d.error || ""), !d.ok);
  });
  document.addEventListener("aidsrp:asm-plan-confirmed", function (e) {
    var d = e.detail || {};
    var el = document.getElementById("workplan-asm-status");
    if (!el) return;
    if (!d.ok) {
      el.className = "upload-ocr-status-error";
      el.textContent = "อัปเดตคิวแจ้ง อสม. ไม่สำเร็จ: " + (d.error || "");
      return;
    }
    el.className = (d.errors && d.errors.length) ? "upload-ocr-status-error" : "body-secondary";
    el.textContent = "อัปเดตวัน/เวลาในคิวแจ้ง อสม. " + d.updated + " จุด" +
      (d.resent ? " · ส่งข้อความแก้ไขเวลาให้กลุ่ม อสม. " + d.resent + " จุด" : "") +
      (d.errors && d.errors.length ? " · ไม่สำเร็จ: " + d.errors.join("; ") : "");
  });
  document.addEventListener("aidsrp:asm-queue", function (e) {
    var d = e.detail || {};
    if (!d.ok) return;
    asmSentByPlanRound = {};
    (d.rows || []).forEach(function (row) {
      if (row.newCaseSentAt) asmSentByPlanRound[row.planKey + "|0"] = true;
      (row.rounds || []).forEach(function (r) { if (r.status === "sent") asmSentByPlanRound[row.planKey + "|" + r.round] = true; });
    });
  });
  document.addEventListener("aidsrp:asm-dates", function (e) {
    var d = e.detail || {};
    if (!d.ok) return;
    sprayDateOverrides = d.dates || {};
    renderWorkplanSchedule();
  });
  document.addEventListener("aidsrp:asm-rescheduled", function (e) {
    var d = e.detail || {};
    if (!d.ok) {
      setPlanSaveStatus("บันทึกวันพ่นไม่สำเร็จ: " + (d.error || ""), true);
      renderWorkplanSchedule();
      return;
    }
    if (d.dates && Object.keys(d.dates).length) sprayDateOverrides[d.planKey] = d.dates;
    else delete sprayDateOverrides[d.planKey];
    editingDateKey = null;
    renderWorkplanSchedule();
    setPlanSaveStatus("บันทึกวันพ่น Day " + d.round + " แล้ว — คิวแจ้ง อสม. ใช้วันเดียวกัน", false);
  });
  document.addEventListener("aidsrp:asm-synced", function (e) {
    var d = e.detail || {};
    if (!d.ok) setPlanSaveStatus("ส่งตารางแจ้ง อสม. ไม่สำเร็จ: " + (d.error || ""), true);
  });
  document.addEventListener("aidsrp:cases-loading", function () {
    loadInfo.loading = true;
    AREAS = [];
    renderAreaList();
    renderWorkplanSchedule();
  });
  document.addEventListener("aidsrp:cases-ready", function (e) { applyCases(e.detail); });

  function init() {
    // รอบ 14: default the date filter to today so the highlight/summary
    // are immediately useful on page load (per BUILD-PLAN.md assumption).
    // รอบ 15: populate the day/month/year <select> option lists first,
    // then set them to today (workplanDateFilterActive already defaults
    // to true above).
    populateWorkplanDateFilterSelects();
    setWorkplanDateFilterSelects(new Date());
    if (window.AidsrpCases && window.AidsrpCases.last) {
      applyCases(window.AidsrpCases.last);
    } else {
      renderAreaList();
      renderWorkplanSchedule();
    }
    initEvents();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
