// Sign in, registration, password reset, profile, and the member's own offers and requests.
(async function () {
  "use strict";
  var A = window.ANM;
  var area = document.getElementById("account-area");
  if (!A.ready) { A.notConfigured(area); return; }

  var next = A.safeNext(new URLSearchParams(location.search).get("next"));
  var recovering = false;

  A.sb.auth.onAuthStateChange(function (event) {
    if (event === "PASSWORD_RECOVERY") { recovering = true; showNewPassword(); }
  });

  function field(label, name, type, extra) {
    return '<label class="field">' + label + '<input name="' + name + '" type="' + (type || "text") + '" ' + (extra || "") + "></label>";
  }

  function showAuth(mode) {
    var signIn = mode !== "register";
    area.innerHTML =
      '<div class="tabs" role="tablist">' +
        '<button class="tab" role="tab" type="button" data-mode="signin" aria-selected="' + signIn + '">Sign in</button>' +
        '<button class="tab" role="tab" type="button" data-mode="register" aria-selected="' + !signIn + '">Create an account</button>' +
      "</div>" +
      (signIn
        ? '<form class="form" id="auth-form" novalidate style="max-width:480px">' +
            field("Email", "email", "email", 'autocomplete="email" required') +
            field("Password", "password", "password", 'autocomplete="current-password" required') +
            '<div class="form-actions"><button class="btn btn-dark" type="submit">Sign in</button>' +
            '<button class="link-button" type="button" id="forgot">Forgotten your password?</button></div>' +
            '<p class="status-line" role="status" aria-live="polite"></p></form>'
        : '<form class="form" id="auth-form" novalidate style="max-width:560px">' +
            field("Full name", "full_name", "text", 'autocomplete="name" required') +
            field("Email", "email", "email", 'autocomplete="email" required') +
            field('Password <span class="hint">At least 8 characters</span>', "password", "password", 'autocomplete="new-password" minlength="8" required') +
            '<div class="row">' + field("Phone", "phone", "tel", 'autocomplete="tel"') +
            field("Postcode", "postcode", "text", 'autocomplete="postal-code"') + "</div>" +
            '<p class="meta">We only use your details to arrange donations and deliveries. We never share them.</p>' +
            '<div class="form-actions"><button class="btn btn-dark" type="submit">Create account</button></div>' +
            '<p class="status-line" role="status" aria-live="polite"></p></form>');

    area.querySelectorAll(".tab").forEach(function (t) {
      t.addEventListener("click", function () { showAuth(t.dataset.mode); });
    });
    var form = document.getElementById("auth-form");
    var status = form.querySelector(".status-line");

    var forgot = document.getElementById("forgot");
    if (forgot) forgot.addEventListener("click", async function () {
      var email = form.elements.email.value.trim();
      if (!email) { A.setStatus(status, "Type your email above first, then choose this again.", true); return; }
      var res = await A.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      A.setStatus(status, res.error ? A.friendlyError(res.error) : "If that email has an account, we have sent a link to reset the password.", Boolean(res.error));
    });

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = form.elements;
      var email = f.email.value.trim();
      var password = f.password.value;
      if (!email || !password) { A.setStatus(status, "Please fill in your email and password.", true); return; }
      var button = form.querySelector("button[type=submit]");
      button.disabled = true;
      var res;
      if (signIn) {
        res = await A.sb.auth.signInWithPassword({ email: email, password: password });
      } else {
        if (!f.full_name.value.trim()) { A.setStatus(status, "Please give your name.", true); button.disabled = false; return; }
        if (password.length < 8) { A.setStatus(status, "Please use a password of at least 8 characters.", true); button.disabled = false; return; }
        res = await A.sb.auth.signUp({
          email: email, password: password,
          options: {
            emailRedirectTo: location.origin + location.pathname,
            data: { full_name: f.full_name.value.trim(), phone: f.phone.value.trim() || null, postcode: f.postcode.value.trim() || null }
          }
        });
      }
      button.disabled = false;
      if (res.error) { A.setStatus(status, A.friendlyError(res.error), true); return; }
      if (!res.data.session) {
        A.setStatus(status, "Almost done: we have sent you an email. Open the link in it to confirm your account, then sign in.");
        return;
      }
      if (next) { location.href = next; return; }
      showDashboard();
    });
  }

  function showNewPassword() {
    area.innerHTML =
      '<form class="form" id="pw-form" novalidate style="max-width:480px"><h2>Choose a new password</h2>' +
      field('New password <span class="hint">At least 8 characters</span>', "password", "password", 'autocomplete="new-password" minlength="8"') +
      '<div class="form-actions"><button class="btn btn-dark" type="submit">Save password</button></div>' +
      '<p class="status-line" role="status" aria-live="polite"></p></form>';
    var form = document.getElementById("pw-form");
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var status = form.querySelector(".status-line");
      var pw = form.elements.password.value;
      if (pw.length < 8) { A.setStatus(status, "Please use at least 8 characters.", true); return; }
      var res = await A.sb.auth.updateUser({ password: pw });
      if (res.error) { A.setStatus(status, A.friendlyError(res.error), true); return; }
      recovering = false;
      showDashboard();
    });
  }

  function clientBox(p) {
    if (p.client_status === "approved") {
      return '<div class="notice"><strong>You can request items.</strong> Your household reference is <strong>' + A.esc(p.household_ref) +
        '</strong>. <a href="items.html">Browse available items</a>.</div>';
    }
    if (p.client_status === "pending") {
      return '<div class="notice">You have asked to receive items. ANM will confirm your account soon, usually within a few days.</div>';
    }
    var lead = p.client_status === "declined"
      ? "Your earlier request to receive items was not approved. Please contact us if your situation has changed, or ask again below."
      : "Has your family recently arrived in Northern Ireland and needs household items? Ask ANM to set up your account to request items.";
    return '<div class="notice"><p style="margin-bottom:12px">' + lead + '</p>' +
      '<form class="form" id="apply-form" novalidate><div class="row">' +
      '<label class="field">People in your household<input name="household_size" type="number" min="1" max="30" value="' + A.esc(p.household_size || "") + '"></label>' +
      '<label class="field">Postcode<input name="postcode" value="' + A.esc(p.postcode || "") + '"></label></div>' +
      '<div class="form-actions"><button class="btn btn-gold" type="submit">Ask to receive items</button></div>' +
      '<p class="status-line" role="status" aria-live="polite"></p></form></div>';
  }

  async function showDashboard() {
    if (recovering) return;
    var p = await A.getProfile(true);
    if (!p) { showAuth("signin"); return; }

    area.innerHTML =
      '<div class="form-actions" style="justify-content:space-between;margin-bottom:24px">' +
        "<h2 style=\"margin:0\">Hello, " + A.esc(p.full_name || "friend") + "</h2>" +
        '<div class="form-actions">' + (p.role === "staff" ? '<a class="btn btn-gold btn-small" href="staff.html">Staff page</a>' : "") +
        '<button class="btn btn-outline-dark btn-small" type="button" id="sign-out">Sign out</button></div>' +
      "</div>" +
      '<div class="panel"><h3 style="margin-bottom:12px">Receiving items</h3>' + clientBox(p) + "</div>" +
      '<div class="panel"><div class="form-actions" style="justify-content:space-between;margin-bottom:14px"><h3>My requests</h3><a class="btn btn-outline-dark btn-small" href="items.html">Available items</a></div><div id="my-requests" class="record-list"><p class="empty-state">Loading…</p></div></div>' +
      '<div class="panel"><div class="form-actions" style="justify-content:space-between;margin-bottom:14px"><h3>My donation offers</h3><a class="btn btn-outline-dark btn-small" href="donate.html">Offer an item</a></div><div id="my-offers" class="record-list"><p class="empty-state">Loading…</p></div></div>' +
      '<div class="panel"><h3 style="margin-bottom:14px">My details</h3>' +
        '<form class="form" id="profile-form" novalidate><div class="row">' +
        '<label class="field">Full name<input name="full_name" autocomplete="name" value="' + A.esc(p.full_name) + '"></label>' +
        '<label class="field">Email<input value="' + A.esc(p.email) + '" disabled></label></div><div class="row">' +
        '<label class="field">Phone<input name="phone" type="tel" autocomplete="tel" value="' + A.esc(p.phone || "") + '"></label>' +
        '<label class="field">Postcode<input name="postcode" autocomplete="postal-code" value="' + A.esc(p.postcode || "") + '"></label></div>' +
        '<div class="form-actions"><button class="btn btn-dark" type="submit">Save details</button><p class="status-line" role="status" aria-live="polite"></p></div></form></div>';

    document.getElementById("sign-out").addEventListener("click", async function () {
      await A.sb.auth.signOut();
      showAuth("signin");
    });

    var profileForm = document.getElementById("profile-form");
    profileForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = profileForm.elements;
      var res = await A.sb.from("profiles").update({
        full_name: f.full_name.value.trim(), phone: f.phone.value.trim() || null, postcode: f.postcode.value.trim() || null
      }).eq("id", p.id);
      A.setStatus(profileForm.querySelector(".status-line"), res.error ? A.friendlyError(res.error) : "Saved.", Boolean(res.error));
    });

    var applyForm = document.getElementById("apply-form");
    if (applyForm) applyForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = applyForm.elements;
      var size = parseInt(f.household_size.value, 10);
      var status = applyForm.querySelector(".status-line");
      if (!(size >= 1 && size <= 30)) { A.setStatus(status, "Please say how many people are in your household.", true); return; }
      var res = await A.sb.from("profiles").update({
        client_status: "pending", household_size: size, postcode: f.postcode.value.trim() || p.postcode
      }).eq("id", p.id);
      if (res.error) { A.setStatus(status, A.friendlyError(res.error), true); return; }
      showDashboard();
    });

    loadRequests();
    loadOffers();
  }

  async function loadRequests() {
    var box = document.getElementById("my-requests");
    var me = await A.getProfile();
    var res = await A.sb.from("requests")
      .select("id,method,preferred_date,preferred_time,status,scheduled_at,staff_note,created_at,items(ref,title,photos)")
      .eq("client_id", me.id).order("created_at", { ascending: false });
    if (res.error) { box.innerHTML = '<p class="status-line is-error">' + A.esc(A.friendlyError(res.error)) + "</p>"; return; }
    if (!res.data.length) { box.innerHTML = '<p class="empty-state">You have not requested any items yet.</p>'; return; }
    var urls = await A.photoUrls(res.data.map(function (r) { return (r.items && r.items.photos[0]) || ""; }));
    box.innerHTML = res.data.map(function (r, n) {
      var open = ["requested", "approved", "scheduled"].indexOf(r.status) !== -1;
      var when = r.scheduled_at
        ? "<strong>" + (r.method === "delivery" ? "Delivery" : "Pickup") + ": " + A.esc(A.fmtDate(r.scheduled_at, true)) + "</strong>"
        : (r.method === "delivery" ? "Delivery" : "Pickup") + ", you asked for " + A.esc(A.fmtDate(r.preferred_date)) + " (" + A.esc((r.preferred_time || "").toLowerCase()) + ")";
      return '<div class="record">' +
        (urls[n] ? '<div class="thumbs"><img src="' + A.esc(urls[n]) + '" alt=""></div>' : "") +
        '<div class="info"><h3>' + A.esc(r.items ? r.items.title : "Item") + " " + A.badge(r.status) + "</h3>" +
        '<p class="meta">Ref ' + A.esc(r.items ? r.items.ref : "") + "</p><p>" + when + "</p>" +
        (r.staff_note ? '<p class="meta">Note from ANM: ' + A.esc(r.staff_note) + "</p>" : "") + "</div>" +
        (open ? '<div class="actions"><button class="btn btn-danger btn-small" type="button" data-cancel-request="' + A.esc(r.id) + '">Cancel request</button></div>' : "") +
        "</div>";
    }).join("");
  }

  async function loadOffers() {
    var box = document.getElementById("my-offers");
    var me = await A.getProfile();
    var res = await A.sb.from("offers")
      .select("id,title,category,photos,method,status,scheduled_at,staff_note,created_at")
      .eq("donor_id", me.id).order("created_at", { ascending: false });
    if (res.error) { box.innerHTML = '<p class="status-line is-error">' + A.esc(A.friendlyError(res.error)) + "</p>"; return; }
    if (!res.data.length) { box.innerHTML = '<p class="empty-state">You have not offered any items yet.</p>'; return; }
    var urls = await A.photoUrls(res.data.map(function (o) { return o.photos[0]; }));
    box.innerHTML = res.data.map(function (o, n) {
      var open = ["submitted", "accepted", "scheduled"].indexOf(o.status) !== -1;
      var label = o.method === "collection" ? "Collection" : "Drop-off";
      return '<div class="record">' +
        (urls[n] ? '<div class="thumbs"><img src="' + A.esc(urls[n]) + '" alt=""></div>' : "") +
        '<div class="info"><h3>' + A.esc(o.title) + " " + A.badge(o.status) + "</h3>" +
        '<p class="meta">' + A.esc(o.category) + " · offered " + A.esc(A.fmtDate(o.created_at)) + "</p>" +
        (o.scheduled_at ? "<p><strong>" + label + ": " + A.esc(A.fmtDate(o.scheduled_at, true)) + "</strong></p>" : "") +
        (o.staff_note ? '<p class="meta">Note from ANM: ' + A.esc(o.staff_note) + "</p>" : "") + "</div>" +
        (open ? '<div class="actions"><button class="btn btn-danger btn-small" type="button" data-cancel-offer="' + A.esc(o.id) + '">Withdraw offer</button></div>' : "") +
        "</div>";
    }).join("");
  }

  area.addEventListener("click", async function (e) {
    var reqId = e.target.getAttribute("data-cancel-request");
    var offerId = e.target.getAttribute("data-cancel-offer");
    if (!reqId && !offerId) return;
    if (!confirm(reqId ? "Cancel this request?" : "Withdraw this offer?")) return;
    e.target.disabled = true;
    var res = await A.sb.from(reqId ? "requests" : "offers").update({ status: "cancelled" }).eq("id", reqId || offerId);
    if (res.error) { alert(A.friendlyError(res.error)); e.target.disabled = false; return; }
    reqId ? loadRequests() : loadOffers();
  });

  var user = await A.getUser();
  if (recovering) return;
  if (user) showDashboard(); else showAuth(new URLSearchParams(location.search).get("mode") === "register" ? "register" : "signin");
})();
