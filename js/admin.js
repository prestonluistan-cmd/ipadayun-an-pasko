/* Admin panel: login, summary, donations (cash + in-kind), receipt scanning, expenses, settings. */
(function () {
  "use strict";
  const { $, $$, esc, peso, str } = RA;

  const state = {
    fb: null,
    user: null,
    donations: [],
    expenses: [],
    settings: RA.settings(null),
    loaded: { d: false, e: false, s: false },
    unsubs: [],
    tab: "summary",
    built: {},
  };

  const views = ["loginView", "notAdmin", "adminView"];
  const show = (id) => {
    RA.hideLoader($("#loading"));
    views.forEach((v) => $("#" + v).classList.toggle("hidden", v !== id));
  };
  const ready = () => state.loaded.d && state.loaded.e && state.loaded.s;
  const viewEl = (name) => $(`[data-view="${name}"]`);

  /* =========================================================
     AUTH
     ========================================================= */
  RA.decorateLoader($("#loading"));
  RA.startScene($("#loginScene"), { lite: true });

  function loginMsg(text, type = "error") {
    const m = $("#loginMsg");
    m.textContent = text;
    m.className = `alert alert-${type === "ok" ? "ok" : "error"}` + (text ? "" : " hidden");
  }
  function friendly(code) {
    switch (code) {
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
        return "Wrong email or password.";
      case "auth/too-many-requests":
        return "Too many attempts. Please wait a few minutes and try again.";
      case "auth/network-request-failed":
        return "No internet connection.";
      case "auth/invalid-email":
        return "That email address looks wrong.";
      default:
        return "Could not sign in. Please try again.";
    }
  }

  $("#pwToggle").addEventListener("click", () => {
    const i = $("#loginPassword");
    const showing = i.type === "text";
    i.type = showing ? "password" : "text";
    $("#pwToggle").textContent = showing ? "Show" : "Hide";
  });

  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.fb) return;
    const email = $("#loginEmail").value.trim();
    const pw = $("#loginPassword").value;
    if (!email || !pw) return loginMsg("Enter your email and password.");
    loginMsg("");
    $("#loginBtn").disabled = true;
    $("#loginBtn").textContent = "Signing in…";
    try {
      await state.fb.au.signInWithEmailAndPassword(state.fb.auth, email, pw);
      $("#loginPassword").value = "";
    } catch (err) {
      loginMsg(friendly(err.code));
    } finally {
      $("#loginBtn").disabled = false;
      $("#loginBtn").textContent = "Sign in";
    }
  });

  $("#forgotBtn").addEventListener("click", async () => {
    const email = $("#loginEmail").value.trim();
    if (!email) return loginMsg("Type your email first, then tap “Forgot password”.");
    try {
      await state.fb.au.sendPasswordResetEmail(state.fb.auth, email);
      loginMsg("Password reset email sent. Check your inbox.", "ok");
    } catch (err) {
      loginMsg(friendly(err.code));
    }
  });

  $$("[data-signout]").forEach((b) => b.addEventListener("click", () => state.fb && state.fb.au.signOut(state.fb.auth)));

  RA.firebase()
    .then((fb) => {
      state.fb = fb;
      fb.au.onAuthStateChanged(fb.auth, (user) => {
        stopData();
        state.user = user;
        if (!user) return show("loginView");
        if (!RA.isAdmin(user.email)) {
          $("#notAdminEmail").textContent = user.email;
          return show("notAdmin");
        }
        show("adminView");
        startData();
      });
    })
    .catch((err) => {
      $("#loading .ld-sub").textContent = "Couldn’t connect. Check your internet and refresh.";
      $("#loading").classList.add("loader-error");
      console.error(err);
    });

  /* =========================================================
     DATA
     ========================================================= */
  function startData() {
    const { fs, db } = state.fb;
    state.loaded = { d: false, e: false, s: false };
    state.built = {};
    renderTab();
    const onErr = (err) => {
      console.error(err);
      const box = $("#dataError");
      box.innerHTML = `<strong>Can’t load data:</strong> ${esc(err.message)}<br />If it says “permission”, make sure the Firestore database is created and the rules from <code>firestore.rules</code> are published.`;
      box.classList.remove("hidden");
    };
    state.unsubs.push(
      fs.onSnapshot(
        fs.collection(db, "donations"),
        (snap) => {
          state.donations = RA.sortNewest(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          state.loaded.d = true;
          onData();
        },
        onErr
      ),
      fs.onSnapshot(
        fs.collection(db, "expenses"),
        (snap) => {
          state.expenses = RA.sortNewest(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          state.loaded.e = true;
          onData();
        },
        onErr
      ),
      fs.onSnapshot(
        fs.doc(db, "public", "settings"),
        (snap) => {
          state.settings = RA.settings(snap.exists() ? snap.data() : null);
          state.loaded.s = true;
          onData();
        },
        onErr
      )
    );
  }

  function stopData() {
    state.unsubs.forEach((u) => u());
    state.unsubs = [];
  }

  function onData() {
    $("#adminEventName").textContent = state.settings.eventName;
    if (!ready()) return;
    $("#dataError").classList.add("hidden");
    renderTab(true);
  }

  /* Recomputes the public summary (total + donor names only, never amounts)
     and writes it to public/stats. Runs after every donation change. */
  async function publishStats() {
    const { fs, db } = state.fb;
    const snap = await fs.getDocs(fs.collection(db, "donations"));
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    list.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || RA.toMillis(a.createdAt) - RA.toMillis(b.createdAt));
    let raised = 0;
    let inkindDonations = 0;
    const donors = [];
    const seen = new Set();
    for (const d of list) {
      if (d.type === "inkind") inkindDonations += 1;
      else raised += Number(d.amount) || 0;
      const shown = d.anonymous ? "" : String(d.displayName || d.donorName || "").trim();
      const key = shown ? shown.toLowerCase() : "anon-" + d.id;
      if (seen.has(key)) continue;
      seen.add(key);
      donors.push({ name: shown || RA.ANON_NAME, kind: d.type === "inkind" ? "inkind" : "cash" });
    }
    await fs.setDoc(fs.doc(db, "public", "stats"), {
      raised: RA.round2(raised),
      donorCount: donors.length,
      donors,
      inkindDonations,
      updatedAt: fs.serverTimestamp(),
    });
  }

  /* =========================================================
     TABS
     ========================================================= */
  function currentTab() {
    const t = location.hash.replace("#", "");
    return ["summary", "donations", "scan", "expenses", "settings"].includes(t) ? t : "summary";
  }

  window.addEventListener("hashchange", () => {
    if (!state.user) return;
    state.built.settings = false; // settings form reloads fresh each time it is opened
    renderTab();
    window.scrollTo(0, 0);
  });

  function renderTab(fromData) {
    state.tab = currentTab();
    $$(".view").forEach((v) => v.classList.toggle("hidden", v.dataset.view !== state.tab));
    $$("#tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === state.tab));
    const el = viewEl(state.tab);
    if (!ready()) {
      el.innerHTML = '<div class="page-loading dark">Loading…</div>';
      return;
    }
    switch (state.tab) {
      case "summary":
        renderSummary();
        break;
      case "donations":
        if (!state.built.donations) buildDonations();
        renderDonationList();
        break;
      case "scan":
        if (!state.built.scan) buildScan();
        break;
      case "expenses":
        if (!state.built.expenses) buildExpenses();
        renderExpenseList();
        break;
      case "settings":
        // don't wipe a form the admin is typing in when new data arrives
        if (!state.built.settings || !fromData) buildSettings();
        break;
    }
  }

  /* =========================================================
     SUMMARY
     ========================================================= */
  function renderSummary() {
    const { donations, expenses, settings } = state;
    const cash = donations.filter((d) => d.type !== "inkind");
    const inkind = donations.filter((d) => d.type === "inkind");
    const target = Number(settings.target) || 100000;
    const raised = RA.sum(cash, (d) => d.amount);
    const pct = Math.min(100, Math.round((raised / target) * 100));
    const spent = RA.sum(expenses, (e) => e.amount);
    const unique = new Set(donations.map((d) => String(d.donorName || "").trim().toLowerCase()).filter(Boolean)).size;
    const avg = cash.length ? raised / cash.length : 0;
    const inkindValue = RA.sum(inkind, (d) => d.estimatedValue);

    const methods = [...new Set([...RA.METHODS, ...cash.map((d) => d.method).filter(Boolean)])];
    const byMethod = methods
      .map((m) => {
        const list = cash.filter((d) => (d.method || "Other") === m);
        const value = RA.sum(list, (d) => d.amount);
        return { label: m, value, display: `${peso(value)} · ${list.length}` };
      })
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value);

    const byInkind = RA.INKIND_CATEGORIES.map((c) => {
      const list = inkind.filter((d) => d.category === c);
      const qty = RA.sum(list, (d) => d.quantity || 1);
      return { label: c, value: list.length, display: `${list.length} donation${list.length === 1 ? "" : "s"} · ${qty} item${qty === 1 ? "" : "s"}` };
    });

    const byExpense = RA.EXPENSE_CATEGORIES.map((c) => {
      const value = RA.sum(expenses.filter((e) => e.category === c), (e) => e.amount);
      return { label: c, value, display: peso(value) };
    })
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value);

    const days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (13 - i));
      const iso = RA.toISODate(d);
      const value = RA.sum(cash.filter((x) => x.date === iso), (x) => x.amount);
      return { label: String(d.getDate()), value, title: `${RA.fmtDate(iso)}: ${peso(value)}` };
    });

    viewEl("summary").innerHTML = `
      <div class="page-head">
        <div><h1>Summary</h1><p class="muted">${esc(settings.eventName)}</p></div>
        <div class="head-actions"><button type="button" class="btn btn-ghost btn-sm" id="republish">↻ Refresh public page</button></div>
      </div>

      <div class="card goal-card">
        <div class="goal-top">
          <div><span class="stat-label">Cash raised</span><strong class="goal-amount">${esc(peso(raised, 2))}</strong><span class="muted"> of ${esc(peso(target))}</span></div>
          <strong class="goal-pct">${pct}%</strong>
        </div>
        <div class="progress"><div class="progress-fill" style="width:${pct}%"></div></div>
        <p class="muted small">${raised >= target ? "🎉 Goal reached!" : esc(peso(target - raised, 2)) + " to go"}</p>
      </div>

      <div class="stats-grid">
        ${RA.statTile("Cash donations", cash.length, "avg " + peso(avg), "green")}
        ${RA.statTile("Unique donors", unique, "", "pink")}
        ${RA.statTile("In-kind donations", inkind.length, inkindValue ? "~" + peso(inkindValue) + " est." : "", "gold")}
        ${RA.statTile("Balance", peso(raised - spent), peso(spent) + " spent", "red")}
      </div>

      <div class="grid-2">
        <div class="card"><h2 class="panel-title">Cash per day (last 14 days)</h2>${RA.columns(days)}</div>
        <div class="card"><h2 class="panel-title">By payment method</h2>${RA.barList(byMethod, "No cash donations yet.")}</div>
        <div class="card"><h2 class="panel-title">In-kind by category</h2>${RA.barList(byInkind, "No in-kind donations yet.")}</div>
        <div class="card"><h2 class="panel-title">Expenses by category</h2>${RA.barList(byExpense, "No expenses yet.")}</div>
      </div>

      <div class="card">
        <div class="panel-head"><h2 class="panel-title">Latest donations</h2><a href="#donations" class="link">See all →</a></div>
        ${
          donations.length
            ? `<ul class="recent">${donations
                .slice(0, 6)
                .map(
                  (d) => `<li><div><strong>${esc(d.donorName)}</strong><small class="muted block">${esc(RA.fmtDate(d.date))} · ${
                    d.type === "inkind" ? esc(`${d.category}: ${d.items}`) : esc(d.method || "Cash")
                  }</small></div><span class="${d.type === "inkind" ? "badge badge-inkind" : "recent-amt"}">${
                    d.type === "inkind" ? "In-kind" : esc(peso(d.amount, 2))
                  }</span></li>`
                )
                .join("")}</ul>`
            : '<p class="muted">No donations yet.</p>'
        }
      </div>`;

    $("#republish").addEventListener("click", async (e) => {
      e.target.disabled = true;
      try {
        await publishStats();
        RA.toast("Public page updated ✓");
      } catch (err) {
        RA.toast("Error: " + err.message);
      }
      e.target.disabled = false;
    });
  }

  /* =========================================================
     DONATION FORM (used by "Add/Edit" and by "Scan receipt")
     ========================================================= */
  const normRef = (s) => str(s).replace(/\s+/g, "").toLowerCase();

  function donationForm(initial = {}, { onSaved, onCancel, submitLabel } = {}) {
    const editing = !!initial.id;
    const d = {
      type: "cash", donorName: "", displayName: "", anonymous: false, date: RA.todayISO(), amount: "",
      method: "GCash", reference: "", category: "Food", items: "", quantity: "", estimatedValue: "", notes: "", receiptThumb: "",
    };
    Object.keys(d).forEach((k) => {
      if (initial[k] !== undefined && initial[k] !== null) d[k] = initial[k];
    });
    if (!Number(d.amount)) d.amount = "";
    if (!Number(d.quantity)) d.quantity = "";
    if (!Number(d.estimatedValue)) d.estimatedValue = "";

    const form = document.createElement("form");
    form.className = "form";
    form.noValidate = true;
    form.innerHTML = `
      <div class="seg" role="tablist" aria-label="Donation type">
        <button type="button" data-type="cash">💵 Cash</button>
        <button type="button" data-type="inkind">🎁 In-kind</button>
      </div>
      <div class="form-grid">
        <label class="field"><span class="label">Donor name *</span><input name="donorName" placeholder="e.g. Juan Dela Cruz" autocomplete="off" /></label>
        <label class="field"><span class="label">Name on Wall of Thanks</span><input name="displayName" placeholder="Same as donor name" autocomplete="off" /></label>
        <label class="check full"><input type="checkbox" name="anonymous" /><span>Keep anonymous on the public site (shows “${esc(RA.ANON_NAME)}”)</span></label>
        <label class="field"><span class="label">Date received</span><input type="date" name="date" /></label>

        <div class="contents" data-group="cash">
          <label class="field"><span class="label">Amount (₱) *</span><input type="number" inputmode="decimal" min="0" step="0.01" name="amount" /></label>
          <label class="field"><span class="label">Payment method</span><select name="method">${RA.METHODS.map((m) => `<option>${esc(m)}</option>`).join("")}</select></label>
          <label class="field"><span class="label">Reference no.</span><input name="reference" inputmode="numeric" placeholder="Optional" autocomplete="off" /></label>
          <p class="alert alert-warn full hidden" data-dup></p>
        </div>

        <div class="contents" data-group="inkind">
          <label class="field"><span class="label">Category</span><select name="category">${RA.INKIND_CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
          <label class="field full"><span class="label">Items donated *</span><input name="items" placeholder="e.g. 2 boxes of spaghetti packs" /></label>
          <label class="field"><span class="label">Quantity</span><input type="number" inputmode="numeric" min="0" name="quantity" placeholder="1" /></label>
          <label class="field"><span class="label">Estimated value (₱)</span><input type="number" inputmode="decimal" min="0" step="0.01" name="estimatedValue" placeholder="Optional" /></label>
        </div>

        <label class="field full"><span class="label">Notes</span><textarea name="notes" rows="2" placeholder="Optional"></textarea></label>
        <div data-image class="contents"></div>
      </div>
      <p class="alert alert-error hidden" data-err></p>
      <div class="form-actions">
        ${onCancel ? '<button type="button" class="btn btn-ghost" data-cancel>Cancel</button>' : ""}
        <button type="submit" class="btn" data-submit>${esc(submitLabel || (editing ? "Save changes" : "Add donation"))}</button>
      </div>`;

    const f = form.elements;
    ["donorName", "displayName", "date", "amount", "method", "reference", "category", "items", "quantity", "estimatedValue", "notes"].forEach(
      (k) => (f[k].value = d[k])
    );
    f.anonymous.checked = !!d.anonymous;

    const image = RA.imageField({ label: "Receipt screenshot", value: d.receiptThumb, hint: "Only admins can see this." });
    $("[data-image]", form).appendChild(image.el);

    let type = d.type === "inkind" ? "inkind" : "cash";
    function setType(t) {
      type = t;
      $$(".seg button", form).forEach((b) => b.classList.toggle("on", b.dataset.type === t));
      $('[data-group="cash"]', form).classList.toggle("hidden", t !== "cash");
      $('[data-group="inkind"]', form).classList.toggle("hidden", t !== "inkind");
      image.el.querySelector(".label").textContent = t === "cash" ? "Receipt screenshot" : "Photo (optional)";
    }
    $$(".seg button", form).forEach((b) => b.addEventListener("click", () => setType(b.dataset.type)));
    setType(type);

    const syncAnon = () => (f.displayName.disabled = f.anonymous.checked);
    f.anonymous.addEventListener("change", syncAnon);
    syncAnon();

    const normName = (v) => str(v).toLowerCase().replace(/[^a-z]/g, "");
    function checkDup() {
      const box = $("[data-dup]", form);
      const others = state.donations.filter((x) => x.id !== initial.id && x.type !== "inkind");
      const ref = normRef(f.reference.value);
      const byRef = ref && others.find((x) => normRef(x.reference) === ref);
      const amt = RA.round2(f.amount.value);
      const byDetails =
        !byRef &&
        normName(f.donorName.value) &&
        amt > 0 &&
        others.find((x) => normName(x.donorName) === normName(f.donorName.value) && RA.round2(x.amount) === amt && x.date === f.date.value);
      box.classList.toggle("hidden", !(byRef || byDetails));
      box.innerHTML = byRef
        ? `⚠️ This reference number is already recorded for <strong>${esc(byRef.donorName)}</strong>. Make sure it isn’t a duplicate.`
        : byDetails
        ? `⚠️ A ${esc(peso(amt, 2))} donation from <strong>${esc(byDetails.donorName)}</strong> on ${esc(RA.fmtDate(byDetails.date))} is already recorded. Make sure this isn’t the same receipt.`
        : "";
    }
    ["reference", "donorName", "amount", "date"].forEach((k) => f[k].addEventListener("input", checkDup));
    checkDup();

    const err = $("[data-err]", form);
    const showErr = (m, field) => {
      err.textContent = m;
      err.classList.toggle("hidden", !m);
      if (field && f[field]) f[field].focus();
      else if (m) err.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };

    if (onCancel) $("[data-cancel]", form).addEventListener("click", onCancel);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      showErr("");
      const cash = type === "cash";
      if (!f.donorName.value.trim()) return showErr("Please enter the donor’s name.", "donorName");
      if (cash && !(Number(f.amount.value) > 0)) return showErr("Please enter the amount received.", "amount");
      if (!cash && !f.items.value.trim()) return showErr("Please describe the donated items.", "items");

      const { fs, db } = state.fb;
      const payload = {
        type,
        donorName: f.donorName.value.trim(),
        displayName: f.displayName.value.trim(),
        anonymous: f.anonymous.checked,
        date: f.date.value || RA.todayISO(),
        amount: cash ? RA.round2(f.amount.value) : 0,
        method: cash ? f.method.value : "",
        reference: cash ? f.reference.value.replace(/\s+/g, "") : "",
        category: cash ? "" : f.category.value,
        items: cash ? "" : f.items.value.trim(),
        quantity: cash ? 0 : Number(f.quantity.value) || 1,
        estimatedValue: cash ? 0 : RA.round2(f.estimatedValue.value),
        notes: f.notes.value.trim(),
        receiptThumb: image.value || "",
        updatedAt: fs.serverTimestamp(),
      };
      const btn = $("[data-submit]", form);
      btn.disabled = true;
      btn.textContent = "Saving…";
      try {
        if (editing) await fs.updateDoc(fs.doc(db, "donations", initial.id), payload);
        else await fs.addDoc(fs.collection(db, "donations"), { ...payload, createdAt: fs.serverTimestamp() });
        await publishStats();
        onSaved && onSaved(payload);
      } catch (ex) {
        showErr(ex.message);
        btn.disabled = false;
        btn.textContent = submitLabel || (editing ? "Save changes" : "Add donation");
      }
    });
    return form;
  }

  function openDonationModal(donation) {
    let m;
    let dirty = false;
    const form = donationForm(donation || {}, {
      onSaved: () => {
        m.close();
        RA.toast(donation ? "Donation updated ✓" : "Donation added ✓");
      },
      onCancel: () => {
        if (dirty && !confirm("Discard the changes you made?")) return;
        m.close();
      },
    });
    form.addEventListener("input", () => (dirty = true));
    form.addEventListener("click", (e) => {
      if (e.target.closest(".seg button, .image-actions button")) dirty = true;
    });
    m = RA.modal({ title: donation ? "Edit donation" : "Add donation", content: form, wide: true, guard: () => dirty });
  }

  /* =========================================================
     DONATIONS LIST
     ========================================================= */
  function buildDonations() {
    state.built.donations = true;
    const el = viewEl("donations");
    el.innerHTML = `
      <div class="page-head">
        <div><h1>Donations</h1><p class="muted" id="donCount"></p></div>
        <div class="head-actions">
          <a href="#scan" class="btn btn-ghost">📷 Scan receipt</a>
          <button type="button" class="btn" id="addDonation">+ Add donation</button>
        </div>
      </div>
      <div class="card">
        <div class="toolbar">
          <input class="grow" type="search" id="donSearch" placeholder="Search name, reference, items…" />
          <select id="donType" aria-label="Filter by type">
            <option value="all">All types</option><option value="cash">Cash</option><option value="inkind">In-kind</option>
          </select>
          <select id="donCat" class="hidden" aria-label="Filter by category">
            <option value="all">All categories</option>${RA.INKIND_CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("")}
          </select>
          <button type="button" class="btn btn-ghost btn-sm" id="donCsv">⬇ CSV</button>
        </div>
        <div id="donList"></div>
      </div>`;
    $("#addDonation").addEventListener("click", () => openDonationModal(null));
    $("#donSearch").addEventListener("input", renderDonationList);
    $("#donType").addEventListener("change", () => {
      $("#donCat").classList.toggle("hidden", $("#donType").value !== "inkind");
      renderDonationList();
    });
    $("#donCat").addEventListener("change", renderDonationList);
    $("#donCsv").addEventListener("click", () => exportCsv(filteredDonations()));
    $("#donList").addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const d = state.donations.find((x) => x.id === btn.dataset.id);
      if (!d) return;
      if (btn.dataset.act === "receipt") RA.viewImage(d.receiptThumb);
      if (btn.dataset.act === "edit") openDonationModal(d);
      if (btn.dataset.act === "delete") {
        const label = d.type === "inkind" ? d.items : peso(d.amount, 2);
        if (!confirm(`Delete the donation from ${d.donorName} (${label})? This cannot be undone.`)) return;
        btn.disabled = true;
        try {
          await state.fb.fs.deleteDoc(state.fb.fs.doc(state.fb.db, "donations", d.id));
          await publishStats();
          RA.toast("Donation deleted");
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
        }
      }
    });
  }

  function filteredDonations() {
    const q = ($("#donSearch") ? $("#donSearch").value : "").trim().toLowerCase();
    const type = $("#donType") ? $("#donType").value : "all";
    const cat = $("#donCat") ? $("#donCat").value : "all";
    return state.donations.filter((d) => {
      if (type !== "all" && (d.type || "cash") !== type) return false;
      if (type === "inkind" && cat !== "all" && d.category !== cat) return false;
      if (!q) return true;
      return [d.donorName, d.displayName, d.reference, d.items, d.notes, d.method].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }

  function renderDonationList() {
    if (!$("#donList")) return;
    const list = filteredDonations();
    const cashTotal = RA.sum(list.filter((d) => d.type !== "inkind"), (d) => d.amount);
    $("#donCount").textContent = `${list.length} of ${state.donations.length} records · ${peso(cashTotal, 2)} cash shown`;
    $("#donCsv").disabled = !list.length;
    if (!list.length) {
      $("#donList").innerHTML = '<p class="muted empty-state">No donations found.</p>';
      return;
    }
    $("#donList").innerHTML = `<table class="rtable">
      <thead><tr><th>Date</th><th>Donor</th><th>Type</th><th>Details</th><th class="num">Amount</th><th class="actions-col">Actions</th></tr></thead>
      <tbody>${list
        .map((d) => {
          const inkind = d.type === "inkind";
          const shownAs = d.anonymous
            ? '<small class="muted block">shown as anonymous</small>'
            : d.displayName && d.displayName !== d.donorName
            ? `<small class="muted block">shown as “${esc(d.displayName)}”</small>`
            : "";
          return `<tr>
            <td data-label="Date">${esc(RA.fmtDate(d.date))}</td>
            <td data-label="Donor"><span><strong>${esc(d.donorName)}</strong>${shownAs}</span></td>
            <td data-label="Type">${inkind ? `<span class="badge badge-inkind">${esc(d.category || "In-kind")}</span>` : `<span class="badge badge-cash">${esc(d.method || "Cash")}</span>`}</td>
            <td data-label="Details">${
              inkind ? esc(d.items + (d.quantity ? ` × ${d.quantity}` : "")) : d.reference ? `<span class="mono">Ref ${esc(d.reference)}</span>` : '<span class="muted">—</span>'
            }</td>
            <td data-label="Amount" class="num">${inkind ? (d.estimatedValue ? "~" + esc(peso(d.estimatedValue)) : "—") : `<strong>${esc(peso(d.amount, 2))}</strong>`}</td>
            <td class="actions">
              ${d.receiptThumb ? `<button type="button" class="btn btn-ghost btn-xs" data-act="receipt" data-id="${esc(d.id)}">Receipt</button>` : ""}
              <button type="button" class="btn btn-ghost btn-xs" data-act="edit" data-id="${esc(d.id)}">Edit</button>
              <button type="button" class="btn btn-danger btn-xs" data-act="delete" data-id="${esc(d.id)}">Delete</button>
            </td>
          </tr>`;
        })
        .join("")}</tbody></table>`;
  }

  function exportCsv(rows) {
    const header = ["Date", "Type", "Donor", "Shown as", "Anonymous", "Amount", "Method", "Reference", "Category", "Items", "Quantity", "Est. value", "Notes"];
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const body = rows.map((d) => [
      d.date, d.type === "inkind" ? "In-kind" : "Cash", d.donorName, d.displayName, d.anonymous ? "Yes" : "No",
      d.type === "inkind" ? "" : d.amount, d.method, d.reference, d.category, d.items,
      d.type === "inkind" ? d.quantity : "", d.type === "inkind" ? d.estimatedValue : "", d.notes,
    ]);
    const csv = [header, ...body].map((r) => r.map(cell).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `donations-${RA.todayISO()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* =========================================================
     SCAN RECEIPT
     ========================================================= */
  const scan = { phase: "idle", preview: "", result: null, status: "", progress: 0 };
  const STATUS_TEXT = {
    "loading tesseract core": "Loading the reader…",
    "initializing tesseract": "Starting up…",
    "loading language traineddata": "Downloading language data (first time only)…",
    "initializing api": "Getting ready…",
    "recognizing text": "Reading the receipt…",
  };

  function buildScan() {
    state.built.scan = true;
    viewEl("scan").innerHTML = `
      <div class="page-head"><div><h1>Scan a receipt</h1>
        <p class="muted">Upload a GCash, Maya or bank screenshot and the name, amount and reference will be filled in for you.</p></div></div>
      <p class="alert alert-ok hidden" id="scanSaved"></p>
      <div class="scan-grid">
        <div class="card" id="scanLeft"></div>
        <div class="card" id="scanRight"></div>
      </div>`;
    paintScanLeft();
    paintScanRight();
  }

  function paintScanLeft() {
    const el = $("#scanLeft");
    if (!el) return;
    if (scan.phase === "idle") {
      el.innerHTML = `<label class="dropzone" id="dropzone">
          <span class="dz-icon">🧾</span>
          <strong>Tap to choose a receipt screenshot</strong>
          <small class="muted">or drag it here · or paste with Ctrl+V</small>
          <input type="file" accept="image/*" hidden id="scanFile" />
        </label>`;
      const dz = $("#dropzone");
      $("#scanFile").addEventListener("change", (e) => {
        handleScanFile(e.target.files && e.target.files[0]);
        e.target.value = "";
      });
      dz.addEventListener("dragover", (e) => {
        e.preventDefault();
        dz.classList.add("drag");
      });
      dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
      dz.addEventListener("drop", (e) => {
        e.preventDefault();
        dz.classList.remove("drag");
        handleScanFile(e.dataTransfer.files && e.dataTransfer.files[0]);
      });
      return;
    }
    el.innerHTML = `<div class="scan-preview">
        ${scan.preview ? '<button type="button" class="preview-btn" id="previewBtn" aria-label="Enlarge receipt"><img alt="Uploaded receipt" /></button>' : ""}
        ${
          scan.phase === "reading"
            ? '<div class="ocr-progress"><p id="ocrStatus">Working…</p><div class="progress small"><div class="progress-fill" id="ocrFill" style="width:8%"></div></div></div>'
            : '<button type="button" class="btn btn-ghost btn-sm" id="scanReset">Use a different image</button>'
        }
      </div>`;
    if (scan.preview) {
      $("#previewBtn img").src = scan.preview;
      $("#previewBtn").addEventListener("click", () => RA.viewImage(scan.preview));
    }
    if ($("#scanReset")) $("#scanReset").addEventListener("click", resetScan);
  }

  function paintScanRight() {
    const el = $("#scanRight");
    if (!el) return;
    if (scan.phase !== "ready" || !scan.result) {
      el.innerHTML = `<div class="scan-help">
          <h3>How it works</h3>
          <ol>
            <li>Donor sends you a screenshot of their transfer.</li>
            <li>Upload it here. The text is read on this device.</li>
            <li>Check the details, fix anything that’s wrong, then save.</li>
          </ol>
          <p class="muted small">It fills in the donor’s name, amount, reference no., date, payment method and a note (their account, fee, time). It also warns you if the money went to a different account or the receipt was already recorded.</p>
        </div>`;
      return;
    }
    const r = scan.result;
    const chip = (okVal, okText, missText, soft) =>
      `<span class="chip ${okVal ? "ok" : soft ? "soft" : "miss"}">${okVal ? "✓ " + esc(okText) : esc(missText)}</span>`;
    const warnings = [];
    if (r.recipientMismatch)
      warnings.push(
        `This receipt shows the money went to <strong>${esc(r.recipient)}</strong>${r.recipientBank ? " (" + esc(r.recipientBank) + ")" : ""}, not ${esc(
          state.settings.accountName
        )}. Check that it’s really a donation for ${esc(state.settings.eventName)}.`
      );
    if (r.name && r.name.includes("*")) warnings.push("The sender’s name is partly hidden on the receipt. Type the full name if you know it.");
    el.innerHTML = `<div class="detect-chips">
        ${chip(r.name, r.name, "✗ Type the name")}
        ${chip(r.amount, peso(r.amount, 2), "✗ Type the amount")}
        ${chip(r.reference, "Ref " + r.reference, "– No reference", true)}
        ${chip(r.date, RA.fmtDate(r.date), "– Date not found (today used)", true)}
        ${chip(r.method, r.method, "– Method not found", true)}
      </div>
      ${warnings.map((w) => `<p class="alert alert-warn">⚠️ ${w}</p>`).join("")}
      ${r.error ? `<p class="alert alert-warn">Couldn’t read the image automatically (${esc(r.error)}). Please fill in the details.</p>` : ""}
      <div id="scanForm"></div>
      ${r.text ? '<div class="raw-text"><button type="button" class="link-btn" id="rawToggle">Show text read from the image</button><pre class="hidden" id="rawText"></pre></div>' : ""}`;

    const form = donationForm(
      {
        type: "cash",
        donorName: r.name || "",
        amount: r.amount || "",
        reference: r.reference || "",
        date: r.date || RA.todayISO(),
        method: r.method || "GCash",
        notes: r.notes || "",
        receiptThumb: r.thumb || "",
      },
      {
        submitLabel: "Save donation",
        onCancel: resetScan,
        onSaved: (p) => {
          const what = p.type === "inkind" ? "an in-kind donation" : peso(p.amount, 2);
          resetScan();
          const msg = $("#scanSaved");
          msg.textContent = `✅ Saved ${what} from ${p.donorName}. Upload the next receipt!`;
          msg.classList.remove("hidden");
        },
      }
    );
    $("#scanForm").appendChild(form);
    if (r.text) {
      $("#rawText").textContent = r.text;
      $("#rawToggle").addEventListener("click", () => {
        const hidden = $("#rawText").classList.toggle("hidden");
        $("#rawToggle").textContent = (hidden ? "Show" : "Hide") + " text read from the image";
      });
    }
  }

  function resetScan() {
    scan.phase = "idle";
    scan.preview = "";
    scan.result = null;
    paintScanLeft();
    paintScanRight();
  }

  async function handleScanFile(file) {
    if (!file || !/^image\//.test(file.type)) return;
    $("#scanSaved").classList.add("hidden");
    scan.phase = "reading";
    scan.result = null;
    scan.preview = "";
    paintScanLeft();
    paintScanRight();
    let thumb = "";
    try {
      thumb = await RA.compressImage(file, { maxSize: 1000, quality: 0.7 });
      scan.preview = thumb;
      paintScanLeft();
      const r = await RA.readReceipt(file, {
        ignoreNames: [state.settings.accountName],
        accountName: state.settings.accountName,
        onProgress: (m) => {
          const s = $("#ocrStatus");
          const fill = $("#ocrFill");
          if (s) s.textContent = STATUS_TEXT[m.status] || "Working…";
          if (fill) fill.style.width = (m.status === "recognizing text" ? Math.round(m.progress * 100) : 8) + "%";
        },
      });
      scan.result = Object.assign({}, r, { thumb });
    } catch (err) {
      scan.result = { thumb, text: "", error: err.message || "Could not read the image." };
    }
    scan.phase = "ready";
    paintScanLeft();
    paintScanRight();
  }

  // Paste a screenshot with Ctrl+V while on the Scan tab
  window.addEventListener("paste", (e) => {
    if (state.tab !== "scan" || !state.user || scan.phase === "reading") return;
    const file = Array.from((e.clipboardData && e.clipboardData.files) || []).find((f) => f.type.startsWith("image/"));
    if (file) handleScanFile(file);
  });

  /* =========================================================
     EXPENSES
     ========================================================= */
  function expenseForm(initial = {}, { onDone }) {
    const form = document.createElement("form");
    form.className = "form";
    form.noValidate = true;
    form.innerHTML = `
      <div class="form-grid">
        <label class="field full"><span class="label">What was bought / paid for *</span><input name="description" placeholder="e.g. 100 pcs spaghetti packs" /></label>
        <label class="field"><span class="label">Category</span><select name="category">${RA.EXPENSE_CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
        <label class="field"><span class="label">Amount (₱) *</span><input type="number" inputmode="decimal" min="0" step="0.01" name="amount" /></label>
        <label class="field"><span class="label">Date</span><input type="date" name="date" /></label>
        <label class="field"><span class="label">Paid to (store / supplier)</span><input name="paidTo" placeholder="Optional" /></label>
        <label class="field full"><span class="label">Notes</span><textarea name="notes" rows="2" placeholder="Optional"></textarea></label>
        <div data-image class="contents"></div>
      </div>
      <p class="alert alert-error hidden" data-err></p>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-cancel>Cancel</button>
        <button type="submit" class="btn" data-submit>${initial.id ? "Save changes" : "Add expense"}</button>
      </div>`;
    const f = form.elements;
    f.description.value = initial.description || "";
    f.category.value = initial.category || RA.EXPENSE_CATEGORIES[0];
    f.amount.value = initial.amount || "";
    f.date.value = initial.date || RA.todayISO();
    f.paidTo.value = initial.paidTo || "";
    f.notes.value = initial.notes || "";
    const image = RA.imageField({ label: "Receipt photo", value: initial.receiptThumb || "", hint: "Shown publicly on the transparency report." });
    $("[data-image]", form).appendChild(image.el);
    const err = $("[data-err]", form);
    $("[data-cancel]", form).addEventListener("click", () => onDone(false));

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.classList.add("hidden");
      const fail = (m, field) => {
        err.textContent = m;
        err.classList.remove("hidden");
        if (field) f[field].focus();
      };
      if (!f.description.value.trim()) return fail("Please describe the expense.", "description");
      if (!(Number(f.amount.value) > 0)) return fail("Please enter the amount spent.", "amount");
      const { fs, db } = state.fb;
      const payload = {
        date: f.date.value || RA.todayISO(),
        description: f.description.value.trim(),
        category: f.category.value,
        amount: RA.round2(f.amount.value),
        paidTo: f.paidTo.value.trim(),
        notes: f.notes.value.trim(),
        receiptThumb: image.value || "",
        updatedAt: fs.serverTimestamp(),
      };
      const btn = $("[data-submit]", form);
      btn.disabled = true;
      btn.textContent = "Saving…";
      try {
        if (initial.id) await fs.updateDoc(fs.doc(db, "expenses", initial.id), payload);
        else await fs.addDoc(fs.collection(db, "expenses"), { ...payload, createdAt: fs.serverTimestamp() });
        RA.toast(initial.id ? "Expense updated ✓" : "Expense added ✓");
        onDone(true);
      } catch (ex) {
        fail(ex.message);
        btn.disabled = false;
        btn.textContent = initial.id ? "Save changes" : "Add expense";
      }
    });
    return form;
  }

  function openExpenseModal(exp) {
    let m;
    let dirty = false;
    const form = expenseForm(exp || {}, {
      onDone: (saved) => {
        if (saved !== true && dirty && !confirm("Discard the changes you made?")) return;
        m.close();
      },
    });
    form.addEventListener("input", () => (dirty = true));
    form.addEventListener("click", (e) => {
      if (e.target.closest(".image-actions button")) dirty = true;
    });
    m = RA.modal({ title: exp ? "Edit expense" : "Add expense", content: form, wide: true, guard: () => dirty });
  }

  function buildExpenses() {
    state.built.expenses = true;
    viewEl("expenses").innerHTML = `
      <div class="page-head">
        <div><h1>Expenses</h1><p class="muted">Everything here is shown publicly on the transparency report.</p></div>
        <button type="button" class="btn" id="addExpense">+ Add expense</button>
      </div>
      <div class="stats-grid" id="expStats"></div>
      <div class="card">
        <div class="toolbar">
          <select id="expCat" aria-label="Filter by category"><option value="all">All categories</option>${RA.EXPENSE_CATEGORIES.map(
            (c) => `<option>${esc(c)}</option>`
          ).join("")}</select>
          <span class="muted small" id="expCount"></span>
        </div>
        <div id="expList"></div>
      </div>`;
    $("#addExpense").addEventListener("click", () => openExpenseModal(null));
    $("#expCat").addEventListener("change", renderExpenseList);
    $("#expList").addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const x = state.expenses.find((v) => v.id === btn.dataset.id);
      if (!x) return;
      if (btn.dataset.act === "receipt") RA.viewImage(x.receiptThumb);
      if (btn.dataset.act === "edit") openExpenseModal(x);
      if (btn.dataset.act === "delete") {
        if (!confirm(`Delete “${x.description}” (${peso(x.amount, 2)})? This cannot be undone.`)) return;
        btn.disabled = true;
        try {
          await state.fb.fs.deleteDoc(state.fb.fs.doc(state.fb.db, "expenses", x.id));
          RA.toast("Expense deleted");
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
        }
      }
    });
  }

  function renderExpenseList() {
    if (!$("#expList")) return;
    const raised = RA.sum(state.donations.filter((d) => d.type !== "inkind"), (d) => d.amount);
    const spent = RA.sum(state.expenses, (e) => e.amount);
    $("#expStats").innerHTML =
      RA.statTile("Cash raised", peso(raised), "", "green") +
      RA.statTile("Spent", peso(spent), "", "red") +
      RA.statTile("Balance", peso(raised - spent), "", "gold") +
      RA.statTile("Expense entries", state.expenses.length, "", "pink");

    const cat = $("#expCat").value;
    const list = cat === "all" ? state.expenses : state.expenses.filter((e) => e.category === cat);
    $("#expCount").textContent = `${list.length} shown · ${peso(RA.sum(list, (e) => e.amount), 2)}`;
    if (!list.length) {
      $("#expList").innerHTML = '<p class="muted empty-state">No expenses yet.</p>';
      return;
    }
    $("#expList").innerHTML = `<table class="rtable">
      <thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Paid to</th><th class="num">Amount</th><th class="actions-col">Actions</th></tr></thead>
      <tbody>${list
        .map(
          (x) => `<tr>
          <td data-label="Date">${esc(RA.fmtDate(x.date))}</td>
          <td data-label="Description"><span><strong>${esc(x.description)}</strong>${x.notes ? `<small class="muted block">${esc(x.notes)}</small>` : ""}</span></td>
          <td data-label="Category">${esc(x.category)}</td>
          <td data-label="Paid to">${esc(x.paidTo || "—")}</td>
          <td data-label="Amount" class="num"><strong>${esc(peso(x.amount, 2))}</strong></td>
          <td class="actions">
            ${x.receiptThumb ? `<button type="button" class="btn btn-ghost btn-xs" data-act="receipt" data-id="${esc(x.id)}">Receipt</button>` : ""}
            <button type="button" class="btn btn-ghost btn-xs" data-act="edit" data-id="${esc(x.id)}">Edit</button>
            <button type="button" class="btn btn-danger btn-xs" data-act="delete" data-id="${esc(x.id)}">Delete</button>
          </td>
        </tr>`
        )
        .join("")}</tbody></table>`;
  }

  /* =========================================================
     SETTINGS
     ========================================================= */
  function buildSettings() {
    state.built.settings = true;
    const s = state.settings;
    const el = viewEl("settings");
    el.innerHTML = `
      <form id="settingsForm" novalidate>
        <div class="page-head">
          <div><h1>Settings</h1><p class="muted">What donors see on the public page.</p></div>
          <button type="submit" class="btn">Save settings</button>
        </div>
        <p class="alert hidden" id="setMsg"></p>

        <div class="card">
          <h2 class="panel-title">Campaign</h2>
          <div class="form-grid">
            <label class="field"><span class="label">Event name</span><input name="eventName" /></label>
            <label class="field"><span class="label">Target amount (₱)</span><input type="number" inputmode="numeric" min="1" name="target" /></label>
            <label class="field full"><span class="label">Tagline</span><input name="tagline" /></label>
            <label class="field"><span class="label">Gift-giving date &amp; time (for the countdown)</span><input type="datetime-local" name="eventDate" /></label>
            <label class="field"><span class="label">Show donor names</span>
              <select name="donorWallMode">
                <option value="always">Always (names scroll as donations come in)</option>
                <option value="afterGoal">Only after the goal is reached</option>
              </select>
            </label>
          </div>
        </div>

        <div class="card">
          <h2 class="panel-title">Where to send donations</h2>
          <div class="form-grid">
            <label class="field"><span class="label">E-wallet / bank</span><input name="walletLabel" placeholder="GCash" /></label>
            <label class="field"><span class="label">Account name</span><input name="accountName" placeholder="e.g. Juan D." /></label>
            <label class="field"><span class="label">Account / mobile number</span><input name="accountNumber" inputmode="tel" placeholder="09XX XXX XXXX" /></label>
            <label class="field"><span class="label">Contact (shown under the QR)</span><input name="contact" placeholder="e.g. Message us on Facebook: Rotaract Greater Calbayog" /></label>
            <label class="field full"><span class="label">Note to donors</span><textarea name="receiptNote" rows="2"></textarea></label>
            <div class="contents" id="qrSlot"></div>
          </div>
        </div>

        <div class="card">
          <h2 class="panel-title">Clubs &amp; logos</h2>
          <div class="form-grid">
            <label class="field"><span class="label">Club 1 name</span><input name="club1" /></label>
            <label class="field"><span class="label">Club 2 name</span><input name="club2" /></label>
            <div class="contents" id="logoSlot"></div>
          </div>
          <p class="small muted" id="setSize"></p>
        </div>

        <div class="form-actions sticky-save"><button type="submit" class="btn">Save settings</button></div>
      </form>`;

    const form = $("#settingsForm");
    const f = form.elements;
    ["eventName", "target", "tagline", "eventDate", "donorWallMode", "walletLabel", "accountName", "accountNumber", "contact", "receiptNote", "club1", "club2"].forEach(
      (k) => (f[k].value = s[k] ?? "")
    );
    const qr = RA.imageField({
      label: "Donation QR code", value: s.qrImage, maxSize: 700, type: "image/png",
      hint: "Upload the QR from your GCash/Maya app (crop it so only the QR shows).",
    });
    const logo1 = RA.imageField({ label: "Club 1 logo (optional)", value: s.logo1, maxSize: 900, type: "image/png", hint: "Leave empty to use the built-in Rotaract Club of Greater Calbayog logo." });
    const logo2 = RA.imageField({ label: "Club 2 logo (optional)", value: s.logo2, maxSize: 900, type: "image/png", hint: "Leave empty to use the built-in Rotaract Club of Greater NwSSU logo." });
    $("#qrSlot").appendChild(qr.el);
    $("#logoSlot").appendChild(logo1.el);
    $("#logoSlot").appendChild(logo2.el);

    const collect = () => ({
      eventName: f.eventName.value.trim() || RA.DEFAULT_SETTINGS.eventName,
      target: Number(f.target.value) || 100000,
      tagline: f.tagline.value.trim(),
      eventDate: f.eventDate.value,
      donorWallMode: f.donorWallMode.value,
      walletLabel: f.walletLabel.value.trim(),
      accountName: f.accountName.value.trim(),
      accountNumber: f.accountNumber.value.trim(),
      contact: f.contact.value.trim(),
      receiptNote: f.receiptNote.value.trim(),
      club1: f.club1.value.trim() || RA.DEFAULT_SETTINGS.club1,
      club2: f.club2.value.trim() || RA.DEFAULT_SETTINGS.club2,
      qrImage: qr.value,
      logo1: logo1.value,
      logo2: logo2.value,
    });
    const showSize = () => {
      const kb = Math.round(JSON.stringify(collect()).length / 1024);
      $("#setSize").textContent = `Settings size: ${kb} KB of ~880 KB allowed.`;
      $("#setSize").classList.toggle("text-error", kb > 880);
      return kb;
    };
    form.addEventListener("change", showSize);
    showSize();

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const msg = $("#setMsg");
      if (showSize() > 880) {
        msg.className = "alert alert-error";
        msg.textContent = "Images are too large. Use smaller logo/QR images.";
        return;
      }
      const btns = $$('button[type="submit"]', form);
      btns.forEach((b) => (b.disabled = true));
      try {
        const { fs, db } = state.fb;
        await fs.setDoc(fs.doc(db, "public", "settings"), { ...collect(), updatedAt: fs.serverTimestamp() }, { merge: true });
        msg.className = "alert alert-ok";
        msg.textContent = "Settings saved. The public page has been updated.";
        RA.toast("Settings saved ✓");
      } catch (err) {
        msg.className = "alert alert-error";
        msg.textContent = err.message;
      }
      btns.forEach((b) => (b.disabled = false));
      msg.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }
})();
