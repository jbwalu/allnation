// Staff page: review offers, handle requests, schedule, inventory, people and reports.
(async function () {
  "use strict";
  var A = window.ANM;
  var area = document.getElementById("staff-area");
  if (!A.ready) { A.notConfigured(area); return; }

  var me = await A.getProfile();
  if (!me) {
    area.innerHTML = '<div class="notice">Please <a href="account.html?next=staff.html">sign in</a> with your staff account.</div>';
    return;
  }
  if (me.role !== "staff") {
    area.innerHTML = '<div class="notice">This page is for ANM staff only.</div>';
    return;
  }

  var TABS = [
    ["offers", "Donation offers"], ["requests", "Client requests"], ["schedule", "Schedule"],
    ["inventory", "Inventory"], ["people", "People"], ["reports", "Reports"], ["website", "Website"]
  ];
  var current = "offers";
  area.innerHTML =
    '<div class="tabs" role="tablist" aria-label="Staff sections">' + TABS.map(function (t) {
      return '<button class="tab" role="tab" type="button" id="tab-' + t[0] + '" data-tab="' + t[0] + '" aria-controls="tab-panel">' +
        t[1] + '<span class="count" data-count="' + t[0] + '" hidden></span></button>';
    }).join("") + "</div>" +
    '<div id="tab-panel" role="tabpanel"></div>';
  var panel = document.getElementById("tab-panel");

  area.querySelector(".tabs").addEventListener("click", function (e) {
    var tab = e.target.closest(".tab");
    if (tab) show(tab.dataset.tab);
  });

  function show(name) {
    current = name;
    area.querySelectorAll(".tab").forEach(function (t) { t.setAttribute("aria-selected", String(t.dataset.tab === name)); });
    panel.setAttribute("aria-labelledby", "tab-" + name);
    panel.innerHTML = '<p class="empty-state">Loading…</p>';
    ({ offers: renderOffers, requests: renderRequests, schedule: renderSchedule,
       inventory: renderInventory, people: renderPeople, reports: renderReports, website: renderWebsite })[name]();
    refreshCounts();
  }

  async function refreshCounts() {
    var c = await Promise.all([
      A.sb.from("offers").select("id", { count: "exact", head: true }).eq("status", "submitted"),
      A.sb.from("requests").select("id", { count: "exact", head: true }).eq("status", "requested"),
      A.sb.from("profiles").select("id", { count: "exact", head: true }).eq("client_status", "pending")
    ]);
    [["offers", c[0].count], ["requests", c[1].count], ["people", c[2].count]].forEach(function (pair) {
      var el = area.querySelector('[data-count="' + pair[0] + '"]');
      el.textContent = pair[1] || "";
      el.hidden = !pair[1];
    });
  }

  function errorBox(err) { return '<p class="status-line is-error">' + A.esc(A.friendlyError(err)) + "</p>"; }
  function toLocalInput(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  function fromLocalInput(value) { return value ? new Date(value).toISOString() : null; }
  function tel(phone) { return phone ? '<a href="tel:' + A.esc(phone.replace(/\s+/g, "")) + '">' + A.esc(phone) + "</a>" : ""; }
  function mail(email) { return email ? '<a href="mailto:' + A.esc(email) + '">' + A.esc(email) + "</a>" : ""; }
  function filterSelect(id, opts, value) {
    return '<label class="field" style="max-width:260px">Show<select id="' + id + '">' + opts.map(function (o) {
      return '<option value="' + o[0] + '"' + (o[0] === value ? " selected" : "") + ">" + o[1] + "</option>";
    }).join("") + "</select></label>";
  }
  async function thumbs(paths) {
    var urls = await A.photoUrls(paths);
    return urls.filter(Boolean).map(function (u) {
      return '<a href="' + A.esc(u) + '" target="_blank" rel="noopener"><img src="' + A.esc(u) + '" alt="Item photo"></a>';
    }).join("");
  }

  // Runs an update and reloads the tab, reporting any error inside the record.
  async function act(record, promise) {
    record.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
    var res = await promise;
    if (res.error) {
      var line = record.querySelector(".status-line");
      A.setStatus(line, A.friendlyError(res.error), true);
      record.querySelectorAll("button").forEach(function (b) { b.disabled = false; });
      return;
    }
    show(current);
  }

  // ---------------------------------------------------------------- Offers
  var offerFilter = "open";
  async function renderOffers() {
    var q = A.sb.from("offers").select("*, profiles(full_name,email,phone)");
    if (offerFilter === "open") q = q.in("status", ["submitted", "accepted", "scheduled"]).order("created_at", { ascending: true });
    else if (offerFilter === "submitted") q = q.eq("status", "submitted").order("created_at", { ascending: true });
    else q = q.order("created_at", { ascending: false }).limit(200);
    var res = await q;
    var head = '<div class="filters">' + filterSelect("offer-filter",
      [["open", "Open offers"], ["submitted", "Waiting for review"], ["all", "All offers (latest 200)"]], offerFilter) + "</div>";
    if (res.error) { panel.innerHTML = head + errorBox(res.error); return; }
    var cards = await Promise.all(res.data.map(async function (o) {
      var d = o.profiles || {};
      var where = o.method === "collection"
        ? "<strong>Collect from:</strong> " + A.esc(o.address) + (o.postcode ? ", " + A.esc(o.postcode) : "")
        : "<strong>Donor will drop off</strong>" + (o.postcode ? " (" + A.esc(o.postcode) + ")" : "");
      var actions = "";
      if (o.status === "submitted") {
        actions = noteField(o.staff_note) +
          '<button class="btn btn-dark btn-small" data-act="offer-accept">Accept</button>' +
          '<button class="btn btn-danger btn-small" data-act="offer-decline">Decline</button>';
      } else if (o.status === "accepted" || o.status === "scheduled") {
        actions = '<label class="field">' + (o.method === "collection" ? "Collection" : "Drop-off") + ' date and time<input type="datetime-local" name="when" value="' + toLocalInput(o.scheduled_at) + '"></label>' +
          noteField(o.staff_note) +
          '<button class="btn btn-dark btn-small" data-act="offer-schedule">Save date and note</button>' +
          '<label class="field">Storage location<input name="location" placeholder="e.g. Store room A"></label>' +
          '<button class="btn btn-gold btn-small" data-act="offer-receive">Mark received: add to stock</button>' +
          '<button class="btn btn-danger btn-small" data-act="offer-decline">Decline</button>';
      }
      return '<div class="record" data-id="' + A.esc(o.id) + '"><div class="thumbs">' + await thumbs(o.photos.slice(0, 3)) + "</div>" +
        '<div class="info"><h3>' + A.esc(o.title) + " " + A.badge(o.status) + "</h3>" +
        '<p class="meta">' + A.esc(o.category) + " · " + A.esc(o.condition) + " · offered " + A.esc(A.fmtDate(o.created_at)) + "</p>" +
        (o.description ? "<p>" + A.esc(o.description) + "</p>" : "") +
        "<p><strong>Donor:</strong> " + A.esc(o.donor_name || d.full_name) + (d.email ? "" : " (no account)") + " · " + tel(o.contact_phone || d.phone) + " · " + mail(o.donor_email || d.email) + "</p>" +
        "<p>" + where + "</p>" +
        (o.preferred_dates ? "<p><strong>Available:</strong> " + A.esc(o.preferred_dates) + "</p>" : "") +
        (o.scheduled_at ? "<p><strong>Booked:</strong> " + A.esc(A.fmtDate(o.scheduled_at, true)) + "</p>" : "") +
        "</div>" +
        (actions ? '<div class="actions">' + actions + '<p class="status-line" role="status"></p></div>' : "") + "</div>";
    }));
    panel.innerHTML = head + '<div class="record-list">' + (cards.join("") || '<p class="empty-state">No offers here.</p>') + "</div>";
    document.getElementById("offer-filter").addEventListener("change", function (e) { offerFilter = e.target.value; show("offers"); });
  }

  function noteField(value) {
    return '<label class="field">Note to them <span class="hint">optional</span><input name="note" value="' + A.esc(value || "") + '"></label>';
  }

  // ---------------------------------------------------------------- Requests
  var requestFilter = "open";
  async function renderRequests() {
    var q = A.sb.from("requests").select("*, items(ref,title,photos,status,location), profiles(full_name,email,phone,postcode,household_ref,household_size)");
    if (requestFilter === "open") q = q.in("status", ["requested", "approved", "scheduled"]).order("created_at", { ascending: true });
    else if (requestFilter === "requested") q = q.eq("status", "requested").order("created_at", { ascending: true });
    else q = q.order("created_at", { ascending: false }).limit(200);
    var res = await q;
    var head = '<div class="filters">' + filterSelect("request-filter",
      [["open", "Open requests"], ["requested", "Waiting for review"], ["all", "All requests (latest 200)"]], requestFilter) + "</div>";
    if (res.error) { panel.innerHTML = head + errorBox(res.error); return; }
    var cards = await Promise.all(res.data.map(async function (r) {
      var c = r.profiles || {}, it = r.items || { photos: [] };
      var how = r.method === "delivery"
        ? "<strong>Deliver to:</strong> " + A.esc(r.delivery_address)
        : "<strong>Client will pick up</strong>";
      var actions = "";
      if (r.status === "requested") {
        actions = '<label class="field">' + (r.method === "delivery" ? "Delivery" : "Pickup") + ' date and time <span class="hint">optional now</span><input type="datetime-local" name="when"></label>' +
          noteField(r.staff_note) +
          '<button class="btn btn-dark btn-small" data-act="request-approve">Approve</button>' +
          '<button class="btn btn-danger btn-small" data-act="request-decline">Decline</button>';
      } else if (r.status === "approved" || r.status === "scheduled") {
        actions = '<label class="field">' + (r.method === "delivery" ? "Delivery" : "Pickup") + ' date and time<input type="datetime-local" name="when" value="' + toLocalInput(r.scheduled_at) + '"></label>' +
          noteField(r.staff_note) +
          '<button class="btn btn-dark btn-small" data-act="request-schedule">Save date and note</button>' +
          '<button class="btn btn-gold btn-small" data-act="request-complete">Mark completed: item given</button>' +
          '<button class="btn btn-danger btn-small" data-act="request-cancel">Cancel</button>';
      }
      return '<div class="record" data-id="' + A.esc(r.id) + '"><div class="thumbs">' + await thumbs(it.photos.slice(0, 1)) + "</div>" +
        '<div class="info"><h3>' + A.esc(it.title) + " " + A.badge(r.status) + "</h3>" +
        '<p class="meta">Ref ' + A.esc(it.ref) + (it.location ? " · " + A.esc(it.location) : "") + " · requested " + A.esc(A.fmtDate(r.created_at)) + "</p>" +
        "<p><strong>Client:</strong> " + A.esc(c.full_name) + " (" + A.esc(c.household_ref || "no ref") + (c.household_size ? ", " + A.esc(c.household_size) + " people" : "") + ") · " + tel(c.phone) + " · " + mail(c.email) + "</p>" +
        "<p>" + how + "</p>" +
        "<p><strong>Prefers:</strong> " + A.esc(A.fmtDate(r.preferred_date)) + ", " + A.esc((r.preferred_time || "").toLowerCase()) + "</p>" +
        (r.note ? "<p><strong>Client note:</strong> " + A.esc(r.note) + "</p>" : "") +
        (r.scheduled_at ? "<p><strong>Booked:</strong> " + A.esc(A.fmtDate(r.scheduled_at, true)) + "</p>" : "") +
        "</div>" +
        (actions ? '<div class="actions">' + actions + '<p class="status-line" role="status"></p></div>' : "") + "</div>";
    }));
    panel.innerHTML = head + '<div class="record-list">' + (cards.join("") || '<p class="empty-state">No requests here.</p>') + "</div>";
    document.getElementById("request-filter").addEventListener("change", function (e) { requestFilter = e.target.value; show("requests"); });
  }

  // Buttons inside offer and request records.
  panel.addEventListener("click", function (e) {
    var button = e.target.closest("[data-act]");
    if (!button) return;
    var record = button.closest(".record");
    var id = record.dataset.id;
    var get = function (name) { var el = record.querySelector('[name="' + name + '"]'); return el ? el.value.trim() : ""; };
    var note = get("note") || null;
    var when = fromLocalInput(get("when"));
    var line = record.querySelector(".status-line");
    switch (button.dataset.act) {
      case "offer-accept":
        return act(record, A.sb.from("offers").update({ status: "accepted", staff_note: note }).eq("id", id));
      case "offer-decline":
        if (!confirm("Decline this offer?")) return;
        return act(record, A.sb.from("offers").update({ status: "declined", staff_note: note }).eq("id", id));
      case "offer-schedule":
        if (!when) return A.setStatus(line, "Choose a date and time first.", true);
        return act(record, A.sb.from("offers").update({ status: "scheduled", scheduled_at: when, staff_note: note }).eq("id", id));
      case "offer-receive":
        return act(record, A.sb.rpc("receive_offer", { p_offer: id, p_location: get("location") || null }));
      case "request-approve":
        return act(record, A.sb.from("requests").update({ status: when ? "scheduled" : "approved", scheduled_at: when, staff_note: note }).eq("id", id));
      case "request-decline":
        if (!confirm("Decline this request?")) return;
        return act(record, A.sb.from("requests").update({ status: "declined", staff_note: note }).eq("id", id));
      case "request-schedule":
        if (!when) return A.setStatus(line, "Choose a date and time first.", true);
        return act(record, A.sb.from("requests").update({ status: "scheduled", scheduled_at: when, staff_note: note }).eq("id", id));
      case "request-complete":
        if (!confirm("Mark this item as given to the client?")) return;
        return act(record, A.sb.from("requests").update({ status: "completed" }).eq("id", id));
      case "request-cancel":
        if (!confirm("Cancel this request? The item goes back into the catalogue.")) return;
        return act(record, A.sb.from("requests").update({ status: "cancelled", staff_note: note }).eq("id", id));
      case "person-approve":
        return act(record, A.sb.from("profiles").update({ client_status: "approved" }).eq("id", id));
      case "person-decline":
        if (!confirm("Decline this person's request to receive items?")) return;
        return act(record, A.sb.from("profiles").update({ client_status: "declined" }).eq("id", id));
      case "person-role":
        var makeStaff = button.dataset.role === "staff";
        if (!confirm(makeStaff ? "Give this person full staff access?" : "Remove staff access from this person?")) return;
        return act(record, A.sb.from("profiles").update({ role: makeStaff ? "staff" : "member" }).eq("id", id));
      case "item-save":
        return act(record, A.sb.from("items").update({ location: get("location") || null }).eq("id", id));
      case "item-remove":
        if (!confirm("Remove this item from stock (damaged, recycled or thrown away)?")) return;
        return act(record, A.sb.from("items").update({ status: "disposed" }).eq("id", id));
      case "item-restore":
        return act(record, A.sb.from("items").update({ status: "available" }).eq("id", id));
    }
  });

  // ---------------------------------------------------------------- Schedule
  async function renderSchedule() {
    var res = await Promise.all([
      A.sb.from("offers").select("id,title,method,address,postcode,contact_phone,donor_name,scheduled_at,status,profiles(full_name,phone)")
        .eq("status", "scheduled").not("scheduled_at", "is", null),
      A.sb.from("requests").select("id,method,delivery_address,scheduled_at,status,items(ref,title,location),profiles(full_name,phone,household_ref)")
        .in("status", ["approved", "scheduled"]),
      A.sb.from("offers").select("id", { count: "exact", head: true }).eq("status", "accepted")
    ]);
    if (res[0].error || res[1].error) { panel.innerHTML = errorBox(res[0].error || res[1].error); return; }
    var events = [];
    res[0].data.forEach(function (o) {
      var d = o.profiles || {};
      events.push({ at: o.scheduled_at, kind: o.method === "collection" ? "Collect from donor" : "Donor drop-off",
        who: o.donor_name || d.full_name, phone: o.contact_phone || d.phone,
        where: o.method === "collection" ? o.address + (o.postcode ? ", " + o.postcode : "") : "NCM House", what: o.title });
    });
    var unscheduled = 0;
    res[1].data.forEach(function (r) {
      if (!r.scheduled_at) { unscheduled++; return; }
      var c = r.profiles || {}, it = r.items || {};
      events.push({ at: r.scheduled_at, kind: r.method === "delivery" ? "Deliver to client" : "Client pickup",
        who: c.full_name + (c.household_ref ? " (" + c.household_ref + ")" : ""), phone: c.phone,
        where: r.method === "delivery" ? r.delivery_address : "NCM House", what: it.title + " · " + it.ref + (it.location ? " · " + it.location : "") });
    });
    events.sort(function (a, b) { return a.at < b.at ? -1 : 1; });
    var startToday = new Date(); startToday.setHours(0, 0, 0, 0);
    var groups = {};
    events.forEach(function (ev) {
      var key = new Date(ev.at) < startToday ? "Overdue: still open" : A.fmtDate(ev.at);
      (groups[key] = groups[key] || []).push(ev);
    });
    var waiting = (res[2].count || 0) + unscheduled;
    var html = waiting ? '<div class="notice is-warn" style="margin-bottom:20px">' + waiting + " accepted offer(s) or approved request(s) still need a date. See the Donation offers and Client requests tabs.</div>" : "";
    var keys = Object.keys(groups);
    if (!keys.length) html += '<p class="empty-state">Nothing booked yet.</p>';
    keys.forEach(function (k) {
      html += '<div class="day-group"><h3>' + A.esc(k) + '</h3><div class="table-wrap"><table class="data"><thead><tr><th>Time</th><th>Job</th><th>Who</th><th>Phone</th><th>Where</th><th>Item</th></tr></thead><tbody>' +
        groups[k].map(function (ev) {
          return "<tr><td>" + A.esc(new Date(ev.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })) +
            (k.indexOf("Overdue") === 0 ? "<br>" + A.esc(A.fmtDate(ev.at)) : "") + "</td><td>" + A.esc(ev.kind) + "</td><td>" + A.esc(ev.who) +
            "</td><td>" + tel(ev.phone) + "</td><td>" + A.esc(ev.where) + "</td><td>" + A.esc(ev.what) + "</td></tr>";
        }).join("") + "</tbody></table></div></div>";
    });
    panel.innerHTML = html;
  }

  // ---------------------------------------------------------------- Inventory
  var invFilter = "available";
  var invRows = [];
  async function renderInventory() {
    var q = A.sb.from("items").select("*").order("created_at", { ascending: false });
    if (invFilter !== "all") q = q.eq("status", invFilter);
    var res = await q.limit(1000);
    if (res.error) { panel.innerHTML = errorBox(res.error); return; }
    invRows = res.data;
    panel.innerHTML =
      '<div class="filters">' + filterSelect("inv-filter",
        [["available", "In stock"], ["reserved", "Reserved"], ["given", "Given out"], ["disposed", "Removed"], ["all", "All items"]], invFilter) +
        '<label class="field">Search<input id="inv-search" type="search" placeholder="Ref, item or location"></label>' +
        '<button class="btn btn-outline-dark btn-small" type="button" id="inv-export">Download CSV</button>' +
        '<button class="btn btn-dark btn-small" type="button" id="inv-add">Add an item</button></div>' +
      '<div id="inv-add-area"></div><div id="inv-table"></div>';
    document.getElementById("inv-filter").addEventListener("change", function (e) { invFilter = e.target.value; show("inventory"); });
    document.getElementById("inv-search").addEventListener("input", drawInventory);
    document.getElementById("inv-export").addEventListener("click", exportCsv);
    document.getElementById("inv-add").addEventListener("click", addItemForm);
    drawInventory();
  }

  function visibleRows() {
    var t = (document.getElementById("inv-search") || { value: "" }).value.trim().toLowerCase();
    return invRows.filter(function (i) { return !t || (i.ref + " " + i.title + " " + (i.location || "")).toLowerCase().indexOf(t) !== -1; });
  }

  function drawInventory() {
    var rows = visibleRows();
    document.getElementById("inv-table").innerHTML = rows.length
      ? '<p class="meta" style="margin-bottom:8px">' + rows.length + " item(s)</p>" +
        '<div class="table-wrap"><table class="data"><thead><tr><th>Ref</th><th>Item</th><th>Category</th><th>Condition</th><th>Status</th><th>Location</th><th>Added</th><th>Given</th><th></th></tr></thead><tbody>' +
        rows.map(function (i) {
          return '<tr class="record" data-id="' + A.esc(i.id) + '"><td>' + A.esc(i.ref) + "</td><td>" + A.esc(i.title) + "</td><td>" + A.esc(i.category) +
            "</td><td>" + A.esc(i.condition) + "</td><td>" + A.badge(i.status) + '</td><td><input name="location" aria-label="Location of ' + A.esc(i.ref) + '" value="' + A.esc(i.location || "") + '"></td><td>' +
            A.esc(A.fmtDate(i.created_at)) + "</td><td>" + A.esc(A.fmtDate(i.given_at)) + '</td><td style="white-space:nowrap">' +
            '<button class="btn btn-outline-dark btn-small" data-act="item-save">Save</button> ' +
            (i.status === "available" ? '<button class="btn btn-danger btn-small" data-act="item-remove">Remove</button>' : "") +
            (i.status === "disposed" ? '<button class="btn btn-outline-dark btn-small" data-act="item-restore">Restore</button>' : "") +
            '<p class="status-line" role="status"></p></td></tr>';
        }).join("") + "</tbody></table></div>"
      : '<p class="empty-state">No items here.</p>';
  }

  function exportCsv() {
    var cols = ["ref", "title", "category", "condition", "status", "location", "created_at", "given_at"];
    var csv = [cols.join(",")].concat(visibleRows().map(function (i) {
      return cols.map(function (c) { return '"' + String(i[c] == null ? "" : i[c]).replace(/"/g, '""') + '"'; }).join(",");
    })).join("\r\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "anm-inventory-" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
  }

  function addItemForm() {
    var box = document.getElementById("inv-add-area");
    box.innerHTML = '<div class="panel"><h3 style="margin-bottom:14px">Add an item that came in directly</h3><form class="form" id="add-item" novalidate><div class="row">' +
      '<label class="field">Item<input name="title" maxlength="120"></label>' +
      '<label class="field">Category<select name="category"><option value="">Choose…</option>' + A.options(A.CATEGORIES) + "</select></label>" +
      '<label class="field">Condition<select name="condition"><option value="">Choose…</option>' + A.options(A.CONDITIONS) + "</select></label></div><div class=\"row\">" +
      '<label class="field">Storage location<input name="location"></label>' +
      '<label class="field">Photos <span class="hint">optional, up to 6</span><input name="photos" type="file" accept="image/*" multiple></label></div>' +
      '<label class="field">Description<textarea name="description" rows="2"></textarea></label>' +
      '<div class="form-actions"><button class="btn btn-dark" type="submit">Add to stock</button><p class="status-line" role="status"></p></div></form></div>';
    var form = document.getElementById("add-item");
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = form.elements, status = form.querySelector(".status-line");
      if (!f.title.value.trim() || !f.category.value || !f.condition.value) { A.setStatus(status, "Please fill in the item, category and condition.", true); return; }
      var files = Array.prototype.slice.call(f.photos.files, 0, 6);
      form.querySelector("button").disabled = true;
      try {
        var paths = files.length ? await A.uploadPhotos(files) : [];
        var res = await A.sb.from("items").insert({
          title: f.title.value.trim(), category: f.category.value, condition: f.condition.value,
          location: f.location.value.trim() || null, description: f.description.value.trim() || null, photos: paths
        });
        if (res.error) throw res.error;
        show("inventory");
      } catch (err) {
        A.setStatus(status, A.friendlyError(err), true);
        form.querySelector("button").disabled = false;
      }
    });
  }

  // ---------------------------------------------------------------- People
  var HOUSING_LABELS = { hotel: "Hotel or hostel", temporary: "Temporary housing", new_home: "Moving into a new home",
    settled: "Own home, lacks basics", other: "Something else" };
  var NEED_LABELS = { beds: "Beds and bedding", furniture: "Furniture", kitchen: "Kitchen items", appliances: "Appliances",
    clothing: "Clothes and shoes", baby: "Baby and children's items", towels: "Towels and curtains", other: "Something else" };
  function appDetails(p) {
    if (!p.applied_at && !p.adults) return "";
    function row(label, value, wide) {
      return value ? '<div' + (wide ? ' class="wide"' : "") + "><dt>" + label + "</dt><dd>" + A.esc(value) + "</dd></div>" : "";
    }
    var arrived = p.arrived_on ? new Date(p.arrived_on + "T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : "";
    return '<dl class="app-details">' +
      row("Household", (p.adults || 0) + " adult" + (p.adults === 1 ? "" : "s") + ", " + (p.children || 0) + " child" + (p.children === 1 ? "" : "ren") +
        (p.children_ages ? " (ages " + p.children_ages + ")" : "")) +
      row("Living now", HOUSING_LABELS[p.housing] || "") +
      row("Moving date", p.moving_on ? A.fmtDate(p.moving_on) : "") +
      row("Arrived in NI", arrived) +
      row("Language", (p.language || "") + (p.interpreter ? (p.language ? ", " : "") + "would like an interpreter" : "")) +
      row("Referred by", [p.referral_org, p.referral_contact].filter(Boolean).join(" · ")) +
      row("Address", p.address, true) +
      row("Needs", (p.needs || []).map(function (n) { return NEED_LABELS[n] || n; }).join(", "), true) +
      row("Notes", p.needs_note, true) +
      row("Applied", p.applied_at ? A.fmtDate(p.applied_at, true) + (p.privacy_consent_at ? " · agreed to privacy notice" : "") : "") +
      "</dl>";
  }

  async function renderPeople() {
    var res = await A.sb.from("profiles").select("*").not("email", "is", null).order("created_at", { ascending: false }).limit(1000);
    if (res.error) { panel.innerHTML = errorBox(res.error); return; }
    var pending = res.data.filter(function (p) { return p.client_status === "pending"; });
    panel.innerHTML =
      "<h2>Waiting for approval</h2>" + '<div class="record-list" style="margin-bottom:32px">' +
      (pending.map(function (p) {
        return '<div class="record" data-id="' + A.esc(p.id) + '"><div class="info"><h3>' + A.esc(p.full_name) + " " + A.badge(p.client_status) + "</h3>" +
          "<p>" + mail(p.email) + " · " + tel(p.phone) + "</p>" +
          '<p class="meta">Household of ' + A.esc(p.household_size || "?") + " · " + A.esc(p.postcode || "no postcode") + " · registered " + A.esc(A.fmtDate(p.created_at)) + "</p>" +
          appDetails(p) + "</div>" +
          '<div class="actions"><button class="btn btn-dark btn-small" data-act="person-approve">Approve</button>' +
          '<button class="btn btn-danger btn-small" data-act="person-decline">Decline</button><p class="status-line" role="status"></p></div></div>';
      }).join("") || '<p class="empty-state">Nobody is waiting.</p>') + "</div>" +
      "<h2>All accounts</h2>" +
      '<label class="field" style="max-width:320px;margin-bottom:12px">Search<input id="people-search" type="search" placeholder="Name, email or household ref"></label>' +
      '<div class="table-wrap"><table class="data"><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Postcode</th><th>Receiving items</th><th>Household</th><th>Role</th><th></th></tr></thead><tbody id="people-rows">' +
      res.data.map(function (p) {
        var self = p.id === me.id;
        return '<tr class="record" data-id="' + A.esc(p.id) + '" data-text="' + A.esc((p.full_name + " " + (p.email || "") + " " + (p.household_ref || "")).toLowerCase()) + '"><td>' + A.esc(p.full_name) +
          (appDetails(p) ? '<details class="app-more"><summary>Application</summary>' + appDetails(p) + "</details>" : "") + "</td><td>" + mail(p.email) + "</td><td>" + tel(p.phone) +
          "</td><td>" + A.esc(p.postcode || "") + "</td><td>" + A.badge(p.client_status) + "</td><td>" + A.esc(p.household_ref || "") +
          (p.household_size ? " (" + A.esc(p.household_size) + ")" : "") + "</td><td>" + (p.role === "staff" ? "Staff" : "Member") + "</td><td>" +
          (self ? "" : p.role === "staff"
            ? '<button class="btn btn-danger btn-small" data-act="person-role" data-role="member">Remove staff</button>'
            : '<button class="btn btn-outline-dark btn-small" data-act="person-role" data-role="staff">Make staff</button>') +
          (p.client_status === "declined" || p.client_status === "none" ? ' <button class="btn btn-outline-dark btn-small" data-act="person-approve">Approve to receive</button>' : "") +
          '<p class="status-line" role="status"></p></td></tr>';
      }).join("") + "</tbody></table></div>";
    document.getElementById("people-search").addEventListener("input", function (e) {
      var t = e.target.value.trim().toLowerCase();
      document.querySelectorAll("#people-rows tr").forEach(function (tr) { tr.hidden = t && tr.dataset.text.indexOf(t) === -1; });
    });
  }

  // ---------------------------------------------------------------- Reports
  async function renderReports() {
    var res = await Promise.all([
      A.sb.from("items").select("category,status,created_at,given_at").limit(10000),
      A.sb.from("offers").select("status,created_at").limit(10000),
      A.sb.from("profiles").select("client_status,household_size").eq("client_status", "approved").limit(10000)
    ]);
    if (res[0].error) { panel.innerHTML = errorBox(res[0].error); return; }
    var items = res[0].data, offers = res[1].data || [], clients = res[2].data || [];
    var now = new Date();
    var monthKey = function (d) { return d.slice(0, 7); };
    var thisMonth = now.toISOString().slice(0, 7);
    var count = function (list, fn) { return list.filter(fn).length; };

    var months = [];
    for (var m = 11; m >= 0; m--) {
      var d = new Date(now.getFullYear(), now.getMonth() - m, 1);
      months.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
    }
    var yearAgo = months[0];
    panel.innerHTML =
      '<div class="stat-row">' +
        stat(count(items, function (i) { return i.status === "available"; }), "In stock now") +
        stat(count(items, function (i) { return i.status === "reserved"; }), "Reserved for clients") +
        stat(count(items, function (i) { return monthKey(i.created_at) === thisMonth; }), "Received this month") +
        stat(count(items, function (i) { return i.given_at && monthKey(i.given_at) === thisMonth; }), "Given out this month") +
        stat(clients.length, "Approved households") +
        stat(clients.reduce(function (s, c) { return s + (c.household_size || 0); }, 0), "People in those households") +
      "</div>" +
      '<div class="two-col"><div><h2>Last 12 months</h2><div class="table-wrap"><table class="data"><thead><tr><th>Month</th><th class="num">Offers</th><th class="num">Items received</th><th class="num">Items given out</th></tr></thead><tbody>' +
      months.slice().reverse().map(function (mk) {
        var label = new Date(mk + "-01T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
        return "<tr><td>" + label + '</td><td class="num">' + count(offers, function (o) { return monthKey(o.created_at) === mk; }) +
          '</td><td class="num">' + count(items, function (i) { return monthKey(i.created_at) === mk; }) +
          '</td><td class="num">' + count(items, function (i) { return i.given_at && monthKey(i.given_at) === mk; }) + "</td></tr>";
      }).join("") + "</tbody></table></div></div>" +
      '<div><h2>By category</h2><div class="table-wrap"><table class="data"><thead><tr><th>Category</th><th class="num">In stock</th><th class="num">Given out (12 months)</th></tr></thead><tbody>' +
      A.CATEGORIES.map(function (c) {
        return "<tr><td>" + A.esc(c) + '</td><td class="num">' + count(items, function (i) { return i.category === c && i.status === "available"; }) +
          '</td><td class="num">' + count(items, function (i) { return i.category === c && i.given_at && monthKey(i.given_at) >= yearAgo; }) + "</td></tr>";
      }).join("") + "</tbody></table></div></div></div>";
  }

  function stat(n, label) { return '<div class="stat"><div class="n">' + n + '</div><div class="l">' + A.esc(label) + "</div></div>"; }

  // ---------------------------------------------------------------- Website
  var STANDARD_HERO = "images/photo-community-1600.jpg";

  async function renderWebsite(note) {
    var res = await A.sb.from("app_settings").select("value").eq("key", "hero_photo").maybeSingle();
    if (res.error) { panel.innerHTML = errorBox(res.error); return; }
    var current = (res.data && res.data.value) || "";
    var url = A.heroUrl(current);
    panel.innerHTML =
      '<div class="panel"><h2>Home page top photo</h2>' +
      '<p class="hint-text">This photo sits behind the heading at the top of the home page. Use a wide (landscape) photo. ' +
      'The left side is covered by the heading, so a photo with the people towards the right works best. ' +
      'Only use photos where the people shown have agreed to be on the website.</p>' +
      '<figure class="hero-preview"><img src="' + A.esc(url || STANDARD_HERO) + '" alt="Current home page top photo"><figcaption>' +
      (url ? "Now showing: your uploaded photo." : "Now showing: the standard photo.") + "</figcaption></figure>" +
      '<form class="form" id="hero-form" novalidate>' +
      '<label class="field">New photo <span class="hint">JPEG, PNG or WebP. It is resized for the web before upload.</span>' +
      '<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required></label>' +
      '<div class="form-actions"><button class="btn btn-dark" type="submit">Upload and use this photo</button>' +
      (url ? '<button class="btn btn-outline-dark" type="button" id="hero-reset">Go back to the standard photo</button>' : "") +
      '</div><p class="status-line" role="status" aria-live="polite"></p></form></div>';

    var form = document.getElementById("hero-form");
    var status = form.querySelector(".status-line");
    if (note) A.setStatus(status, note);

    async function useHero(path) {
      var upd = await A.sb.from("app_settings").update({ value: path }).eq("key", "hero_photo");
      if (upd.error) throw upd.error;
      if (current) await A.sb.storage.from("site").remove([current]);
    }

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var file = form.elements.photo.files[0];
      if (!file) { A.setStatus(status, "Please choose a photo.", true); return; }
      var buttons = form.querySelectorAll("button");
      buttons.forEach(function (b) { b.disabled = true; });
      A.setStatus(status, "Uploading…");
      var path = null;
      try {
        var blob = await A.resizeImage(file, 2000);
        path = "hero/" + crypto.randomUUID() + ".jpg";
        var up = await A.sb.storage.from("site").upload(path, blob, { contentType: "image/jpeg" });
        if (up.error) { path = null; throw up.error; }
        await useHero(path);
        renderWebsite("Saved. The home page now shows this photo.");
      } catch (err) {
        if (path) await A.sb.storage.from("site").remove([path]);
        A.setStatus(status, A.friendlyError(err), true);
        buttons.forEach(function (b) { b.disabled = false; });
      }
    });

    var reset = document.getElementById("hero-reset");
    if (reset) reset.addEventListener("click", async function () {
      reset.disabled = true;
      try { await useHero(""); renderWebsite("Saved. The home page now shows the standard photo."); }
      catch (err) { A.setStatus(status, A.friendlyError(err), true); reset.disabled = false; }
    });
  }

  show("offers");
})();
