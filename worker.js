const TARGET_URL = "https://tracking.sundarbancourierltd.com/Home/getDatabyCN";
const DEFAULT_COURIER_KEY = "CzbZcWnwf7TNTzluD9rxyXCUqzN4xOhs";
const DEFAULT_ADMIN_PASSWORD = "5274100";
const KV_STATE_KEY = "sundarban_courier_worker_state_v1";

const CREDITS = {
  Api_Owner: "@MehediSanix",
  Developer: "@XrootCodeX",
  Telegram: "@CobraX_Empire"
};

const MEMORY_STATE = {
  apiEnabled: true
};

export default {
  async fetch(request, env, ctx) {
    const urlObj = new URL(request.url);
    const pathname = urlObj.pathname;

    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Accept, x-admin-password"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const jsonResponse = (data, status = 200) =>
      new Response(JSON.stringify(data, null, 2), {
        status,
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "Cache-Control": "no-store",
          ...corsHeaders
        }
      });

    const htmlResponse = (html, status = 200) =>
      new Response(html, {
        status,
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control": "no-store",
          ...corsHeaders
        }
      });

    const kv = env && env.API_KV ? env.API_KV : null;
    const adminPass = env && env.ADMIN_PASSWORD ? String(env.ADMIN_PASSWORD) : DEFAULT_ADMIN_PASSWORD;
    const courierKey = env && env.COURIER_API_KEY ? String(env.COURIER_API_KEY) : DEFAULT_COURIER_KEY;
    const state = await loadState(kv);

    // Admin Control UI
    if (pathname === "/admin" && request.method === "GET") {
      return htmlResponse(renderAdminHtml(state.apiEnabled, Boolean(kv)), 200);
    }

    // Admin API Endpoints
    if (pathname.startsWith("/admin/api/")) {
      const headerPass = request.headers.get("x-admin-password") || "";
      let bodyData = {};
      if (request.method === "POST") {
        try {
          bodyData = await request.json();
        } catch {
          bodyData = {};
        }
      }

      const authPass = headerPass || bodyData.password || "";
      if (!authPass || authPass !== adminPass) {
        return jsonResponse({
          status: "error",
          message: "ভুল অ্যাডমিন পাসওয়ার্ড।",
          ...CREDITS
        }, 401);
      }

      if (pathname === "/admin/api/toggle" && request.method === "POST") {
        state.apiEnabled = typeof bodyData.enabled === "boolean" ? bodyData.enabled : !state.apiEnabled;
        await saveState(kv, state);
        return jsonResponse({
          status: "success",
          apiEnabled: state.apiEnabled,
          storage: kv ? "Cloudflare KV" : "Memory",
          ...CREDITS
        }, 200);
      }

      return jsonResponse({
        status: "error",
        message: "Admin endpoint not found.",
        ...CREDITS
      }, 404);
    }

    // Permanent KV-backed API On/Off check
    if (!state.apiEnabled) {
      return jsonResponse({
        status: "disabled",
        message: "API সাময়িকভাবে বন্ধ রাখা হয়েছে। আপডেটের জন্য @CobraX_Empire চ্যানেলে যুক্ত থাকুন।",
        ...CREDITS
      }, 503);
    }

    // Extract cnn parameter from GET or POST
    let cnn = urlObj.searchParams.get("cnn") || "";
    if (!cnn && request.method === "POST") {
      const ct = (request.headers.get("content-type") || "").toLowerCase();
      try {
        if (ct.includes("application/json")) {
          const body = await request.json();
          cnn = body?.cnn ?? "";
        } else if (ct.includes("application/x-www-form-urlencoded")) {
          const form = await request.formData();
          cnn = form.get("cnn") ?? "";
        }
      } catch {
        cnn = "";
      }
    }

    cnn = String(cnn).trim();

    if (!cnn) {
      return jsonResponse({
        status: "error",
        error: "CNN parameter missing",
        ...CREDITS
      }, 400);
    }

    const postData = JSON.stringify({
      selectedtypes: "cnno",
      selectedtimes: "30",
      inputvalue: cnn
    });

    const headers = {
      "User-Agent": "Mozilla/5.0 (Linux; Android 13; 220333QAG Build/TKQ1.221114.001) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.39 Mobile Safari/537.36",
      "Accept": "application/json, text/javascript, */*; q=0.01",
      "Content-Type": "application/json;charset=UTF-8",
      "sec-ch-ua-platform": '"Android"',
      "sec-ch-ua": '"Chromium";v="134", "Not:A-Brand";v="24", "Android WebView";v="134"',
      "sec-ch-ua-mobile": "?1",
      "key": courierKey,
      "x-requested-with": "XMLHttpRequest",
      "origin": "https://tracking.sundarbancourierltd.com",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty",
      "accept-language": "en-US,en;q=0.9"
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);

      let upstreamRes;
      try {
        upstreamRes = await fetch(TARGET_URL, {
          method: "POST",
          signal: controller.signal,
          headers,
          body: postData
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const httpCode = upstreamRes.status;
      const rawText = await upstreamRes.text();
      const trimmedText = rawText.trim();

      // Detect if upstream returned HTML webpage instead of JSON
      if (trimmedText.startsWith("<!DOCTYPE") || trimmedText.startsWith("<html")) {
        return jsonResponse({
          status: "error",
          http_code: httpCode,
          cnn,
          response: null,
          error: "Sundarban server returned HTML webpage instead of JSON API data (endpoint/key changed).",
          ...CREDITS
        }, 502);
      }

      // Double-encoded JSON fix
      let decodedResponse = null;
      try {
        decodedResponse = JSON.parse(trimmedText);
        if (decodedResponse && typeof decodedResponse === "object" && typeof decodedResponse.response === "string") {
          try {
            decodedResponse.response = JSON.parse(decodedResponse.response);
          } catch {}
        }
      } catch {
        return jsonResponse({
          status: "error",
          http_code: httpCode,
          cnn,
          response: null,
          error: "Invalid non-JSON response received from Sundarban server.",
          ...CREDITS
        }, 502);
      }

      return jsonResponse({
        status: httpCode >= 200 && httpCode < 300 ? "success" : "error",
        http_code: httpCode,
        cnn,
        response: decodedResponse,
        error: "",
        ...CREDITS
      }, 200);
    } catch (err) {
      return jsonResponse({
        status: "error",
        http_code: 0,
        cnn,
        response: null,
        error: err && err.message ? err.message : String(err),
        ...CREDITS
      }, 502);
    }
  }
};

async function loadState(kv) {
  if (kv) {
    try {
      const saved = await kv.get(KV_STATE_KEY, { type: "json" });
      if (saved && typeof saved === "object" && typeof saved.apiEnabled === "boolean") {
        return { apiEnabled: saved.apiEnabled };
      }
    } catch {}
  }
  return { ...MEMORY_STATE };
}

async function saveState(kv, state) {
  MEMORY_STATE.apiEnabled = Boolean(state.apiEnabled);
  if (kv) {
    try {
      await kv.put(KV_STATE_KEY, JSON.stringify(MEMORY_STATE));
    } catch {}
  }
}

function renderAdminHtml(enabled, hasKv) {
  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Admin • ${CREDITS.Telegram}</title>
  <style>
    body { font-family: sans-serif; background: #0b0f17; color: #f1f5f9; padding: 24px; }
    .box { max-width: 420px; margin: 0 auto; background: #131b2b; padding: 20px; border-radius: 14px; border: 1px solid #24324d; }
    input, button { width: 100%; padding: 11px; margin-top: 10px; border-radius: 8px; border: none; font-size: 14px; }
    input { background: #0b0f17; color: #fff; border: 1px solid #334155; }
    button { background: #22c55e; color: #052e16; font-weight: 700; cursor: pointer; }
    .off { background: #ef4444; color: #fff; }
    .meta { font-size: 12px; color: #94a3b8; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="box">
    <h3>API Control (${CREDITS.Telegram})</h3>
    <p class="meta">Owner: ${CREDITS.Api_Owner} | Dev: ${CREDITS.Developer} | Storage: ${hasKv ? "Cloudflare KV" : "Memory"}</p>
    <p>Status: <strong id="st">${enabled ? "ONLINE" : "OFFLINE"}</strong></p>
    <input type="password" id="pw" placeholder="Admin Password" />
    <button id="btn" class="${enabled ? "off" : ""}" onclick="toggle()">${enabled ? "Turn OFF API" : "Turn ON API"}</button>
    <div id="msg" class="meta"></div>
  </div>
  <script>
    async function toggle() {
      const password = document.getElementById("pw").value.trim();
      const res = await fetch("/admin/api/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-password": password },
        body: JSON.stringify({ password })
      });
      const data = await res.json();
      if (!res.ok) return alert(data.message || "Failed");
      const on = Boolean(data.apiEnabled);
      document.getElementById("st").textContent = on ? "ONLINE" : "OFFLINE";
      const btn = document.getElementById("btn");
      btn.textContent = on ? "Turn OFF API" : "Turn ON API";
      btn.className = on ? "off" : "";
      document.getElementById("msg").textContent = "Saved to " + data.storage;
    }
  </script>
</body>
</html>`;
}
