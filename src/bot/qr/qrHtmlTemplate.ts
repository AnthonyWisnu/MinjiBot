export const PAIRING_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>MinjiBot - WhatsApp QR Pairing</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top, #182235 0%, #0b1120 65%);
      color: #e2e8f0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: rgba(15, 23, 42, 0.92);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 20px;
      padding: 28px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
      text-align: center;
    }
    h1 { margin: 0 0 6px; font-size: 22px; color: #f8fafc; }
    .subtitle { margin: 0 0 18px; font-size: 13px; color: #94a3b8; }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 18px;
      background: rgba(56, 189, 248, 0.14);
      color: #38bdf8;
      border: 1px solid rgba(56, 189, 248, 0.3);
    }
    .badge.open {
      background: rgba(34, 197, 94, 0.14);
      color: #4ade80;
      border-color: rgba(34, 197, 94, 0.35);
    }
    .badge.warn {
      background: rgba(245, 158, 11, 0.14);
      color: #fbbf24;
      border-color: rgba(245, 158, 11, 0.35);
    }
    .qr-box {
      background: #ffffff;
      border-radius: 16px;
      padding: 16px;
      margin: 0 auto 16px;
      width: 288px;
      height: 288px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #475569;
      font-size: 14px;
    }
    .qr-box svg { width: 100%; height: 100%; display: block; }
    .meta {
      font-size: 13px;
      color: #cbd5e1;
      line-height: 1.5;
      margin-bottom: 16px;
      min-height: 40px;
    }
    .steps {
      text-align: left;
      font-size: 12.5px;
      color: #94a3b8;
      background: rgba(30, 41, 59, 0.65);
      border-radius: 12px;
      padding: 12px 14px;
      margin-bottom: 16px;
      line-height: 1.55;
    }
    button {
      width: 100%;
      border: 0;
      border-radius: 12px;
      padding: 12px 16px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      background: #2563eb;
      color: #ffffff;
      transition: background 0.15s ease;
    }
    button:hover { background: #1d4ed8; }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <main class="card">
    <h1>MinjiBot WhatsApp Pairing</h1>
    <p class="subtitle">Portal QR Code aman dengan auto-refresh otomatis</p>
    <div id="badge" class="badge">Memuat status...</div>
    <div id="qrBox" class="qr-box">Menunggu QR dari WhatsApp...</div>
    <div id="meta" class="meta">Memeriksa koneksi WhatsApp...</div>
    <div class="steps">
      <strong>Cara Scan:</strong><br />
      1. Buka WhatsApp di HP &rarr; <strong>Perangkat Tertaut</strong><br />
      2. Ketuk <strong>Tautkan Perangkat</strong><br />
      3. Arahkan kamera ke QR di atas (QR otomatis diperbarui bila kadaluarsa)
    </div>
    <button id="resetBtn" class="hidden" type="button">Reset Sesi &amp; Buat QR Baru</button>
  </main>
  <script>
    const token = new URLSearchParams(window.location.search).get("token") || "";
    const badgeEl = document.getElementById("badge");
    const qrBoxEl = document.getElementById("qrBox");
    const metaEl = document.getElementById("meta");
    const resetBtnEl = document.getElementById("resetBtn");
    let lastQrSignature = "";
    let pollingTimer = null;

    function applyState(payload) {
      if (payload.state === "open") {
        badgeEl.textContent = "Terhubung (Online)";
        badgeEl.className = "badge open";
        qrBoxEl.innerHTML = "<div style='color:#15803d;font-weight:700;font-size:16px'>WhatsApp Terhubung!</div>";
        metaEl.textContent = (payload.connectedJid ? "Akun: " + payload.connectedJid + " - " : "") + payload.statusMessage;
        resetBtnEl.classList.add("hidden");
        return;
      }

      if (payload.state === "waiting_qr" && payload.qrSvg) {
        badgeEl.textContent = "Siap Di-Scan";
        badgeEl.className = "badge";
        if (lastQrSignature !== payload.qrSvg) {
          qrBoxEl.innerHTML = payload.qrSvg;
          lastQrSignature = payload.qrSvg;
        }
        const ageSec = payload.qrUpdatedAtMs ? Math.max(0, Math.floor((Date.now() - payload.qrUpdatedAtMs) / 1000)) : 0;
        metaEl.textContent = payload.statusMessage + " (" + ageSec + " detik lalu)";
        resetBtnEl.classList.remove("hidden");
        return;
      }

      badgeEl.textContent = payload.state === "logged_out" ? "Logout (401)" : "Menghubungkan...";
      badgeEl.className = payload.state === "logged_out" ? "badge warn" : "badge";
      qrBoxEl.textContent = payload.state === "logged_out"
        ? "Sesi sebelumnya logout (401). Klik tombol di bawah untuk membuat QR baru."
        : "Menunggu QR dari WhatsApp...";
      metaEl.textContent = payload.statusMessage;
      resetBtnEl.classList.toggle("hidden", payload.state === "connecting" && !payload.qrSvg);
    }

    async function pollQr() {
      try {
        const res = await fetch("/api/qr", {
          headers: { "x-qr-token": token },
          cache: "no-store",
        });
        if (!res.ok) {
          badgeEl.textContent = "Akses Ditolak (" + res.status + ")";
          badgeEl.className = "badge warn";
          metaEl.textContent = "Token tidak valid atau sudah berubah.";
          return;
        }
        const data = await res.json();
        applyState(data);
        if (data.state === "open" && pollingTimer) {
          clearInterval(pollingTimer);
          pollingTimer = null;
        }
      } catch (_err) {
        metaEl.textContent = "Menunggu respons server lokal MinjiBot...";
      }
    }

    resetBtnEl.addEventListener("click", async () => {
      resetBtnEl.disabled = true;
      metaEl.textContent = "Mereset sesi lama dan meminta QR baru...";
      try {
        await fetch("/api/reset-session", {
          method: "POST",
          headers: { "x-qr-token": token },
        });
        lastQrSignature = "";
        await pollQr();
      } finally {
        resetBtnEl.disabled = false;
      }
    });

    void pollQr();
    pollingTimer = setInterval(() => void pollQr(), 1500);
  </script>
</body>
</html>`;
