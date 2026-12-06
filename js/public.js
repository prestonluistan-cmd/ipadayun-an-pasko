/* Public donor page: countdown, Wall of Thanks, QR, transparency report. */
(function () {
  "use strict";
  const { $, $$, esc, peso } = RA;
  const ACCENTS = ["#c8102e", "#0f6b3e", "#d4a537", "#d6457a"];

  let settings = RA.settings(null);
  let stats = null;
  let expenses = [];
  let expensesLoaded = false;
  let statsLoaded = false;

  RA.decorateLoader($("#loader"));
  RA.startScene($("#scene"));
  RA.renderLights($("#lights"));

  /* ---------------- countdown ---------------- */
  let shown = null;
  let raf = 0;

  // Flip-style digit tiles. Only digits that change get re-animated.
  function setAmount(value) {
    const chars = Math.round(Math.max(0, value)).toLocaleString("en-PH").split("");
    const box = $("#amountTiles");
    if (box.dataset.len !== String(chars.length)) {
      box.innerHTML =
        '<span class="tile tile-sym">₱</span>' +
        chars.map((c) => (/\d/.test(c) ? '<span class="tile"></span>' : `<span class="tile-sep">${esc(c)}</span>`)).join("");
      box.dataset.len = String(chars.length);
    }
    chars.forEach((c, i) => {
      const el = box.children[i + 1];
      if (el && el.textContent !== c) {
        el.textContent = c;
        if (el.classList.contains("tile")) {
          el.classList.remove("flip");
          void el.offsetWidth; // restart the animation
          el.classList.add("flip");
        }
      }
    });
  }

  function tweenTo(to) {
    if (shown === null) shown = 0; // count up from ₱0 on first load
    const from = shown;
    cancelAnimationFrame(raf);
    if (from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      shown = to;
      setAmount(to);
      return;
    }
    const start = performance.now();
    const dur = 1600;
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      shown = from + (to - from) * (1 - Math.pow(1 - t, 3));
      setAmount(shown);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  function renderCountdown() {
    const target = Number(settings.target) || 100000;
    const raised = Number(stats && stats.raised) || 0;
    const reached = raised >= target;
    const pct = Math.min(100, Math.round((raised / target) * 100));
    $("#cdNormal").classList.toggle("hidden", reached);
    $("#cdReached").classList.toggle("hidden", !reached);
    $("#countdown").classList.toggle("is-reached", reached);
    $("#targetText").textContent = peso(target);
    $("#goalText").textContent = peso(target);
    $("#reachedText").textContent = peso(raised);
    $("#leftText").textContent = peso(Math.max(0, target - raised));
    $("#amountTiles").setAttribute("aria-label", `${peso(raised)} raised so far`);
    if (!reached) tweenTo(raised);
    $("#progressFill").style.width = Math.max(pct, raised > 0 ? 3 : 0) + "%";
    $("#progress").setAttribute("aria-valuenow", String(pct));
    $("#raisedText").textContent = peso(raised) + " received";
    $("#pctText").textContent = pct + "%";
  }

  function tick() {
    const end = RA.parseLocal(settings.eventDate);
    const wrap = $("#timeWrap");
    if (Number.isNaN(end)) {
      wrap.classList.add("hidden");
      return;
    }
    wrap.classList.remove("hidden");
    const diff = Math.max(0, end - Date.now());
    $("#timeBoxes").classList.toggle("hidden", diff === 0);
    $("#timeDone").classList.toggle("hidden", diff > 0);
    const vals = [Math.floor(diff / 864e5), Math.floor(diff / 36e5) % 24, Math.floor(diff / 6e4) % 60, Math.floor(diff / 1e3) % 60];
    $$("#timeBoxes b").forEach((b, i) => (b.textContent = String(vals[i]).padStart(2, "0")));
  }
  setInterval(tick, 1000);

  /* ---------------- Wall of Thanks ---------------- */
  function donorCard(donor, index, hidden) {
    const { before, after } = RA.buildMessage(index);
    const avatar = donor.name === RA.ANON_NAME ? "★" : esc(RA.initials(donor.name));
    return `<li class="donor-card" style="--accent:${ACCENTS[index % ACCENTS.length]}"${hidden ? ' aria-hidden="true"' : ""}>
      <span class="donor-avatar">${avatar}</span>
      <p class="donor-msg">${esc(before)}<strong>${esc(donor.name)}</strong>${esc(after)}${
        donor.kind === "inkind" ? '<span class="donor-tag">in-kind gift</span>' : ""
      }</p></li>`;
  }

  function renderWall() {
    const donors = (stats && stats.donors) || [];
    const target = Number(settings.target) || 100000;
    const goalReached = (Number(stats && stats.raised) || 0) >= target;
    const box = $("#wall");
    if (!statsLoaded) {
      box.className = "";
      box.innerHTML = '<div class="wall-empty wall-loading"><p>Loading the Wall of Thanks…</p></div>';
      return;
    }

    $("#wallSub").textContent = donors.length
      ? `${donors.length} ${donors.length === 1 ? "person has" : "people have"} helped so far`
      : "Every gift, big or small, makes a child smile";

    const inkind = (stats && stats.inkindDonations) || 0;
    $("#inkindNote").classList.toggle("hidden", !inkind);
    $("#inkindNote").textContent = inkind
      ? `🎁 Plus ${inkind} in-kind ${inkind === 1 ? "donation" : "donations"} of food, toys and clothes!`
      : "";

    if (!donors.length) {
      box.className = "";
      box.innerHTML = '<div class="wall-empty"><p>Be the first name on our Wall of Thanks! 🎁</p><small>Scan the QR code to give.</small></div>';
      return;
    }
    if (settings.donorWallMode === "afterGoal" && !goalReached) {
      box.className = "";
      box.innerHTML = `<div class="wall-empty wall-locked"><p><strong>${donors.length}</strong> generous ${
        donors.length === 1 ? "donor has" : "donors have"
      } given so far!</p><small>Their names will be revealed here once we reach our goal. Will yours be on the list?</small></div>`;
      return;
    }

    // newest on top; each person keeps the message number of when they gave
    const items = donors.map((d, i) => ({ d, i })).reverse();
    const animate = items.length > 3;
    const dur = Math.max(18, items.length * 3.2);
    box.className = "wall" + (animate ? " wall-animated" : "");
    box.innerHTML = `<ul class="wall-track"${animate ? ` style="animation-duration:${dur}s"` : ""}>
      ${items.map((it) => donorCard(it.d, it.i, false)).join("")}
      ${animate ? items.map((it) => donorCard(it.d, it.i, true)).join("") : ""}
    </ul>`;
  }

  /* ---------------- header, QR, footer ---------------- */
  function renderSettings() {
    RA.publicSettings = settings;
    $("#eventName").textContent = settings.eventName;
    $("#tagline").textContent = settings.tagline;
    document.title = settings.eventName;
    $("#logo1").src = settings.logo1 || "logos/rotaract-calbayog.png";
    $("#logo2").src = settings.logo2 || "logos/rotaract-nwssu.png";
    $("#logo1").alt = settings.club1;
    $("#logo2").alt = settings.club2;
    $("#footerText").textContent = `${settings.eventName} · Rotaract District 3860`;
    RA.fillQrCard($("#qrCard"), settings);

    const fabIcon = $("#fabIcon");
    if (settings.qrImage) {
      fabIcon.innerHTML = "";
      const img = document.createElement("img");
      img.alt = "";
      img.src = settings.qrImage;
      fabIcon.appendChild(img);
    } else {
      fabIcon.textContent = "🎁";
    }
    tick();
  }

  // hide the floating "Scan QR" button while the QR card itself is on screen
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      (entries) => entries.forEach((en) => $("#fab").classList.toggle("fab-hidden", en.isIntersecting)),
      { threshold: 0.25 }
    ).observe($("#donate"));
  }

  $("#fab").addEventListener("click", () => {
    const card = document.createElement("div");
    card.className = "qr-card qr-compact";
    RA.fillQrCard(card, settings, true);
    RA.modal({ title: "Scan to give", content: card });
  });

  /* ---------------- transparency ---------------- */
  function renderTransparency() {
    const raised = Number(stats && stats.raised) || 0;
    const spent = RA.sum(expenses, (e) => e.amount);
    $("#tStats").innerHTML =
      RA.statTile("Total raised", peso(raised), "", "green") +
      RA.statTile("Total spent", peso(spent), "", "red") +
      RA.statTile("Remaining balance", peso(raised - spent), "", "gold") +
      RA.statTile("In-kind donations", (stats && stats.inkindDonations) || 0, "food, toys, clothes & more", "pink");

    const cats = [...new Set([...RA.EXPENSE_CATEGORIES, ...expenses.map((e) => e.category).filter(Boolean)])];
    const byCat = cats
      .map((c) => {
        const value = RA.sum(expenses.filter((e) => e.category === c), (e) => e.amount);
        return { label: c, value, display: peso(value) };
      })
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value);
    $("#tBars").innerHTML = RA.barList(byCat, "No expenses recorded yet.");

    if (!expensesLoaded) return;
    if (!expenses.length) {
      $("#tTable").innerHTML = '<p class="muted">No expenses recorded yet. Check back during the program.</p>';
      return;
    }
    $("#tTable").innerHTML = `<table class="rtable">
      <thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Paid to</th><th class="num">Amount</th><th>Receipt</th></tr></thead>
      <tbody>${expenses
        .map(
          (e) => `<tr>
          <td data-label="Date">${esc(RA.fmtDate(e.date))}</td>
          <td data-label="Description"><strong>${esc(e.description)}</strong></td>
          <td data-label="Category">${esc(e.category || "—")}</td>
          <td data-label="Paid to">${esc(e.paidTo || "—")}</td>
          <td data-label="Amount" class="num">${esc(peso(e.amount, 2))}</td>
          <td data-label="Receipt">${e.receiptThumb ? `<button type="button" class="btn btn-ghost btn-xs" data-receipt="${esc(e.id)}">View</button>` : "—"}</td>
        </tr>`
        )
        .join("")}</tbody>
      <tfoot><tr><td colspan="4" class="tfoot-label">Total spent</td><td class="num" data-label="Total spent"><strong>${esc(
        peso(spent, 2)
      )}</strong></td><td></td></tr></tfoot>
    </table>`;
  }

  $("#tTable").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-receipt]");
    if (!btn) return;
    const exp = expenses.find((x) => x.id === btn.dataset.receipt);
    if (exp && exp.receiptThumb) RA.viewImage(exp.receiptThumb);
  });

  /* ---------------- nav highlight ---------------- */
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) $$(".site-nav a").forEach((a) => a.classList.toggle("active", a.dataset.nav === en.target.id));
        });
      },
      { rootMargin: "-45% 0px -50% 0px" }
    );
    ["give", "thanks", "transparency"].forEach((id) => io.observe(document.getElementById(id)));
  }

  /* ---------------- data ---------------- */
  function notice(msg) {
    const n = $("#dataNotice");
    n.textContent = msg;
    n.classList.toggle("hidden", !msg);
  }
  function onErr(err) {
    console.error(err);
    if (err && err.code === "permission-denied") notice("The donation data isn’t available yet. Please check back soon.");
    else notice("Can’t reach the server right now. Check your internet connection.");
  }

  renderSettings();
  renderCountdown();
  renderWall();
  renderTransparency();

  /* Loader: hide once settings + stats have arrived (or after 3s at most) */
  const first = { settings: false, stats: false };
  const hideLoader = () => RA.hideLoader($("#loader"));
  const arrived = (k) => {
    first[k] = true;
    if (first.settings && first.stats) hideLoader();
  };
  setTimeout(hideLoader, 3000);

  RA.firebase()
    .then(({ fs, db }) => {
      fs.onSnapshot(
        fs.doc(db, "public", "settings"),
        (snap) => {
          settings = RA.settings(snap.exists() ? snap.data() : null);
          notice("");
          renderSettings();
          renderCountdown();
          renderWall();
          arrived("settings");
        },
        (err) => {
          onErr(err);
          statsLoaded = true;
          renderWall();
          hideLoader();
        }
      );
      fs.onSnapshot(
        fs.doc(db, "public", "stats"),
        (snap) => {
          stats = snap.exists() ? snap.data() : null;
          statsLoaded = true;
          renderCountdown();
          renderWall();
          renderTransparency();
          arrived("stats");
        },
        (err) => {
          onErr(err);
          statsLoaded = true;
          renderWall();
          hideLoader();
        }
      );
      fs.onSnapshot(
        fs.collection(db, "expenses"),
        (snap) => {
          expenses = RA.sortNewest(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          expensesLoaded = true;
          renderTransparency();
        },
        onErr
      );
    })
    .catch((err) => {
      console.error(err);
      notice("Couldn’t load the live data. Check your internet connection and refresh.");
      statsLoaded = true;
      renderWall();
      hideLoader();
    });
})();
