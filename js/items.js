// Catalogue of available items, and the request form for approved clients.
(async function () {
  "use strict";
  var A = window.ANM;
  var area = document.getElementById("catalogue");
  var intro = document.getElementById("client-intro");
  if (!A.ready) { A.notConfigured(area); return; }

  var items = [];
  var profile = await A.getProfile();
  var settings = {};
  var sres = await A.sb.from("app_settings").select("key,value");
  (sres.data || []).forEach(function (r) { settings[r.key] = r.value; });

  function introHtml() {
    if (!profile) {
      return 'To request items, <a href="apply.html">apply for household items</a>. Already approved? <a href="account.html?next=items.html">Sign in</a>.';
    }
    if (profile.client_status === "approved") {
      return "Choose an item to see more photos and request it. You can have up to " +
        A.esc(settings.max_open_requests || 3) + " open requests at a time.";
    }
    if (profile.role === "staff") {
      return 'You are signed in as ANM staff. Clients request items here; you can manage requests on the <a href="staff.html">Staff page</a>.';
    }
    if (profile.client_status === "pending") {
      return "Thank you for applying. ANM will confirm your household soon; then you can request items here.";
    }
    return 'To request items, <a href="apply.html">apply for household items</a>. ANM will confirm your household.';
  }
  intro.innerHTML = introHtml();

  area.innerHTML =
    '<div class="filters">' +
      '<label class="field">Search<input id="q" type="search" placeholder="e.g. wardrobe, coat"></label>' +
      '<label class="field">Category<select id="cat"><option value="">All categories</option>' + A.options(A.CATEGORIES) + '</select></label>' +
    '</div>' +
    '<p class="meta" id="count" role="status" aria-live="polite"></p>' +
    '<div class="item-grid" id="grid"></div>';

  var grid = document.getElementById("grid");
  var q = document.getElementById("q");
  var cat = document.getElementById("cat");

  async function load() {
    var res = await A.sb.from("items")
      .select("id,ref,title,category,condition,description,photos,created_at")
      .eq("status", "available").order("created_at", { ascending: false });
    if (res.error) { grid.innerHTML = '<p class="status-line is-error">' + A.esc(A.friendlyError(res.error)) + "</p>"; return; }
    items = res.data;
    await A.photoUrls(items.map(function (i) { return i.photos[0]; }).filter(Boolean));
    render();
  }

  async function render() {
    var text = q.value.trim().toLowerCase();
    var shown = items.filter(function (i) {
      return (!cat.value || i.category === cat.value) &&
        (!text || (i.title + " " + (i.description || "")).toLowerCase().indexOf(text) !== -1);
    });
    document.getElementById("count").textContent = shown.length + (shown.length === 1 ? " item available" : " items available");
    if (!shown.length) {
      grid.innerHTML = '<p class="empty-state">Nothing matches right now. New items arrive every week, so please check back.</p>';
      return;
    }
    var urls = await A.photoUrls(shown.map(function (i) { return i.photos[0]; }));
    grid.innerHTML = shown.map(function (i, n) {
      var img = urls[n]
        ? '<img class="thumb" src="' + A.esc(urls[n]) + '" alt="" loading="lazy">'
        : '<div class="thumb empty">No photo</div>';
      return '<button type="button" class="item-card" data-id="' + A.esc(i.id) + '">' + img +
        '<div class="body"><h3>' + A.esc(i.title) + '</h3><p class="meta">' + A.esc(i.category) + " · " + A.esc(i.condition) +
        '</p><p class="meta">Ref ' + A.esc(i.ref) + "</p></div></button>";
    }).join("");
  }

  q.addEventListener("input", render);
  cat.addEventListener("change", render);
  grid.addEventListener("click", function (e) {
    var card = e.target.closest(".item-card");
    if (card) openItem(card.dataset.id);
  });

  var dialog = document.getElementById("item-dialog");
  var dialogBody = document.getElementById("item-dialog-body");
  dialog.querySelector(".dialog-close").addEventListener("click", function () { dialog.close(); });

  async function openItem(id) {
    var item = items.find(function (i) { return i.id === id; });
    if (!item) return;
    var urls = await A.photoUrls(item.photos);
    var canRequest = profile && (profile.client_status === "approved");
    dialogBody.innerHTML =
      '<div class="gallery">' + urls.filter(Boolean).map(function (u, n) {
        return '<img src="' + A.esc(u) + '" alt="' + A.esc(item.title) + " photo " + (n + 1) + '">';
      }).join("") + "</div>" +
      '<div><h2 id="item-dialog-title">' + A.esc(item.title) + '</h2><p class="meta">' + A.esc(item.category) + " · " +
        A.esc(item.condition) + " · Ref " + A.esc(item.ref) + "</p></div>" +
      (item.description ? "<p>" + A.esc(item.description) + "</p>" : "") +
      (canRequest ? requestForm() : '<div class="notice">' + introHtml() + "</div>");
    dialog.showModal();
    var form = dialogBody.querySelector("form");
    if (form) wireRequestForm(form, item);
  }

  function requestForm() {
    var tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
    return '<form class="form" novalidate>' +
      "<h3>Request this item</h3>" +
      '<fieldset class="choice"><legend>How would you like to get it?</legend>' +
        '<label><input type="radio" name="method" value="pickup" checked> I will pick it up from NCM House, 218 York Street</label>' +
        '<label><input type="radio" name="method" value="delivery"> Please deliver it (' + A.esc(settings.delivery_area || "Belfast area") + ")</label>" +
      "</fieldset>" +
      '<label class="field" data-delivery hidden>Delivery address<textarea name="delivery_address" rows="2" autocomplete="street-address"></textarea></label>' +
      '<div class="row">' +
        '<label class="field">Preferred date<input type="date" name="preferred_date" min="' + tomorrow + '" required></label>' +
        '<label class="field">Preferred time<select name="preferred_time"><option>Morning</option><option>Afternoon</option><option>Evening</option></select></label>' +
      "</div>" +
      '<label class="field">Anything we should know? <span class="hint">Optional. e.g. stairs, best phone time</span><textarea name="note" rows="2" maxlength="1000"></textarea></label>' +
      '<div class="form-actions"><button class="btn btn-dark" type="submit">Send request</button><p class="status-line" role="status" aria-live="polite"></p></div>' +
      "</form>";
  }

  function wireRequestForm(form, item) {
    var status = form.querySelector(".status-line");
    var delivery = form.querySelector("[data-delivery]");
    form.addEventListener("change", function (e) {
      if (e.target.name === "method") delivery.hidden = e.target.value !== "delivery";
    });
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = form.elements;
      var method = form.querySelector('input[name="method"]:checked').value;
      if (!f.preferred_date.value) { A.setStatus(status, "Please choose a preferred date.", true); return; }
      if (method === "delivery" && !f.delivery_address.value.trim()) { A.setStatus(status, "Please give the delivery address.", true); return; }
      var button = form.querySelector("button[type=submit]");
      button.disabled = true;
      var res = await A.sb.from("requests").insert({
        item_id: item.id, method: method,
        delivery_address: method === "delivery" ? f.delivery_address.value.trim() : null,
        preferred_date: f.preferred_date.value, preferred_time: f.preferred_time.value,
        note: f.note.value.trim() || null
      });
      if (res.error) { A.setStatus(status, A.friendlyError(res.error), true); button.disabled = false; return; }
      form.outerHTML = '<div class="notice"><strong>Request sent.</strong> ANM will confirm a ' +
        (method === "delivery" ? "delivery" : "pickup") + ' time with you. You can follow it under <a href="account.html">My account</a>.</div>';
    });
  }

  load();
})();
