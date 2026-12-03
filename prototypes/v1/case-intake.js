/* =========================================================
   AI Disease Surveillance & Response Platform
   Case Intake — mock OCR review / notification / spot map pipeline
   (separate script from script.js: this page has its own DOM/state,
   dashboard's script.js is not reused here to avoid id collisions)
   ========================================================= */
(function () {
  "use strict";

  /* ---------------------------------------------------------
     Reference data — 5 investigation teams (เขต 1-5, mock)
     --------------------------------------------------------- */
  var TEAMS = {
    1: "ทีมสอบสวนโรค เขต 1",
    2: "ทีมสอบสวนโรค เขต 2",
    3: "ทีมสอบสวนโรค เขต 3",
    4: "ทีมสอบสวนโรค เขต 4",
    5: "ทีมสอบสวนโรค เขต 5"
  };

  /* ---------------------------------------------------------
     Subdistrict (ตำบล) -> investigation team (zone) mapping.
     Derived from the known service areas of each team (mock),
     used to re-route a case automatically when its subdistrict
     is corrected during inline edit. Unknown subdistrict values
     keep the case's existing team assignment unchanged.
     --------------------------------------------------------- */
  // ทีมรับผิดชอบหาจากตารางชุมชน -> ทีมของเทศบาล (team-routing.js) — ดู autoAssignTeam()
  var TEAM_ROUTING = window.AidsrpTeams;

  /* ---------------------------------------------------------
     โรคตามแบบ รง.506 (รหัส + ชื่อ) — คัดจากตัวอย่างฟอร์มจริงที่ผู้ใช้ส่งมา เฉพาะรายการที่อ่านชัดเจน
     ใช้เป็นตัวเลือก dropdown "โรค" (ไม่พึ่ง Firestore) ควรตรวจกับรายการทางการอีกครั้ง
     --------------------------------------------------------- */
  var DISEASE_TYPES = [
    { id: "01", name: "อหิวาตกโรค" }, { id: "02", name: "อุจจาระร่วง" }, { id: "03", name: "อาหารเป็นพิษ" },
    { id: "04", name: "บิด (Dysentery, unspecified)" }, { id: "07", name: "Enteric fever" },
    { id: "10", name: "ตับอักเสบ (Hepatitis, unspecified)" }, { id: "11", name: "Hepatitis A" },
    { id: "12", name: "Hepatitis B" }, { id: "13", name: "Hepatitis C" }, { id: "14", name: "โรคตาแดง" },
    { id: "15", name: "ไข้หวัดใหญ่" }, { id: "16", name: "หัดเยอรมัน" }, { id: "17", name: "สุกใส" },
    { id: "18", name: "ไข้หรือไข้ไม่ทราบสาเหตุ" }, { id: "20", name: "โปลิโอมัยเอไลติส" }, { id: "21", name: "หัด" },
    { id: "23", name: "คอตีบ" }, { id: "24", name: "ไอกรน" }, { id: "25", name: "บาดทะยัก" },
    { id: "26", name: "ไข้เลือดออก (DHF)" }, { id: "27", name: "ไข้เลือดออกช็อก (DSS)" },
    { id: "28", name: "ไข้สมองอักเสบ (Encephalitis, unspecified)" }, { id: "29", name: "Japanese encephalitis" },
    { id: "30", name: "มาลาเรีย" }, { id: "31", name: "โรคปอดบวม (Pneumonia)" }, { id: "32", name: "วัณโรคปอด" },
    { id: "35", name: "โรคเรื้อน" }, { id: "42", name: "พิษสุนัขบ้า" }, { id: "43", name: "Leptospirosis" },
    { id: "44", name: "สครับไทฟัส" }, { id: "52", name: "คางทูม" }, { id: "65", name: "กล้ามเนื้ออ่อนปวกเปียกแบบเฉียบพลัน (AFP)" },
    { id: "66", name: "ไข้เด็งกี่ (Dengue fever)" }, { id: "71", name: "Hand Foot Mouth disease (HFM)" },
    { id: "72", name: "Melioidosis" }, { id: "84", name: "Chikungunya fever" }, { id: "85", name: "Botulism" },
    { id: "87", name: "Zika Virus" }, { id: "99", name: "โรคอื่นๆ (ระบุ)" }
  ];

  function diseaseNameById(id) {
    for (var i = 0; i < DISEASE_TYPES.length; i++) {
      if (DISEASE_TYPES[i].id === id) return DISEASE_TYPES[i].name;
    }
    return "";
  }

  function diseaseLabel(id) {
    return id ? (id + " " + diseaseNameById(id)) : "";
  }

  // เดาโรคจากข้อความที่ OCR อ่านได้ (รหัส 2 หลักตรงกับรายการ หรือคำสำคัญ) — เป็นข้อเสนอเท่านั้น ผู้ใช้เลือกแก้เองได้เสมอ
  var DISEASE_KEYWORDS = [
    { re: /dhf|เลือดออกรุนแรง/i, id: "26" },
    { re: /dss|ช็อก/i, id: "27" },
    { re: /dengue|เด็งกี|เดงกี|ไข้เลือดออก|ns1/i, id: "66" },
    { re: /hfmd|hand\s*foot|มือ\s*เท้า\s*ปาก/i, id: "71" },
    { re: /อาหารเป็นพิษ/, id: "03" },
    { re: /อุจจาระร่วง/, id: "02" },
    { re: /ไข้หวัดใหญ่|influenza/i, id: "15" },
    { re: /chikungunya|ชิคุนกุนยา/i, id: "84" },
    { re: /zika|ซิกา/i, id: "87" },
    { re: /malaria|มาลาเรีย/i, id: "30" },
    { re: /leptospirosis|เลปโต/i, id: "43" }
  ];

  function guessDiseaseId(text) {
    text = String(text || "");
    var codes = text.match(/(?:^|\D)(\d{2})(?!\d)/g) || [];
    for (var i = 0; i < codes.length; i++) {
      var code = codes[i].replace(/\D/g, "");
      if (diseaseNameById(code)) return code;
    }
    for (var k = 0; k < DISEASE_KEYWORDS.length; k++) {
      if (DISEASE_KEYWORDS[k].re.test(text)) return DISEASE_KEYWORDS[k].id;
    }
    return null;
  }

  // เลขประจำตัวประชาชน 13 หลัก: ตรวจ checksum (หลักที่ 13) — ใช้เตือนจุดที่ OCR น่าจะอ่านผิด ไม่บล็อกการบันทึก
  function nationalIdCheckDigit(first12) {
    var sum = 0;
    for (var i = 0; i < 12; i++) sum += parseInt(first12.charAt(i), 10) * (13 - i);
    return String((11 - (sum % 11)) % 10);
  }

  function isNationalIdChecksumValid(digits) {
    return /^\d{13}$/.test(digits) && nationalIdCheckDigit(digits.slice(0, 12)) === digits.charAt(12);
  }

  function formatNationalId(digits) {
    digits = String(digits || "");
    if (digits.length !== 13) return digits;
    return digits.charAt(0) + "-" + digits.slice(1, 5) + "-" + digits.slice(5, 10) + "-" + digits.slice(10, 12) + "-" + digits.charAt(12);
  }

  // เลขประจำตัวจำลองสำหรับเคสตัวอย่าง (ไม่ใช่เลขจริงของใคร)
  function mockNationalId(index) {
    var base = "11000000" + (index + 1 < 10 ? "000" : "00") + (index + 1);
    base = base.slice(0, 12);
    return base + nationalIdCheckDigit(base);
  }

  // พิกัด ละติจูด/ลองจิจูด <-> ตำแหน่งหมุดบนแผนที่จำลอง (กรอบประเทศไทยคร่าวๆ lat 5.5–21, lng 97–106)
  function mapToCoords(mapX, mapY) {
    return {
      lat: Math.round((21 - (mapY / 100) * 15.5) * 10000) / 10000,
      lng: Math.round((97 + (mapX / 100) * 9) * 10000) / 10000
    };
  }

  function coordsToMap(lat, lng) {
    return {
      x: Math.max(0, Math.min(100, ((lng - 97) / (106 - 97)) * 100)),
      y: Math.max(0, Math.min(100, ((21 - lat) / (21 - 5.5)) * 100))
    };
  }

  // แยก "ละติจูด, ลองจิจูด" จากข้อความช่องเดียว เช่น "19.8963, 99.8280" — คืน null ถ้ารูปแบบผิด/นอกประเทศไทย
  function parseCoordinateText(text) {
    var m = String(text || "").trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return null;
    var lat = parseFloat(m[1]);
    var lng = parseFloat(m[2]);
    if (isNaN(lat) || isNaN(lng) || lat < 5.5 || lat > 21 || lng < 97 || lng > 106) return null;
    return { lat: lat, lng: lng };
  }

  function composeAddress(c) {
    return [
      c.houseNo && "บ้านเลขที่ " + c.houseNo,
      c.villageNo && "หมู่ " + c.villageNo,
      c.village,
      c.subdistrict && "ต." + c.subdistrict,
      c.district && "อ." + c.district,
      c.province && "จ." + c.province
    ].filter(Boolean).join(" ");
  }

  // หาตำบลจากข้อความที่อยู่ช่องเดียว — จับ "ต./ตำบล <ชื่อ>"
  function detectSubdistrict(address) {
    var m = String(address || "").match(/(?:ต\.|ตำบล)\s*([^\s]+)/);
    return m ? m[1] : "";
  }

  // จับคู่ทีมจากชุมชน (ฟอร์มทะเบียน) หรือชื่อชุมชนในที่อยู่ — ไม่ทับทีมที่เจ้าหน้าที่เลือกเอง
  // ไม่พบในตาราง = ไม่มีทีม (ต้องเลือกเองก่อนยืนยัน) แทนการเดาทีม 1 ให้แจ้งผิดกลุ่ม
  // ชุมชนที่ใช้เลือกทีม/แจ้ง อสม. — ที่อยู่ก่อน ถ้าชุมชน (ที่อยู่) เป็นนอกพื้นที่เทศบาล (กรอกไว้แต่ไม่อยู่ในตาราง 63 ชุมชน)
  // หรือหาจากที่อยู่ไม่เจอ ให้ดูชุมชน (ที่ทำงาน) / ชื่อสถานที่ทำงานแทน (ผู้ใช้กำหนด 2026-12-03)
  // คืน { team, community, via, where: "home" | "work" } หรือ null
  function caseCommunity(c) {
    var x = c.extra || {};
    var home = String(x.homeCommunity || "").trim();
    // กรอกชุมชน (ที่อยู่) ไว้แล้วแต่ไม่อยู่ในตาราง = นอกพื้นที่ — ไม่ค้นชื่อชุมชนจากข้อความที่อยู่ต่อ (กันจับผิดชื่อ)
    var m = TEAM_ROUTING.match(home ? { community: home } : { address: c.address });
    if (m) { m.where = "home"; return m; }
    var w = TEAM_ROUTING.match({ community: x.workCommunity, address: x.workplace });
    if (w) { w.where = "work"; return w; }
    return null;
  }

  function autoAssignTeam(c) {
    if (c._teamManual) return;
    var m = caseCommunity(c);
    if (m) {
      c.zone = m.team;
      c._teamVia = m.where === "work"
        ? "ที่อยู่นอกพื้นที่ — ใช้ชุมชนที่ทำงาน " + m.community
        : (m.via === "community" ? "จับคู่จากชุมชน " + m.community : "พบชุมชน " + m.community + " ในที่อยู่");
    } else if (c._teamVia !== "ข้อมูลตัวอย่าง") {
      c.zone = null;
      c._teamVia = "";
    }
  }

  /* ---------------------------------------------------------
     Mock cases — OCR-extracted data awaiting human review.
     Case #1 is pre-seeded as already confirmed, to show the
     "downstream" state (notification log + pinned on map) on load.
     --------------------------------------------------------- */
  var CASES = [
    {
      id: 1,
      fileName: "รพ.สต.บ้านเป็ด_290857_case01.pdf",
      fileType: "PDF",
      fileSize: "842 KB",
      uploadedLabel: "19 ส.ค. 2569, 13:40 น.",
      patientName: "กิตติ มั่นคง",
      hn: "HN-57765",
      houseNo: "45",
      villageNo: "3",
      village: "บ้านเป็ดใหม่",
      subdistrict: "บ้านเป็ด",
      district: "เมือง",
      province: "ขอนแก่น",
      onsetDate: "14 ส.ค. 2569",
      labResult: "มือ เท้า ปาก (HFMD) — Positive",
      zone: 3,
      geoAccuracy: "high",
      geoAdjusted: false,
      status: "confirmed",
      latitude: 16.4419, longitude: 102.7856, // พิกัดสมมุติในพื้นที่ตามที่อยู่ (ไม่ใช่บ้านจริงของใคร)
      mapX: 22, mapY: 68,
      seedLogTimestamp: "19 ส.ค. 2569, 14:02 น."
    },
    {
      id: 2,
      fileName: "รพช.เมืองขอนแก่น_scan_0231.jpg",
      fileType: "JPEG",
      fileSize: "1.4 MB",
      uploadedLabel: "20 ส.ค. 2569, 08:05 น.",
      patientName: "สมหญิง ใจดี",
      hn: "HN-58231",
      houseNo: "12",
      villageNo: "4",
      village: "บ้านโนนสวรรค์",
      subdistrict: "หนองบัว",
      district: "เมือง",
      province: "ขอนแก่น",
      onsetDate: "15 ส.ค. 2569",
      labResult: "ไข้เลือดออก (Dengue NS1) — Positive",
      zone: 3,
      geoAccuracy: "low",
      geoAdjusted: false,
      status: "pending",
      latitude: 16.4560, longitude: 102.8215, // พิกัดสมมุติในพื้นที่ตามที่อยู่ (ไม่ใช่บ้านจริงของใคร)
      mapX: 30, mapY: 45
    },
    {
      id: 3,
      fileName: "รพ.นครราชสีมา_report_60142.pdf",
      fileType: "PDF",
      fileSize: "763 KB",
      uploadedLabel: "20 ส.ค. 2569, 08:12 น.",
      patientName: "ประเสริฐ ศรีสุข",
      hn: "HN-60142",
      houseNo: "5",
      villageNo: "2",
      village: "บ้านท่าช้าง",
      subdistrict: "ท่าช้าง",
      district: "เมือง",
      province: "นครราชสีมา",
      onsetDate: "16 ส.ค. 2569",
      labResult: "ไข้หวัดใหญ่ (Influenza A) — Positive",
      zone: 2,
      geoAccuracy: "high",
      geoAdjusted: false,
      status: "pending",
      latitude: 14.9707, longitude: 102.1366, // พิกัดสมมุติในพื้นที่ตามที่อยู่ (ไม่ใช่บ้านจริงของใคร)
      mapX: 55, mapY: 30
    },
    {
      id: 4,
      fileName: "รพ.แม่ริม_lab_59987.pdf",
      fileType: "PDF",
      fileSize: "690 KB",
      uploadedLabel: "20 ส.ค. 2569, 08:20 น.",
      patientName: "วาสนา บุญมี",
      hn: "HN-59987",
      houseNo: "33",
      villageNo: "7",
      village: "บ้านสันติสุข",
      subdistrict: "สันติสุข",
      district: "แม่ริม",
      province: "เชียงใหม่",
      onsetDate: "17 ส.ค. 2569",
      labResult: "โควิด-19 (RT-PCR) — Positive",
      zone: 1,
      geoAccuracy: "high",
      geoAdjusted: false,
      status: "pending",
      latitude: 18.9125, longitude: 98.9447, // พิกัดสมมุติในพื้นที่ตามที่อยู่ (ไม่ใช่บ้านจริงของใคร)
      mapX: 78, mapY: 55
    },
    {
      id: 5,
      fileName: "รพ.บางละมุง_foodpoison_61200.jpg",
      fileType: "JPEG",
      fileSize: "1.1 MB",
      uploadedLabel: "20 ส.ค. 2569, 08:31 น.",
      patientName: "อนุชา ทองแท้",
      hn: "HN-61200",
      houseNo: "8",
      villageNo: "1",
      village: "บ้านคลองใหญ่",
      subdistrict: "คลองใหญ่",
      district: "บางละมุง",
      province: "ชลบุรี",
      onsetDate: "18 ส.ค. 2569",
      labResult: "อาหารเป็นพิษ — ยืนยันทางคลินิก",
      zone: 4,
      geoAccuracy: "low",
      geoAdjusted: false,
      status: "pending",
      latitude: 12.9727, longitude: 100.9061, // พิกัดสมมุติในพื้นที่ตามที่อยู่ (ไม่ใช่บ้านจริงของใคร)
      mapX: 45, mapY: 80
    },
    {
      id: 6,
      fileName: "รพ.สต.เกาะแก้ว_dengue_58890.pdf",
      fileType: "PDF",
      fileSize: "905 KB",
      uploadedLabel: "20 ส.ค. 2569, 08:44 น.",
      patientName: "ละออ แสงจันทร์",
      hn: "HN-58890",
      houseNo: "21",
      villageNo: "5",
      village: "บ้านหาดทราย",
      subdistrict: "เกาะแก้ว",
      district: "เมือง",
      province: "สงขลา",
      onsetDate: "19 ส.ค. 2569",
      labResult: "ไข้เลือดออก (Dengue NS1) — Positive",
      zone: 5,
      geoAccuracy: "high",
      geoAdjusted: false,
      status: "pending",
      latitude: 7.1798, longitude: 100.5951, // พิกัดสมมุติในพื้นที่ตามที่อยู่ (ไม่ใช่บ้านจริงของใคร)
      mapX: 65, mapY: 20
    }
  ];

  // Snapshot the original mock map position of every case *before* any
  // manual geo-adjustment can happen, so "เลิกทำ" (undo) can restore it
  // exactly. Also seed the editing-mode flag used by the manual
  // lat/long entry flow below.
  CASES.forEach(function (c, idx) {
    c._teamVia = "ข้อมูลตัวอย่าง";
    c.caseId = "DEMO-" + ("00" + c.id).slice(-3); // เคสตัวอย่าง — แยกออกจากเคสจริงในชีตได้ด้วย prefix
    c._originalMapX = c.mapX;
    c._originalMapY = c.mapY;
    c._editingGeo = false;
    // โครงข้อมูลตามสเปค OCR Review: เลขประจำตัวประชาชน + ที่อยู่ช่องเดียว + พิกัดช่องเดียว + โรคแบบเลือกรหัส
    if (!c.nationalId) c.nationalId = mockNationalId(idx);
    if (!c.address) c.address = composeAddress(c);
    if (c.latitude === undefined) {
      var ll = mapToCoords(c.mapX, c.mapY);
      c.latitude = ll.lat;
      c.longitude = ll.lng;
    }
    c._originalLat = c.latitude;
    c._originalLng = c.longitude;
    if (!c.diseaseId) c.diseaseId = guessDiseaseId(c.labResult);
  });

  // บันทึกการแจ้งเตือนทีมผ่าน LINE (line-notify.js) — status: "sending" | "sent" | "error"
  var NOTIFICATIONS = [];
  var nextNotifyId = 1;


  function getCaseById(id) {
    for (var i = 0; i < CASES.length; i++) {
      if (CASES[i].id === id) return CASES[i];
    }
    return null;
  }

  // Id of the row currently in inline-edit mode (null = no row being edited).
  // Only one row can be edited at a time.
  var editingId = null;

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

  /* ---------------------------------------------------------
     Shared inline icons (thin-line, monochrome — matches DESIGN.md)
     --------------------------------------------------------- */
  var ICON_FILE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2h6l1 4H8l1-4Z"></path><path d="M6 6h12l1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L6 6Z"></path></svg>';
  var ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>';
  var ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"></path><path d="M22 2 15 22l-4-9-9-4 20-7Z"></path></svg>';
  var ICON_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5Z"></path></svg>';

  /* ---------------------------------------------------------
     DOM refs
     --------------------------------------------------------- */
  var els = {
    dropzone: document.getElementById("dropzone"),
    uploadFileList: document.getElementById("upload-file-list"),
    ocrPanelSubtitle: document.getElementById("ocr-panel-subtitle"),
    ocrTableBody: document.getElementById("ocr-table-body"),
    spotmapWrap: document.getElementById("spotmap-wrap"),
    notifPanelSubtitle: document.getElementById("notif-panel-subtitle"),
    notificationLog: document.getElementById("notification-log")
  };

  /* ---------------------------------------------------------
     Render: Upload file list (sample data; status label reflects
     whether the row has since been confirmed by a human)
     --------------------------------------------------------- */
  function renderUploadList() {
    els.uploadFileList.innerHTML = "";
    CASES.forEach(function (c) {
      var confirmed = c.status === "confirmed";
      var statusHtml = confirmed
        ? '<span class="badge badge-confirmed upload-file-status">ประมวลผลและแจ้งเตือนแล้ว</span>'
        : '<span class="badge badge-neutral upload-file-status">แปลงข้อมูลสำเร็จ &middot; พร้อมตรวจสอบ</span>';

      var item = document.createElement("div");
      item.className = "upload-file-item";
      item.innerHTML =
        '<div class="upload-file-icon">' + ICON_FILE + "</div>" +
        '<div class="upload-file-info">' +
          '<span class="upload-file-name">' + c.fileName + "</span>" +
          '<span class="upload-file-meta">' +
            "<span>" + c.fileType + " &middot; " + c.fileSize + "</span>" +
            "<span>อัปโหลดเมื่อ " + c.uploadedLabel + "</span>" +
          "</span>" +
        "</div>" +
        statusHtml;
      els.uploadFileList.appendChild(item);
    });
  }

  /* ---------------------------------------------------------
     Render: OCR review table
     --------------------------------------------------------- */
  function coordText(c) {
    return (c.latitude !== undefined && c.latitude !== null && c.longitude !== undefined && c.longitude !== null)
      ? c.latitude.toFixed(4) + ", " + c.longitude.toFixed(4)
      : "";
  }

  // ตำแหน่งพิกัด: ช่องเดียว "ละติจูด, ลองจิจูด" เช่น 19.8963, 99.8280
  function geoCellHtml(c) {
    if (c._editingGeo) {
      return (
        '<div class="geo-cell">' +
          '<span class="geo-note">ละติจูด, ลองจิจูด เช่น 19.8963, 99.8280</span>' +
          '<input type="text" class="input-inline" id="geo-coord-input-' + c.id + '" placeholder="19.8963, 99.8280" aria-label="ตำแหน่งพิกัด (ละติจูด, ลองจิจูด)" value="' + escapeHtml(coordText(c)) + '">' +
          '<div class="row-actions">' +
            '<button type="button" class="btn btn-primary btn-sm btn-save-geo" data-id="' + c.id + '">บันทึกพิกัด</button>' +
            '<button type="button" class="btn btn-outline btn-sm btn-cancel-geo" data-id="' + c.id + '">ยกเลิก</button>' +
          "</div>" +
        "</div>"
      );
    }

    var text = coordText(c);
    var badge;
    if (c.geoAdjusted) badge = '<span class="badge badge-adjusted">ปรับพิกัดด้วยมือแล้ว</span>';
    else if (!text || c.geoAccuracy === "low") badge = '<span class="badge badge-flag">' + (text ? "พิกัดแม่นยำต่ำ" : "ยังไม่มีพิกัด") + "</span>";
    else badge = '<span class="geo-note">พิกัดแม่นยำสูง</span>';

    return (
      '<div class="geo-cell">' +
        (text ? '<span class="cell-primary">' + escapeHtml(text) + "</span>" : "") +
        badge +
        '<div class="row-actions">' +
          '<button type="button" class="btn btn-outline btn-sm btn-start-geo" data-id="' + c.id + '">' + (text ? "แก้ไขพิกัด" : "ระบุพิกัด") + "</button>" +
          (c.geoAdjusted ? '<button type="button" class="btn btn-outline btn-sm btn-toggle-geo" data-id="' + c.id + '">เลิกทำ</button>' : "") +
        "</div>" +
      "</div>"
    );
  }

  // สถานะการบันทึกลง Google Sheet ของแถวที่ยืนยันแล้ว (case-intake-sheet.js) — แสดงเมื่อเชื่อมชีตไว้แล้วเท่านั้น
  function sheetEnabled() {
    return !!(window.AidsrpCaseSheet && window.AidsrpCaseSheet.enabled);
  }

  function sheetStatusHtml(c) {
    if (!sheetEnabled()) return "";
    if (c._sheetStatus === "saving") {
      return '<div class="sheet-save-status">' +
        (c._file && !c._driveUrl ? "กำลังบันทึกลง Google Sheet และอัปโหลดไฟล์ต้นฉบับไป Google Drive..." : "กำลังบันทึกลง Google Sheet...") +
        "</div>";
    }
    if (c._sheetStatus === "saved") {
      return '<div class="sheet-save-status sheet-save-ok">บันทึกลง Google Sheet แล้ว' +
        (c._driveUrl ? ' · <a href="' + escapeHtml(c._driveUrl) + '" target="_blank" rel="noopener">เปิดไฟล์ต้นฉบับใน Drive</a>' : "") +
        "</div>";
    }
    return (
      (c._sheetStatus === "error" ? '<div class="sheet-save-status sheet-save-error">บันทึกลงชีตไม่สำเร็จ: ' + escapeHtml(c._sheetError || "") + "</div>" : "") +
      '<div class="row-actions" style="margin-top:6px;">' +
        '<button type="button" class="btn btn-outline btn-sm btn-save-sheet" data-id="' + c.id + '">' +
          (c._sheetStatus === "error" ? "ลองบันทึกอีกครั้ง" : "บันทึกลง Google Sheet") +
        "</button>" +
      "</div>"
    );
  }

  // ---- record ตามทะเบียนผู้ป่วยของหน่วยงาน (ชีต Google) — นิยามช่อง/รหัส/สูตรอยู่ใน register-fields.js ----
  var REG = window.AidsrpRegister;
  REG.diseases = DISEASE_TYPES; // ให้ฟอร์มแก้ไขจากตารางชีต (case-intake-sheet.js) ใช้รายการโรคชุดเดียวกัน

  // ช่องหลักจากตาราง OCR Review + ช่องทะเบียนที่กรอกในฟอร์มรายละเอียด (c.extra) -> คำนวณช่อง auto ให้ครบ
  function sheetRecordOf(c) {
    var hasCoords = typeof c.latitude === "number" && typeof c.longitude === "number";
    var record = REG.compute(Object.assign({}, c.extra || {}, {
      caseId: c.caseId,
      patientName: c.patientName || "",
      nationalId: String(c.nationalId || "").replace(/\D/g, ""),
      homeCoords: hasCoords ? c.latitude.toFixed(6) + ", " + c.longitude.toFixed(6) : "",
      address: c.address || "",
      subdistrict: c.subdistrict || "",
      onsetDate: c.onsetDate || "",
      diseaseId: c.diseaseId || ""
    }), diseaseNameById);
    record.receivedDate = REG.formatThaiShortDate(new Date()); // วันที่รับแจ้ง = วันที่กดยืนยันในระบบ (ชีตเขียนครั้งแรกครั้งเดียว)
    record.team = TEAMS[c.zone] || "";
    return record;
  }

  // แถวฟอร์ม "ข้อมูลครบตามทะเบียน" ใต้แถวเคส — ค่าที่พิมพ์เก็บลง c.extra ทันที (ไม่หายเมื่อตาราง render ใหม่)
  function registerRowHtml(c) {
    var filled = Object.keys(c.extra || {}).filter(function (k) { return c.extra[k]; }).length;
    return '<td colspan="8" class="register-cell">' +
      '<div class="register-head"><strong>ข้อมูลครบตามทะเบียนผู้ป่วย</strong>' +
        '<span class="body-secondary">กรอกแล้ว ' + filled + " ช่อง · บันทึกลง Google Sheet พร้อมกันตอนกดยืนยัน · ช่อง (คำนวณให้) ระบบเติมเอง</span>" +
        '<button type="button" class="btn btn-outline btn-sm btn-close-register" data-id="' + c.id + '">ปิด</button></div>' +
      REG.renderForm(REG.compute(Object.assign({}, c.extra || {}, { onsetDate: c.onsetDate, diseaseId: c.diseaseId }), diseaseNameById),
        { idPrefix: c.id + "-", diseases: DISEASE_TYPES }) +
      "</td>";
  }

  // ส่งให้ case-intake-sheet.js (module) บันทึก — ผลกลับมาทาง "case-intake:sheet-result"
  function saveCaseToSheet(c) {
    if (!sheetEnabled() || !c || c.status !== "confirmed") return;
    c._sheetStatus = "saving";
    c._sheetError = "";
    // ไฟล์ต้นฉบับส่งเฉพาะครั้งแรก — ฝั่งชีตเก็บลิงก์ Drive ไว้แล้วจะไม่อัปโหลดซ้ำอยู่ดี แต่ไม่ต้องส่งไฟล์ใหญ่ซ้ำ
    document.dispatchEvent(new CustomEvent("case-intake:save-to-sheet", {
      detail: { record: sheetRecordOf(c), file: c._driveUrl ? null : c._file }
    }));
  }

  function actionCellHtml(c, editing) {
    if (c.status === "confirmed") {
      return (
        '<span class="confirmed-check">' + ICON_CHECK + "ยืนยันแล้ว</span>" +
        '<div class="row-actions" style="margin-top:6px;">' +
          '<button type="button" class="btn btn-outline btn-sm btn-reopen-row" data-id="' + c.id + '">' + ICON_EDIT + "แก้ไข</button>" +
        "</div>" +
        sheetStatusHtml(c)
      );
    }
    if (editing) {
      return (
        '<div class="row-actions">' +
          '<button type="button" class="btn btn-primary btn-sm btn-save-edit" data-id="' + c.id + '">บันทึก</button>' +
          '<button type="button" class="btn btn-outline btn-sm btn-cancel-edit" data-id="' + c.id + '">ยกเลิก</button>' +
        "</div>"
      );
    }
    return (
      '<div class="row-actions">' +
        '<button type="button" class="btn btn-outline btn-sm btn-edit-row" data-id="' + c.id + '">' + ICON_EDIT + "แก้ไข</button>" +
        '<button type="button" class="btn btn-primary btn-sm btn-confirm" data-id="' + c.id + '">ยืนยัน</button>' +
        '<button type="button" class="btn btn-outline btn-sm btn-delete-row" data-id="' + c.id + '">ลบ</button>' +
      "</div>" +
      '<div class="row-actions" style="margin-top:6px;">' +
        '<button type="button" class="btn btn-outline btn-sm btn-toggle-register" data-id="' + c.id + '">' +
          (c._showRegister ? "ซ่อนข้อมูลทะเบียน" : "กรอกข้อมูลครบตามทะเบียน") + "</button>" +
      "</div>"
    );
  }

  /* -- Editable cells: ชื่อ-สกุล/HN, ที่อยู่/ตำบล-หมู่บ้าน, วันป่วย, ผลตรวจ.
     Each renders either plain text (default) or inline <input> fields
     (when the row is the one currently being edited). -- */
  function nameCellHtml(c, editing) {
    if (editing) {
      return (
        '<div class="edit-field-group">' +
          '<input type="text" class="input-inline" data-field="patientName" value="' + escapeHtml(c.patientName) + '" placeholder="ชื่อผู้ป่วย" aria-label="ชื่อผู้ป่วย">' +
          '<input type="text" class="input-inline" data-field="nationalId" inputmode="numeric" maxlength="17" value="' + escapeHtml(formatNationalId(c.nationalId)) + '" placeholder="เลขประจำตัวประชาชน 13 หลัก" aria-label="เลขประจำตัวประชาชน">' +
        "</div>"
      );
    }
    var digits = String(c.nationalId || "").replace(/\D/g, "");
    var idWarn = "";
    if (!digits) idWarn = '<span class="badge badge-flag">ยังไม่มีเลขประจำตัว</span>';
    else if (digits.length !== 13) idWarn = '<span class="badge badge-flag">เลขไม่ครบ 13 หลัก</span>';
    else if (!isNationalIdChecksumValid(digits)) idWarn = '<span class="badge badge-flag">เลขอาจอ่านผิด (checksum ไม่ผ่าน)</span>';
    return '<span class="cell-primary">' + escapeHtml(c.patientName) + '</span><span class="cell-secondary">' + escapeHtml(formatNationalId(digits)) + "</span>" + idWarn;
  }

  function addressCellHtml(c, editing) {
    if (editing) {
      return (
        '<div class="edit-field-group">' +
          '<input type="text" class="input-inline" data-field="address" value="' + escapeHtml(c.address) + '" placeholder="บ้านเลขที่ หมู่ ตำบล อำเภอ จังหวัด" aria-label="ที่อยู่ขณะป่วย">' +
          '<span class="cell-secondary edit-hint">ทีมรับผิดชอบจะจับคู่ใหม่เมื่อบันทึก ถ้าพบชื่อชุมชนของเทศบาลในที่อยู่</span>' +
        "</div>"
      );
    }
    if (c.status === "confirmed") {
      return (
        '<span class="cell-primary">' + escapeHtml(c.address) + "</span>" +
        '<span class="cell-secondary">ทีมรับผิดชอบ: ' + escapeHtml(TEAMS[c.zone] || "-") + "</span>"
      );
    }
    return (
      '<span class="cell-primary">' + escapeHtml(c.address) + "</span>" +
      '<label class="cell-secondary team-pick">ทีมรับผิดชอบ ' +
        '<select class="input-inline input-inline-md select-team" data-id="' + c.id + '" aria-label="ทีมรับผิดชอบ">' +
          '<option value="">-- เลือกทีม --</option>' +
          [1, 2, 3, 4, 5].map(function (t) {
            return '<option value="' + t + '"' + (c.zone === t ? " selected" : "") + ">" + TEAMS[t] + "</option>";
          }).join("") +
        "</select></label>" +
      '<span class="cell-secondary' + (c.zone ? "" : " upload-ocr-status-error") + '">' +
        escapeHtml(c._teamManual ? "เลือกเอง" : (c._teamVia || "ไม่พบชุมชนในตารางทีม — กรุณาเลือกทีม")) + "</span>"
    );
  }

  function onsetCellHtml(c, editing) {
    if (editing) {
      return '<input type="text" class="input-inline" data-field="onsetDate" value="' + escapeHtml(c.onsetDate) + '" placeholder="วันที่เริ่มป่วย" aria-label="วันที่เริ่มป่วย">';
    }
    return escapeHtml(c.onsetDate);
  }

  // โรค — dropdown เลือกโรคตามรหัส รง.506 (เช่น 66 ไข้เด็งกี่ (Dengue fever)) เจ้าหน้าที่เลือก/แก้ได้เสมอ
  // ถ้าเดาจากข้อความ OCR ได้จะเลือกให้ก่อนพร้อมข้อความเตือนให้ตรวจสอบ (ไม่ persist ลง Firestore)
  function diseaseCellHtml(c) {
    if (c.status === "confirmed") {
      return '<span class="cell-primary">' + (c.diseaseId ? escapeHtml(diseaseLabel(c.diseaseId)) : "-") + "</span>";
    }

    var optionsHtml = '<option value="">-- เลือกโรค --</option>' +
      DISEASE_TYPES.map(function (t) {
        var selected = (c.diseaseId === t.id) ? " selected" : "";
        return '<option value="' + escapeHtml(t.id) + '"' + selected + '>' + escapeHtml(t.id + " " + t.name) + "</option>";
      }).join("");

    var hint = c._diseaseFromOcr && c.diseaseId
      ? '<span class="cell-secondary edit-hint">เลือกจากข้อความในเอกสาร โปรดตรวจสอบ</span>'
      : "";

    return '<div class="geo-cell"><select class="input-inline select-disease-type" data-id="' + c.id + '">' + optionsHtml + "</select>" + hint + "</div>";
  }

  function renderOCRTable() {
    els.ocrTableBody.innerHTML = "";

    CASES.forEach(function (c) {
      var confirmed = c.status === "confirmed";
      var editing = c.id === editingId;
      var tr = document.createElement("tr");
      tr.className = confirmed ? "row-confirmed" : (editing ? "row-editing" : "");
      tr.setAttribute("data-row-id", c.id);
      tr.innerHTML =
        "<td>" +
          '<a class="file-link" href="#" data-case-id="' + c.id + '" data-file="' + c.fileName + '" title="' + (c._fileUrl ? "ดูภาพเอกสารต้นฉบับที่อัปโหลด" : "เปิดไฟล์ต้นฉบับใน Google Drive (จำลอง)") + '">' +
            ICON_FILE + "ไฟล์ต้นฉบับ" +
          "</a>" +
        "</td>" +
        "<td>" + nameCellHtml(c, editing) + "</td>" +
        "<td>" + addressCellHtml(c, editing) + "</td>" +
        "<td>" + onsetCellHtml(c, editing) + "</td>" +
        "<td>" + diseaseCellHtml(c) + "</td>" +
        "<td>" + geoCellHtml(c) + "</td>" +
        "<td>" +
          (confirmed
            ? '<span class="badge badge-confirmed">ยืนยันแล้ว</span>'
            : '<span class="badge badge-neutral">รอตรวจสอบ</span>') +
        "</td>" +
        "<td>" + actionCellHtml(c, editing) + "</td>";
      els.ocrTableBody.appendChild(tr);
      if (c._showRegister && !confirmed) {
        var regTr = document.createElement("tr");
        regTr.className = "register-row";
        regTr.setAttribute("data-register-id", c.id);
        regTr.innerHTML = registerRowHtml(c);
        els.ocrTableBody.appendChild(regTr);
        REG.bindCompute(regTr, { onsetDate: c.onsetDate, diseaseId: c.diseaseId }, diseaseNameById);
      }
    });

    var pending = CASES.filter(function (c) { return c.status === "pending"; }).length;
    var doneCount = CASES.length - pending;
    els.ocrPanelSubtitle.textContent = "รอตรวจสอบ " + pending + " รายการ · ยืนยันแล้ว " + doneCount + " รายการ";
  }

  /* ---------------------------------------------------------
     Render: Notification log (reuses .alert-list/.alert-item
     visual pattern from the dashboard for consistency)
     --------------------------------------------------------- */
  function renderNotificationLog() {
    var sentCount = NOTIFICATIONS.filter(function (n) { return n.status === "sent"; }).length;
    els.notifPanelSubtitle.textContent = "ส่งเข้ากลุ่ม LINE (ทีม SRRT / อสม.) แล้ว " + sentCount + " ครั้ง" +
      (NOTIFICATIONS.length > sentCount ? " · ไม่สำเร็จ/กำลังส่ง " + (NOTIFICATIONS.length - sentCount) + " ครั้ง" : "");
    els.notificationLog.innerHTML = "";

    if (NOTIFICATIONS.length === 0) {
      var empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "ยังไม่มีการแจ้งเตือนทีมสอบสวนโรค/อสม.";
      els.notificationLog.appendChild(empty);
      return;
    }

    NOTIFICATIONS.forEach(function (n) {
      var item = document.createElement("div");
      item.className = "alert-item";
      var badge = n.status === "sent" ? '<span class="badge badge-confirmed">ส่ง LINE แล้ว</span>'
        : n.status === "sending" ? '<span class="badge badge-neutral">กำลังส่ง...</span>'
        : '<span class="badge badge-danger">ส่งไม่สำเร็จ</span>';
      item.innerHTML =
        '<div class="alert-icon ' + (n.status === "error" ? "badge-danger" : "badge-confirmed") + '">' + ICON_SEND + "</div>" +
        '<div class="alert-body">' +
          '<div class="alert-top-row">' +
            '<span class="alert-title">' + escapeHtml(n.teamName) + (n.update ? " (อัปเดต)" : "") + "</span>" + badge +
          "</div>" +
          '<p class="body-secondary" style="font-size:14px;color:var(--color-text-primary)">' +
            escapeHtml(n.caseId) + " &middot; " + escapeHtml(n.area) +
          "</p>" +
          (n.status === "error" ? '<p class="body-secondary upload-ocr-status-error">' + escapeHtml(n.error || "") + "</p>" +
            '<button type="button" class="btn btn-outline btn-sm btn-retry-line" data-notify-id="' + n.notifyId + '">ส่งอีกครั้ง</button>' : "") +
          '<div class="alert-meta"><span>' + escapeHtml(n.timestampLabel) + "</span></div>" +
        "</div>";
      els.notificationLog.appendChild(item);
    });
  }

  /* ---------------------------------------------------------
     Render: Spot map — แผนที่จริงด้วย Leaflet + OpenStreetMap
     ปักหมุดเฉพาะเคสที่ยืนยันแล้วและมีพิกัด พร้อมวงรัศมีเฝ้าระวัง 100 เมตร
     --------------------------------------------------------- */
  var PIN_COLORS = { normal: "#8A9A5B", flagged: "#C9A66B", adjusted: "#7A6A53" };
  var spotMap = null;

  function renderSpotMap() {
    if (!spotMap) spotMap = window.AidsrpMap.create(els.spotmapWrap);
    if (!spotMap) return;
    spotMap.layer.clearLayers();

    var bounds = [];
    CASES.forEach(function (c) {
      if (c.status !== "confirmed" || typeof c.latitude !== "number" || typeof c.longitude !== "number") return;
      var flagged = c.geoAccuracy === "low" && !c.geoAdjusted;
      var adjusted = c.geoAdjusted; // ไม่ผูกกับ geoAccuracy — ปรับพิกัดด้วยมือได้ทุก accuracy tier
      var color = flagged ? PIN_COLORS.flagged : (adjusted ? PIN_COLORS.adjusted : PIN_COLORS.normal);
      var statusLabel = flagged ? "พิกัดแม่นยำต่ำ (ยังไม่ปรับ)" : (adjusted ? "ปรับพิกัดด้วยมือแล้ว" : "พิกัดแม่นยำสูง");
      var latlng = [c.latitude, c.longitude];

      L.circle(latlng, {
        radius: 100, color: color, weight: 1.5, fillColor: color, fillOpacity: 0.14,
        dashArray: flagged ? "5 4" : null
      }).addTo(spotMap.layer);
      L.circleMarker(latlng, { radius: 7, color: "#FFFFFF", weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip(escapeHtml(String(c.patientName || "").split(" ")[0]), { permanent: true, direction: "top", offset: [0, -8] })
        .bindPopup(
          "<strong>" + escapeHtml(c.patientName) + "</strong><br>" +
          escapeHtml(c.address) + "<br>" +
          escapeHtml(diseaseLabel(c.diseaseId)) + "<br>" +
          escapeHtml(TEAMS[c.zone] || "") + " · " + statusLabel + "<br>" +
          c.latitude.toFixed(4) + ", " + c.longitude.toFixed(4)
        )
        .addTo(spotMap.layer);
      bounds.push(latlng);
    });

    window.AidsrpMap.fit(spotMap.map, bounds);
  }

  /* ---------------------------------------------------------
     Actions
     --------------------------------------------------------- */
  // ⚠️ c.status เปลี่ยนได้จากฟังก์ชันนี้และ reopenCase() เท่านั้น ซึ่งถูกเรียกจาก click handler ของ
  // ปุ่ม "ยืนยัน" (.btn-confirm) / "แก้ไข" ของแถวที่ยืนยันแล้ว (.btn-reopen-row) เท่านั้น — ห้าม AI
  // (case-intake-diagnose.js/case-intake-upload.js) เรียกหรือแก้ c.status ตรงๆ เด็ดขาด ต้องรอคนกดเสมอ
  function confirmCase(id) {
    var c = getCaseById(id);
    if (!c || c.status === "confirmed") return;

    // ต้องกรอกช่องหลักให้ครบก่อนยืนยัน (ตรงกับ API-SPEC.md หัวข้อ 4: ยืนยันเคสที่ field จำเป็นว่าง → ปฏิเสธ)
    var missing = [];
    if (!String(c.patientName || "").trim()) missing.push("ชื่อผู้ป่วย");
    if (!/^\d{13}$/.test(String(c.nationalId || "").replace(/\D/g, ""))) missing.push("เลขประจำตัวประชาชน (13 หลัก)");
    if (!String(c.address || "").trim()) missing.push("ที่อยู่ขณะป่วย");
    if (!String(c.onsetDate || "").trim()) missing.push("วันที่เริ่มป่วย");
    if (!c.diseaseId) missing.push("โรค");
    if (!c.zone) missing.push("ทีมรับผิดชอบ");
    if (missing.length) {
      alert("ยังยืนยันไม่ได้ กรุณากรอก/เลือกให้ครบ: " + missing.join(", "));
      return;
    }

    c.status = "confirmed";
    var now = new Date();
    notifyTeam(c, now);

    saveCaseToSheet(c);
    renderOCRTable();
    renderUploadList();
    renderNotificationLog();
    renderSpotMap();
  }

  // แจ้งเคสเข้ากลุ่ม LINE ของทีมที่รับผิดชอบ — ไม่ส่งชื่อ/เลขบัตร/ที่อยู่เต็ม (ดู line-notify.js)
  function notifyTeam(c, now) {
    var record = sheetRecordOf(c);
    var cm = caseCommunity(c);
    var byWork = !c._teamManual && cm && cm.where === "work"; // ที่อยู่นอกพื้นที่ — ทีมรับเคสตามชุมชนที่ทำงาน
    var n = {
      notifyId: nextNotifyId++, caseId: c.caseId, teamId: c.zone, teamName: TEAMS[c.zone] || "ไม่ทราบทีม",
      area: byWork
        ? "ชุมชน" + cm.community + " (ที่ทำงาน/เรียน — ที่อยู่ผู้ป่วยอยู่นอกพื้นที่)"
        : [c.extra && c.extra.homeCommunity, c.subdistrict ? "ต." + c.subdistrict : ""].filter(Boolean).join(" ") || "-",
      disease: record.diseaseId ? record.diseaseId + " " + record.diseaseName : "",
      onsetDate: record.onsetDate, coords: (byWork && record.workCoords) || record.homeCoords,
      update: !!c._notifiedOnce, status: "sending", timestampLabel: formatThaiDateTime(now)
    };
    var firstConfirm = !c._notifiedOnce;
    c._notifiedOnce = true;
    NOTIFICATIONS.unshift(n);
    sendLine(n);
    if (firstConfirm) notifyAsmNewCase(c, record, now);
  }

  // แจ้ง อสม. "รับแจ้งเคสใหม่" (ไม่นับครั้ง) เข้ากลุ่ม LINE ของ อสม. ชุมชนนั้น (FEAT-ASM-04) — เฉพาะเคสไข้เลือดออก
  // ครั้งที่ 1-2 (พ่นยา Day 1 / Day 7) Worker ส่งเองจากตารางพ่นในหน้า Control Plan
  var ASM_DISEASES = ["26", "27", "66"];
  function notifyAsmNewCase(c, record, now) {
    if (ASM_DISEASES.indexOf(String(record.diseaseId || "")) === -1) return;
    var m = caseCommunity(c); // ชุมชนเดียวกับที่ใช้เลือกทีม (ที่อยู่ หรือที่ทำงานถ้าที่อยู่นอกพื้นที่)
    var n = {
      kind: "asm", notifyId: nextNotifyId++, caseId: c.caseId, diseaseId: String(record.diseaseId),
      community: m ? m.community : "", teamName: "อสม. ชุมชน" + (m ? m.community : " (ไม่ทราบชุมชน)"),
      area: "แจ้งเคสใหม่", status: "sending", timestampLabel: formatThaiDateTime(now)
    };
    NOTIFICATIONS.unshift(n);
    sendLine(n);
  }

  function sendLine(n) {
    n.status = "sending";
    n.error = "";
    document.dispatchEvent(new CustomEvent("case-intake:line-notify", { detail: n.kind === "asm" ? {
      kind: "asm", notifyId: n.notifyId, caseId: n.caseId, community: n.community, diseaseId: n.diseaseId
    } : {
      notifyId: n.notifyId, teamId: n.teamId, caseId: n.caseId, disease: n.disease, area: n.area,
      onsetDate: n.onsetDate, coords: n.coords, update: n.update
    } }));
  }

  // "เลิกทำ" — undo a manual adjustment and restore the original mock pin
  // position saved in c._originalMapX/Y before any edit ever happened.
  function toggleGeoAdjust(id) {
    var c = getCaseById(id);
    if (!c) return;
    c.geoAdjusted = false;
    c.latitude = c._originalLat;
    c.longitude = c._originalLng;
    c.mapX = c._originalMapX;
    c.mapY = c._originalMapY;
    c._editingGeo = false;
    renderOCRTable();
    renderSpotMap();
  }

  // Open the manual lat/long entry fields for a row (first time: blank
  // inputs; re-editing an already-adjusted row: pre-filled via geoCellHtml
  // reading c.latitude/c.longitude, which are left untouched here).
  function startGeoEdit(id) {
    var c = getCaseById(id);
    if (!c) return;
    c._editingGeo = true;
    renderOCRTable();
  }

  // "ยกเลิก" while entering coordinates — just closes the input fields,
  // no validation, no data changes.
  function cancelGeoEdit(id) {
    var c = getCaseById(id);
    if (!c) return;
    c._editingGeo = false;
    renderOCRTable();
  }

  // Validate and persist manually-entered coordinates (must fall inside a
  // rough Thailand bounding box, lat 5.5–21, lng 97–106). The Spot Map pins
  // read c.latitude/c.longitude directly; c.mapX/c.mapY are legacy fields
  // from the old abstract SVG map and are kept only for undo bookkeeping.
  function saveGeoCoordinates(id, text) {
    var c = getCaseById(id);
    if (!c) return;

    var parsed = parseCoordinateText(text);
    if (!parsed) {
      alert("กรุณากรอกพิกัดเป็น ละติจูด, ลองจิจูด ช่องเดียว เช่น 19.8963, 99.8280 (ต้องอยู่ในประเทศไทย: ละติจูด 5.5–21, ลองจิจูด 97–106)");
      return;
    }

    c.latitude = parsed.lat;
    c.longitude = parsed.lng;
    var pos = coordsToMap(parsed.lat, parsed.lng);
    c.mapX = pos.x;
    c.mapY = pos.y;
    c.geoAdjusted = true;
    c._editingGeo = false;

    renderOCRTable();
    renderSpotMap();
  }

  // เพิ่มเคสใหม่จากผลลัพธ์ OCR จริง (FEAT-INTAKE-05) — รับผ่าน CustomEvent จาก
  // case-intake-upload.js (module แยกที่คุยกับ Cloud Function/Claude Vision)
  // ยังเป็น in-memory ล้วนเหมือน CASES เดิม (ไม่ persist ข้ามการ reload หน้า —
  // ดูเหตุผลขอบเขตใน BUILD-PLAN.md), geoAccuracy ตั้งเป็น "low" เสมอเพราะ OCR
  // ไม่ได้คืนพิกัด ต้องพึ่ง fallback "ปรับพิกัดด้วยมือ" ที่มีอยู่แล้ว
  // Case ID ถาวรของเคสจากเอกสารที่อัปโหลด (ใช้เป็น key ในชีต — id ตัวเลขในหน้าเว็บเริ่มนับใหม่ทุกครั้งที่รีเฟรช)
  function newCaseId(date) {
    var stamp = date.getFullYear() + pad2(date.getMonth() + 1) + pad2(date.getDate()) + "-" +
      pad2(date.getHours()) + pad2(date.getMinutes()) + pad2(date.getSeconds());
    return "CI-" + stamp + "-" + Math.random().toString(36).slice(2, 5).toUpperCase();
  }

  function addCaseFromOCR(detail) {
    var fields = detail.fields || {};
    var address = fields.address || composeAddress(fields);
    var subdistrict = detectSubdistrict(address) || fields.subdistrict || "";
    var nextId = CASES.reduce(function (max, c) { return Math.max(max, c.id); }, 0) + 1;
    var now = new Date();
    var coords = parseCoordinateText(fields.coordinates);
    // AI อ่านรหัสโรคจากช่องที่ติ๊กมาให้โดยตรง (ถ้ามีและอยู่ในรายการ) ไม่งั้นเดาจากข้อความ OCR
    var diseaseId = (fields.diseaseId && diseaseNameById(fields.diseaseId)) ? fields.diseaseId : guessDiseaseId(fields.labResult);

    var newCase = {
      id: nextId,
      caseId: newCaseId(now),
      fileName: detail.fileName,
      fileType: detail.fileType,
      fileSize: detail.fileSize,
      uploadedLabel: formatThaiDateTime(now),
      patientName: fields.patientName || "",
      nationalId: String(fields.nationalId || "").replace(/\D/g, ""),
      hn: fields.hn || "",
      address: address,
      subdistrict: subdistrict,
      onsetDate: fields.onsetDate || "",
      labResult: fields.labResult || "",
      diseaseId: diseaseId,
      _diseaseFromOcr: !!diseaseId,
      // ตำบลไม่ตรงกับพื้นที่ที่ระบบรู้จัก (mock) -> เข้าทีมสอบสวนโรค เขต 1 เป็นค่าเริ่มต้นไปก่อน
      zone: null,
      geoAccuracy: coords ? "high" : "low",
      geoAdjusted: false,
      status: "pending",
      mapX: 50, mapY: 50
    };
    if (coords) {
      var pos = coordsToMap(coords.lat, coords.lng);
      newCase.latitude = coords.lat;
      newCase.longitude = coords.lng;
      newCase.mapX = pos.x;
      newCase.mapY = pos.y;
    }
    newCase._fileUrl = detail.file ? URL.createObjectURL(detail.file) : null;
    newCase._file = detail.file || null;
    // ช่องทะเบียนเพิ่มเติมที่ AI อ่านได้จากใบ รง.506 (ถ้าใช้ AI) — ค่าที่ไม่ตรงตัวเลือกถูกทิ้งตอนตรวจใน Worker แล้ว
    newCase.extra = {};
    ["gender", "age", "occupation", "phone", "workplace", "hospital", "foundDate"].forEach(function (k) {
      if (fields[k]) newCase.extra[k] = String(fields[k]);
    });
    if (Object.keys(newCase.extra).length) newCase._showRegister = true;
    autoAssignTeam(newCase); // ส่งไปเก็บใน Google Drive ตอนบันทึกลงชีตครั้งแรก (case-intake-sheet.js)
    // OCR อ่านได้น้อยกว่า 2 ช่องหลัก (ชื่อ/เลขบัตร/ที่อยู่/วันที่เริ่มป่วย) = ถือว่าอ่านไม่ได้ (มักเป็นลายมือ)
    var filledMain = [newCase.patientName, newCase.nationalId.length === 13 ? "x" : "", newCase.address, newCase.onsetDate]
      .filter(Boolean).length;
    var weakOcr = filledMain < 2;
    newCase._originalMapX = newCase.mapX;
    newCase._originalMapY = newCase.mapY;
    newCase._originalLat = newCase.latitude;
    newCase._originalLng = newCase.longitude;
    newCase._editingGeo = false;

    CASES.unshift(newCase);
    if (weakOcr) editingId = newCase.id; // เปิดโหมดแก้ไขให้เลย เพราะต้องกรอกเองจากภาพต้นฉบับ
    renderUploadList();
    renderOCRTable();
    showSourcePreview(newCase, weakOcr);
  }

  // แสดงภาพ/PDF ต้นฉบับเหนือตาราง OCR Review เพื่อเทียบหรือกรอกเอง (human-in-the-loop)
  function showSourcePreview(c, weakOcr) {
    var panel = document.getElementById("source-preview-panel");
    if (!panel || !c || !c._fileUrl) return;
    document.getElementById("source-preview-name").textContent = c.fileName;
    document.getElementById("source-preview-hint").textContent = weakOcr
      ? "ระบบอ่านข้อมูลจากเอกสารนี้ได้น้อยมาก (มักเป็นลายมือ) กรุณาดูภาพต้นฉบับด้านล่างแล้วกรอกข้อมูลในตารางเอง"
      : "เทียบค่าในตารางกับภาพต้นฉบับก่อนกดยืนยัน (OCR ฟรีอ่านลายมือไม่แม่น)";
    var body = document.getElementById("source-preview-body");
    body.innerHTML = "";
    var node;
    if (c.fileType === "PDF") {
      node = document.createElement("iframe");
      node.style.cssText = "width:100%;height:500px;border:0;";
    } else {
      node = document.createElement("img");
      node.alt = "ภาพเอกสารต้นฉบับ " + c.fileName;
      node.style.cssText = "max-width:100%;display:block;cursor:zoom-in;";
      node.addEventListener("click", function () { window.open(c._fileUrl, "_blank", "noopener"); });
    }
    node.src = c._fileUrl;
    body.appendChild(node);
    panel.style.display = "";
    panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* -- Inline edit of an OCR row (pending rows only): start / cancel / save -- */
  function startEdit(id) {
    var c = getCaseById(id);
    if (!c || c.status === "confirmed") return;
    editingId = id;
    renderOCRTable();
  }

  function cancelEdit() {
    editingId = null;
    renderOCRTable();
  }

  function saveEdit(id, rowEl) {
    var c = getCaseById(id);
    if (!c || !rowEl) return;

    var inputs = rowEl.querySelectorAll("[data-field]");
    inputs.forEach(function (input) {
      var field = input.getAttribute("data-field");
      var value = input.value.trim();
      c[field] = field === "nationalId" ? value.replace(/\D/g, "") : value;
    });

    // Auto-route: re-match the responsible team from the community table (unless chosen manually)
    var newSubdistrict = detectSubdistrict(c.address);
    if (newSubdistrict) c.subdistrict = newSubdistrict;
    autoAssignTeam(c);

    editingId = null;
    renderOCRTable();
  }

  // แก้แถวที่ยืนยันแล้ว: ยกเลิกการยืนยันกลับเป็น "รอตรวจสอบ" แล้วเปิดโหมดแก้ไขทันที — หมุดออกจากแผนที่
  // จนกว่าจะกดยืนยันใหม่ (ซึ่งจะแจ้งเตือนทีมอีกครั้ง) บันทึกแจ้งเตือนเดิมเก็บไว้เป็นประวัติ ไม่ลบ
  function reopenCase(id) {
    var c = getCaseById(id);
    if (!c || c.status !== "confirmed") return;
    if (!window.confirm("ยกเลิกการยืนยันเคส \"" + c.patientName + "\" เพื่อแก้ไข?\nเคสจะกลับเป็น \"รอตรวจสอบ\" และหมุดจะออกจากแผนที่ แก้เสร็จต้องกดยืนยันใหม่ ระบบจะแจ้งเตือนทีมสอบสวนโรคอีกครั้ง")) return;

    c.status = "pending";
    c._sheetStatus = null; // แถวในชีตคงค่าเดิมไว้ จนกว่ากดยืนยันใหม่ซึ่งจะเขียนทับด้วย Case ID เดิม
    editingId = id;
    renderOCRTable();
    renderUploadList();
    renderSpotMap();
  }

  // ลบแถวที่ยังรอตรวจสอบ (เช่น อัปโหลดผิดไฟล์/ซ้ำ) — แถวที่ยืนยันแล้วลบไม่ได้ เพราะแจ้งเตือนทีมไปแล้ว
  function deleteCase(id) {
    var c = getCaseById(id);
    if (!c || c.status === "confirmed") return;
    if (!window.confirm("ลบรายการ \"" + (c.patientName || c.fileName || "ไม่มีชื่อ") + "\" ออกจากตารางตรวจสอบ?")) return;

    CASES.splice(CASES.indexOf(c), 1);
    if (editingId === id) editingId = null;
    var previewName = document.getElementById("source-preview-name");
    if (c._fileUrl) {
      if (previewName && previewName.textContent === c.fileName) {
        document.getElementById("source-preview-panel").style.display = "none";
        document.getElementById("source-preview-body").innerHTML = "";
      }
      URL.revokeObjectURL(c._fileUrl);
    }
    renderOCRTable();
    renderUploadList();
  }

  /* ---------------------------------------------------------
     Event wiring
     --------------------------------------------------------- */
  function initEvents() {
    // Event delegation for confirm / geo-toggle buttons and mock file links
    els.ocrTableBody.addEventListener("click", function (e) {
      var editBtn = e.target.closest(".btn-edit-row");
      if (editBtn) {
        startEdit(parseInt(editBtn.getAttribute("data-id"), 10));
        return;
      }
      var saveBtn = e.target.closest(".btn-save-edit");
      if (saveBtn) {
        saveEdit(parseInt(saveBtn.getAttribute("data-id"), 10), saveBtn.closest("tr"));
        return;
      }
      var cancelBtn = e.target.closest(".btn-cancel-edit");
      if (cancelBtn) {
        cancelEdit();
        return;
      }
      var confirmBtn = e.target.closest(".btn-confirm");
      if (confirmBtn) {
        confirmCase(parseInt(confirmBtn.getAttribute("data-id"), 10));
        return;
      }
      var regBtn = e.target.closest(".btn-toggle-register, .btn-close-register");
      if (regBtn) {
        var regCase = getCaseById(parseInt(regBtn.getAttribute("data-id"), 10));
        if (regCase) regCase._showRegister = !regCase._showRegister;
        renderOCRTable();
        return;
      }
      var sheetBtn = e.target.closest(".btn-save-sheet");
      if (sheetBtn) {
        saveCaseToSheet(getCaseById(parseInt(sheetBtn.getAttribute("data-id"), 10)));
        renderOCRTable();
        return;
      }
      var reopenBtn = e.target.closest(".btn-reopen-row");
      if (reopenBtn) {
        reopenCase(parseInt(reopenBtn.getAttribute("data-id"), 10));
        return;
      }
      var deleteBtn = e.target.closest(".btn-delete-row");
      if (deleteBtn) {
        deleteCase(parseInt(deleteBtn.getAttribute("data-id"), 10));
        return;
      }
      var geoBtn = e.target.closest(".btn-toggle-geo");
      if (geoBtn) {
        toggleGeoAdjust(parseInt(geoBtn.getAttribute("data-id"), 10));
        return;
      }
      var startGeoBtn = e.target.closest(".btn-start-geo");
      if (startGeoBtn) {
        startGeoEdit(parseInt(startGeoBtn.getAttribute("data-id"), 10));
        return;
      }
      var editGeoBtn = e.target.closest(".btn-edit-geo");
      if (editGeoBtn) {
        startGeoEdit(parseInt(editGeoBtn.getAttribute("data-id"), 10));
        return;
      }
      var cancelGeoBtn = e.target.closest(".btn-cancel-geo");
      if (cancelGeoBtn) {
        cancelGeoEdit(parseInt(cancelGeoBtn.getAttribute("data-id"), 10));
        return;
      }
      var saveGeoBtn = e.target.closest(".btn-save-geo");
      if (saveGeoBtn) {
        var geoId = parseInt(saveGeoBtn.getAttribute("data-id"), 10);
        var coordInput = document.getElementById("geo-coord-input-" + geoId);
        saveGeoCoordinates(geoId, coordInput ? coordInput.value : "");
        return;
      }
      var fileLink = e.target.closest(".file-link");
      if (fileLink) {
        e.preventDefault();
        var fileCase = getCaseById(parseInt(fileLink.getAttribute("data-case-id"), 10));
        if (fileCase && fileCase._fileUrl) showSourcePreview(fileCase, false);
      }
    });

    // เลือกประเภทโรคติดต่อเองด้วยมือ (FEAT-INTAKE-11) — แก้ไข dropdown ได้เสมอ ไม่ว่าจะเคย
    // กด "ให้ AI ช่วยจัด" มาก่อนหรือไม่ (human-in-the-loop เดียวกับ FEAT-ANALYSIS-08)
    els.ocrTableBody.addEventListener("input", storeRegisterInput);
    els.ocrTableBody.addEventListener("change", storeRegisterInput);
    function storeRegisterInput(e) {
      var field = e.target.closest("[data-reg]");
      var regTr = field && field.closest("[data-register-id]");
      if (!regTr) return;
      var c = getCaseById(parseInt(regTr.getAttribute("data-register-id"), 10));
      if (!c) return;
      c.extra = c.extra || {};
      c.extra[field.getAttribute("data-reg")] = field.value.trim();
    }

    els.ocrTableBody.addEventListener("change", function (e) {
      var teamSel = e.target.closest(".select-team");
      if (teamSel) {
        var tc = getCaseById(parseInt(teamSel.getAttribute("data-id"), 10));
        if (!tc) return;
        tc.zone = teamSel.value ? parseInt(teamSel.value, 10) : null;
        tc._teamManual = !!teamSel.value;
        if (!teamSel.value) autoAssignTeam(tc);
        renderOCRTable();
        return;
      }
      var commField = e.target.closest('[data-reg="homeCommunity"], [data-reg="workCommunity"], [data-reg="workplace"]');
      if (commField) {
        var cc = getCaseById(parseInt(commField.closest("[data-register-id]").getAttribute("data-register-id"), 10));
        if (cc) { autoAssignTeam(cc); renderOCRTable(); }
        return;
      }
      var select = e.target.closest(".select-disease-type");
      if (!select) return;
      var c = getCaseById(parseInt(select.getAttribute("data-id"), 10));
      if (!c) return;
      c.diseaseId = select.value || null;
      c.diseaseName = select.value ? diseaseNameById(select.value) : null;
      c._diseaseFromOcr = false;
    });

    // Dropzone — mock drag/drop visual feedback only (no real file handling)
    if (els.dropzone) {
      ["dragenter", "dragover"].forEach(function (evt) {
        els.dropzone.addEventListener(evt, function (e) {
          e.preventDefault();
          els.dropzone.classList.add("dragover");
        });
      });
      ["dragleave", "drop"].forEach(function (evt) {
        els.dropzone.addEventListener(evt, function (e) {
          e.preventDefault();
          els.dropzone.classList.remove("dragover");
        });
      });
    }
  }

  function init() {
    renderUploadList();
    renderOCRTable();
    renderNotificationLog();
    renderSpotMap();
    initEvents();
    document.addEventListener("case-intake:ocr-result", function (e) {
      addCaseFromOCR(e.detail);
    });
    document.addEventListener("case-intake:line-result", function (e) {
      NOTIFICATIONS.forEach(function (n) {
        if (n.notifyId !== e.detail.notifyId) return;
        n.status = e.detail.ok ? "sent" : "error";
        n.error = e.detail.error || "";
      });
      renderNotificationLog();
    });
    els.notificationLog.addEventListener("click", function (e) {
      var btn = e.target.closest(".btn-retry-line");
      if (!btn) return;
      var id = parseInt(btn.getAttribute("data-notify-id"), 10);
      NOTIFICATIONS.forEach(function (n) { if (n.notifyId === id) sendLine(n); });
      renderNotificationLog();
    });
    document.addEventListener("case-intake:sheet-result", function (e) {
      CASES.forEach(function (c) {
        if (c.caseId !== e.detail.caseId) return;
        c._sheetStatus = e.detail.ok ? "saved" : "error";
        c._sheetError = e.detail.error || "";
        if (e.detail.fileUrl) c._driveUrl = e.detail.fileUrl;
      });
      renderOCRTable();
    });
    // รายชื่อโรคติดต่อจริงจาก 506Types (FEAT-INTAKE-11) — มาจาก case-intake-diagnose.js
    // (ไม่ใช้รายการโรคจาก Firestore 506Types อีกแล้ว — ใช้รหัสโรคตามแบบ รง.506 ที่กำหนดไว้ใน DISEASE_TYPES)
    // ผล "ให้ AI ช่วยจัด" ประเภทโรคติดต่อ (FEAT-INTAKE-11) — matched=true เติม dropdown ให้
    // อัตโนมัติ แต่ยังแก้ไขเองได้เสมอก่อนกดยืนยัน (advisory เท่านั้น)
    document.addEventListener("case-intake:diagnose-result", function (e) {
      var c = getCaseById(e.detail.id);
      if (!c) return;
      if (e.detail.loading) {
        c._diagnoseLoading = true;
        c._diagnoseError = null;
      } else {
        c._diagnoseLoading = false;
        if (e.detail.error) {
          // error ชั่วคราว (เรียกไม่สำเร็จ/timeout) ไม่ใช่ผลลัพธ์จาก AI จริง จึงไม่เก็บใน
          // c.aiSuggestion — เก็บแยกไว้แค่แสดงผลบนจอเท่านั้น
          c._diagnoseError = e.detail.error;
        } else {
          c._diagnoseError = null;
          // เก็บผลลัพธ์ล่าสุดจาก AI ไว้ที่ c.aiSuggestion (in-memory เท่านั้น หายเมื่อ reload
          // เพราะ Case Intake ยังไม่มี Firestore document ให้ persist จริง — ดู FEAT-INTAKE-11)
          c.aiSuggestion = { matched: e.detail.matched, diseaseId: e.detail.diseaseId || null, diseaseName: e.detail.diseaseName || null, reason: e.detail.reason || "" };
          // aiLog — ประวัติการเรียก AI ทุกครั้งที่สำเร็จ (ไม่รวม error ชั่วคราว) เก็บ input/output/
          // createdAt แบบ append-only เหมือน SURVEILLANCE_REPORT_506_AI_LOG แต่เป็น in-memory
          // array แทน Firestore subcollection เพราะเคสนี้ยังไม่มี document จริงให้ผูก
          if (!c.aiLog) c.aiLog = [];
          c.aiLog.push({
            input: { clinicalText: e.detail.clinicalText || "" },
            output: { matched: e.detail.matched, diseaseId: e.detail.diseaseId || null, diseaseName: e.detail.diseaseName || null, reason: e.detail.reason || "" },
            createdAt: new Date().toISOString()
          });
          if (e.detail.matched) {
            c.diseaseId = e.detail.diseaseId;
            c.diseaseName = e.detail.diseaseName;
          }
        }
      }
      renderOCRTable();
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
