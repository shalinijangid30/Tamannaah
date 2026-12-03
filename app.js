/* Tamannaah Client Book — demo CRM.
 * Product data: loads the live store catalogue in the browser (the store allows
 * cross-site reads), falling back to the saved copy in catalog-snapshot.js.
 * Entries are kept in this browser's localStorage. */
(() => {
  "use strict";

  const STORE = "https://www.tamannaah.com";
  const STORAGE_KEY = "tbs-crm-entries-v1";
  const LIVE_TIMEOUT_MS = 20000;
  const MISS_REFRESH_MS = 60000;

  // ---------- helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const price = (n) => (n ? inr.format(n) : "Price on request");
  const sized = (src, w) => (src ? `${src}${src.includes("?") ? "&" : "?"}width=${w}` : "");
  const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const fmtDate = (iso) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- WhatsApp ----------
  const WA_SVG = `<svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M16.04 3C9.4 3 4 8.36 4 14.97c0 2.11.56 4.17 1.62 5.99L4 29l8.25-2.15a12.1 12.1 0 0 0 3.79.6h.01C22.68 27.45 28 22.09 28 15.48 28 8.87 22.68 3 16.04 3Zm0 22.4h-.01a10.1 10.1 0 0 1-5.13-1.4l-.37-.22-4.9 1.28 1.31-4.76-.24-.39a9.9 9.9 0 0 1-1.53-5.3c0-5.5 4.5-9.97 10.04-9.97 5.43 0 9.84 4.47 9.84 9.98 0 5.5-4.47 10.780-9.01 10.78Zm5.5-7.43c-.3-.15-1.78-.87-2.050-.97-.28-.1-.48-.15-.68.15-.2.3-.78.97-.96 1.17-.18.2-.35.22-.65.07-.3-.15-1.27-.46-2.42-1.48-.9-.8-1.5-1.78-1.67-2.08-.18-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.6-.92-2.2-.24-.57-.49-.5-.67-.5h-.58c-.2 0-.52.08-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.070 2.88 1.22 3.08.15.2 2.1 3.2 5.08 4.48.71.3 1.27.49 1.7.63.72.22 1.37.19 1.88.12.57-.09 1.78-.73 2.03-1.430.25-.7.25-1.3.18-1.43-.08-.13-.28-.2-.58-.35Z"/></svg>`;

  /** Phone → WhatsApp number (digits with country code). Assumes India (+91) for 10-digit numbers. */
  function waNumber(phone) {
    let d = String(phone || "").replace(/\D/g, "");
    if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
    if (d.length === 10) d = "91" + d;
    return d.length >= 11 && d.length <= 15 ? d : null;
  }

  function waMessage(e) {
    const first = (e.name || "").trim().split(/\s+/)[0] || "there";
    const lines = [`Hello ${first}, thank you for visiting Tamannaah Fine Jewellery.`];
    if (e.items.length) {
      lines.push("", e.items.length > 1 ? "Here are the pieces you enquired about:" : "Here is the piece you enquired about:");
      e.items.forEach((x, i) => {
        lines.push("", `${i + 1}. *${x.title}* (${x.code})`, `${x.type || "Jewellery"} · ${price(x.price)}`,
          `${STORE}/products/${encodeURIComponent(x.handle)}`);
      });
      lines.push("", "Reply here if you'd like more photos, sizing help or to reserve a piece.");
    } else {
      lines.push("", "We'd love to help you find the right piece. Reply here anytime.");
    }
    if (e.staff) lines.push("", `Warm regards,`, `${e.staff}, Tamannaah Fine Jewellery`);
    return lines.join("\n");
  }

  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  /** Links for each way of opening a chat. WhatsApp Web refuses embedded browsers
   *  (e.g. in-app preview panes), so the desktop app link is offered first. */
  function waTargets(number, text) {
    const t = encodeURIComponent(text);
    return {
      app: isMobile ? `https://wa.me/${number}?text=${t}` : `whatsapp://send?phone=${number}&text=${t}`,
      web: `https://web.whatsapp.com/send?phone=${number}&text=${t}`,
    };
  }

  function waCell(e) {
    // Only confirmed sends get the tick; Meta's "accepted" can still fail afterwards.
    const sent = e.waSent && ["sent", "delivered", "read"].includes(e.waSent.status);
    const title = sent ? `Sent on ${new Date(e.waSent.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} (${e.waSent.status}). Click to send again`
      : `Send ${e.name} their pieces on WhatsApp`;
    return waNumber(e.phone)
      ? `<button type="button" class="wa-link${sent ? " is-sent" : ""}" data-wa-id="${esc(e.id)}" title="${esc(title)}" aria-label="Send on WhatsApp">${WA_SVG}</button>`
      : `<span class="wa-link is-disabled" title="Add a valid phone number to send on WhatsApp" aria-label="No phone number">${WA_SVG}</span>`;
  }

  const fmtPhone = (n) => (n.startsWith("91") && n.length === 12 ? `+91 ${n.slice(2, 7)} ${n.slice(7)}` : "+" + n);

  // Auto-send availability, from the local server (keys stay server-side in .env).
  let waAuto = { configured: false };
  async function refreshWaStatus() {
    try {
      const r = await fetch("/api/whatsapp-status", { cache: "no-store" });
      if (r.ok) waAuto = await r.json();
    } catch { /* opened without the local server: manual options only */ }
  }

  const PROVIDER_NAME = { twilio: "Twilio", meta: "WhatsApp Cloud API" };
  const STATUS_TEXT = {
    accepted: "Accepted by WhatsApp", queued: "Queued", sending: "Sending…", sent: "Sent ✓",
    delivered: "Delivered ✓✓", read: "Read ✓✓", failed: "Failed", undelivered: "Not delivered",
  };

  const pieceImages = (entry) => entry.items.filter((x) => x.image).slice(0, 5).map((x) => ({
    url: sized(x.image, 1000) + "&format=pjpg", // WhatsApp needs JPEG/PNG; Shopify serves WebP by default
    caption: `${x.title} (${x.code}) · ${price(x.price)}`,
  }));

  /** Send window: editable message, then send now (auto), open in WhatsApp, or copy. */
  async function openWhatsApp(entry) {
    const number = waNumber(entry.phone);
    if (!number) return toast("Add a phone number to send on WhatsApp");
    await refreshWaStatus();
    const dlg = $("#waDialog");
    const auto = waAuto.configured;
    const imgs = pieceImages(entry);
    dlg.innerHTML = `
      <div class="detail-head">
        <div><h3>Send on WhatsApp</h3><p class="view-sub">To ${esc(entry.name)} · ${esc(fmtPhone(number))}</p></div>
        <button class="icon-btn" data-close aria-label="Close">×</button>
      </div>
      <div class="detail-body">
        <label class="field"><span>Message (you can edit it)</span>
          <textarea id="waText" rows="11">${esc(waMessage(entry))}</textarea></label>
        ${auto ? `
          <label class="check"><input type="checkbox" id="waPhotos" ${imgs.length ? "checked" : "disabled"}>
            Attach product photo${imgs.length === 1 ? "" : "s"}${imgs.length ? ` (${imgs.length})` : " (none on this entry)"}</label>
          <div class="wa-actions">
            <button type="button" class="btn btn-wa btn-icon" data-send>${WA_SVG}<span>Send now</span></button>
            <a class="btn btn-ghost" data-target="app" href="#">${isMobile ? "Open WhatsApp" : "Open in WhatsApp app"}</a>
            <button type="button" class="btn btn-ghost" data-copy>Copy</button>
          </div>
          <div class="wa-status" id="waStatus" hidden></div>
          <p class="hint">Sends immediately via ${esc(PROVIDER_NAME[waAuto.provider] || waAuto.provider)}${waAuto.from ? ` from ${esc(waAuto.from.replace("whatsapp:", ""))}` : ""}.
            ${waAuto.sandbox ? "Sandbox mode: the client's phone must have joined your Twilio sandbox first." : ""}</p>` : `
          <div class="wa-actions">
            <a class="btn btn-wa btn-icon" data-target="app" href="#">${WA_SVG}<span>${isMobile ? "Open WhatsApp" : "Open WhatsApp app"}</span></a>
            ${isMobile ? "" : `<a class="btn btn-ghost" data-target="web" href="#" target="_blank" rel="noopener">WhatsApp Web</a>`}
            <button type="button" class="btn btn-ghost" data-copy>Copy message</button>
          </div>
          <p class="hint">${isMobile
            ? "Opens WhatsApp with the message ready. Press send there."
            : "WhatsApp opens on this client's chat with the message already typed. <b>Press the send button in WhatsApp</b> to deliver it. To send automatically instead, set up auto-send (see SETUP-WHATSAPP.md)."}</p>`}
      </div>`;
    const text = () => $("#waText", dlg).value;

    const sendBtn = $("[data-send]", dlg);
    if (sendBtn) sendBtn.addEventListener("click", async () => {
      const statusEl = $("#waStatus", dlg);
      const show = (msg, kind = "") => { statusEl.hidden = false; statusEl.className = "wa-status " + kind; statusEl.textContent = msg; };
      sendBtn.disabled = true;
      $("span", sendBtn).textContent = "Sending…";
      show("Sending…");
      try {
        const r = await fetch("/api/send-whatsapp", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: number, text: text(), images: $("#waPhotos", dlg)?.checked ? imgs : [] }),
        });
        const res = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(res.error || "HTTP " + r.status);
        const n = res.ids.length;
        show(`${STATUS_TEXT.accepted} · ${n} message${n > 1 ? "s" : ""}. Checking delivery…`, "ok");
        entry.waSent = { at: new Date().toISOString(), provider: res.provider, status: "accepted", ids: res.ids };
        saveEntries();
        renderClients();
        $("span", sendBtn).textContent = "Sent";
        toast(`Sent to ${entry.name} on WhatsApp`);
        trackDelivery(entry, res.ids[0], show);
      } catch (err) {
        show(err.message, "err");
        sendBtn.disabled = false;
        $("span", sendBtn).textContent = "Try again";
      }
    });

    // The first message's delivery status tells us whether it reached the phone.
    async function trackDelivery(e, id, show) {
      for (const wait of [2500, 4000, 8000]) {
        await new Promise((r) => setTimeout(r, wait));
        try {
          const r = await fetch(`/api/whatsapp-message?id=${encodeURIComponent(id)}`);
          const s = await r.json();
          if (!r.ok) throw new Error(s.error);
          e.waSent.status = s.status;
          saveEntries();
          renderClients();
          if (s.error) return show(`${STATUS_TEXT[s.status] || s.status}: ${s.error}`, "err");
          if (s.status === "accepted") {
            // Meta reports delivery failures later (by webhook), so "accepted" isn't proof of delivery.
            return show("Accepted by WhatsApp. Delivery isn't confirmed: if it doesn't arrive within a minute, the client "
              + "probably needs to message your business number first (WhatsApp's 24-hour rule), then send again.", "");
          }
          show(STATUS_TEXT[s.status] || s.status, "ok");
          if (["delivered", "read", "failed", "undelivered"].includes(s.status)) return;
        } catch { return; }
      }
    }
    $$("[data-target]", dlg).forEach((a) => {
      // Build the link at click time so edits to the message are included.
      a.addEventListener("click", async (ev) => {
        const url = waTargets(number, text())[a.dataset.target];
        a.href = url;
        if (a.dataset.target === "app" && !isMobile) {
          // Preview panes ignore whatsapp:// links, so ask the local server to open the app.
          ev.preventDefault();
          try {
            const r = await fetch("/api/open-whatsapp", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ phone: number, text: text() }),
            });
            if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "HTTP " + r.status);
            toast("WhatsApp opened. Press send there to deliver the message");
          } catch (err) {
            console.warn("Local WhatsApp opener unavailable, using the link instead:", err);
            location.href = url;
          }
        }
        setTimeout(() => dlg.close(), 300);
      });
    });
    $("[data-copy]", dlg).addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(text()); toast("Message copied"); }
      catch { $("#waText", dlg).select(); toast("Press Ctrl/⌘+C to copy"); }
    });
    $$("[data-close]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
    dlg.onclick = (ev) => { if (ev.target === dlg) dlg.close(); };
    dlg.showModal();
  }

  // ---------- catalogue ----------
  const catalog = { products: [], index: new Map(), singles: [], source: "loading", fetchedAt: null, lastLiveTry: 0 };

  function trimProduct(p) {
    // Keep in sync with trim() in scripts/build-snapshot.py.
    const v0 = p.variants?.[0] || {};
    const skus = [...new Set((p.variants || []).map((v) => (v.sku || "").trim()).filter(Boolean))];
    return {
      id: p.id, title: p.title, handle: p.handle, type: p.product_type || "",
      price: Number(v0.price || 0), skus, images: (p.images || []).map((i) => i.src).slice(0, 8),
    };
  }

  const normSku = (s) => s.toUpperCase().replace(/\s+/g, "");

  /** Turn whatever staff typed ("579", "tbs 579", "570-1012") into a canonical code. */
  function normalizeInput(text) {
    let t = normSku(text || "");
    if (!t) return "";
    t = t.replace(/^TBS/, "");
    return ("TBS" + t).replace(/-(?!TBS)/g, "-TBS");
  }

  function buildIndex(products) {
    const index = new Map();
    const add = (code, product, exact) => {
      if (!index.has(code)) index.set(code, []);
      const list = index.get(code);
      if (!list.some((e) => e.product.id === product.id)) list.push({ product, exact });
    };
    for (const p of products) {
      for (const raw of p.skus) {
        const code = normSku(raw);
        const parts = code.split("-").filter((x) => /^TBS\d+$/.test(x));
        add(code, p, parts.length <= 1);
        // Set codes like "TBS570-TBS1012" are pendant + chain; each part also finds the set.
        if (parts.length > 1) parts.forEach((part) => add(part, p, false));
      }
    }
    for (const list of index.values()) list.sort((a, b) => b.exact - a.exact);
    catalog.products = products;
    catalog.index = index;
    catalog.singles = [...index.keys()].filter((k) => !k.includes("-"))
      .sort((a, b) => a.length - b.length || a.localeCompare(b, undefined, { numeric: true }));
    fillTypeFilter();
  }

  const lookup = (code) => catalog.index.get(code) || [];

  function setBadge(state, label) {
    const b = $("#catalogBadge");
    b.dataset.state = state;
    $(".label", b).textContent = label;
  }

  async function loadLive() {
    catalog.lastLiveTry = Date.now();
    const t0 = performance.now();
    const all = [];
    for (let page = 1; page < 20; page++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), LIVE_TIMEOUT_MS);
      try {
        const r = await fetch(`${STORE}/products.json?limit=250&page=${page}`, { signal: ctrl.signal });
        if (!r.ok) throw new Error("HTTP " + r.status);
        const { products } = await r.json();
        if (!products.length) break;
        all.push(...products.map(trimProduct));
      } finally {
        clearTimeout(timer);
      }
    }
    if (!all.length) throw new Error("Empty catalogue");
    buildIndex(all);
    catalog.source = "live";
    catalog.fetchedAt = new Date();
    setBadge("live", `Live · ${all.length} pieces · ${Math.round(performance.now() - t0)} ms`);
  }

  async function initCatalog() {
    const snap = window.CATALOG_SNAPSHOT;
    if (snap?.products?.length) {
      buildIndex(snap.products);
      catalog.source = "snapshot";
      catalog.fetchedAt = new Date(snap.fetchedAt);
      setBadge("loading", `Saved copy · ${snap.products.length} pieces · connecting live…`);
    }
    await tryLive(1);
  }

  async function tryLive(attempt) {
    try {
      await loadLive();
      onCodeInput(); // re-run the lookup for anything typed while loading
    } catch (err) {
      console.warn(`Live catalogue attempt ${attempt} failed:`, err);
      if (catalog.products.length) {
        setBadge("snapshot", `Saved copy · ${catalog.products.length} pieces · ${catalog.fetchedAt.toLocaleDateString("en-IN")}`);
      } else {
        setBadge("snapshot", "Catalogue unavailable");
      }
      // The saved copy keeps working meanwhile; keep trying to go live.
      if (attempt < 4) setTimeout(() => tryLive(attempt + 1), attempt * 10000);
    }
  }

  // ---------- entries ----------
  function loadEntries() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch { return []; }
  }
  function saveEntries() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(entries)); } catch (e) { toast("Couldn't save in this browser"); }
  }
  let entries = loadEntries();

  // ---------- showcase ----------
  const showcase = $("#showcase");
  let shown = { code: null, productId: null };

  function showEmpty() {
    shown = { code: null, productId: null };
    showcase.innerHTML = `
      <div class="sc-empty">
        <div class="gem">✦</div>
        <h3>Type a TBS code</h3>
        <p>The piece's photo, name and price appear here the moment the code matches.</p>
      </div>`;
  }

  function showMiss(code) {
    shown = { code, productId: null };
    showcase.innerHTML = `
      <div class="sc-miss">
        <h3>${esc(code)} isn't in the catalogue</h3>
        <p>Check the code, or keep typing.</p>
      </div>`;
  }

  function showProduct(code, matches, matchMs, pick = 0) {
    const { product: p } = matches[pick];
    if (shown.code === code && shown.productId === p.id) return;
    shown = { code, productId: p.id };
    const others = matches.filter((_, i) => i !== pick);
    showcase.innerHTML = `
      <div class="sc-stage">
        <span class="sc-timing" id="scTiming">Matched in ${matchMs.toFixed(1)} ms</span>
        <img id="scMain" alt="${esc(p.title)}">
      </div>
      <div class="sc-thumbs">${p.images.map((src, i) =>
        `<button type="button" data-src="${esc(src)}" class="${i === 0 ? "is-active" : ""}" aria-label="Photo ${i + 1}">
           <img src="${esc(sized(src, 120))}" alt="" loading="lazy"></button>`).join("")}
      </div>
      <div class="sc-info">
        <span class="sc-code">${esc(code)}</span>
        <h3 class="sc-title">${esc(p.title)}</h3>
        <div class="sc-meta"><span>${esc(p.type || "Jewellery")}</span><span class="sc-price">${esc(price(p.price))}</span></div>
        <div class="sc-actions">
          <button type="button" class="btn btn-primary" id="scAdd">Add to entry</button>
          <a href="${STORE}/products/${encodeURIComponent(p.handle)}" target="_blank" rel="noopener">View on tamannaah.com ↗</a>
        </div>
        ${others.length ? `<div class="sc-also">Also uses ${esc(code)}:<br>${others.map((m) =>
          `<button type="button" data-pick="${matches.indexOf(m)}">${esc(m.product.title)}</button>`).join("")}</div>` : ""}
      </div>`;

    const t0 = performance.now();
    const main = $("#scMain");
    const stage = $(".sc-stage");
    main.onload = () => {
      if (shown.productId !== p.id) return;
      main.classList.add("is-loaded");
      stage.classList.add("is-ready");
      $("#scTiming").textContent = `Matched in ${matchMs.toFixed(1)} ms · photo in ${Math.round(performance.now() - t0)} ms`;
    };
    main.src = sized(p.images[0], 900);

    $$(".sc-thumbs button").forEach((b) => b.addEventListener("click", () => {
      $$(".sc-thumbs button").forEach((x) => x.classList.toggle("is-active", x === b));
      main.classList.remove("is-loaded");
      main.src = sized(b.dataset.src, 900);
    }));
    $("#scAdd").addEventListener("click", () => addPiece(code, p));
    $$(".sc-also button").forEach((b) => b.addEventListener("click", () => {
      shown.productId = null;
      showProduct(code, matches, matchMs, Number(b.dataset.pick));
    }));
  }

  // ---------- code input ----------
  const codeInput = $("#codeInput");
  const codeBox = $("#codeBox");
  const hint = $("#codeHint");
  const sugg = $("#suggestions");
  let activeSugg = -1;

  function setHint(text, cls = "") { hint.textContent = text; hint.className = "hint " + cls; }

  function onCodeInput() {
    const raw = codeInput.value.trim();
    if (!raw) {
      codeBox.dataset.state = "";
      hideSuggestions();
      setHint("Type the digits after TBS. The photo appears as soon as the code matches.");
      if (!pieces.length) showEmpty();
      return;
    }
    const code = normalizeInput(raw);
    const t0 = performance.now();
    const matches = lookup(code);
    const ms = performance.now() - t0;
    renderSuggestions(code);
    if (matches.length) {
      codeBox.dataset.state = "match";
      setHint(`✓ ${matches[0].product.title} — press Enter to add`, "ok");
      showProduct(code, matches, ms);
    } else {
      codeBox.dataset.state = "";
      setHint(sugg.hidden ? `No piece starts with ${code} yet` : "Keep typing, or pick a suggestion");
    }
  }

  function renderSuggestions(code) {
    const list = catalog.singles.filter((k) => k.startsWith(code) && k !== code).slice(0, 6);
    activeSugg = -1;
    if (!list.length) return hideSuggestions();
    sugg.innerHTML = list.map((k, i) => {
      const p = lookup(k)[0].product;
      return `<li role="option" data-code="${esc(k)}" data-i="${i}">
        <img src="${esc(sized(p.images[0], 80))}" alt="" loading="lazy">
        <span class="s-code">${esc(k)}</span><span class="s-title">${esc(p.title)}</span></li>`;
    }).join("");
    sugg.hidden = false;
  }
  function hideSuggestions() { sugg.hidden = true; sugg.innerHTML = ""; activeSugg = -1; }

  function pickSuggestion(code) {
    codeInput.value = code.replace(/^TBS/, "");
    hideSuggestions();
    onCodeInput();
    codeInput.focus();
  }

  async function commitCode() {
    const raw = codeInput.value.trim();
    if (!raw) return;
    const code = normalizeInput(raw);
    let matches = lookup(code);
    if (!matches.length && Date.now() - catalog.lastLiveTry > MISS_REFRESH_MS) {
      // Might be a piece added to the store after the page loaded.
      setHint("Checking the live store for new pieces…");
      try { await loadLive(); } catch { /* keep current catalogue */ }
      matches = lookup(code);
    }
    if (!matches.length) {
      codeBox.dataset.state = "miss";
      setHint(`${code} isn't in the catalogue`, "err");
      showMiss(code);
      return;
    }
    const pick = matches.find((m) => m.product.id === shown.productId) || matches[0];
    addPiece(code, pick.product);
  }

  codeInput.addEventListener("input", () => {
    // Allow pasting "TBS579"; the TBS prefix is shown separately.
    if (/^tbs/i.test(codeInput.value)) codeInput.value = codeInput.value.replace(/^tbs\s*/i, "");
    onCodeInput();
  });
  codeInput.addEventListener("keydown", (e) => {
    const items = $$("li", sugg);
    if (e.key === "ArrowDown" && items.length) { e.preventDefault(); activeSugg = (activeSugg + 1) % items.length; }
    else if (e.key === "ArrowUp" && items.length) { e.preventDefault(); activeSugg = (activeSugg - 1 + items.length) % items.length; }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (activeSugg >= 0 && items[activeSugg]) pickSuggestion(items[activeSugg].dataset.code);
      else commitCode();
      return;
    } else if (e.key === "Escape") { hideSuggestions(); return; }
    else return;
    items.forEach((li, i) => li.classList.toggle("is-active", i === activeSugg));
    if (items[activeSugg]) { const c = items[activeSugg].dataset.code; showProduct(c, lookup(c), 0); }
  });
  sugg.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li");
    if (li) { e.preventDefault(); pickSuggestion(li.dataset.code); }
  });
  codeInput.addEventListener("blur", () => setTimeout(hideSuggestions, 120));
  $("#addCodeBtn").addEventListener("click", commitCode);

  // ---------- pieces on the current entry ----------
  let pieces = [];
  const piecesEl = $("#pieces");

  function addPiece(code, p) {
    if (pieces.some((x) => x.code === code && x.productId === p.id)) {
      toast(`${code} is already on this entry`);
    } else {
      pieces.push({ code, productId: p.id, title: p.title, type: p.type, price: p.price, image: p.images[0] || "", handle: p.handle });
      renderPieces();
      toast(`Added ${code}`);
    }
    codeInput.value = "";
    codeBox.dataset.state = "";
    hideSuggestions();
    setHint("Add another code, or save the entry.");
    codeInput.focus();
  }

  const pieceHTML = (x, removable) => `
    <li class="piece" data-code="${esc(x.code)}" data-id="${esc(x.productId)}">
      <img src="${esc(sized(x.image, 140))}" alt="">
      <div><div class="p-code">${esc(x.code)}</div><div class="p-title">${esc(x.title)}</div>
        <div class="p-meta">${esc(x.type || "Jewellery")} · ${esc(price(x.price))}</div></div>
      ${removable ? `<button type="button" class="icon-btn" aria-label="Remove ${esc(x.code)}">×</button>` : ""}
    </li>`;

  function renderPieces() {
    piecesEl.innerHTML = pieces.map((x) => pieceHTML(x, true)).join("");
  }
  piecesEl.addEventListener("click", (e) => {
    const li = e.target.closest(".piece");
    if (!li) return;
    if (e.target.closest(".icon-btn")) {
      pieces = pieces.filter((x) => !(x.code === li.dataset.code && String(x.productId) === li.dataset.id));
      renderPieces();
      if (!pieces.length && !codeInput.value) showEmpty();
      return;
    }
    const matches = lookup(li.dataset.code);
    const i = Math.max(0, matches.findIndex((m) => String(m.product.id) === li.dataset.id));
    if (matches.length) { shown.productId = null; showProduct(li.dataset.code, matches, 0, i); }
  });

  // ---------- form ----------
  const form = $("#entryForm");
  const resetForm = () => {
    form.reset();
    form.name.closest(".field").classList.remove("invalid");
    form.date.value = todayISO();
    pieces = [];
    renderPieces();
    codeBox.dataset.state = "";
    setHint("Type the digits after TBS. The photo appears as soon as the code matches.");
    showEmpty();
  };
  $("#clearBtn").addEventListener("click", resetForm);
  form.name.addEventListener("input", () => form.name.closest(".field").classList.remove("invalid"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    if (!name) {
      form.name.closest(".field").classList.add("invalid");
      form.name.focus();
      toast("Add the client's name");
      return;
    }
    const f = Object.fromEntries(new FormData(form));
    const sendWa = e.submitter?.dataset.wa === "1";
    if (sendWa && !waNumber(f.phone)) {
      form.phone.focus();
      toast("Add the client's phone number to send on WhatsApp");
      return;
    }
    entries.unshift({
      id: uid(), createdAt: new Date().toISOString(),
      name, phone: f.phone.trim(), email: f.email.trim(), city: f.city.trim(), date: f.date || todayISO(),
      occasion: f.occasion, budget: f.budget, staff: f.staff.trim(), notes: f.notes.trim(), items: pieces,
    });
    saveEntries();
    renderAll();
    if (sendWa) openWhatsApp(entries[0]);
    toast(`Saved ${name}${pieces.length ? ` with ${pieces.length} piece${pieces.length > 1 ? "s" : ""}` : ""}`);
    resetForm();
    form.name.focus();
  });

  // ---------- stats ----------
  function computeStats() {
    const today = todayISO();
    const weekAgo = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
    return [
      [entries.filter((e) => e.date === today).length, "Entries today"],
      [entries.filter((e) => e.date >= weekAgo).length, "This week"],
      [new Set(entries.map((e) => (e.phone || e.name).toLowerCase())).size, "Clients"],
      [entries.reduce((n, e) => n + e.items.length, 0), "Pieces shown"],
    ];
  }
  function renderStats() {
    $("#stats").innerHTML = computeStats().map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
  }

  // ---------- clients ----------
  function fillTypeFilter() {
    const sel = $("#typeFilter");
    const cur = sel.value;
    const types = [...new Set(catalog.products.map((p) => p.type).filter(Boolean))].sort();
    sel.innerHTML = `<option value="">All piece types</option>` + types.map((t) => `<option>${esc(t)}</option>`).join("");
    sel.value = cur;
  }

  function filteredEntries() {
    const q = $("#search").value.trim().toLowerCase();
    const type = $("#typeFilter").value;
    return entries.filter((e) => {
      if (type && !e.items.some((x) => x.type === type)) return false;
      if (!q) return true;
      const hay = [e.name, e.phone, e.email, e.city, e.staff, e.occasion, e.notes, ...e.items.map((x) => x.code + " " + x.title)].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }

  function renderClients() {
    const list = filteredEntries();
    $("#clientRows").innerHTML = list.map((e) => `
      <tr data-id="${esc(e.id)}">
        <td>${esc(fmtDate(e.date))}</td>
        <td><div class="c-name">${esc(e.name)}</div><div class="c-sub">${esc(e.city)}</div></td>
        <td><div>${esc(e.phone)}</div><div class="c-sub">${esc(e.email)}</div></td>
        <td>${esc(e.occasion)}${e.budget ? `<div class="c-sub">${esc(e.budget)}</div>` : ""}</td>
        <td><div class="thumb-stack">${e.items.slice(0, 4).map((x) => `<img src="${esc(sized(x.image, 80))}" alt="${esc(x.code)}" title="${esc(x.code)} · ${esc(x.title)}">`).join("")}
          <span>${e.items.length ? e.items.map((x) => esc(x.code)).slice(0, 3).join(", ") + (e.items.length > 3 ? "…" : "") : "—"}</span></div></td>
        <td>${esc(e.staff)}</td>
        <td>${waCell(e)}</td>
      </tr>`).join("");
    $("#clientsEmpty").hidden = list.length > 0;
    $("#clientsEmpty").innerHTML = entries.length
      ? "No entries match this search."
      : "No entries yet. Save one from <b>New entry</b> or add sample entries.";
  }
  $("#search").addEventListener("input", renderClients);
  $("#typeFilter").addEventListener("change", renderClients);
  $("#clientRows").addEventListener("click", (e) => {
    const wa = e.target.closest(".wa-link");
    if (wa) {
      if (wa.classList.contains("is-disabled")) toast("Add a phone number to send on WhatsApp");
      else openWhatsApp(entries.find((x) => x.id === wa.dataset.waId));
      return;
    }
    const tr = e.target.closest("tr");
    if (tr) openDetail(tr.dataset.id);
  });

  const dialog = $("#detail");
  function openDetail(id) {
    const e = entries.find((x) => x.id === id);
    if (!e) return;
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "");
    dialog.innerHTML = `
      <div class="detail-head"><h3>${esc(e.name)}</h3><button class="icon-btn" data-close aria-label="Close">×</button></div>
      <div class="detail-body">
        <dl>${row("Visit", fmtDate(e.date))}${row("Phone", e.phone)}${row("Email", e.email)}${row("City", e.city)}
          ${row("Occasion", e.occasion)}${row("Budget", e.budget)}${row("Served by", e.staff)}${row("Notes", e.notes)}</dl>
        <ul class="pieces">${e.items.map((x) => pieceHTML(x, false)).join("") || `<p class="empty">No pieces recorded.</p>`}</ul>
        <div class="detail-actions">
          <button class="btn btn-danger" data-delete>Delete entry</button>
          <span style="display:flex;gap:10px">
            ${waNumber(e.phone) ? `<button class="btn btn-wa btn-icon" data-wa>${WA_SVG}<span>Send on WhatsApp</span></button>` : ""}
            <button class="btn btn-primary" data-close>Close</button>
          </span>
        </div>
      </div>`;
    $$("[data-close]", dialog).forEach((b) => b.addEventListener("click", () => dialog.close()));
    $("[data-wa]", dialog)?.addEventListener("click", () => { dialog.close(); openWhatsApp(e); });
    $("[data-delete]", dialog).addEventListener("click", () => {
      if (!confirm(`Delete the entry for ${e.name}? This can't be undone.`)) return;
      entries = entries.filter((x) => x.id !== id);
      saveEntries();
      dialog.close();
      renderAll();
      toast("Entry deleted");
    });
    dialog.showModal();
  }
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  // ---------- CSV ----------
  $("#exportBtn").addEventListener("click", () => {
    const list = filteredEntries();
    if (!list.length) return toast("Nothing to export");
    const cols = ["Visit date", "Client", "Phone", "Email", "City", "Occasion", "Budget", "Served by", "TBS codes", "Pieces", "Notes"];
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = list.map((e) => [e.date, e.name, e.phone, e.email, e.city, e.occasion, e.budget, e.staff,
      e.items.map((x) => x.code).join("; "), e.items.map((x) => x.title).join("; "), e.notes].map(cell).join(","));
    const blob = new Blob(["﻿" + [cols.map(cell).join(","), ...rows].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `client-book-${todayISO()}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ---------- sample data (demo only; fictional clients) ----------
  $("#sampleBtn").addEventListener("click", () => {
    const people = [
      ["Ananya Rao", "Bengaluru", "Engagement", "₹3L – ₹7L"], ["Meera Kapoor", "Mumbai", "Anniversary", "₹7L – ₹15L"],
      ["Riya Sharma", "Delhi", "Wedding", "₹15L+"], ["Kavya Iyer", "Chennai", "Birthday", "₹1L – ₹3L"],
      ["Sana Mirza", "Hyderabad", "Gift", "Under ₹1L"], ["Ishita Mehta", "Ahmedabad", "Festive", "₹3L – ₹7L"],
    ];
    const staff = ["Priya", "Neha", "Arjun"];
    const codes = catalog.singles;
    if (!codes.length) return toast("Catalogue still loading");
    people.forEach(([name, city, occasion, budget], i) => {
      const items = Array.from({ length: 1 + (i % 3) }, () => {
        const code = codes[Math.floor(Math.random() * codes.length)];
        const p = lookup(code)[0].product;
        return { code, productId: p.id, title: p.title, type: p.type, price: p.price, image: p.images[0] || "", handle: p.handle };
      });
      const d = new Date(Date.now() - i * 1.3 * 864e5);
      entries.push({
        id: uid(), createdAt: new Date().toISOString(), name, city, occasion, budget, staff: staff[i % 3],
        phone: `+91 98${String(10000000 + i * 1234567).slice(0, 8)}`, email: name.split(" ")[0].toLowerCase() + "@example.com",
        date: new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10), notes: "Sample entry", items,
      });
    });
    entries.sort((a, b) => b.date.localeCompare(a.date));
    saveEntries();
    renderAll();
    toast("Added 6 sample entries");
  });

  // ---------- insights ----------
  function renderBars(el, counts) {
    const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...rows.map((r) => r[1]));
    el.innerHTML = rows.length ? rows.map(([k, v]) => `
      <div class="bar"><span>${esc(k)}</span><div class="bar-track"><div class="bar-fill" style="width:${(v / max) * 100}%"></div></div><b>${v}</b></div>`).join("")
      : `<p class="empty">No data yet.</p>`;
  }
  function computeInsights() {
    const byCode = new Map();
    const types = {}, occasions = {}, budgets = {}, staff = {};
    const bump = (o, k) => { if (k) o[k] = (o[k] || 0) + 1; };
    for (const e of entries) {
      bump(occasions, e.occasion);
      bump(budgets, e.budget);
      bump(staff, e.staff);
      for (const x of e.items) {
        const k = x.code + "|" + x.productId;
        byCode.set(k, { ...x, count: (byCode.get(k)?.count || 0) + 1 });
        bump(types, x.type || "Other");
      }
    }
    const top = [...byCode.values()].sort((a, b) => b.count - a.count || b.price - a.price).slice(0, 9);
    return { top, types, occasions, budgets, staff };
  }

  function renderInsights() {
    const { top, types, occasions } = computeInsights();
    $("#topPieces").innerHTML = top.length ? top.map((x) => `
      <div class="top-piece"><img src="${esc(sized(x.image, 400))}" alt="" loading="lazy">
        <div><span class="count">×${x.count}</span><b>${esc(x.code)}</b>${esc(x.title)}</div></div>`).join("")
      : `<p class="empty">Save entries with TBS codes to see the most-asked-for pieces.</p>`;
    renderBars($("#typeBars"), types);
    renderBars($("#occasionBars"), occasions);
  }

  // ---------- insights report (PDF) ----------
  const JSPDF_URL = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
  let jspdfPromise;
  function loadJsPDF() {
    if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
    jspdfPromise ||= new Promise((resolve, reject) => {
      const s = Object.assign(document.createElement("script"), { src: JSPDF_URL, crossOrigin: "anonymous" });
      s.onload = () => resolve(window.jspdf.jsPDF);
      s.onerror = () => { jspdfPromise = null; reject(new Error("Couldn't load the PDF library")); };
      document.head.appendChild(s);
    });
    return jspdfPromise;
  }

  /** Product photo → square JPEG data URL for the PDF (jsPDF can't embed WebP). */
  async function photoForPdf(src, px = 360) {
    if (!src) return null;
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = sized(src, px) + "&pdf=1"; // separate cache entry, fetched with CORS
      await img.decode();
      const c = document.createElement("canvas");
      c.width = c.height = px;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, px, px);
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, px, px);
      return c.toDataURL("image/jpeg", 0.85);
    } catch {
      return null;
    }
  }

  // The PDF's built-in fonts have no ₹ glyph.
  const pdfPrice = (n) => (n ? "Rs. " + Math.round(n).toLocaleString("en-IN") : "Price on request");
  const pdfText = (s) => String(s ?? "").replace(/₹\s?/g, "Rs ").replace(/[–—]/g, "-").replace(/[^\x00-\xFF]/g, "");

  async function downloadReport() {
    if (!entries.length) return toast("Save some entries first");
    const btn = $("#downloadReport");
    const label = $("span", btn);
    btn.disabled = true;
    label.textContent = "Preparing…";
    try {
      const [jsPDF, ins] = await Promise.all([loadJsPDF(), Promise.resolve(computeInsights())]);
      const photos = await Promise.all(ins.top.map((x) => photoForPdf(x.image)));

      const doc = new jsPDF({ unit: "mm", format: "a4" });
      const W = 210, H = 297, M = 16, CW = W - 2 * M;
      const INK = [31, 26, 20], INK2 = [93, 83, 72], INK3 = [143, 132, 118], GOLD = [168, 127, 60], LINE = [228, 220, 207], SOFT = [247, 243, 236];
      let y = M;
      const color = (c) => doc.setTextColor(...c);
      const ensure = (h) => { if (y + h > H - 18) { doc.addPage(); y = M; } };
      const section = (title) => {
        ensure(18);
        y += 7;
        doc.setFont("times", "bold"); doc.setFontSize(15); color(INK);
        doc.text(title, M, y);
        doc.setDrawColor(...GOLD); doc.setLineWidth(0.4); doc.line(M, y + 2, M + 18, y + 2);
        y += 9;
      };

      // Header
      doc.setFillColor(...SOFT); doc.rect(0, 0, W, 38, "F");
      doc.setFont("times", "normal"); doc.setFontSize(24); color(INK);
      doc.text("TAMANNAAH", M, 19, { charSpace: 1.8 });
      doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); color(GOLD);
      doc.text("CLIENT BOOK  ·  INSIGHTS REPORT", M, 26, { charSpace: 0.6 });
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); color(INK2);
      const dates = entries.map((e) => e.date).sort();
      doc.text(`Generated ${new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`, W - M, 19, { align: "right" });
      doc.text(`Entries from ${fmtDate(dates[0])} to ${fmtDate(dates[dates.length - 1])}`, W - M, 25, { align: "right" });
      y = 48;

      // Stat tiles
      const stats = [...computeStats(), [entries.length, "Total entries"]];
      const gap = 4, tw = (CW - gap * (stats.length - 1)) / stats.length;
      stats.forEach(([v, l], i) => {
        const x = M + i * (tw + gap);
        doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.roundedRect(x, y, tw, 22, 2, 2, "S");
        doc.setFont("times", "bold"); doc.setFontSize(20); color(INK); doc.text(String(v), x + 4, y + 11);
        doc.setFont("helvetica", "bold"); doc.setFontSize(6.5); color(INK3); doc.text(l.toUpperCase(), x + 4, y + 17.5, { charSpace: 0.3 });
      });
      y += 30;

      // Top pieces
      if (ins.top.length) {
        section("Most-asked-for pieces");
        const colW = (CW - 6) / 2, img = 26, rowH = 31;
        ins.top.forEach((x, i) => {
          const col = i % 2;
          if (col === 0) ensure(rowH);
          const px = M + col * (colW + 6);
          if (photos[i]) doc.addImage(photos[i], "JPEG", px, y, img, img);
          else { doc.setFillColor(...SOFT); doc.rect(px, y, img, img, "F"); }
          const tx = px + img + 4, tW = colW - img - 4;
          doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); color(GOLD); doc.text(x.code, tx, y + 4);
          doc.setFont("helvetica", "bold"); doc.setFontSize(9); color(INK); doc.text(`×${x.count}`, px + colW, y + 4, { align: "right" });
          doc.setFont("times", "bold"); doc.setFontSize(11.5); color(INK);
          const t = doc.splitTextToSize(pdfText(x.title), tW).slice(0, 2);
          doc.text(t, tx, y + 10);
          doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); color(INK2);
          doc.text(`${x.type || "Jewellery"}  ·  ${pdfPrice(x.price)}`, tx, y + 10 + t.length * 4.6 + 1);
          if (col === 1 || i === ins.top.length - 1) y += rowH;
        });
      }

      // Breakdowns
      const bars = (title, counts) => {
        const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
        if (!rows.length) return;
        ensure(20 + Math.min(rows.length, 10) * 7.5); // keep a short chart on one page
        section(title);
        const max = Math.max(...rows.map((r) => r[1]));
        const total = rows.reduce((n, r) => n + r[1], 0);
        rows.forEach(([k, v]) => {
          ensure(8);
          doc.setFont("helvetica", "normal"); doc.setFontSize(9); color(INK2); doc.text(pdfText(k), M, y + 3);
          const bx = M + 42, bw = CW - 42 - 30;
          doc.setFillColor(...SOFT); doc.roundedRect(bx, y, bw, 3.5, 1.7, 1.7, "F");
          doc.setFillColor(...GOLD); doc.roundedRect(bx, y, Math.max(3.5, (v / max) * bw), 3.5, 1.7, 1.7, "F");
          doc.setFont("helvetica", "bold"); color(INK);
          doc.text(`${v}  (${Math.round((v / total) * 100)}%)`, W - M, y + 3, { align: "right" });
          y += 7.5;
        });
      };
      bars("Interest by piece type", ins.types);
      bars("Visits by occasion", ins.occasions);
      bars("Budget range", ins.budgets);
      bars("Entries by staff", ins.staff);

      // Recent entries (no contact details in the report)
      section("Recent entries");
      const cols = [["Date", 24], ["Client", 38], ["Occasion", 26], ["Pieces", 62], ["Served by", CW - 150]];
      const head = () => {
        doc.setFillColor(...SOFT); doc.rect(M, y - 4, CW, 7, "F");
        doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); color(INK3);
        let x = M + 2; cols.forEach(([h, w]) => { doc.text(h.toUpperCase(), x, y); x += w; });
        y += 7;
      };
      head();
      entries.slice(0, 30).forEach((e) => {
        doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
        const pieceLines = doc.splitTextToSize(pdfText(e.items.map((x) => `${x.code} ${x.title}`).join(", ")) || "-", cols[3][1] - 3);
        const h = Math.max(1, pieceLines.length) * 4 + 3;
        if (y + h > H - 18) { doc.addPage(); y = M + 4; head(); }
        const cells = [fmtDate(e.date), pdfText(e.name), pdfText(e.occasion) || "-", pieceLines, pdfText(e.staff) || "-"];
        let x = M + 2;
        cells.forEach((c, i) => {
          color(i === 1 ? INK : INK2);
          doc.setFont("helvetica", i === 1 ? "bold" : "normal");
          doc.text(Array.isArray(c) ? c : doc.splitTextToSize(String(c), cols[i][1] - 3).slice(0, 2), x, y);
          x += cols[i][1];
        });
        y += h;
        doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(M, y - 3, W - M, y - 3);
      });
      if (entries.length > 30) { doc.setFontSize(8); color(INK3); doc.text(`+ ${entries.length - 30} earlier entries (see CSV export)`, M, y + 1); }

      // Footer on every page
      const pages = doc.getNumberOfPages();
      for (let p = 1; p <= pages; p++) {
        doc.setPage(p);
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); color(INK3);
        doc.text("Tamannaah Client Book · demo report", M, H - 9);
        doc.text(`Page ${p} of ${pages}`, W - M, H - 9, { align: "right" });
      }

      doc.save(`tamannaah-insights-${todayISO()}.pdf`);
      toast("Report downloaded");
    } catch (err) {
      console.error(err);
      toast(err.message || "Couldn't create the report");
    } finally {
      btn.disabled = false;
      label.textContent = "Download report";
    }
  }
  $("#downloadReport").addEventListener("click", downloadReport);

  // ---------- tabs, toast, boot ----------
  $$(".tab").forEach((t) => t.addEventListener("click", () => {
    $$(".tab").forEach((x) => x.classList.toggle("is-active", x === t));
    $$(".view").forEach((v) => v.classList.toggle("is-active", v.id === "view-" + t.dataset.view));
  }));

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-on"), 2200);
  }

  function renderAll() { renderStats(); renderClients(); renderInsights(); }

  form.date.value = todayISO();
  showEmpty();
  renderAll();
  initCatalog();
})();
