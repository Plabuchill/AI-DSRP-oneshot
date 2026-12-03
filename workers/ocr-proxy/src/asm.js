// แจ้ง อสม. (FEAT-ASM-04) — ส่งเข้ากลุ่ม LINE ของ อสม. แต่ละชุมชน 3 ครั้งต่อเคสไข้เลือดออก:
//   แจ้งเคสใหม่ (ไม่นับครั้ง — /asm/newcase หน้า Case Intake เรียกตอนกดยืนยันเคสครั้งแรก)
//   ครั้งที่ 1 พ่นยา Day 1 และครั้งที่ 2 พ่นยา Day 7 (ก่อนวันพ่น 1 วัน 16:00 น.) — ผู้ใช้กำหนดการนับ 2026-12-03
//
// หน้า Control Plan ส่งตารางพ่นของแต่ละจุดมาเก็บ (/asm/schedule) — Day 0 = วันพบเคส
// Cron ทุกวัน 16:00 น. (เวลาไทย) ส่งแจ้งรอบ Day 1/7 ที่จะพ่น "พรุ่งนี้" ที่ยังไม่พ่นและยังไม่เคยแจ้ง
// หน้า ASM Coordination ดูคิว (/asm/queue) และกดส่งเอง (/asm/send) ได้
//
// ข้อความไม่มีชื่อผู้ป่วย/Case ID — แจ้งเคสใหม่บอกชื่อโรค (ไข้เลือดออก) + ชุมชน, ครั้งที่ 2-3 บอกชุมชน รอบพ่น วันเวลา รัศมี
// และจุดศูนย์กลาง (ทศนิยม 4 ตำแหน่ง ~10 ม.)
// KV (LINE_GROUPS): asm:<planKey> -> ตารางพ่นของจุดนั้น (JSON), asmnew:<caseId> -> เวลาที่แจ้งเคสใหม่,
//                   community:<ชื่อ> -> groupId ของกลุ่ม อสม.

import { lineApi } from "./line.js";
import { findCommunity } from "./communities.js";

export const ROUNDS = [1, 7]; // รอบพ่นที่แจ้งล่วงหน้า (Day 0 = วันพบเคส แจ้งไปแล้วตอนรับแจ้งเคสใหม่)
const SPRAY_DISEASES = ["26", "27", "66"]; // ไข้เลือดออก (DHF / DSS / DF)
const DAY_MS = 86400000;
const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_DAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

// วันที่ปัจจุบันตามเวลาไทย (UTC+7) แบบ "YYYY-MM-DD"
export function bangkokToday() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}

export function addDays(ymd, n) {
  const p = ymd.split("-").map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2]) + n * DAY_MS).toISOString().slice(0, 10);
}

function thaiDate(ymd) {
  const p = ymd.split("-").map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return TH_DAYS[d.getUTCDay()] + " " + p[2] + " " + TH_MONTHS[p[1] - 1] + " " + (p[0] + 543);
}

function text(v, max) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }

// ตรวจ/ทำความสะอาดแถวที่หน้าเว็บส่งมา — คืน null ถ้าใช้ไม่ได้
function cleanEntry(e) {
  const planKey = text(e && e.planKey, 80);
  const foundDate = text(e && e.foundDate, 10);
  if (!planKey || !/^\d{4}-\d{2}-\d{2}$/.test(foundDate)) return null;
  const lat = Number(e.lat), lng = Number(e.lng);
  const hasCoords = isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  const radius = parseInt(e.radius, 10);
  const done = e.done || {};
  return {
    planKey: planKey,
    community: findCommunity(e.community) || "",
    place: text(e.place, 40), // "บ้าน" / "ที่ทำงาน/เรียน" (ไม่ใช่ที่อยู่)
    foundDate: foundDate,
    dayOffset: [0, 1, 7].indexOf(parseInt(e.dayOffset, 10)) !== -1 ? String(parseInt(e.dayOffset, 10)) : "",
    time: /^\d{2}:\d{2}$/.test(String(e.time || "")) ? e.time : "",
    radius: radius > 0 && radius <= 2000 ? radius : 100,
    lat: hasCoords ? Math.round(lat * 1e4) / 1e4 : null,
    lng: hasCoords ? Math.round(lng * 1e4) / 1e4 : null,
    done: { 0: !!done[0], 1: !!done[1], 7: !!done[7] }
  };
}

// วันพ่นของรอบนี้ — เจ้าหน้าที่เลื่อนได้จากหน้า ASM Coordination (/asm/reschedule) ไม่งั้นใช้ค่าปกติ วันพบเคส + Day
export function sprayDate(entry, round) {
  return (entry.dates && entry.dates[round]) || addDays(entry.foundDate, round);
}

function roundLabel(r) {
  return "พ่นยา Day " + r + " (แจ้ง อสม. ครั้งที่ " + (ROUNDS.indexOf(r) + 1) + " จาก " + ROUNDS.length + ")";
}

// แจ้งเคสใหม่ (ไม่นับครั้ง)
export function buildNewCaseMessage(community, today) {
  return [
    "🦟 แจ้งเคสใหม่",
    "พบผู้ป่วยไข้เลือดออก 1 ราย ในชุมชน" + community,
    "วันที่รับแจ้ง: " + thaiDate(today),
    "ฝาก อสม. ดำเนินการ",
    "• สำรวจและทำลายแหล่งเพาะพันธุ์ลูกน้ำยุงลายในบ้านและรอบบ้านในรัศมี 100 ม.",
    "• แนะนำประชาชนป้องกันยุงกัด หากมีไข้สูงให้รีบพบแพทย์",
    "• ทีมควบคุมโรคจะแจ้งกำหนดพ่นสารเคมี Day 1 และ Day 7 ล่วงหน้าอีกครั้ง",
    "— ทีมควบคุมโรค (ข้อความอัตโนมัติจาก AI-DSRP)"
  ].join("\n");
}

// เวลาพ่นของรอบ — จากแผนปฏิบัติงานที่ยืนยันแล้ว (/asm/confirm-plan) ไม่งั้นใช้เวลานัดใน Control Plan (เฉพาะรอบที่นัดไว้)
export function sprayTime(entry, round) {
  if (entry.times && entry.times[round]) return entry.times[round];
  return String(round) === entry.dayOffset && entry.time ? entry.time : "";
}

// update = ส่งแก้ไขหลังยืนยันแผน (วัน/เวลาเปลี่ยนจากที่แจ้งไปแล้ว)
export function buildAsmMessage(entry, round, today, update) {
  const date = sprayDate(entry, round);
  const moved = entry.dates && entry.dates[round] ? " (เลื่อนจากกำหนดเดิม " + thaiDate(addDays(entry.foundDate, round)) + ")" : "";
  const rel = date === today ? "วันนี้ " : date === addDays(today, 1) ? "พรุ่งนี้ " : "";
  const t = sprayTime(entry, round);
  const time = t ? " เวลา " + t + " น." : "";
  const lines = [
    update ? "🔄 แก้ไขกำหนดพ่นสารเคมีกำจัดยุงลาย (แทนข้อความก่อนหน้า)" : "📢 แจ้งกำหนดพ่นสารเคมีกำจัดยุงลาย",
    "ชุมชน: " + (entry.community || "-"),
    "รอบ: " + roundLabel(round),
    "วันที่: " + rel + thaiDate(date) + (time || " (ทีมพ่นจะแจ้งเวลาอีกครั้ง)") + moved,
    "พื้นที่พ่น: รัศมี " + entry.radius + " ม." + (entry.lat != null ? " รอบจุด https://www.google.com/maps?q=" + entry.lat + "," + entry.lng : "")
  ];
  lines.push(
    "ฝาก อสม. แจ้งบ้านในรัศมีให้",
    "• ปิดฝาภาชนะใส่อาหาร/น้ำดื่ม และเก็บเสื้อผ้าที่ตากไว้",
    "• พาเด็ก ผู้สูงอายุ และสัตว์เลี้ยงออกจากบริเวณขณะพ่น",
    "• เปิดประตู-หน้าต่างให้ทีมพ่นเข้าถึงภายในบ้าน",
    "— ทีมควบคุมโรค (ข้อความอัตโนมัติจาก AI-DSRP)"
  );
  return lines.join("\n");
}

async function listEntries(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.LINE_GROUPS.list({ prefix: "asm:", cursor: cursor });
    for (const k of page.keys) {
      const v = await env.LINE_GROUPS.get(k.name, "json");
      if (v) out.push(v);
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out;
}

// แจ้งแล้วนับต่อ "รอบ + วันพ่น" — ถ้าเลื่อนวันพ่น รอบนั้นจะถูกแจ้งใหม่ตามวันใหม่
function sentKey(entry, round) { return round + "@" + sprayDate(entry, round); }

async function sendRound(env, entry, round, today, update) {
  if (!entry.community) throw new Error("ไม่ทราบชุมชนของจุดพ่นนี้ (กรอกช่อง \"ชุมชน (ที่อยู่)\" ของเคสในทะเบียน)");
  const groupId = await env.LINE_GROUPS.get("community:" + entry.community);
  if (!groupId) throw new Error("ชุมชน" + entry.community + " ยังไม่ได้ผูกกลุ่ม LINE ของ อสม. (พิมพ์ \"ผูกชุมชน " + entry.community + "\" ในกลุ่ม)");
  await lineApi(env, "push", { to: groupId, messages: [{ type: "text", text: buildAsmMessage(entry, round, today, update) }] });
  entry.sent = entry.sent || {};
  entry.sent[sentKey(entry, round)] = new Date().toISOString();
  // จำวัน/เวลาที่แจ้งไป — ยืนยันแผนภายหลังแล้ววัน/เวลาเปลี่ยน จะส่งข้อความแก้ไขให้
  entry.notified = entry.notified || {};
  entry.notified[round] = { date: sprayDate(entry, round), time: sprayTime(entry, round) };
  await env.LINE_GROUPS.put("asm:" + entry.planKey, JSON.stringify(entry));
}

// รอบพ่นทั้งหมดของจุดนี้ + สถานะ (ใช้แสดงคิวในหน้า ASM Coordination)
function roundsOf(entry, today, bound) {
  return ROUNDS.map(function (r) {
    const date = sprayDate(entry, r);
    const sentAt = entry.sent && entry.sent[sentKey(entry, r)];
    let status;
    if (entry.done[r]) status = "done";
    else if (sentAt) status = "sent";
    else if (date < today) status = "past";
    else if (!entry.community || !bound) status = "unbound";
    else status = "pending";
    return { round: r, date: date, time: sprayTime(entry, r), defaultDate: addDays(entry.foundDate, r), moved: !!(entry.dates && entry.dates[r]),
      notifyOn: addDays(date, -1), status: status, sentAt: sentAt || "" };
  });
}

export async function handleAsmApi(path, body, env) {
  const today = bangkokToday();

  if (path === "/asm/schedule") {
    let saved = 0, removed = 0;
    for (const raw of (Array.isArray(body.entries) ? body.entries : []).slice(0, 300)) {
      const e = cleanEntry(raw);
      if (!e) continue;
      const old = await env.LINE_GROUPS.get("asm:" + e.planKey, "json");
      e.sent = old && old.sent ? old.sent : {};
      if (old && old.dates && old.foundDate === e.foundDate) e.dates = old.dates; // คงวันที่เลื่อนไว้ ถ้าวันพบเคสไม่เปลี่ยน
      if (old && old.times && old.foundDate === e.foundDate) e.times = old.times; // เวลาจากแผนที่ยืนยันแล้ว
      if (old && old.notified) e.notified = old.notified;
      if (old && JSON.stringify(old) === JSON.stringify(e)) continue; // ไม่เขียนซ้ำ (ประหยัดโควตาเขียน KV)
      await env.LINE_GROUPS.put("asm:" + e.planKey, JSON.stringify(e));
      saved++;
    }
    for (const key of (Array.isArray(body.remove) ? body.remove : []).slice(0, 300)) {
      const k = text(key, 80);
      if (!k) continue;
      if (await env.LINE_GROUPS.get("asm:" + k)) { await env.LINE_GROUPS.delete("asm:" + k); removed++; }
    }
    return { status: 200, body: { ok: true, saved: saved, removed: removed } };
  }

  if (path === "/asm/queue") {
    const entries = await listEntries(env);
    const boundCache = {};
    const rows = [];
    for (const e of entries) {
      if (e.community && !(e.community in boundCache)) boundCache[e.community] = !!(await env.LINE_GROUPS.get("community:" + e.community));
      const caseId = e.planKey.split(":")[0];
      rows.push({
        newCaseSentAt: (await env.LINE_GROUPS.get("asmnew:" + caseId)) || "",
        planKey: e.planKey, community: e.community, place: e.place, foundDate: e.foundDate,
        time: e.time, dayOffset: e.dayOffset, radius: e.radius,
        bound: !!boundCache[e.community],
        rounds: roundsOf(e, today, boundCache[e.community]),
        preview: buildAsmMessage(e, nextRound(e, today), today)
      });
    }
    rows.sort(function (a, b) { return (nextDate(a) || "9999").localeCompare(nextDate(b) || "9999"); });
    return { status: 200, body: { ok: true, today: today, rows: rows } };
  }

  if (path === "/asm/newcase") {
    const caseId = text(body.caseId, 40);
    const community = findCommunity(body.community);
    if (!caseId) return { status: 400, body: { error: "ไม่มี Case ID" } };
    if (SPRAY_DISEASES.indexOf(String(body.diseaseId || "")) === -1) return { status: 400, body: { error: "แจ้ง อสม. เฉพาะเคสไข้เลือดออก (รหัส 26/27/66)" } };
    if (!community) return { status: 400, body: { error: "ไม่ทราบชุมชนของเคส (กรอกช่อง \"ชุมชน (ที่อยู่)\" ในทะเบียน)" } };
    const groupId = await env.LINE_GROUPS.get("community:" + community);
    if (!groupId) return { status: 409, body: { error: "ชุมชน" + community + " ยังไม่ได้ผูกกลุ่ม LINE ของ อสม. (พิมพ์ \"ผูกชุมชน " + community + "\" ในกลุ่ม)" } };
    await lineApi(env, "push", { to: groupId, messages: [{ type: "text", text: buildNewCaseMessage(community, today) }] });
    await env.LINE_GROUPS.put("asmnew:" + caseId, new Date().toISOString(), { expirationTtl: 60 * 86400 });
    return { status: 200, body: { ok: true, community: community } };
  }

  // วันพ่นที่ถูกเลื่อนของจุดที่ขอ (หน้า Control Plan ใช้แสดงให้ตรงกับคิว อสม.) — { planKey: { 1: "YYYY-MM-DD", 7: ... } }
  if (path === "/asm/dates") {
    const dates = {};
    for (const key of (Array.isArray(body.planKeys) ? body.planKeys : []).slice(0, 300)) {
      const k = text(key, 80);
      const e = k ? await env.LINE_GROUPS.get("asm:" + k, "json") : null;
      if (e && e.dates) dates[k] = e.dates;
    }
    return { status: 200, body: { ok: true, dates: dates } };
  }

  // เลื่อนวันพ่นของรอบ (date = "YYYY-MM-DD") หรือคืนค่าปกติ (date = "") — เรียกได้ทั้งจากหน้า ASM Coordination และ Control Plan
  if (path === "/asm/reschedule") {
    const planKey = text(body.planKey, 80);
    const round = parseInt(body.round, 10);
    const date = text(body.date, 10);
    if (ROUNDS.indexOf(round) === -1) return { status: 400, body: { error: "รอบพ่นต้องเป็น Day 1 หรือ 7" } };
    const entry = await env.LINE_GROUPS.get("asm:" + planKey, "json");
    if (!entry) return { status: 404, body: { error: "ไม่พบตารางพ่นของจุดนี้" } };
    entry.dates = entry.dates || {};
    if (!date || date === addDays(entry.foundDate, round)) {
      delete entry.dates[round];
    } else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < entry.foundDate || date > addDays(entry.foundDate, 60)) {
        return { status: 400, body: { error: "วันพ่นต้องอยู่ระหว่างวันพบเคสถึง 60 วันหลังจากนั้น" } };
      }
      entry.dates[round] = date;
    }
    if (!Object.keys(entry.dates).length) delete entry.dates;
    await env.LINE_GROUPS.put("asm:" + planKey, JSON.stringify(entry));
    return { status: 200, body: { ok: true, date: sprayDate(entry, round), dates: entry.dates || {} } };
  }

  // ยืนยันแผนปฏิบัติงาน (หน้า Control Plan) — items: [{ planKey, round: 1|7, date: "YYYY-MM-DD", time: "HH:MM" }]
  // ตั้งวัน/เวลาพ่นของรอบตามแผน รอบที่แจ้ง อสม. ไปแล้วแต่วัน/เวลาไม่ตรงกับแผน -> ส่งข้อความแก้ไขทันที
  // รอบที่ยังไม่แจ้ง -> ส่งตามปกติ 16:00 น. วันก่อนพ่น (ด้วยวัน/เวลาใหม่)
  if (path === "/asm/confirm-plan") {
    let updated = 0, resent = 0;
    const errors = [];
    for (const it of (Array.isArray(body.items) ? body.items : []).slice(0, 300)) {
      const planKey = text(it.planKey, 80);
      const round = parseInt(it.round, 10);
      const date = text(it.date, 10);
      const time = /^\d{2}:\d{2}$/.test(String(it.time || "")) ? it.time : "";
      if (!planKey || ROUNDS.indexOf(round) === -1 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const e = await env.LINE_GROUPS.get("asm:" + planKey, "json");
      if (!e) { errors.push(planKey + ": ไม่พบในคิว (เปิดหน้า Control Plan ให้ส่งตารางก่อน)"); continue; }
      const prevNotified = (e.notified && e.notified[round]) ||
        (e.sent && e.sent[sentKey(e, round)] ? { date: sprayDate(e, round), time: sprayTime(e, round) } : null);
      e.dates = e.dates || {};
      if (date === addDays(e.foundDate, round)) delete e.dates[round]; else e.dates[round] = date;
      if (!Object.keys(e.dates).length) delete e.dates;
      e.times = e.times || {};
      if (time) e.times[round] = time; else delete e.times[round];
      if (!Object.keys(e.times).length) delete e.times;
      await env.LINE_GROUPS.put("asm:" + planKey, JSON.stringify(e));
      updated++;
      const changed = prevNotified && (prevNotified.date !== sprayDate(e, round) || prevNotified.time !== sprayTime(e, round));
      if (changed && !e.done[round] && sprayDate(e, round) >= today) {
        try {
          await sendRound(env, e, round, today, true);
          resent++;
        } catch (err) {
          errors.push((e.community ? "ชุมชน" + e.community : planKey) + ": " + err.message);
        }
      }
    }
    return { status: 200, body: { ok: true, updated: updated, resent: resent, errors: errors } };
  }

  if (path === "/asm/send") {
    const planKey = text(body.planKey, 80);
    const round = parseInt(body.round, 10);
    if (ROUNDS.indexOf(round) === -1) return { status: 400, body: { error: "รอบพ่นต้องเป็น Day 1 หรือ 7" } };
    const entry = await env.LINE_GROUPS.get("asm:" + planKey, "json");
    if (!entry) return { status: 404, body: { error: "ไม่พบตารางพ่นของจุดนี้ (เปิดหน้า Control Plan เพื่อส่งตารางล่าสุดก่อน)" } };
    try {
      await sendRound(env, entry, round, today);
    } catch (err) {
      return { status: 409, body: { error: err.message } };
    }
    return { status: 200, body: { ok: true } };
  }

  return { status: 404, body: { error: "ไม่พบ " + path } };
}

// รอบถัดไปที่ยังไม่พ่น (ใช้ทำตัวอย่างข้อความ)
function nextRound(e, today) {
  for (const r of ROUNDS) if (!e.done[r] && sprayDate(e, r) >= today) return r;
  return ROUNDS[ROUNDS.length - 1];
}
function nextDate(row) {
  const r = row.rounds.filter(function (x) { return x.status === "pending" || x.status === "unbound"; })[0];
  return r ? r.date : "";
}

// Cron ทุกวัน (ดู wrangler.toml [triggers]) — แจ้งรอบที่พ่นพรุ่งนี้ และลบตารางที่พ้น Day 7 ไปแล้ว
export async function runAsmCron(env) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) return;
  const today = bangkokToday();
  const tomorrow = addDays(today, 1);
  for (const e of await listEntries(env)) {
    const last = ROUNDS.map(function (r) { return sprayDate(e, r); }).sort().pop();
    if (addDays(last, 1) < today) { await env.LINE_GROUPS.delete("asm:" + e.planKey); continue; } // พ้นรอบพ่นสุดท้ายแล้ว
    for (const r of ROUNDS) {
      if (e.done[r] || sprayDate(e, r) !== tomorrow || (e.sent && e.sent[sentKey(e, r)])) continue;
      try {
        await sendRound(env, e, r, today);
      } catch (err) {
        console.log("asm cron skip", e.planKey, r, err.message); // ไม่ log เนื้อหาข้อความ
      }
    }
  }
}
