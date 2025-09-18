// npm i cheerio
"use strict";

const cheerio = require("cheerio");

const URL =
  process.env.TARGET_URL ??
  "https://obs.itu.edu.tr/public/DersProgram/DersProgramSearch?programSeviyeTipiAnahtari=LS&dersBransKoduId=7";

const TARGET_CRN = Number(process.env.TARGET_CRN ?? "10833"); // sadece CRN
const POLL_MS = Number(process.env.POLL_MS ?? "1000");

// Telegram
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || "";

if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
  console.error("TELEGRAM_BOT_TOKEN ve TELEGRAM_CHAT_ID zorunlu.");
  process.exit(1);
}

let lastState = "unknown"; // "full" | "hasSeat" | "unknown"

async function sendTelegram(text) {
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      }
    );
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error("Telegram gönderim hatası", res.status, body);
    }
  } catch (e) {
    console.error("Telegram hatası:", e && e.message ? e.message : e);
  }
}

function fmtNowTR() {
  return new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
}

function parseRows(html) {
  const $ = cheerio.load(html);
  const rows = [];

  $("#dersProgramContainer tbody tr").each((_, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 11) return;

    const crn = Number($(tds[0]).text().trim());
    const code = $(tds[1]).text().trim();
    const title = $(tds[2]).text().trim();
    const room = $(tds[8]).text().replace(/\s+/g, " ").trim();
    const capacity = Number($(tds[9]).text().trim());
    const enrolled = Number($(tds[10]).text().trim());

    if (
      Number.isFinite(crn) &&
      Number.isFinite(capacity) &&
      Number.isFinite(enrolled)
    ) {
      rows.push({ crn, code, title, room, capacity, enrolled });
    }
  });

  return rows;
}

async function fetchAndCheck() {
  try {
    const res = await fetch(URL, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome Safari",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
    });
    if (!res.ok) {
      console.error(`[${fmtNowTR()}] HTTP ${res.status}`);
      return;
    }

    const html = await res.text();
    const rows = parseRows(html);
    const target = rows.find((r) => r.crn === TARGET_CRN);

    if (!target) {
      console.log(`[${fmtNowTR()}] CRN ${TARGET_CRN} bulunamadı.`);
      return;
    }

    const { crn, code, title, room, capacity, enrolled } = target;
    const available = Math.max(0, capacity - enrolled);
    const state = available > 0 ? "hasSeat" : "full";

    console.log(
      `[${fmtNowTR()}] ${code} (${crn}) | Oda ${room} | Cap ${capacity} / Enrl ${enrolled} | Avail ${available}`
    );

    if (state !== lastState) {
      lastState = state;
      if (state === "hasSeat") {
        const msg =
          `🔥 <b>Boş yer açıldı!</b>\n` +
          `Ders: <b>${code}</b>\n` +
          `CRN: <b>${crn}</b>\n` +
          `Başlık: ${title}\n` +
          `Oda: <b>${room}</b>\n` +
          `Kapasite: <b>${capacity}</b> | Kayıtlı: <b>${enrolled}</b> | Müsait: <b>${available}</b>\n` +
          `Sayfa: ${URL}\n` +
          `Zaman: ${fmtNowTR()}`;
        await sendTelegram(msg);
      } else {
        // Yeniden doldu mesajı istersen aç:
        // await sendTelegram(`ℹ️ Yeniden doldu: ${code} (${crn}) | ${enrolled}/${capacity} @ ${fmtNowTR()}`);
      }
    }
  } catch (err) {
    console.error(`[${fmtNowTR()}] Hata:`, err && err.message ? err.message : err);
  }
}

function start() {
  console.log(`İzleme: CRN=${TARGET_CRN}, interval=${POLL_MS}ms`);
  fetchAndCheck();
  setInterval(() => {
    const jitter = Math.floor(Math.random() * 200); // 0-199 ms
    setTimeout(fetchAndCheck, jitter);
  }, POLL_MS);
}

start();