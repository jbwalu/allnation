// Shared code for the donation pages: connection, sign-in state and small helpers.
(function () {
  "use strict";

  var cfg = window.ANM_CONFIG || {};
  var ready = Boolean(cfg.supabaseUrl && cfg.supabaseKey && window.supabase);
  var sb = ready ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey) : null;

  var CATEGORIES = ["Furniture", "Appliances", "Clothing", "Bedding and linen", "Kitchenware",
    "Baby and children", "Electronics", "Other"];
  var CONDITIONS = ["New", "Like new", "Good", "Fair"];

  var STATUS_LABELS = {
    submitted: "Waiting for review", accepted: "Accepted", declined: "Declined",
    scheduled: "Scheduled", received: "Received", cancelled: "Cancelled",
    requested: "Requested", approved: "Approved", completed: "Completed",
    available: "Available", reserved: "Reserved", given: "Given out", disposed: "Removed",
    none: "Donor", pending: "Waiting for approval"
  };

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtDate(value, withTime) {
    if (!value) return "";
    var d = new Date(value.length === 10 ? value + "T00:00:00" : value);
    var opts = { weekday: "short", day: "numeric", month: "short", year: "numeric" };
    if (withTime) { opts.hour = "2-digit"; opts.minute = "2-digit"; }
    return d.toLocaleString("en-GB", opts);
  }

  function badge(status) {
    return '<span class="badge badge-' + esc(status) + '">' + esc(STATUS_LABELS[status] || status) + "</span>";
  }

  function setStatus(el, message, isError) {
    if (!el) return;
    el.textContent = message || "";
    el.classList.toggle("is-error", Boolean(isError));
  }

  function friendlyError(error) {
    var msg = (error && error.message) || String(error || "Something went wrong.");
    if (/Invalid login credentials/i.test(msg)) return "That email and password do not match.";
    if (/already registered/i.test(msg)) return "There is already an account with that email. Please sign in.";
    if (/Failed to fetch|NetworkError/i.test(msg)) return "We could not reach the server. Check your connection and try again.";
    return msg;
  }

  function notConfigured(container) {
    container.innerHTML = '<div class="notice">This part of the website is not switched on yet. ' +
      'In the meantime, email <a href="mailto:anm.belfast@gmail.com">anm.belfast@gmail.com</a>.</div>';
  }

  var profileCache = null;

  async function getUser() {
    if (!sb) return null;
    var res = await sb.auth.getSession();
    var user = res.data.session ? res.data.session.user : null;
    // A temporary sign-in used to send one donation offer is not an account.
    return user && !user.is_anonymous ? user : null;
  }

  async function getProfile(force) {
    if (!sb) return null;
    if (profileCache && !force) return profileCache;
    var user = await getUser();
    if (!user) { profileCache = null; return null; }
    var res = await sb.from("profiles").select("*").eq("id", user.id).single();
    profileCache = res.data || null;
    return profileCache;
  }

  // Short-lived links to private photos, cached per page view.
  var urlCache = {};
  async function photoUrls(paths) {
    var missing = paths.filter(function (p) { return p && !urlCache[p]; });
    if (sb && missing.length) {
      var res = await sb.storage.from("photos").createSignedUrls(missing, 3600);
      (res.data || []).forEach(function (row) { if (row.signedUrl) urlCache[row.path] = row.signedUrl; });
    }
    return paths.map(function (p) { return urlCache[p] || ""; });
  }

  // Shrinks a phone photo to at most 1600px (or maxSize) and saves it as JPEG before upload.
  function resizeImage(file, maxSize) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var max = maxSize || 1600;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (blob) {
          blob ? resolve(blob) : reject(new Error("Could not read " + file.name + "."));
        }, "image/jpeg", 0.85);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("Could not read " + file.name + ". Please use a JPEG or PNG photo."));
      };
      img.src = url;
    });
  }

  async function uploadPhotos(files) {
    var session = (await sb.auth.getSession()).data.session;
    var user = session && session.user;
    var paths = [];
    for (var i = 0; i < files.length; i++) {
      var blob = await resizeImage(files[i]);
      var path = user.id + "/" + crypto.randomUUID() + ".jpg";
      var res = await sb.storage.from("photos").upload(path, blob, { contentType: "image/jpeg" });
      if (res.error) {
        if (paths.length) await sb.storage.from("photos").remove(paths);
        throw res.error;
      }
      paths.push(path);
    }
    return paths;
  }

  // Home page top photo: the path staff chose, as a public address, or null for the standard photo.
  var HERO_PATH = /^hero\/[A-Za-z0-9-]+\.jpg$/;
  function heroUrl(path) {
    return sb && HERO_PATH.test(path || "") ? sb.storage.from("site").getPublicUrl(path).data.publicUrl : null;
  }

  // Only plain page names are allowed as a return address after signing in.
  function safeNext(value) {
    return /^[a-z-]+\.html$/.test(value || "") ? value : null;
  }

  async function updateHeader() {
    var link = document.querySelector("[data-account-link]");
    var staffLink = document.querySelector("[data-staff-link]");
    if (!sb) return;
    var profile = await getProfile();
    if (link) link.textContent = profile ? "My account" : "Sign in";
    if (staffLink) staffLink.hidden = !(profile && profile.role === "staff");
  }

  function options(list, selected) {
    return list.map(function (v) {
      return '<option' + (v === selected ? " selected" : "") + ">" + esc(v) + "</option>";
    }).join("");
  }

  if (sb) {
    sb.auth.onAuthStateChange(function (event) {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        profileCache = null;
        setTimeout(updateHeader, 0);
      }
    });
  }
  document.addEventListener("DOMContentLoaded", updateHeader);

  window.ANM = {
    sb: sb, ready: ready, CATEGORIES: CATEGORIES, CONDITIONS: CONDITIONS, STATUS_LABELS: STATUS_LABELS,
    esc: esc, fmtDate: fmtDate, badge: badge, setStatus: setStatus, friendlyError: friendlyError,
    notConfigured: notConfigured, getUser: getUser, getProfile: getProfile, photoUrls: photoUrls,
    uploadPhotos: uploadPhotos, resizeImage: resizeImage, heroUrl: heroUrl, safeNext: safeNext, options: options
  };
})();
