// Connection to the website's server: accounts, records and photos.
// The pages call it as ANM.sb (see app.js), for example:
//   sb.from("items").select("id,title").eq("status", "available").order("created_at", { ascending: false })
// The server decides what each visitor may read or change.
(function () {
  "use strict";

  var listeners = [];
  var sessionPromise = null;
  var recovery = null;

  // A password reset link opens account.html?reset=<token>&email=<email>.
  (function () {
    var q = new URLSearchParams(location.search);
    if (q.get("reset") && q.get("email")) {
      recovery = { token: q.get("reset"), email: q.get("email") };
      q.delete("reset"); q.delete("email");
      var rest = q.toString();
      history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
    }
  })();

  function cookie(name) {
    var m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }

  async function ensureToken() {
    if (!cookie("XSRF-TOKEN")) await fetch("/api/auth/session", { credentials: "same-origin" });
  }

  async function call(path, body, isForm) {
    try {
      await ensureToken();
      var headers = { Accept: "application/json", "X-XSRF-TOKEN": cookie("XSRF-TOKEN") || "" };
      if (!isForm) headers["Content-Type"] = "application/json";
      var res = await fetch(path, {
        method: "POST", credentials: "same-origin", headers: headers,
        body: isForm ? body : JSON.stringify(body || {})
      });
      var json = null;
      try { json = await res.json(); } catch (e) { /* not JSON */ }
      if (json && (json.error || res.ok)) {
        if (json.error && typeof json.error === "object") return { data: null, error: json.error, count: null };
        if (!res.ok) return { data: null, error: { message: firstMessage(json) }, count: null };
        return { data: json.data === undefined ? null : json.data, error: null, count: json.count == null ? null : json.count };
      }
      if (res.status === 419) return { data: null, error: { message: "Your page has been open a long time. Please reload it and try again." } };
      if (res.status === 429) return { data: null, error: { message: "Too many tries. Please wait a few minutes and try again." } };
      return { data: null, error: { message: json ? firstMessage(json) : "Something went wrong on our side. Please try again." } };
    } catch (err) {
      return { data: null, error: { message: "Failed to fetch" }, count: null };
    }
  }

  // Laravel form errors: { message, errors: { field: [text] } }
  function firstMessage(json) {
    if (json && json.errors) {
      for (var k in json.errors) if (json.errors[k] && json.errors[k][0]) return json.errors[k][0];
    }
    return (json && json.message) || "Something went wrong.";
  }

  function emit(event, session) {
    listeners.slice().forEach(function (fn) { try { fn(event, session); } catch (e) { console.error(e); } });
  }

  async function setSession(result, event) {
    if (result.error) return result;
    var session = result.data ? result.data.session : null;
    sessionPromise = Promise.resolve({ data: { session: session }, error: null });
    emit(event, session);
    return { data: { session: session, user: session ? session.user : null }, error: null };
  }

  var auth = {
    getSession: function () {
      if (!sessionPromise) {
        sessionPromise = fetch("/api/auth/session", { credentials: "same-origin", headers: { Accept: "application/json" } })
          .then(function (r) { return r.json(); })
          .then(function (j) { return { data: { session: j.data.session }, error: null }; })
          .catch(function () { sessionPromise = null; return { data: { session: null }, error: { message: "Failed to fetch" } }; });
      }
      return sessionPromise;
    },
    onAuthStateChange: function (fn) {
      listeners.push(fn);
      if (recovery) Promise.resolve().then(function () { fn("PASSWORD_RECOVERY", null); });
      return { data: { subscription: { unsubscribe: function () {
        listeners = listeners.filter(function (l) { return l !== fn; });
      } } } };
    },
    signInWithPassword: async function (c) {
      return setSession(await call("/api/auth/signin", { email: c.email, password: c.password }), "SIGNED_IN");
    },
    signUp: async function (c) {
      var data = (c.options && c.options.data) || {};
      return setSession(await call("/api/auth/signup", { email: c.email, password: c.password, data: data }), "SIGNED_IN");
    },
    signInAnonymously: async function () {
      return setSession(await call("/api/auth/anonymous", {}), "SIGNED_IN");
    },
    signOut: async function () {
      var r = await setSession(await call("/api/auth/signout", {}), "SIGNED_OUT");
      return { error: r.error };
    },
    resetPasswordForEmail: async function (email) {
      return call("/api/auth/recover", { email: email });
    },
    updateUser: async function (attrs) {
      var body = { password: attrs.password };
      if (recovery) { body.token = recovery.token; body.email = recovery.email; }
      var r = await setSession(await call("/api/auth/password", body), "USER_UPDATED");
      if (!r.error) recovery = null;
      return r;
    }
  };

  // ------------------------------------------------------------------ records

  function Query(table) {
    this.q = { table: table, action: "select", columns: "*", filters: [], order: [] };
  }
  Query.prototype = {
    select: function (columns, opts) {
      if (this.q.action === "select") this.q.columns = columns || "*";
      else this.q.returning = columns || "*";
      if (opts && opts.count) this.q.count = opts.count;
      if (opts && opts.head) this.q.head = true;
      return this;
    },
    insert: function (values) { this.q.action = "insert"; this.q.values = values; return this; },
    update: function (values) { this.q.action = "update"; this.q.values = values; return this; },
    delete: function () { this.q.action = "delete"; return this; },
    filter: function (column, op, value) { this.q.filters.push({ column: column, op: op, value: value === undefined ? null : value }); return this; },
    eq: function (c, v) { return this.filter(c, "eq", v); },
    neq: function (c, v) { return this.filter(c, "neq", v); },
    gt: function (c, v) { return this.filter(c, "gt", v); },
    gte: function (c, v) { return this.filter(c, "gte", v); },
    lt: function (c, v) { return this.filter(c, "lt", v); },
    lte: function (c, v) { return this.filter(c, "lte", v); },
    in: function (c, v) { return this.filter(c, "in", v); },
    is: function (c, v) { return this.filter(c, "is", v); },
    not: function (c, op, v) {
      if (op !== "is") throw new Error("Only not(column, \"is\", value) is supported.");
      return this.filter(c, "not_is", v);
    },
    order: function (column, opts) {
      this.q.order.push({ column: column, ascending: !(opts && opts.ascending === false) });
      return this;
    },
    limit: function (n) { this.q.limit = n; return this; },
    single: function () { this.q.single = "single"; return this; },
    maybeSingle: function () { this.q.single = "maybe"; return this; },
    then: function (resolve, reject) {
      var q = Object.assign({}, this.q);
      if (!q.filters.length) delete q.filters;
      if (!q.order.length) delete q.order;
      return call("/api/db", q).then(resolve, reject);
    }
  };

  // ------------------------------------------------------------------ photos

  function bucket(name) {
    return {
      upload: function (path, blob) {
        var form = new FormData();
        form.append("path", path);
        form.append("file", blob, path.split("/").pop());
        return call("/api/files/" + name + "/upload", form, true);
      },
      remove: function (paths) { return call("/api/files/" + name + "/remove", { paths: paths }); },
      createSignedUrls: function (paths, expiresIn) {
        return call("/api/files/photos/sign", { paths: paths, expiresIn: expiresIn });
      },
      createSignedUrl: async function (path, expiresIn) {
        var r = await call("/api/files/photos/sign", { paths: [path], expiresIn: expiresIn });
        var row = r.data && r.data[0];
        if (r.error || !row || !row.signedUrl) return { data: null, error: r.error || { message: "Object not found" } };
        return { data: { signedUrl: row.signedUrl }, error: null };
      },
      getPublicUrl: function (path) {
        return { data: { publicUrl: location.origin + "/files/" + name + "/" + path } };
      }
    };
  }

  window.ANM_DB = {
    auth: auth,
    from: function (table) { return new Query(table); },
    rpc: function (fn, args) { return call("/api/rpc/" + encodeURIComponent(fn), args || {}); },
    storage: { from: bucket }
  };
})();
