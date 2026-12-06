/* =========================================================
   Shared helpers for the public page and the admin panel.
   Plain JavaScript, no build step. Everything lives on window.RA.
   ========================================================= */
(function () {
  "use strict";
  const RA = (window.RA = window.RA || {});
  const FB_VERSION = "10.12.2";

  /* ---------------- constants ---------------- */
  RA.DEFAULT_SETTINGS = {
    eventName: "Ipadayun An Pasko 7.0",
    tagline: "Pasko nga may gugma, paghatag nga may katuyuan.",
    target: 100000,
    eventDate: "2026-12-29T08:00",
    donorWallMode: "always", // "always" | "afterGoal"
    walletLabel: "InstaPay · MariBank ****5263",
    accountName: "Jinky Labrague",
    accountNumber: "",
    receiptNote: "Scan with GCash, Maya or any bank app that supports InstaPay (your bank or e-wallet may charge a small transfer fee). After sending, message a screenshot of your receipt to our organizers so we can thank you by name!",
    contact: "",
    qrImage: "images/donation-qr.png", // built-in MariBank InstaPay QR; can be replaced in Admin > Settings
    logo1: "",
    logo2: "",
    club1: "Rotaract Club of Greater Calbayog",
    club2: "Rotaract Club of Greater Northwest Samar State University",
  };
  RA.INKIND_CATEGORIES = ["Food", "Toys", "Clothes", "Others"];
  RA.METHODS = ["GCash", "Maya", "Bank transfer", "Cash (hand-carried)", "Other"];
  RA.EXPENSE_CATEGORIES = ["Food & Snacks", "Gifts & Toys", "Venue & Setup", "Decorations", "Transportation", "Printing & Supplies", "Others"];
  RA.ANON_NAME = "A kind-hearted donor";
  RA.COLORS = ["#c8102e", "#0f6b3e", "#d4a537", "#d6457a", "#8e0b20", "#12804b", "#b0812a"];

  /* ---------------- DOM + text helpers ---------------- */
  RA.$ = (sel, root) => (root || document).querySelector(sel);
  RA.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  RA.esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const esc = RA.esc;

  RA.peso = (n, dec = 0) =>
    "₱" + (Number(n) || 0).toLocaleString("en-PH", { minimumFractionDigits: dec, maximumFractionDigits: Math.max(dec, 2) });
  RA.round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  RA.sum = (list, pick) => list.reduce((t, x) => t + (Number(pick(x)) || 0), 0);
  RA.str = (v) => (v === undefined || v === null ? "" : String(v));

  const pad = (n) => String(n).padStart(2, "0");
  RA.toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  RA.todayISO = () => RA.toISODate(new Date());
  RA.fmtDate = (iso) => {
    if (!iso) return "—";
    const [y, m, d] = String(iso).split("-").map(Number);
    if (!y || !m || !d) return String(iso);
    return new Date(y, m - 1, d).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  };
  // "2026-12-29T08:00" read as local Philippine time on every browser
  RA.parseLocal = (s) => {
    const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
    if (!m) return NaN;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).getTime();
  };
  RA.toMillis = (ts) => {
    if (!ts) return Date.now(); // pending server time = newest
    if (typeof ts.toMillis === "function") return ts.toMillis();
    const t = new Date(ts).getTime();
    return Number.isNaN(t) ? 0 : t;
  };
  RA.sortNewest = (items) =>
    items.sort(
      (a, b) => String(b.date || "").localeCompare(String(a.date || "")) || RA.toMillis(b.createdAt) - RA.toMillis(a.createdAt)
    );
  RA.initials = (name) => {
    const s = String(name || "")
      .split(/\s+/)
      .filter((w) => /[a-z]/i.test(w))
      .slice(0, 2)
      .map((w) => w.match(/[a-z]/i)[0])
      .join("")
      .toUpperCase();
    return s || "★";
  };
  RA.titleCase = (s) => String(s || "").toLowerCase().replace(/(^|[\s\-'])([a-z])/g, (m, p, c) => p + c.toUpperCase());

  RA.settings = (data) => Object.assign({}, RA.DEFAULT_SETTINGS, data || {});
  RA.isAdmin = (email) => {
    const list = (window.ROTARACT_ADMIN_EMAILS || []).map((e) => String(e).toLowerCase());
    return !!email && (list.length === 0 || list.includes(String(email).toLowerCase()));
  };

  /* ---------------- thank-you messages ----------------
     24 messages x 13 endings = 312 different messages before any repeats. */
  const MESSAGES = [
    "Thank you, {n}, for your donation in making a child smile this Christmas!",
    "Because of you, {n}, a child will open a gift with a big smile this Pasko.",
    "Salamat, {n}! Your kindness keeps the spirit of Ipadayun An Pasko alive.",
    "{n}, you just added a little more light to a child’s Christmas. Thank you!",
    "Damo nga salamat, {n}, for sharing your blessings this season!",
    "A child’s Noche Buena will be merrier because of you, {n}. Thank you!",
    "Thank you, {n}, for wrapping hope into a gift this Christmas.",
    "{n}, your generosity is the best present a child could receive.",
    "Thank you, {n}! You are helping Christmas reach one more home in Samar.",
    "From all of us at Rotaract, thank you, {n}, for giving from the heart.",
    "{n}, you turned an ordinary day into a joyful Christmas memory for a child.",
    "Thank you, {n}, for being part of the joy we will share this Pasko.",
    "Your gift, {n}, will be unwrapped with laughter and wonder. Salamat!",
    "{n}, thank you for proving that Christmas is all about giving.",
    "Thank you, {n}, for making sure no child is forgotten this Christmas.",
    "{n}, a little one will feel loved this season because of you.",
    "Merry Christmas and thank you, {n}, for your big heart!",
    "Thank you, {n}, for helping us keep the Christmas spirit going — ipadayun!",
    "{n}, your kindness shines brighter than any parol. Thank you!",
    "Thank you, {n}, for filling a child’s Christmas with warmth and joy.",
    "{n}, you helped make a child’s Christmas wish come true. Salamat!",
    "With grateful hearts, we thank you, {n}, for your generous gift.",
    "Thank you, {n}! Every gift brings a child closer to a happy Christmas.",
    "{n}, thank you for sharing the true meaning of Christmas with the children.",
  ];
  const ENDINGS = [
    "Maupay nga Pasko!", "God bless you!", "You are a blessing!", "Merry Christmas!", "We are so grateful!",
    "Ipadayun an pagbulig!", "You’re a true Christmas hero!", "Thank you from the bottom of our hearts!",
    "May your Christmas be merry and bright!", "Your kindness will be remembered!", "Happy holidays!", "Maraming salamat!",
  ];
  RA.buildMessage = (index) => {
    const M = MESSAGES.length;
    const round = Math.floor(index / M);
    let text = MESSAGES[index % M];
    if (round > 0) text += " " + ENDINGS[(round - 1 + index) % ENDINGS.length];
    const [before, after = ""] = text.split("{n}");
    return { before, after };
  };

  /* ---------------- Firebase (loaded from Google's CDN) ---------------- */
  let fbPromise = null;
  RA.firebase = function () {
    if (!fbPromise) {
      fbPromise = (async () => {
        const cfg = window.ROTARACT_FIREBASE_CONFIG || {};
        if (!cfg.apiKey) throw new Error("Set your Firebase config in config.js first.");
        const base = `https://www.gstatic.com/firebasejs/${FB_VERSION}`;
        const [appMod, fs, au] = await Promise.all([
          import(`${base}/firebase-app.js`),
          import(`${base}/firebase-firestore.js`),
          import(`${base}/firebase-auth.js`),
        ]);
        const app = appMod.initializeApp(cfg);
        return { app, db: fs.getFirestore(app), auth: au.getAuth(app), fs, au };
      })();
      fbPromise.catch(() => (fbPromise = null));
    }
    return fbPromise;
  };

  /* ---------------- images ----------------
     Shrinks a photo in the browser so it fits inside a Firestore document
     (no paid Cloud Storage needed). Returns a data URL. */
  RA.compressImage = async function (file, { maxSize = 1000, quality = 0.7, type = "image/jpeg", maxChars = 600000 } = {}) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("Could not read that image."));
        i.src = url;
      });
      const scale = Math.min(1, maxSize / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (type === "image/jpeg") {
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, w, h);
      }
      ctx.drawImage(img, 0, 0, w, h);
      let q = quality;
      let out = canvas.toDataURL(type, q);
      if (type === "image/jpeg") {
        while (out.length > maxChars && q > 0.3) {
          q -= 0.1;
          out = canvas.toDataURL(type, q);
        }
      } else if (out.length > maxChars) {
        out = canvas.toDataURL("image/jpeg", 0.85);
      }
      return out;
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  /* ---------------- loader ----------------
     Fades out the opening loader. Stays at least ~0.9s after the page starts
     loading so the animation doesn't just flash on fast connections. */
  RA.hideLoader = function (el) {
    if (!el || el.dataset.closing) return;
    el.dataset.closing = "1";
    const wait = Math.max(0, 900 - performance.now());
    setTimeout(() => {
      el.classList.add("loader-out");
      setTimeout(() => el.classList.add("hidden"), 500);
    }, wait);
  };

  /* Builds the loader's string of Christmas lights (to fit the screen width) and its snowfall.
     The parol hangs from the middle of the string. */
  RA.decorateLoader = function (el) {
    if (!el) return;
    const svg = el.querySelector(".ld-lights");
    const snow = el.querySelector(".ld-snow");
    const w = Math.max(320, Math.round(window.innerWidth));
    const cx = w / 2;
    const span = Math.min(230, Math.max(170, w / 4)); // width of each swag of wire
    const top = 18; // where the wire is pinned (the parol hangs from the middle pin)
    const ctrl = 106; // how low each swag dips
    const colors = [["#c8102e", "#ff3b55"], ["#d4a537", "#ffd66b"], ["#12804b", "#3ddc84"], ["#d6457a", "#ff7eb0"]];
    const bulbs = [];
    let d = "";
    const n = Math.ceil(cx / span) + 1;
    for (let k = -n; k < n; k++) {
      const x0 = cx + k * span;
      const xm = x0 + span / 2;
      const x1 = x0 + span;
      d += `M${x0} ${top} Q ${xm} ${ctrl} ${x1} ${top} `;
      [0.2, 0.4, 0.6, 0.8].forEach((t) => {
        const x = (1 - t) * (1 - t) * x0 + 2 * t * (1 - t) * xm + t * t * x1;
        const y = (1 - t) * (1 - t) * top + 2 * t * (1 - t) * ctrl + t * t * top;
        if (x > -20 && x < w + 20) bulbs.push({ x, y });
      });
    }
    bulbs.sort((a, b) => a.x - b.x);
    if (svg) {
      svg.setAttribute("viewBox", `0 0 ${w} 90`);
      svg.innerHTML =
        `<path d="${d}" stroke="#5b7a66" stroke-width="2" fill="none"/>` +
        bulbs
          .map((b, i) => {
            const [halo, bulb] = colors[i % colors.length];
            const delay = ((i * 0.18) % 1.6).toFixed(2);
            const x = b.x.toFixed(1);
            const y = b.y + 14;
            return `<g><circle class="ld-halo" cx="${x}" cy="${y.toFixed(1)}" r="16" fill="${halo}" style="animation-delay:${delay}s"/>` +
              `<rect x="${(b.x - 4).toFixed(1)}" y="${(y - 15).toFixed(1)}" width="8" height="6" rx="1.5" fill="#8a9a90"/>` +
              `<ellipse class="ld-bulb" cx="${x}" cy="${y.toFixed(1)}" rx="6.5" ry="9.5" fill="${bulb}" style="animation-delay:${delay}s"/></g>`;
          })
          .join("");
    }
    if (snow) {
      const count = w < 640 ? 16 : 30;
      let html = "";
      for (let i = 0; i < count; i++) {
        const size = 3 + Math.floor(Math.random() * 4);
        html += `<span style="left:${(Math.random() * 100).toFixed(1)}%;width:${size}px;height:${size}px;animation-duration:${(7 + Math.random() * 5).toFixed(1)}s;animation-delay:-${(Math.random() * 12).toFixed(1)}s"></span>`;
      }
      snow.innerHTML = html;
    }
  };

  /* ---------------- toast ---------------- */
  let toastTimer;
  RA.toast = function (msg) {
    let t = document.getElementById("toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      t.setAttribute("role", "status");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
  };

  /* ---------------- modal (bottom sheet on phones) ---------------- */
  RA.modal = function ({ title, content, wide = false, guard = null }) {
    const opener = document.activeElement;
    const back = document.createElement("div");
    back.className = "modal-backdrop";
    back.innerHTML = `<div class="modal${wide ? " modal-wide" : ""}" role="dialog" aria-modal="true">
        <div class="modal-head"><h3></h3><button type="button" class="icon-btn" aria-label="Close">✕</button></div>
        <div class="modal-body"></div>
      </div>`;
    back.querySelector("h3").textContent = title || "";
    const body = back.querySelector(".modal-body");
    if (typeof content === "string") body.innerHTML = content;
    else if (content) body.appendChild(content);

    const onKey = (e) => {
      const all = document.querySelectorAll(".modal-backdrop");
      if (e.key === "Escape" && all[all.length - 1] === back) tryClose();
    };
    // force = true closes without asking (used after saving)
    function close() {
      document.removeEventListener("keydown", onKey);
      back.remove();
      if (!document.querySelector(".modal-backdrop")) document.body.classList.remove("no-scroll");
      if (opener && typeof opener.focus === "function" && document.contains(opener)) opener.focus({ preventScroll: true });
    }
    // closing by ✕, Esc or tapping outside asks first if a form has unsaved changes
    function tryClose() {
      if (guard && guard() && !confirm("Discard the changes you made?")) return;
      close();
    }
    back.addEventListener("mousedown", (e) => {
      if (e.target === back) tryClose();
    });
    back.querySelector(".icon-btn").addEventListener("click", tryClose);
    document.addEventListener("keydown", onKey);
    document.body.appendChild(back);
    document.body.classList.add("no-scroll");
    // on computers, start typing in the first field right away (not on phones: it would pop the keyboard)
    const first = body.querySelector("input:not([type=checkbox]):not([type=file]):not([disabled]), select, textarea");
    if (first && window.matchMedia("(hover: hover) and (pointer: fine)").matches) first.focus({ preventScroll: true });
    else back.querySelector(".icon-btn").focus({ preventScroll: true });
    return { close, body, el: back };
  };

  RA.viewImage = function (src, title = "Receipt") {
    const img = document.createElement("img");
    img.className = "receipt-full";
    img.alt = title;
    img.src = src;
    RA.modal({ title, content: img });
  };

  /* Image picker field: returns { el, value } */
  RA.imageField = function ({ label, value = "", maxSize = 1000, type = "image/jpeg", quality = 0.7, hint = "" }) {
    const wrap = document.createElement("div");
    wrap.className = "field full";
    wrap.innerHTML = `<span class="label">${esc(label)}</span>
      <div class="image-field">
        <div class="image-slot"></div>
        <div class="image-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-act="pick">Upload</button>
          <button type="button" class="btn btn-ghost btn-sm" data-act="remove">Remove</button>
          ${hint ? `<small class="muted">${esc(hint)}</small>` : ""}
          <small class="text-error"></small>
        </div>
      </div>
      <input type="file" accept="image/*" hidden />`;
    let current = value || "";
    const slot = wrap.querySelector(".image-slot");
    const pick = wrap.querySelector('[data-act="pick"]');
    const remove = wrap.querySelector('[data-act="remove"]');
    const input = wrap.querySelector('input[type="file"]');
    const err = wrap.querySelector(".text-error");

    function paint() {
      slot.innerHTML = "";
      if (current) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "image-thumb";
        b.setAttribute("aria-label", "View image");
        const img = document.createElement("img");
        img.alt = "";
        img.src = current;
        b.appendChild(img);
        b.addEventListener("click", () => RA.viewImage(current, label));
        slot.appendChild(b);
      } else {
        slot.innerHTML = '<div class="image-thumb empty">No image</div>';
      }
      pick.textContent = current ? "Replace" : "Upload";
      remove.hidden = !current;
    }
    pick.addEventListener("click", () => input.click());
    remove.addEventListener("click", () => {
      current = "";
      paint();
    });
    input.addEventListener("change", async () => {
      const f = input.files && input.files[0];
      input.value = "";
      if (!f) return;
      pick.disabled = true;
      pick.textContent = "Processing…";
      err.textContent = "";
      try {
        current = await RA.compressImage(f, { maxSize, type, quality });
      } catch (e) {
        err.textContent = e.message;
      }
      pick.disabled = false;
      paint();
    });
    paint();
    return {
      el: wrap,
      get value() {
        return current;
      },
      set value(v) {
        current = v || "";
        paint();
      },
    };
  };

  /* ---------------- small charts ---------------- */
  RA.statTile = (label, value, sub, tone = "gold") =>
    `<div class="stat-tile tone-${tone}"><span class="stat-label">${esc(label)}</span><strong class="stat-value">${esc(value)}</strong>${
      sub ? `<span class="stat-sub">${esc(sub)}</span>` : ""
    }</div>`;

  RA.barList = (items, empty = "Nothing yet.") => {
    const max = Math.max(0, ...items.map((i) => i.value));
    if (!items.length || max <= 0) return `<p class="muted">${esc(empty)}</p>`;
    return `<ul class="bars">${items
      .map(
        (it, i) => `<li class="bar-row"><span class="bar-label">${esc(it.label)}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${(it.value / max) * 100}%;--c:${RA.COLORS[i % RA.COLORS.length]}"></span></span>
          <span class="bar-value">${esc(it.display ?? it.value)}</span></li>`
      )
      .join("")}</ul>`;
  };

  RA.columns = (items) => {
    const max = Math.max(0, ...items.map((i) => i.value));
    return `<div class="cols">${items
      .map(
        (it) => `<div class="col" title="${esc(it.title || "")}"><span class="col-bar" style="height:${
          max > 0 ? Math.max(2, (it.value / max) * 100) + "%" : "2px"
        }"></span><small>${esc(it.label)}</small></div>`
      )
      .join("")}</div>`;
  };

  /* ---------------- artwork (original SVG) ---------------- */
  RA.giftSVG = (box = "#c8102e", ribbon = "#d4a537") => `
    <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
      <rect x="12" y="40" width="76" height="54" rx="6" fill="${box}"/>
      <rect x="12" y="40" width="76" height="54" rx="6" fill="#000" opacity=".08"/>
      <rect x="6" y="28" width="88" height="16" rx="5" fill="${box}"/>
      <rect x="6" y="28" width="88" height="16" rx="5" fill="#fff" opacity=".14"/>
      <rect x="44" y="28" width="12" height="66" fill="${ribbon}"/>
      <path d="M50 28 C 36 6, 18 14, 30 26 C 36 30, 46 29, 50 28 Z" fill="${ribbon}"/>
      <path d="M50 28 C 64 6, 82 14, 70 26 C 64 30, 54 29, 50 28 Z" fill="${ribbon}"/>
      <circle cx="50" cy="28" r="5" fill="${ribbon}"/>
      <circle cx="50" cy="28" r="5" fill="#000" opacity=".15"/>
    </svg>`;

  const reindeer = (offset) => {
    const fur = "#7a4a24";
    return `<g transform="translate(${offset + 80} 0) scale(-1 1)">
      <g class="leg-a" stroke="${fur}" stroke-width="3.5" stroke-linecap="round"><line x1="20" y1="60" x2="12" y2="76"/><line x1="48" y1="60" x2="56" y2="75"/></g>
      <g class="leg-b" stroke="${fur}" stroke-width="3.5" stroke-linecap="round"><line x1="26" y1="61" x2="22" y2="78"/><line x1="44" y1="61" x2="46" y2="78"/></g>
      <ellipse cx="35" cy="55" rx="24" ry="10" fill="${fur}"/>
      <ellipse cx="11" cy="50" rx="4" ry="3" fill="#f3e1c7"/>
      <path d="M50 50 L61 33 L68 36 L59 56 Z" fill="${fur}"/>
      <ellipse cx="68" cy="31" rx="8" ry="5.5" fill="${fur}"/>
      <circle cx="76" cy="31" r="2.2" fill="#3a2212"/>
      <circle cx="69" cy="29" r="1.1" fill="#1d1009"/>
      <path d="M62 27 L64 24" stroke="${fur}" stroke-width="3" stroke-linecap="round"/>
      <path d="M65 26 L62 15 M62 15 L57 11 M62 15 L63 9 M69 26 L71 15 M71 15 L67 10 M71 15 L76 11" stroke="#c9a36a" stroke-width="2" stroke-linecap="round" fill="none"/>
      <circle cx="55" cy="50" r="3" fill="#d4a537"/>
    </g>`;
  };

  RA.sleighSVG = () => `
    <svg viewBox="0 0 300 100" width="100%" height="100%" aria-hidden="true">
      <path d="M196 46 Q 160 60 113 48" stroke="#d4a537" stroke-width="1.5" fill="none"/>
      <path d="M113 48 Q 70 60 28 48" stroke="#d4a537" stroke-width="1.5" fill="none"/>
      ${reindeer(0)}${reindeer(85)}
      <ellipse cx="262" cy="40" rx="18" ry="16" fill="#0f6b3e"/>
      <rect x="250" y="18" width="12" height="12" rx="2" fill="#d6457a"/><rect x="255" y="18" width="2.5" height="12" fill="#f3d27a"/>
      <rect x="264" y="14" width="11" height="14" rx="2" fill="#d4a537"/><rect x="268.5" y="14" width="2.5" height="14" fill="#c8102e"/>
      <ellipse cx="226" cy="44" rx="16" ry="14" fill="#c8102e"/>
      <rect x="211" y="44" width="30" height="4" fill="#2b1b17"/><rect x="223" y="43" width="6" height="6" fill="#d4a537"/>
      <line x1="214" y1="40" x2="198" y2="46" stroke="#c8102e" stroke-width="6" stroke-linecap="round"/>
      <circle cx="197" cy="46" r="3.6" fill="#0f6b3e"/>
      <circle cx="228" cy="25" r="8" fill="#f6c9a5"/>
      <path d="M219 25 Q 228 46 237 25 Q 228 31 219 25 Z" fill="#fff"/>
      <path d="M219 21 Q 226 4 243 12 L237 19 Z" fill="#c8102e"/>
      <rect x="218" y="18" width="20" height="5" rx="2.5" fill="#fff"/><circle cx="244" cy="13" r="3.2" fill="#fff"/>
      <path d="M188 50 Q 176 47 178 60 Q 180 70 190 66" stroke="#a50d26" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M188 50 L272 50 Q 285 50 286 62 L282 78 L198 78 Q 187 78 187 68 Z" fill="#c8102e"/>
      <path d="M188 50 L272 50 Q 285 50 286 62" stroke="#f3d27a" stroke-width="3" fill="none"/>
      <path d="M205 64 Q 235 56 265 64" stroke="#d4a537" stroke-width="2" fill="none"/>
      <line x1="205" y1="78" x2="203" y2="86" stroke="#d4a537" stroke-width="3"/>
      <line x1="268" y1="78" x2="270" y2="86" stroke="#d4a537" stroke-width="3"/>
      <path d="M296 74 Q 298 86 284 86 L186 86 Q 176 86 178 78" stroke="#d4a537" stroke-width="3.5" fill="none" stroke-linecap="round"/>
    </svg>`;

  const GIFTS = [
    { pos: "left:3%;top:22%", w: 58, box: "#c8102e", ribbon: "#d4a537", delay: 0, rot: -8 },
    { pos: "right:4%;top:34%", w: 64, box: "#0f6b3e", ribbon: "#f3d27a", delay: -1.5, rot: 7 },
    { pos: "left:6%;top:64%", w: 48, box: "#d6457a", ribbon: "#fff8ec", delay: -3, rot: 5, cls: "hide-sm" },
    { pos: "right:7%;top:72%", w: 54, box: "#d4a537", ribbon: "#c8102e", delay: -2, rot: -6, cls: "hide-sm" },
    { pos: "left:46%;top:88%", w: 42, box: "#8e0b20", ribbon: "#f3d27a", delay: -4, rot: 10, cls: "hide-sm" },
  ];

  /* Snow, flying sleigh and floating gifts behind the page */
  RA.startScene = function (el, { lite = false } = {}) {
    if (!el) return;
    const small = window.innerWidth < 640;
    const n = lite ? 18 : small ? 26 : 55;
    let html = "";
    for (let i = 0; i < n; i++) {
      html += `<span class="flake" style="--x:${(Math.random() * 100).toFixed(1)}%;--s:${(3 + Math.random() * 5).toFixed(1)}px;--d:${(
        9 + Math.random() * 12
      ).toFixed(1)}s;--delay:${(-Math.random() * 20).toFixed(1)}s;--drift:${(Math.random() * 80 - 40).toFixed(0)}px;--o:${(
        0.4 + Math.random() * 0.5
      ).toFixed(2)}"></span>`;
    }
    if (!lite) {
      html += `<div class="sleigh"><div class="sleigh-bob">${RA.sleighSVG()}</div></div>`;
      html += GIFTS.map(
        (g) => `<div class="float-gift ${g.cls || ""}" style="${g.pos};--w:${g.w}px;--delay:${g.delay}s;--rot:${g.rot}deg">${RA.giftSVG(g.box, g.ribbon)}</div>`
      ).join("");
    }
    el.innerHTML = html;
  };

  RA.renderLights = function (el) {
    if (!el) return;
    const colors = ["#c8102e", "#d4a537", "#0f6b3e", "#d6457a"];
    el.innerHTML = Array.from({ length: 24 }, (_, i) => `<li class="bulb" style="--c:${colors[i % 4]};--i:${(i % 5) * 0.3}s"></li>`).join("");
  };

  /* ---------------- QR card ---------------- */
  RA.qrCardHTML = function (s, compact = false) {
    const rows = [];
    if (s.walletLabel) rows.push(`<div><dt>Send via</dt><dd>${esc(s.walletLabel)}</dd></div>`);
    if (s.accountName) rows.push(`<div><dt>Account name</dt><dd>${esc(s.accountName)}</dd></div>`);
    if (s.accountNumber)
      rows.push(
        `<div><dt>Number</dt><dd class="qr-number"><span>${esc(s.accountNumber)}</span><button type="button" class="btn btn-ghost btn-xs" data-copy>Copy</button></dd></div>`
      );
    return `
      ${compact ? "" : '<span class="qr-ribbon">Scan to give</span>'}
      <div class="qr-frame">${
        s.qrImage ? `<img data-qr alt="${esc(s.walletLabel)} QR code for donations" />` : '<div class="qr-placeholder">QR code coming soon</div>'
      }</div>
      <dl class="qr-details">${rows.join("")}</dl>
      ${s.receiptNote ? `<p class="qr-note">${esc(s.receiptNote)}</p>` : ""}
      ${s.contact ? `<p class="qr-contact">${esc(s.contact)}</p>` : ""}
      ${s.qrImage ? '<p class="qr-hint">On a phone, press and hold the QR to save it, then open it in your e-wallet.</p>' : ""}`;
  };
  RA.fillQrCard = function (root, s, compact = false) {
    root.innerHTML = RA.qrCardHTML(s, compact);
    const img = root.querySelector("[data-qr]");
    if (img) img.src = s.qrImage;
    const copy = root.querySelector("[data-copy]");
    if (copy)
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(s.accountNumber);
          copy.textContent = "Copied!";
        } catch {
          copy.textContent = "Press & hold to copy";
        }
        setTimeout(() => (copy.textContent = "Copy"), 1800);
      });
  };
})();
