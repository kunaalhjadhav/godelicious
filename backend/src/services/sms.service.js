// SMS through Fast2SMS (DLT route) using the approved header DSETRE (DS Enterprises).
//
// Fast2SMS stores the approved template text itself, so we only send the template's
// Message ID plus the variable values, in the same order as the {#var#} slots.
// A template is only used once its key is in SMS_TEMPLATES_LIVE (or it is "ALL").
//
// Env:
//   FAST2SMS_API_KEY
//   SMS_SENDER_ID (or FAST2SMS_SENDER_ID)       e.g. DSETRE
//   FAST2SMS_TEMPLATE_IDS                       e.g. ORDER_PLACED:123456,ORDER_DELIVERED:123460
//   FAST2SMS_OTP_TEMPLATE_ID                    Message ID of the OTP template (used if OTP is not in the list above)
//   SMS_TEMPLATES_LIVE                          OTP,ORDER_PLACED,...  or ALL

const v = (x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, 30);

// Each entry returns the variable values in the order of the {#var#} slots in the DLT template.
const TEMPLATES = {
  OTP: (code) => [v(code)],
  ORDER_PLACED: (name, ref, amt) => [v(name), v(ref), v(amt)],
  ORDER_CONFIRMED: (ref, when) => [v(ref), v(when)],
  ORDER_OUT: (ref) => [v(ref)],
  ORDER_OUT_TRACK: (ref, rider, code, token) => [v(ref), v(rider), v(code), v(token)],
  ORDER_DELIVERED: (ref) => [v(ref)],
  ORDER_CANCELLED: (ref) => [v(ref)],
  PAYMENT_RECEIVED: (amt, ref) => [v(amt), v(ref)],
  VENUE_CONFIRMED: (venue, date, amt) => [v(venue), v(date), v(amt)],
  ADMIN_NEW_ORDER: (ref, amt, name) => [v(ref), v(amt), v(name)],
  RIDER_NEW_ORDER: (ref, area) => [v(ref), v(area)],
  RIDER_APPROVED: () => [],
};

const senderId = () => process.env.SMS_SENDER_ID || process.env.FAST2SMS_SENDER_ID || "";

function templateIds() {
  const map = {};
  String(process.env.FAST2SMS_TEMPLATE_IDS || "")
    .split(",")
    .forEach((pair) => {
      const i = pair.indexOf(":");
      if (i > 0) map[pair.slice(0, i).trim().toUpperCase()] = pair.slice(i + 1).trim();
    });
  if (!map.OTP && process.env.FAST2SMS_OTP_TEMPLATE_ID) map.OTP = process.env.FAST2SMS_OTP_TEMPLATE_ID.trim();
  return map;
}

const configured = () => Boolean(process.env.FAST2SMS_API_KEY && senderId());

function isLive(key) {
  const list = String(process.env.SMS_TEMPLATES_LIVE || "OTP").toUpperCase().split(",").map((s) => s.trim());
  return list.includes("ALL") || list.includes(key);
}

function toNumber(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (d.length === 10) return d;
  if (d.length === 12 && d.startsWith("91")) return d.slice(2);
  return null;
}

// Throws on failure (OTP needs to know); use smsQuiet for notifications.
async function sendSms(phone, key, ...vars) {
  if (!TEMPLATES[key]) throw new Error(`Unknown SMS template ${key}`);
  if (!configured() || !isLive(key)) return false;
  const messageId = templateIds()[key];
  if (!messageId) throw new Error(`No Fast2SMS Message ID set for template ${key}`);
  const number = toNumber(phone);
  if (!number) throw new Error("Not an Indian mobile number");

  const body = new URLSearchParams({
    route: "dlt",
    sender_id: senderId(),
    message: messageId,
    variables_values: TEMPLATES[key](...vars).join("|"),
    numbers: number,
    flash: "0",
  });
  const res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
    method: "POST",
    headers: { authorization: process.env.FAST2SMS_API_KEY, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (data.return !== true) {
    const msg = Array.isArray(data.message) ? data.message.join(" ") : data.message;
    throw new Error(msg || `Fast2SMS failed (${res.status})`);
  }
  return true;
}

function smsQuiet(phone, key, ...vars) {
  return sendSms(phone, key, ...vars).catch((err) => {
    console.error(`[sms] ${key} failed:`, err.message);
    return false;
  });
}

module.exports = { sendSms, smsQuiet, TEMPLATES, isLive, configured };