/* Donor receipt upload (donor page).
   A donor picks their transfer screenshot, the page reads it in the browser
   (same reader as the admin Scan page) to fill in their name and amount, and
   it is saved to Firestore "submissions" as PENDING. Nothing shows publicly
   until an organizer approves it on the admin "To verify" tab. */
(function () {
  "use strict";
  const { $, esc, peso } = RA;
  const openBtn = $("#uploadBtn");
  if (!openBtn) return;

  const WAIT_MS = 30 * 1000; // simple spam guard: one upload per 30 seconds per device
  const LAST_KEY = "ra-last-upload";

  const cfg = () => RA.publicSettings || RA.settings(null);

  openBtn.addEventListener("click", openForm);

  function openForm() {
    const s = cfg();
    const st = { file: null, image: "", ocr: null, reading: false, sending: false };

    const wrap = document.createElement("div");
    wrap.className = "submit-wrap";
    wrap.innerHTML = `
      <form class="form submit-form" novalidate>
        <div class="sf-block">
          <span class="label">1 · Receipt screenshot *</span>
          <input type="file" accept="image/*" hidden data-file />
          <div data-pick>
            <button type="button" class="sf-pick" data-choose>
              <span class="sf-pick-icon" aria-hidden="true">📷</span>
              <strong>Choose your receipt screenshot</strong>
              <small>GCash, Maya or any bank app</small>
            </button>
          </div>
        </div>

        <label class="field"><span class="label">2 · Your name *</span>
          <input name="donorName" maxlength="80" autocomplete="name" placeholder="e.g. Juan Dela Cruz" /></label>
        <label class="field"><span class="label">Amount you sent (₱)</span>
          <input name="amount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 500" /></label>

        <fieldset class="sf-show">
          <legend class="label">3 · How should we thank you on the Wall?</legend>
          <label class="sf-opt"><input type="radio" name="show" value="name" checked /><span>Show my name<b data-name-preview></b></span></label>
          <label class="sf-opt"><input type="radio" name="show" value="anon" /><span>Show as “${esc(RA.ANON_NAME)}”</span></label>
        </fieldset>

        <label class="field"><span class="label">4 · A message for the kids <em>(optional)</em></span>
          <textarea name="message" rows="2" maxlength="300" placeholder="Maligayang Pasko!"></textarea>
          <small class="sf-hint">The organizers may read it at the gift-giving.</small></label>
        <label class="field"><span class="label">5 · Mobile or email <em>(optional)</em></span>
          <input name="contact" maxlength="100" autocomplete="email" placeholder="09xx xxx xxxx or you@email.com" />
          <small class="sf-hint">Only the organizers see this, in case they need to ask about your receipt.</small></label>

        <label class="sf-hp" aria-hidden="true">Leave this empty<input name="website" tabindex="-1" autocomplete="off" /></label>

        <label class="check"><input type="checkbox" name="confirm" /><span>This receipt is for my own donation to ${esc(s.eventName)}.</span></label>

        <p class="alert alert-error hidden" data-err role="alert"></p>
        <button type="submit" class="btn-poster sf-send" data-send>Send for checking</button>
        <p class="sf-privacy">🔒 Your receipt and amount are seen by the organizers only. The Wall of Thanks shows names, never amounts.</p>
      </form>`;

    const form = $("form", wrap);
    const f = form.elements;
    const fileInput = $("[data-file]", form);
    const pick = $("[data-pick]", form);
    const err = $("[data-err]", form);
    let touched = false;
    form.addEventListener("input", () => (touched = true));

    const m = RA.modal({ title: "Send your receipt", content: wrap, guard: () => touched && !st.sent });
    m.el.classList.add("submit-modal");

    const showErr = (msg, field) => {
      err.textContent = msg;
      err.classList.toggle("hidden", !msg);
      if (field && f[field]) f[field].focus();
      else if (msg) err.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };

    const namePreview = () => {
      const n = f.donorName.value.trim();
      $("[data-name-preview]", form).textContent = n ? ": " + n : "";
    };
    f.donorName.addEventListener("input", namePreview);

    pick.addEventListener("click", (e) => {
      if (e.target.closest("[data-choose]")) fileInput.click();
    });
    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (file) useFile(file);
    });

    function paintPick() {
      if (!st.image) {
        pick.innerHTML = `<button type="button" class="sf-pick" data-choose>
            <span class="sf-pick-icon" aria-hidden="true">📷</span>
            <strong>Choose your receipt screenshot</strong>
            <small>GCash, Maya or any bank app</small></button>`;
        return;
      }
      const r = st.ocr;
      let info = "";
      if (st.reading) {
        info = `<p class="sf-reading"><span class="spinner" aria-hidden="true"></span> Reading your receipt…</p>`;
      } else if (r && !r.error) {
        const chips = [
          r.amount ? peso(r.amount, 2) : "",
          r.method || "",
          r.reference ? "Ref " + r.reference : "",
          r.date ? RA.fmtDate(r.date) : "",
        ].filter(Boolean);
        info = chips.length
          ? `<p class="sf-read">We read this from your receipt:</p><div class="sf-chips">${chips.map((c) => `<span class="sf-chip">${esc(c)}</span>`).join("")}</div>`
          : `<p class="sf-read">Couldn’t read the details. That’s okay, the organizers will check the photo.</p>`;
        if (r.recipientMismatch && r.recipient) {
          info += `<p class="sf-warn">⚠️ This looks like it was sent to <strong>${esc(r.recipient)}</strong>, not ${esc(s.accountName)}. Please check you picked the right screenshot.</p>`;
        } else if (r.recipient) {
          info += `<span class="sf-chip sf-ok">✓ Sent to ${esc(s.accountName)}</span>`;
        }
      } else if (r && r.error) {
        info = `<p class="sf-read">Couldn’t read the details automatically. That’s okay, the organizers will check the photo.</p>`;
      }
      pick.innerHTML = `<div class="sf-preview">
          <img src="${st.image}" alt="Your receipt screenshot" />
          <div class="sf-preview-info">${info}
            <button type="button" class="sf-change" data-choose>Change photo</button></div>
        </div>`;
    }

    async function useFile(file) {
      if (!/^image\//.test(file.type)) return showErr("Please choose an image (a screenshot of your receipt).");
      showErr("");
      touched = true;
      st.file = file;
      st.ocr = null;
      try {
        st.image = await RA.compressImage(file, { maxSize: 1200, quality: 0.72, maxChars: 600000 });
      } catch (e) {
        st.image = "";
        paintPick();
        return showErr("Couldn’t open that image. Please try another screenshot.");
      }
      st.reading = typeof RA.readReceipt === "function";
      paintPick();
      if (!st.reading) return;
      const mine = file;
      try {
        const r = await RA.readReceipt(file, { ignoreNames: [s.accountName], accountName: s.accountName });
        if (st.file !== mine) return; // a newer photo was picked meanwhile
        st.ocr = r;
        if (r.name && !r.name.includes("*") && !f.donorName.value.trim()) {
          f.donorName.value = r.name;
          namePreview();
        }
        if (r.amount && !f.amount.value) f.amount.value = r.amount;
      } catch (e) {
        if (st.file !== mine) return;
        st.ocr = { error: e.message || "unreadable" };
      }
      st.reading = false;
      paintPick();
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (st.sending) return;
      showErr("");
      if (!st.image) return showErr("Please choose your receipt screenshot first.");
      const name = f.donorName.value.trim();
      if (!name) return showErr("Please type your name.", "donorName");
      if (!f.confirm.checked) return showErr("Please tick the box to confirm this is your own donation receipt.");
      if (f.website.value) return done(name); // filled only by spam bots
      let last = 0;
      try {
        last = Number(localStorage.getItem(LAST_KEY)) || 0;
      } catch (x) {}
      if (Date.now() - last < WAIT_MS) return showErr("You just sent a receipt. Please wait a few seconds before sending another one.");

      const btn = $("[data-send]", form);
      st.sending = true;
      btn.disabled = true;
      btn.textContent = "Sending…";
      try {
        const { fs, db } = await RA.firebase();
        const r = st.ocr && !st.ocr.error ? st.ocr : {};
        const ocr = {};
        ["amount", "reference", "date", "time", "method", "name", "recipient", "recipientBank"].forEach((k) => {
          if (r[k] !== undefined && r[k] !== null && r[k] !== "") ocr[k] = typeof r[k] === "number" ? r[k] : String(r[k]).slice(0, 120);
        });
        if (r.recipientMismatch) ocr.recipientMismatch = true;
        const amt = RA.round2(f.amount.value);
        await fs.addDoc(fs.collection(db, "submissions"), {
          status: "pending",
          donorName: name.slice(0, 80),
          anonymous: f.show.value === "anon",
          message: f.message.value.trim().slice(0, 300),
          contact: f.contact.value.trim().slice(0, 100),
          amount: amt > 0 && amt <= 10000000 ? amt : 0,
          receipt: st.image,
          ocr,
          createdAt: fs.serverTimestamp(),
        });
        try {
          localStorage.setItem(LAST_KEY, String(Date.now()));
        } catch (x) {}
        done(name);
      } catch (ex) {
        console.error(ex);
        st.sending = false;
        btn.disabled = false;
        btn.textContent = "Send for checking";
        const perm = /permission/i.test(ex.message || "");
        showErr(
          perm
            ? "Sorry, uploads aren’t switched on yet. Please message the organizers your receipt instead."
            : "Couldn’t send. Check your internet connection and try again."
        );
      }
    });

    function done(name) {
      st.sent = true;
      const first = name.split(/\s+/)[0];
      const shownAs = f.show.value === "anon" ? RA.ANON_NAME : name;
      wrap.innerHTML = `
        <div class="sf-done">
          <div class="sf-done-check" aria-hidden="true">✓</div>
          <h3 class="sf-done-title">Salamat, ${esc(first)}!</h3>
          <p>We got your receipt. Thank you for helping make a child smile this Christmas!</p>
          <div class="sf-wait" role="note">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
            <div><strong>Please allow 1–2 business days</strong>
              <span>Every receipt is verified by the finance committee before your name is shown on the Wall of Thanks.</span></div>
          </div>
          <ol class="sf-steps">
            <li class="on"><b>✓</b><div><strong>Receipt received</strong><small>Just now</small></div></li>
            <li><b>2</b><div><strong>Verified by the finance committee</strong><small>Takes 1–2 business days</small></div></li>
            <li><b>3</b><div><strong>Your name on the Wall of Thanks</strong><small>After it’s verified · shown as: ${esc(shownAs)}</small></div></li>
          </ol>
          <button type="button" class="btn-poster" data-close>Back to the page</button>
          <button type="button" class="sf-change" data-again>Upload another receipt</button>
        </div>`;
      $("[data-close]", wrap).addEventListener("click", () => m.close());
      $("[data-again]", wrap).addEventListener("click", () => {
        m.close();
        openForm();
      });
      $("[data-close]", wrap).focus();
    }
  }
})();
