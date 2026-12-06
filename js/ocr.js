/* Receipt reader for the admin panel.
   Reads a GCash / Maya / bank (MariBank, BDO, BPI…) / SMS screenshot in the browser
   with Tesseract.js and fills in as much of the donation form as it can.
   The admin always checks the result before saving. */
(function () {
  "use strict";
  const RA = (window.RA = window.RA || {});

  /* ---------------- loading Tesseract ---------------- */
  let tessPromise = null;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!tessPromise) {
      tessPromise = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
        s.onload = () => resolve(window.Tesseract);
        s.onerror = () => {
          tessPromise = null;
          reject(new Error("Could not load the receipt reader. Check your internet."));
        };
        document.head.appendChild(s);
      });
    }
    return tessPromise;
  }

  /* ---------------- image clean-up before reading ----------------
     Phone receipts use small grey text. Enlarging the image, turning it grey
     and stretching the contrast makes Tesseract far more accurate. */
  async function prepareImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("Could not open that image."));
        i.src = url;
      });
      let scale = Math.min(4, Math.max(1, 2000 / img.naturalWidth));
      if (img.naturalWidth * img.naturalHeight * scale * scale > 16e6) {
        scale = Math.max(1, Math.sqrt(16e6 / (img.naturalWidth * img.naturalHeight)));
      }
      const w = Math.round(img.naturalWidth * scale);
      const h = Math.round(img.naturalHeight * scale);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      const data = ctx.getImageData(0, 0, w, h);
      const p = data.data;
      const hist = new Uint32Array(256);
      let sumGray = 0;
      for (let i = 0; i < p.length; i += 4) {
        const g = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000;
        p[i] = g;
        hist[g | 0]++;
        sumGray += g;
      }
      const total = p.length / 4;
      const dark = sumGray / total < 110; // dark-mode receipt: flip to dark text on light
      let lo = 0;
      let hi = 255;
      for (let acc = 0, v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc > total * 0.01) {
          lo = v;
          break;
        }
      }
      for (let acc = 0, v = 255; v >= 0; v--) {
        acc += hist[v];
        if (acc > total * 0.01) {
          hi = v;
          break;
        }
      }
      const range = Math.max(1, hi - lo);
      for (let i = 0; i < p.length; i += 4) {
        let v = ((p[i] - lo) * 255) / range;
        v = v < 0 ? 0 : v > 255 ? 255 : v;
        if (dark) v = 255 - v;
        p[i] = p[i + 1] = p[i + 2] = v;
      }
      ctx.putImageData(data, 0, 0);
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  RA.readReceipt = async function (file, { onProgress, ignoreNames = [], accountName = "" } = {}) {
    const Tesseract = await loadTesseract();
    const image = await prepareImage(file);
    const worker = await Tesseract.createWorker("eng", 1, {
      logger: (m) => onProgress && onProgress({ status: m.status, progress: m.progress || 0 }),
    });
    try {
      // Pass 1: read the receipt as one block, which keeps "Label   value" on the same line.
      await worker.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" });
      const first = await worker.recognize(image);
      let text = first.data.text || "";
      const result = parseReceipt(text, ignoreNames, accountName);

      // Pass 2 (only if something important is missing): let Tesseract work out the layout itself.
      if (!result.amount || !result.name || !result.reference) {
        await worker.setParameters({ tessedit_pageseg_mode: "4" });
        const second = await worker.recognize(image);
        const t2 = second.data.text || "";
        const r2 = parseReceipt(t2, ignoreNames, accountName);
        Object.keys(r2).forEach((k) => {
          if ((result[k] === "" || result[k] === null || result[k] === undefined) && r2[k]) result[k] = r2[k];
        });
        result.notes = buildNotes(result);
        text += "\n\n--- second read ---\n" + t2;
      }
      return Object.assign({ text }, result);
    } finally {
      await worker.terminate();
    }
  };

  /* =========================================================
     PARSING
     ========================================================= */
  const toNumber = (s) => parseFloat(String(s).replace(/[,\s]/g, ""));
  const titleCase = (s) => String(s || "").toLowerCase().replace(/(^|[\s\-'.])([a-z])/g, (m, p, c) => p + c.toUpperCase());

  function parseReceipt(raw, ignoreNames = [], accountName = "") {
    const lines = String(raw)
      .replace(/\r/g, "")
      .split("\n")
      .map((l) =>
        l
          .replace(/\s+/g, " ")
          .replace(/(\d),(\d{2})(?!\d)/g, "$1.$2") // "450,00" → "450.00"
          .replace(/\bmari\s?ba[a-z]{2}\b/gi, "MariBank") // "MariBark" → "MariBank"
          .replace(/\bg-?x\w{0,2}change\b/gi, "G-Xchange")
          .replace(/\bn[uo]r?n?[mr]n?ber\b/gi, "Number") // "Nurnber" → "Number"
          .trim()
      )
      .filter(Boolean);
    const flat = lines.join(" ");

    const from = findFrom(lines, flat, ignoreNames);
    const to = findTo(lines);
    const when = findDateTime(flat);
    const r = {
      amount: findAmount(lines, flat),
      name: from.name,
      senderAccount: from.account,
      recipient: to.name,
      recipientBank: to.bank,
      reference: findReference(lines),
      date: when.date,
      time: when.time,
      method: findMethod(lines, flat, from.account),
      via: findVia(flat),
      fee: findFee(lines),
    };
    const looksLikeName = (n) => /\*/.test(n) || n.trim().split(/\s+/).length >= 2;
    r.recipientMismatch = !!(r.recipient && accountName && looksLikeName(r.recipient) && namesMatch(r.recipient, accountName) === false);
    r.notes = buildNotes(r);
    return r;
  }

  /* ---------- amount ---------- */
  function findAmount(lines, flat) {
    let best = null;
    lines.forEach((line, i) => {
      const prev = lines[i - 1] || "";
      const re = /(₱|php|p)?\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{2})/gi;
      let m;
      while ((m = re.exec(line))) {
        const value = toNumber(m[2]);
        if (!value || value <= 0 || value > 10000000) continue;
        const label = /amount|total|sent|received|paid/i.test(line) ? line : prev + " " + line;
        let score = 0;
        if (/fee|charge|balance|available|discount|cash ?back/i.test(line)) score -= 10;
        else if (/total/i.test(label)) score += 3; // totals can include the sender's fee, so prefer the plain amount
        else if (/(transfer|send|sent|transaction|payment)\s*amount|amount\s*(sent|transferred|paid|received)/i.test(label)) score += 8;
        else if (/amount/i.test(label)) score += 6;
        else if (/received/i.test(label)) score += 6;
        if ((m[1] || /php|₱/i.test(line)) && !/total/i.test(label)) score += 2;
        if (i < 6 && /^(?:₱|php|p)\s?[\d,.]+$/i.test(line)) score += 3; // big amount at the top of the receipt
        if (!best || score > best.score) best = { value, score };
      }
    });
    if (best && best.score > -4) return best.value;
    const m = flat.match(/(?:₱|php)\s?(\d[\d,]*)/i);
    return m ? toNumber(m[1]) : null;
  }

  /* ---------- names ---------- */
  const STOP_WORDS =
    /^(with|on|via|thru|through|to|ref|reference|amount|php|for|at|account|acct|mobile|no|number|date|transaction|sent|has|have|is|was|gcash|maya|maribank|bank|your|the|successfully|of|and)$/i;

  function cleanName(candidate) {
    const words = [];
    for (const w of String(candidate).split(" ")) {
      const word = w.replace(/^[^a-z*ñ]+|[^a-z*ñ.]+$/gi, "");
      const letters = word.replace(/[^a-zñ]/gi, "");
      // skip icon junk OCR puts before a name ("©)", "@", "i]")
      if (!words.length && (letters.length === 0 || (letters.length === 1 && !word.includes(".") && !word.includes("*")))) continue;
      if (!word || /\d/.test(w) || STOP_WORDS.test(word)) break;
      words.push(word);
      if (words.length >= 5) break;
    }
    let name = words.join(" ").trim();
    // drop a trailing period unless it ends an initial ("T.")
    if (/\.$/.test(name) && !/(^|\s)[a-z]{1,2}\.$/i.test(name)) name = name.slice(0, -1);
    if (name.replace(/[^a-z]/gi, "").length < 2) return "";
    // "PRESTON Luis T." / "JUAN DELA CRUZ" → "Preston Luis T." / "Juan Dela Cruz"
    if (words.some((w) => w.replace(/[^a-z]/gi, "").length > 1 && w === w.toUpperCase())) name = titleCase(name);
    // OCR often doubles a lone surname initial: "Ss." → "S."
    name = name.replace(/(\s)([a-z])\2\.$/i, (m, sp, c) => sp + c.toUpperCase() + ".");
    return name;
  }

  const LABEL_FROM = /^(?:from|sender(?:\s*name)?|sent\s*by|paid\s*by|payor|payer|source(?:\s*account)?(?:\s*name)?|account\s*name)\b\s*[:\-]?\s*(.*)$/i;
  const LABEL_TO = /^(?:to|recipient(?:\s*name)?|receiver|send\s*to|sent\s*to|beneficiary|destination(?:\s*account)?)\b\s*[:\-]?\s*(.*)$/i;
  const ACCOUNT_LINE = /([A-Za-z][A-Za-z\- ]{1,24}?)\s*[:\-]?\s*[*•xX]{2,}\s*(\d{3,4})/;

  function findFrom(lines, flat, ignoreNames) {
    const ignore = ignoreNames.filter(Boolean).map((n) => n.toLowerCase());
    const ok = (n) => n && !ignore.some((x) => x.includes(n.toLowerCase()) || n.toLowerCase().includes(x));
    const candidates = [];
    let account = "";

    // "You have received PHP 500.00 of GCash from JUAN DELA CRUZ"
    const received = flat.match(/received\s+(?:(?:php|₱|p)\s?)?[\d,]+(?:\.\d{1,2})?\s+(?:of\s+\w+\s+)?from\s+(.+)/i);
    if (received) candidates.push(cleanName(received[1]));

    lines.forEach((line, i) => {
      const m = line.match(LABEL_FROM);
      if (!m) return;
      candidates.push(cleanName(m[1]) || cleanName(lines[i + 1] || ""));
      // the sender's account is usually on the next line: "MariBank: *******1517"
      if (!account) {
        for (const l of [m[1], lines[i + 1], lines[i + 2]]) {
          const a = String(l || "").match(ACCOUNT_LINE);
          if (a) {
            account = `${a[1].replace(/^[^A-Za-z]+/, "").trim()} ****${a[2]}`;
            break;
          }
        }
      }
    });
    return { name: candidates.find(ok) || "", account };
  }

  const WALLETS = /gcash|maya|bank|g-?xchange|bdo|bpi|landbank|metrobank|seabank|gotyme|cimb|tonik|rcbc|pnb|chinabank|eastwest|security/i;
  function findTo(lines) {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(LABEL_TO);
      if (!m) continue;
      const name = cleanName(m[1]) || cleanName(lines[i + 1] || "");
      // the recipient's bank / e-wallet is usually the next line ("G-Xchange / GCash")
      const next = lines[i + 1] || "";
      const bank = WALLETS.test(next) ? next.replace(/^[^A-Za-z]+/, "").replace(/acct.*$/i, "").trim() : "";
      if (name) return { name, bank };
    }
    return { name: "", bank: "" };
  }

  /* Does a masked name from a receipt ("JI***Y L.", "Ed****o S.") fit the real name? null = can't tell */
  function namesMatch(masked, full) {
    const m = masked.toLowerCase().replace(/[^a-z*. ]/g, "").trim().split(/\s+/).filter(Boolean);
    const f = full.toLowerCase().replace(/[^a-z ]/g, "").trim().split(/\s+/).filter(Boolean);
    if (!m.length || !f.length) return null;
    const firstVisible = m[0].split("*")[0].replace(/\./g, "");
    if (firstVisible && !f[0].startsWith(firstVisible.slice(0, 2))) return false;
    if (m.length > 1) {
      const lastInitial = m[m.length - 1].replace(/[^a-z]/g, "")[0];
      const fullLastInitial = f[f.length - 1][0];
      if (lastInitial && fullLastInitial && lastInitial !== fullLastInitial) return false;
    }
    return true;
  }
  RA.namesMatch = namesMatch;

  /* ---------- reference, date, method, fee ---------- */
  const REF_LABEL =
    /(?:ref(?:erence)?\.?\s*(?:no\.?|n\w{2,5}r|#|id|code)?|trace\s*(?:no\.?|number)|transaction\s*(?:id|no\.?|number|ref\w*)|invoice\s*(?:no\.?|number))\s*[:.\-#]?\s*/i;
  function findReference(lines) {
    for (let i = 0; i < lines.length; i++) {
      const at = lines[i].search(REF_LABEL);
      if (at < 0) continue;
      const rest = lines[i].slice(at).replace(REF_LABEL, "");
      const num = rest.match(/^([0-9][0-9 ]{2,28}[0-9])/);
      if (num) return num[1].replace(/\s+/g, "");
      const code = rest.match(/^([A-Z0-9][A-Z0-9\-]{5,})/i);
      if (code && /\d/.test(code[1])) return code[1];
      const next = (lines[i + 1] || "").match(/^([0-9][0-9 ]{2,28}[0-9])\b/);
      if (!rest && next) return next[1].replace(/\s+/g, "");
    }
    return "";
  }

  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (y, m, d) => (y > 2000 && m >= 0 && m < 12 && d >= 1 && d <= 31 ? `${y}-${pad(m + 1)}-${pad(d)}` : "");

  function findDateTime(flat) {
    const s = flat.replace(/(\d{1,2})\.(?=[A-Za-z]{3})/g, "$1 "); // "26.Oct" → "26 Oct"
    let date = "";
    let m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i);
    if (m) date = iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
    if (!date && (m = s.match(/\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*(\d{4})/i)))
      date = iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    if (!date && (m = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) date = iso(+m[1], +m[2] - 1, +m[3]);
    if (!date && (m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/))) date = iso(+m[3], +m[1] - 1, +m[2]);
    const t = s.match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\s*(am|pm)?\b/i);
    return { date, time: t ? (t[1] + (t[2] ? " " + t[2].toUpperCase() : "")).trim() : "" };
  }

  const BANKS = [
    /mari\s?bank/i, /\bbdo\b/i, /\bbpi\b/i, /land\s?bank/i, /metro\s?bank/i, /union\s?bank/i, /security\s?bank/i,
    /\brcbc\b/i, /\bpnb\b/i, /china\s?bank/i, /east\s?west/i, /sea\s?bank/i, /go\s?tyme/i, /\bcimb\b/i, /\btonik\b/i,
  ];
  const brandOf = (s) => {
    if (!s) return "";
    if (/gcash|g-?xchange/i.test(s)) return "GCash";
    if (/\bmaya\b|paymaya/i.test(s)) return "Maya";
    if (BANKS.some((re) => re.test(s))) return "Bank transfer";
    return "";
  };

  // The method is how the DONOR paid: their own account first, then the app that made the receipt.
  function findMethod(lines, flat, senderAccount) {
    return (
      brandOf(senderAccount) ||
      brandOf(lines.slice(0, 3).join(" ")) ||
      brandOf(flat) ||
      (/insta\s?pay|pesonet/i.test(flat) ? "Bank transfer" : "")
    );
  }
  function findVia(flat) {
    if (/insta\s?pay/i.test(flat)) return "InstaPay";
    if (/pesonet/i.test(flat)) return "PESONet";
    return "";
  }
  function findFee(lines) {
    for (const l of lines) {
      const m = l.match(/fee\s*[:\-]?\s*(free|(?:₱|php|p)?\s?\d[\d,]*(?:\.\d{1,2})?)/i);
      if (m) return /free/i.test(m[1]) ? "free" : "₱" + m[1].replace(/^(₱|php|p)\s?/i, "");
    }
    return "";
  }

  function buildNotes(r) {
    const parts = [];
    if (r.senderAccount) parts.push(`From ${r.senderAccount}`);
    if (r.recipient) parts.push(`To ${r.recipient}${r.recipientBank ? ` (${r.recipientBank})` : ""}`);
    if (r.via) parts.push(`via ${r.via}`);
    if (r.fee) parts.push(`fee ${r.fee}`);
    if (r.time) parts.push(`at ${r.time}`);
    return parts.join(" · ");
  }

  RA.parseReceipt = parseReceipt;
  RA._prepareImage = prepareImage; // used by tests
})();
