// ส่งรูปยืนยันการพ่นจากหน้า Field Tracking ไปเก็บ (Apps Script action "photo.save": ไฟล์ลง Drive + แถวในแท็บ "รูปภาคสนาม")
// field-tracking.js (classic script) ส่ง "aidsrp:photo-save" { record, file: { name, mimeType, data(base64) } }
// แล้วรับผลทาง "aidsrp:photo-saved" { photoId, ok, fileUrl, fileId, error }

import { callSheet } from "./sheet-client.js";

document.addEventListener("aidsrp:photo-save", async function (e) {
  const d = e.detail || {};
  let result;
  try {
    const body = await callSheet("photo.save", { record: d.record || {}, file: d.file });
    if (!body.ok) throw new Error(body.error || "บันทึกรูปไม่สำเร็จ");
    result = { photoId: d.record.photoId, ok: true, fileUrl: body.fileUrl || "", fileId: body.fileId || "" };
  } catch (err) {
    result = { photoId: d.record && d.record.photoId, ok: false, error: err.message };
  }
  document.dispatchEvent(new CustomEvent("aidsrp:photo-saved", { detail: result }));
});
