// ปิดเคสพร้อมไฟล์รายงานสอบสวนโรค (Apps Script action "alert.close": ไฟล์ลง Drive + แถวในแท็บ "การแจ้งเตือน")
// alerts.js (classic script) ส่ง "aidsrp:alert-close" { record, file: { name, mimeType, data(base64) } }
// แล้วรับผลทาง "aidsrp:alert-closed" { alertId, ok, reportFileName, reportFileUrl, error }

import { callSheet } from "./sheet-client.js";

document.addEventListener("aidsrp:alert-close", async function (e) {
  const d = e.detail || {};
  const id = d.record && d.record.alertId;
  let result;
  try {
    const body = await callSheet("alert.close", { record: d.record || {}, file: d.file });
    result = { alertId: id, ok: true, reportFileName: body.reportFileName || "", reportFileUrl: body.reportFileUrl || "" };
  } catch (err) {
    result = { alertId: id, ok: false, error: err.message };
  }
  document.dispatchEvent(new CustomEvent("aidsrp:alert-closed", { detail: result }));
});
