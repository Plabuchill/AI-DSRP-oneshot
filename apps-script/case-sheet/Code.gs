/**
 * AI-DSRP — บันทึกเคสที่ยืนยันแล้วจากหน้า Case Intake ลง Google Sheet + เก็บไฟล์ต้นฉบับลง Google Drive
 * (FEAT-INTAKE-06) — ไฟล์ไปอยู่ในโฟลเดอร์ "AI-DSRP ไฟล์ต้นฉบับ Case Intake" ใน Drive ของเจ้าของสคริปต์
 * และลิงก์ไฟล์ถูกใส่ไว้ในคอลัมน์ "ลิงก์ไฟล์ต้นฉบับ (Drive)" ของแถวนั้น
 *
 * รูปแบบตาราง: 58 คอลัมน์ตามแบบทะเบียนผู้ป่วยของหน่วยงาน + คอลัมน์ของระบบต่อท้าย (Case ID ฯลฯ)
 * หน้าเว็บกรอกได้ครบทุกช่อง (ฟอร์ม "ข้อมูลครบตามทะเบียน") — ตอนยืนยันเคส ระบบเขียนเฉพาะช่องที่มีค่า
 * (ไม่ลบค่าที่เจ้าหน้าที่กรอกในชีตเอง) ส่วนการแก้ไขจากตารางชีตบนเว็บเขียนทับทุกช่องที่ส่งมา
 * หาคอลัมน์จากชื่อหัวตาราง (ไม่ผูกตำแหน่ง) — ย้าย/แทรกคอลัมน์ในชีตได้ ตราบใดที่ไม่เปลี่ยนชื่อหัวคอลัมน์
 *
 * วิธีใช้: เปิด Google Sheet ที่จะเก็บข้อมูล → ส่วนขยาย (Extensions) → Apps Script → วางไฟล์นี้
 * → Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone)
 * แล้วนำ URL ที่ได้ไปใส่ใน prototypes/v1/sheet-config.js (ดู README.md ในโฟลเดอร์นี้)
 *
 * ความปลอดภัย: "Anyone" แปลว่าใครก็ยิงมาที่ URL ได้ สคริปต์จึงรับเฉพาะคำขอที่แนบ Firebase ID token
 * ของผู้ที่ล็อกอินเว็บ ai-dsrp อยู่ (ตรวจกับ Firebase ทุกครั้ง) — ตัวชีตยังเป็นของคุณ แชร์ให้ใครเห็นได้ตามปกติ
 * ⚠️ ชีตมีชื่อ/เลขประจำตัวประชาชน/ที่อยู่ผู้ป่วย (ข้อมูลส่วนบุคคลอ่อนไหว PDPA) — แชร์เฉพาะเจ้าหน้าที่ที่จำเป็น
 */

// Firebase web API key ของโปรเจกต์ ai-dsrp (ค่าสาธารณะ ตัวเดียวกับใน prototypes/v1/firebase-init.js) ใช้ตรวจ ID token
var FIREBASE_API_KEY = "AIzaSyCURDU09t4XimMJJS3-2tMJ03R_UG3eHHA";
// แท็บใหม่ตามแบบทะเบียนของหน่วยงาน (แท็บ "Cases" จากสคริปต์รุ่นก่อนถูกเก็บไว้เฉยๆ ไม่ถูกแก้)
var SHEET_NAME = "ทะเบียนผู้ป่วย";
var DRIVE_FOLDER_NAME = "AI-DSRP ไฟล์ต้นฉบับ Case Intake";
var ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png"];

// คอลัมน์ตามลำดับในชีต — key ตรงกับ prototypes/v1/register-fields.js
// mode: "insert" = เขียนตอนเพิ่มแถวใหม่ครั้งเดียว, ไม่ระบุ = เขียนเมื่อบันทึก
// ยืนยันจาก OCR Review: เขียนเฉพาะค่าที่ไม่ว่าง (ไม่ลบค่าที่เจ้าหน้าที่กรอกในชีตเอง)
// แก้ไขจากตารางชีตบนเว็บ (overwrite): เขียนเฉพาะ key ที่ส่งมา รวมค่าว่าง (ลบค่าในชีตได้)
var COLUMNS = [
  { label: "ลำดับ", key: "seq", mode: "insert" },
  { label: "เดือน", key: "month" },
  { label: "สัปดาห์ที่", key: "epiWeek" },
  { label: "ชื่อ-สกุล", key: "patientName" },
  { label: "เลขบัตร ปชช.", key: "nationalId" },
  { label: "เบอร์โทร", key: "phone" },
  { label: "sex", key: "sexCode" },
  { label: "เพศ", key: "gender" },
  { label: "อายุ", key: "age" },
  { label: "กลุ่มอายุ", key: "ageGroup" },
  { label: "OCCUPAT", key: "occupationCode" },
  { label: "อาชีพ", key: "occupation" },
  { label: "วันที่รับแจ้ง", key: "receivedDate", mode: "insert" },
  { label: "พิกัด ละติจูด \nลองติจูด", key: "homeCoords" },
  { label: "ชุมชน\n(ที่อยู่)", key: "homeCommunity" },
  { label: "ที่อยู่", key: "address" },
  { label: "ตำบล\n(ที่อยู่)", key: "subdistrict" },
  { label: "พิกัด ละติจูด \nลองติจูด\n(ทำงาน)", key: "workCoords" },
  { label: "ชุมชน\n(ที่ทำงาน)", key: "workCommunity" },
  { label: "สถานที่ทำงาน/เรียน", key: "workplace" },
  { label: "ตำบล\n(ทำงาน/เรียน)", key: "workSubdistrict" },
  { label: "ควบคุมโรค\n(แห่ง)", key: "controlSites" },
  { label: "วันที่\nเริ่มป่วย", key: "onsetDate" },
  { label: "วันพบ\nผู้ป่วย", key: "foundDate" },
  { label: "Hospi", key: "hospitalCode" },
  { label: "สถานที่รักษา", key: "hospital" },
  { label: "รหัสโรค", key: "diseaseId" },
  { label: "DX.", key: "diseaseName" },
  { label: "WBC", key: "wbc" },
  { label: "Hb", key: "hb" },
  { label: "Hct", key: "hct" },
  { label: "Plt", key: "plt" },
  { label: "สาเหตุ\nการป่วย \n14 วัน", key: "causeCode" },
  { label: "ป่วยจาก", key: "causeText" },
  { label: "วันที่ 0", key: "day0" },
  { label: "HI-0", key: "hi0" },
  { label: "CI-0", key: "ci0" },
  { label: "วันที่ 1", key: "day1" },
  { label: "วันที่ 7", key: "day7" },
  { label: "HI-7", key: "hi7" },
  { label: "CI-7", key: "ci7" },
  { label: "1. ดีเซล\n(ลิตร)", key: "diesel1" },
  { label: "1. แก๊สฯ\n95\n(ลิตร)", key: "gas1" },
  { label: "1. น้ำยา\nเคมี\n(ml)", key: "chem1" },
  { label: "2.ดีเซล\n(ลิตร)", key: "diesel2" },
  { label: "2. แก๊สฯ\n95\n(ลิตร)", key: "gas2" },
  { label: "2. น้ำยา\nเคมี\n(ml)", key: "chem2" },
  { label: "รวม\nดีเซล\n(ลิตร)", key: "dieselTotal" },
  { label: "รวม\nแก๊สฯ95\n(ลิตร)", key: "gasTotal" },
  { label: "รวมน้ำยา\nเคมี\n(ml)", key: "chemTotal" },
  { label: "การควบคุมโรค", key: "controlResult" },
  // คอลัมน์ของระบบ (ต่อท้าย)
  { label: "Case ID", key: "caseId" },
  { label: "ทีมรับผิดชอบ", key: "team" },
  { label: "ผู้บันทึก", key: "savedBy" },
  { label: "บันทึกเมื่อ", key: "savedAt" },
  { label: "ลิงก์ไฟล์ต้นฉบับ (Drive)", key: "fileUrl" }
];

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var user = verifyFirebaseUser_(body.idToken);
    if (!user) return json_({ ok: false, error: "ต้องเข้าสู่ระบบเว็บ ai-dsrp ก่อน" });

    if (body.action === "list") return json_({ ok: true, rows: listRows_() });
    if (body.action === "state.list") return json_({ ok: true, tabs: listStateTabs_(body.tabs || []) });
    if (body.action === "state.upsert") return json_(upsertState_(body.tab, body.records || [], user.email || ""));
    if (body.action === "upsert") return json_(upsertRow_(body.record || {}, user.email || "", body.file, body.overwrite === true));
    if (body.action === "photo.save") return json_(savePhoto_(body.record || {}, body.file, user.email || ""));
    if (body.action === "alert.close") return json_(closeAlert_(body.record || {}, body.file, user.email || ""));
    return json_({ ok: false, error: "action ไม่ถูกต้อง" });
  } catch (err) {
    return json_({ ok: false, error: "เกิดข้อผิดพลาดในสคริปต์: " + err.message });
  }
}

// เปิด URL ตรงๆ ในเบราว์เซอร์ = เช็กว่า deploy แล้ว (ไม่คืนข้อมูลผู้ป่วย)
function doGet() {
  return json_({ ok: true, service: "AI-DSRP case sheet", sheet: SHEET_NAME });
}

// ตรวจ ID token กับ Firebase — คืน { email } ถ้าถูกต้อง, null ถ้าไม่ถูกต้อง/หมดอายุ
function verifyFirebaseUser_(idToken) {
  if (!idToken) return null;
  var res = UrlFetchApp.fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(FIREBASE_API_KEY),
    { method: "post", contentType: "application/json", payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) return null;
  var users = JSON.parse(res.getContentText()).users || [];
  return users.length ? { email: users[0].email } : null;
}

// ชื่อหัวคอลัมน์เทียบแบบไม่สนช่องว่าง/ขึ้นบรรทัดใหม่ ("วันที่\nเริ่มป่วย" = "วันที่ เริ่มป่วย")
function norm_(label) {
  return String(label || "").replace(/\s+/g, "");
}

// คืน { sheet, colOf: key|label(norm) -> เลขคอลัมน์ (1-based) } — สร้างแท็บ/หัวตารางให้ถ้ายังไม่มี
// และเพิ่มคอลัมน์ที่ขาด (เช่นคอลัมน์ระบบ) ต่อท้ายโดยไม่ยุ่งคอลัมน์ที่มีอยู่
function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    var labels = COLUMNS.map(function (c) { return c.label; });
    sheet.getRange(1, 1, 1, labels.length).setValues([labels]).setFontWeight("bold").setWrap(true).setVerticalAlignment("middle");
    sheet.setFrozenRows(1);
    // เก็บเป็นข้อความ ไม่ให้ชีตแปลงเลขบัตร/วันที่/Case ID เป็นตัวเลขหรือวันที่เอง
    sheet.getRange(1, 1, sheet.getMaxRows(), labels.length).setNumberFormat("@");
  }

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  var index = {};
  header.forEach(function (h, i) { if (h && !index[norm_(h)]) index[norm_(h)] = i + 1; });

  var colOf = {};
  COLUMNS.forEach(function (c) {
    var col = index[norm_(c.label)];
    if (!col) {
      col = sheet.getLastColumn() + 1;
      sheet.getRange(1, col).setValue(c.label).setFontWeight("bold").setWrap(true);
      sheet.getRange(1, col, sheet.getMaxRows(), 1).setNumberFormat("@");
      index[norm_(c.label)] = col;
    }
    if (c.key) colOf[c.key] = col;
  });
  return { sheet: sheet, colOf: colOf };
}

// โฟลเดอร์เก็บไฟล์ต้นฉบับใน Drive ของเจ้าของสคริปต์ — สร้างครั้งแรกแล้วจำ id ไว้ใน Script Properties
function getFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty("DRIVE_FOLDER_ID");
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* โฟลเดอร์ถูกลบ -> สร้างใหม่ */ }
  }
  var folder = DriveApp.createFolder(DRIVE_FOLDER_NAME);
  props.setProperty("DRIVE_FOLDER_ID", folder.getId());
  return folder;
}

// file = { name, mimeType, data(base64) } — ชื่อไฟล์ขึ้นต้นด้วย Case ID ให้หาคู่กับแถวในชีตได้
function saveFile_(caseId, file) {
  if (ALLOWED_MIME.indexOf(file.mimeType) === -1) throw new Error("รองรับเฉพาะไฟล์ PDF, JPEG, PNG");
  var blob = Utilities.newBlob(Utilities.base64Decode(file.data), file.mimeType, caseId + "_" + (file.name || "original"));
  return getFolder_().createFile(blob).getUrl();
}

// แถวที่มี Case ID ตรงกันถูกอัปเดต (แก้แถวที่ยืนยันแล้วแล้วยืนยันใหม่) ไม่งั้นเพิ่มแถวใหม่ต่อท้าย
// อัปเดตเขียนเฉพาะคอลัมน์ของระบบที่มีค่า — คอลัมน์ที่เจ้าหน้าที่กรอกเองในชีตไม่ถูกแตะ
// ไฟล์ต้นฉบับอัปโหลดครั้งเดียวต่อ Case ID — ยืนยันซ้ำจะคงลิงก์ไฟล์เดิมไว้ ไม่สร้างไฟล์ซ้ำใน Drive
function upsertRow_(record, email, file, overwrite) {
  if (!record.caseId) return { ok: false, error: "ไม่มี Case ID" };
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var s = getSheet_();
    var sheet = s.sheet, colOf = s.colOf;
    var lastRow = sheet.getLastRow();
    var rowIndex = -1;
    if (lastRow > 1) {
      var ids = sheet.getRange(2, colOf.caseId, lastRow - 1, 1).getDisplayValues();
      for (var i = 0; i < ids.length; i++) {
        if (ids[i][0] === String(record.caseId)) { rowIndex = i + 2; break; }
      }
    }
    var isNew = rowIndex < 0;
    if (isNew) rowIndex = lastRow + 1;

    var existingFileUrl = isNew ? "" : sheet.getRange(rowIndex, colOf.fileUrl).getDisplayValue();
    record.fileUrl = existingFileUrl || (file && file.data ? saveFile_(record.caseId, file) : "");
    record.savedAt = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd HH:mm:ss");
    record.savedBy = email;
    if (isNew) record.seq = nextSeq_(sheet, colOf.seq, lastRow);

    COLUMNS.forEach(function (c) {
      if (!c.key) return;
      if (c.mode === "insert" && !isNew) return;
      if (overwrite && !(c.key in record)) return; // overwrite เขียนเฉพาะ key ที่ส่งมา (ไม่แตะลำดับ/วันที่รับแจ้ง/ลิงก์ Drive ฯลฯ)
      var value = record[c.key] == null ? "" : String(record[c.key]);
      if (value === "" && !(overwrite && !isNew)) return;
      sheet.getRange(rowIndex, colOf[c.key]).setNumberFormat("@").setValue(value);
    });
    return { ok: true, caseId: record.caseId, updated: !isNew, savedAt: record.savedAt, fileUrl: record.fileUrl };
  } finally {
    lock.releaseLock();
  }
}

// ลำดับถัดไป = เลขลำดับมากสุดในคอลัมน์ + 1 (รองรับแถวที่เจ้าหน้าที่เพิ่มเองในชีต)
function nextSeq_(sheet, col, lastRow) {
  if (lastRow < 2) return 1;
  var max = 0;
  sheet.getRange(2, col, lastRow - 1, 1).getDisplayValues().forEach(function (r) {
    var n = parseInt(r[0], 10);
    if (!isNaN(n) && n > max) max = n;
  });
  return max + 1;
}

// แถวที่กรอกตรงในชีต (ไม่ได้มาจากหน้า Case Intake) ไม่มี Case ID — ผู้ใช้กำหนด 2026-12-10 ให้ระบบเติมให้อัตโนมัติ
// รูปแบบ SH-0001, SH-0002, ... (ต่อจากเลขสูงสุดที่มีอยู่) เขียนลงช่อง Case ID ครั้งเดียว แล้วคงที่ตลอด
// แม้เรียง/แทรกแถวใหม่ — นับเป็นแถวข้อมูลเมื่อมีวันที่รับแจ้ง/วันพบ/วันเริ่มป่วย/ชื่อ/รหัสโรค อย่างน้อย 1 ช่อง
var SHEET_ID_PREFIX = "SH-";
var DATA_ROW_KEYS = ["receivedDate", "foundDate", "onsetDate", "patientName", "diseaseId"];

function fillMissingCaseIds_(sheet, colOf, data) {
  var missing = [];
  data.forEach(function (row, i) {
    if (row[colOf.caseId - 1]) return;
    var hasData = DATA_ROW_KEYS.some(function (k) { return colOf[k] && String(row[colOf[k] - 1]).trim(); });
    if (hasData) missing.push(i);
  });
  if (!missing.length) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // อ่านคอลัมน์ Case ID ใหม่ภายใต้ lock กันอีกคำขอเติมซ้ำพร้อมกัน
    var ids = sheet.getRange(2, colOf.caseId, data.length, 1).getDisplayValues();
    var max = 0;
    ids.forEach(function (r) {
      var m = String(r[0]).match(/^SH-(\d+)$/);
      if (m && +m[1] > max) max = +m[1];
    });
    missing.forEach(function (i) {
      if (ids[i][0]) { data[i][colOf.caseId - 1] = ids[i][0]; return; }
      var id = SHEET_ID_PREFIX + ("000" + (++max)).slice(-4);
      sheet.getRange(i + 2, colOf.caseId).setNumberFormat("@").setValue(id);
      data[i][colOf.caseId - 1] = id;
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

// ทุกแถวข้อมูล (มี Case ID — แถวที่ยังไม่มีจะถูกเติมให้ก่อน) ใหม่สุดก่อน เป็น object ตาม key ของคอลัมน์ระบบ
function listRows_() {
  var s = getSheet_();
  var sheet = s.sheet, colOf = s.colOf;
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var data = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getDisplayValues();
  fillMissingCaseIds_(sheet, colOf, data);
  return data.filter(function (row) { return row[colOf.caseId - 1]; }).map(function (row) {
    var obj = {};
    Object.keys(colOf).forEach(function (key) { obj[key] = row[colOf[key] - 1]; });
    return obj;
  }).reverse();
}

/* ---------- แท็บสถานะของหน้า Case Analysis / Control Plan (prototypes/v1/sheet-cases.js) ----------
   หนึ่งแถวต่อ key — หน้าเว็บส่งทั้งแถวมาเขียนทับ (upsert) ระบบใส่ผู้แก้ไข/เวลาให้เอง */
var STATE_TABS = {
  clusters: {
    name: "กลุ่มเคส", key: "clusterId",
    columns: [["clusterId", "Cluster ID"], ["name", "ชื่อกลุ่ม"], ["disease", "โรค"], ["subdistrict", "ตำบล"],
      ["caseCount", "จำนวนเคส"], ["caseIds", "Case ID ในกลุ่ม"], ["status", "สถานะ"],
      ["updatedBy", "ยืนยัน/แก้ไขโดย"], ["updatedAt", "ยืนยัน/แก้ไขเมื่อ"]]
  },
  controlPlan: {
    name: "แผนควบคุมโรค", key: "planKey",
    columns: [["planKey", "Plan Key"], ["caseId", "Case ID"], ["patientName", "ชื่อ-สกุล"], ["locType", "ตำแหน่ง"],
      ["place", "ที่อยู่/สถานที่"], ["active", "ใช้ในแผน"], ["radius", "รัศมี (ม.)"], ["fuelType", "ชนิดน้ำมัน/น้ำยา"],
      ["team", "ทีมพ่น"], ["dayOffset", "นัดพ่น (Day)"], ["time", "เวลา"], ["day0Done", "พ่นแล้ว Day 0"],
      ["day1Done", "พ่นแล้ว Day 1"], ["day7Done", "พ่นแล้ว Day 7"],
      // วันพ่นในแผนปฏิบัติงานที่กดยืนยันแล้ว (yyyy-MM-dd) — หน้า Field Tracking แสดงเฉพาะรอบที่ยืนยันตรงกับวันพ่น
      ["day1Confirmed", "ยืนยันแผน Day 1"], ["day7Confirmed", "ยืนยันแผน Day 7"],
      ["updatedBy", "แก้ไขโดย"], ["updatedAt", "แก้ไขเมื่อ"]]
  },
  // การแจ้งเตือนจากหน้า Alert & Response (ผู้ป่วยรายใหม่ = เฝ้าระวัง, กลุ่มเคส = วิกฤต) — ทีม/สถานะ/บันทึกปิดเคส
  alerts: {
    name: "การแจ้งเตือน", key: "alertId",
    columns: [["alertId", "Alert ID"], ["type", "ประเภท"], ["caseIds", "Case ID"], ["disease", "โรค"], ["place", "พื้นที่"],
      ["severity", "ความรุนแรง"], ["status", "สถานะ"], ["assignedTeam", "ทีมที่มอบหมาย"], ["assignedAt", "มอบหมายเมื่อ"],
      ["closeNote", "บันทึกสรุปการปิดเคส"], ["closedAt", "ปิดเคสเมื่อ"],
      // ไฟล์รายงานสอบสวนโรค (บังคับแนบตอนปิดเคส — ผู้ใช้กำหนด 2026-12-10)
      ["reportFileName", "ไฟล์รายงานสอบสวนโรค"], ["reportFileUrl", "ลิงก์รายงาน (Drive)"], ["reportFileId", "Report File ID"],
      ["updatedBy", "แก้ไขโดย"], ["updatedAt", "แก้ไขเมื่อ"]]
  },
  // รูปยืนยันการพ่นจากหน้า Field Tracking (ถ่ายจากมือถือ พร้อมพิกัด GPS/เวลาตอนถ่าย) — 1 แถวต่อรูป
  fieldPhotos: {
    name: "รูปภาคสนาม", key: "photoId",
    columns: [["photoId", "Photo ID"], ["planKey", "Plan Key"], ["round", "รอบ (Day)"], ["team", "ทีมพ่น"],
      ["sprayDate", "วันพ่นตามแผน"], ["planTime", "เวลานัด"], ["takenAt", "ถ่ายเมื่อ"],
      ["lat", "ละติจูดที่ถ่าย"], ["lng", "ลองจิจูดที่ถ่าย"], ["accuracyM", "ความแม่นยำ GPS (ม.)"],
      ["distanceM", "ห่างจากจุดพ่น (ม.)"], ["locationOk", "พิกัดตรง"], ["timeOk", "เวลาตรง"], ["note", "หมายเหตุ"],
      ["fileUrl", "ลิงก์รูป (Drive)"], ["fileId", "File ID"], ["checked", "ตรวจสอบด้วยมือแล้ว"],
      ["updatedBy", "บันทึก/ตรวจโดย"], ["updatedAt", "บันทึก/ตรวจเมื่อ"]]
  }
};

var PHOTO_FOLDER_NAME = "AI-DSRP รูปภาคสนาม";

// โฟลเดอร์รูปภาคสนามใน Drive ของเจ้าของสคริปต์ — สร้างครั้งแรกแล้วจำ id ไว้
function getPhotoFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty("PHOTO_FOLDER_ID");
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* ถูกลบ -> สร้างใหม่ */ }
  }
  var folder = DriveApp.createFolder(PHOTO_FOLDER_NAME);
  props.setProperty("PHOTO_FOLDER_ID", folder.getId());
  return folder;
}

// บันทึกรูปภาคสนาม: ไฟล์ลง Drive + แถวในแท็บ "รูปภาคสนาม" (ผลตรวจพิกัด/เวลาคำนวณมาจากหน้าเว็บ)
function savePhoto_(record, file, email) {
  if (!record || !record.photoId) return { ok: false, error: "ไม่มี Photo ID" };
  if (!file || !file.data) return { ok: false, error: "ไม่มีไฟล์รูป" };
  if (["image/jpeg", "image/png"].indexOf(file.mimeType) === -1) return { ok: false, error: "รองรับเฉพาะรูป JPEG/PNG" };
  var ext = file.mimeType === "image/png" ? ".png" : ".jpg";
  var blob = Utilities.newBlob(Utilities.base64Decode(file.data), file.mimeType, String(record.photoId).replace(/[:\\/]/g, "_") + ext);
  var f = getPhotoFolder_().createFile(blob);
  record.fileUrl = f.getUrl();
  record.fileId = f.getId();
  var r = upsertState_("fieldPhotos", [record], email);
  if (!r.ok) return r;
  return { ok: true, photoId: record.photoId, fileUrl: record.fileUrl, fileId: record.fileId };
}

// ปิดเคสในหน้า Alert & Response: ไฟล์รายงานสอบสวนโรคลง Drive + แถวในแท็บ "การแจ้งเตือน" (บังคับมีไฟล์)
var REPORT_FOLDER_NAME = "AI-DSRP รายงานสอบสวนโรค";
var REPORT_MIME = ["application/pdf", "image/jpeg", "image/png", "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
var REPORT_MAX_BYTES = 10 * 1024 * 1024;

function getReportFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty("REPORT_FOLDER_ID");
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* ถูกลบ -> สร้างใหม่ */ }
  }
  var folder = DriveApp.createFolder(REPORT_FOLDER_NAME);
  props.setProperty("REPORT_FOLDER_ID", folder.getId());
  return folder;
}

function closeAlert_(record, file, email) {
  if (!record || !record.alertId) return { ok: false, error: "ไม่มี Alert ID" };
  if (!record.closeNote) return { ok: false, error: "ต้องมีบันทึกสรุปการปิดเคส" };
  if (!file || !file.data) return { ok: false, error: "ต้องแนบไฟล์รายงานสอบสวนโรค" };
  if (REPORT_MIME.indexOf(file.mimeType) === -1) return { ok: false, error: "รองรับเฉพาะไฟล์ PDF, Word (DOC/DOCX), JPEG, PNG" };
  var bytes = Utilities.base64Decode(file.data);
  if (bytes.length > REPORT_MAX_BYTES) return { ok: false, error: "ไฟล์ใหญ่เกิน 10 MB" };
  var name = String(record.alertId).replace(/[:\\/]/g, "_") + "_" + String(file.name || "report").replace(/[\\/]/g, "_");
  var f = getReportFolder_().createFile(Utilities.newBlob(bytes, file.mimeType, name));
  record.status = "closed";
  record.reportFileName = file.name || name;
  record.reportFileUrl = f.getUrl();
  record.reportFileId = f.getId();
  var r = upsertState_("alerts", [record], email);
  if (!r.ok) {
    try { f.setTrashed(true); } catch (e) { /* ปล่อยไว้ */ }
    return r;
  }
  return { ok: true, alertId: record.alertId, reportFileName: record.reportFileName, reportFileUrl: record.reportFileUrl, reportFileId: record.reportFileId };
}

// แท็บ + แผนที่ key -> เลขคอลัมน์ (หาจากชื่อหัวคอลัมน์ สร้างแท็บ/คอลัมน์ที่ขาดให้เอง)
function getStateTab_(def) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(def.name);
  if (!sheet) {
    sheet = ss.insertSheet(def.name);
    sheet.getRange(1, 1, 1, def.columns.length).setValues([def.columns.map(function (c) { return c[1]; })]).setFontWeight("bold");
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, sheet.getMaxRows(), def.columns.length).setNumberFormat("@");
  }
  var header = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getDisplayValues()[0];
  var colOf = {};
  def.columns.forEach(function (c) {
    var col = header.map(norm_).indexOf(norm_(c[1])) + 1;
    if (!col) {
      col = sheet.getLastColumn() + 1;
      sheet.getRange(1, col).setValue(c[1]).setFontWeight("bold");
      sheet.getRange(1, col, sheet.getMaxRows(), 1).setNumberFormat("@");
      header[col - 1] = c[1];
    }
    colOf[c[0]] = col;
  });
  return { sheet: sheet, colOf: colOf };
}

function listStateTabs_(names) {
  var out = {};
  names.forEach(function (n) {
    var def = STATE_TABS[n];
    if (!def) return;
    var t = getStateTab_(def), lastRow = t.sheet.getLastRow();
    if (lastRow < 2) { out[n] = []; return; }
    var data = t.sheet.getRange(2, 1, lastRow - 1, t.sheet.getLastColumn()).getDisplayValues();
    out[n] = data.filter(function (row) { return row[t.colOf[def.key] - 1]; }).map(function (row) {
      var obj = {};
      Object.keys(t.colOf).forEach(function (k) { obj[k] = row[t.colOf[k] - 1]; });
      return obj;
    });
  });
  return out;
}

function upsertState_(tabName, records, email) {
  var def = STATE_TABS[tabName];
  if (!def) return { ok: false, error: "ไม่รู้จักแท็บ " + tabName };
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = getStateTab_(def), sheet = t.sheet, colOf = t.colOf;
    var now = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd HH:mm:ss");
    records.forEach(function (rec) {
      if (!rec[def.key]) return;
      rec.updatedBy = email;
      rec.updatedAt = now;
      var lastRow = sheet.getLastRow(), rowIndex = -1;
      if (lastRow > 1) {
        var keys = sheet.getRange(2, colOf[def.key], lastRow - 1, 1).getDisplayValues();
        for (var i = 0; i < keys.length; i++) if (keys[i][0] === String(rec[def.key])) { rowIndex = i + 2; break; }
      }
      if (rowIndex < 0) rowIndex = lastRow + 1;
      def.columns.forEach(function (c) {
        if (!(c[0] in rec)) return;
        sheet.getRange(rowIndex, colOf[c[0]]).setNumberFormat("@").setValue(rec[c[0]] == null ? "" : String(rec[c[0]]));
      });
    });
    return { ok: true, count: records.length };
  } finally {
    lock.releaseLock();
  }
}

// กด ▶ Run ฟังก์ชันนี้ในหน้า Apps Script หนึ่งครั้งเพื่อให้ Google ขอสิทธิ์ Drive/Sheet
// (ฟังก์ชันที่ชื่อลงท้าย _ ไม่ขึ้นในเมนู Run จึงต้องมีตัวนี้แยกไว้)
function authorizeDrive() {
  Logger.log("โฟลเดอร์ไฟล์ต้นฉบับ: " + getFolder_().getUrl());
  Logger.log("แท็บชีต: " + getSheet_().sheet.getName());
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
