// contrib-admin.js — Contribution moderation console
(function () {
  'use strict';

  var loginGate = document.getElementById('login-gate');
  var consoleEl = document.getElementById('console');
  var main = document.getElementById('list-main');
  var currentTab = 'pending';
  var adminUser = null;
  var loadingList = false;

  function ensureFirebase() {
    if (window.KBContrib && window.KBContrib.ensureFirebase) { window.KBContrib.ensureFirebase(); return true; }
    if (typeof firebase === 'undefined') return false;
    if (!firebase.apps.length) firebase.initializeApp((window.KBContrib && window.KBContrib.CFG) || {});
    return true;
  }

  if (!ensureFirebase() || typeof firebase === 'undefined') {
    showLogin('Firebase SDK failed to load. Refresh the page.');
    return;
  }
  firebase.auth().onAuthStateChanged(function (user) {
    if (!user) { showLogin(); return; }
    window.KBContrib.getAdminStatus(user, function (status) {
      if (!status.isAdmin) {
        showLogin('Signed in as ' + (user.email || user.uid) + ', but no admin access. UID: ' + user.uid + '. Set users/' + user.uid + '.isAdmin=true or create admins/' + user.uid + '.');
        return;
      }
      adminUser = user;
      showConsole();
    });
  });

  function showLogin(msg) {
    loginGate.style.display = '';
    consoleEl.style.display = 'none';
    document.getElementById('logout-btn').style.display = 'none';
    var err = document.getElementById('login-err');
    if (msg) { err.textContent = msg; err.style.display = ''; } else { err.style.display = 'none'; }
  }

  function showConsole() {
    loginGate.style.display = 'none';
    consoleEl.style.display = '';
    document.getElementById('logout-btn').style.display = '';
    bindTabs();
    loadStats();
    loadList();
  }

  document.getElementById('login-btn').addEventListener('click', doLogin);
  document.getElementById('login-pass').addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });

  function doLogin() {
    var email = document.getElementById('login-email').value.trim();
    var pass = document.getElementById('login-pass').value;
    var err = document.getElementById('login-err');
    err.style.display = 'none';
    if (!email || !pass) { err.textContent = 'Enter email and password.'; err.style.display = ''; return; }
    if (!ensureFirebase()) { err.textContent = 'Firebase SDK unavailable.'; err.style.display = ''; return; }
    firebase.auth().signInWithEmailAndPassword(email, pass).catch(function (e) {
      err.textContent = e.message || 'Login failed.';
      err.style.display = '';
    });
  }

  document.getElementById('logout-btn').addEventListener('click', function () { firebase.auth().signOut(); });
  document.getElementById('refresh-btn').addEventListener('click', function () { loadStats(); loadList(); });

  function bindTabs() {
    var tabs = document.querySelectorAll('.filter-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function () {
        for (var j = 0; j < tabs.length; j++) tabs[j].classList.remove('active');
        this.classList.add('active');
        currentTab = this.dataset.tab;
        loadList();
      });
    }
  }

  function loadStats() {
    var db = firebase.firestore();
    ['pending', 'approved', 'rejected'].forEach(function (st) {
      db.collection('contributions').where('status', '==', st).get().then(function (qs) {
        var el = document.getElementById('stat-' + st); if (el) el.textContent = qs.size;
        if (st === 'approved') {
          var pts = 0; qs.forEach(function (d) { pts += d.data().pointsAwarded || 0; });
          var pEl = document.getElementById('stat-points'); if (pEl) pEl.textContent = pts;
        }
      }).catch(function (e) { console.error(e); });
    });
  }

  function submittedMs(c) {
    var value = c && (c.submittedAt || c.createdAt);
    if (!value) return 0;
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (typeof value.getTime === 'function') return value.getTime();
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return Date.parse(value) || 0;
    return 0;
  }

  function loadList() {
    if (loadingList) return;
    loadingList = true;
    main.innerHTML = '<div style="text-align:center; padding: 40px;"><i class="fas fa-circle-notch fa-spin" style="font-size:2rem; color: var(--accent);"></i></div>';
    if (currentTab === 'rewards') { loadRewards(); return; }
    if (currentTab === 'redemptions') { loadRedemptions(); return; }

    firebase.firestore().collection('contributions').where('status', '==', currentTab).get().then(function (qs) {
      loadingList = false;
      var items = [];
      qs.forEach(function (doc) { items.push(Object.assign({ id: doc.id }, doc.data())); });
      items.sort(function (a, b) { return submittedMs(b) - submittedMs(a); });
      items = items.slice(0, 100);
      if (!items.length) { main.innerHTML = emptyHtml('No ' + currentTab + ' contributions.'); return; }
      var html = ''; items.forEach(function (c) { html += cardHtml(c.id, c); }); main.innerHTML = html; bindCardActions();
    }).catch(function (e) { loadingList = false; main.innerHTML = emptyHtml('Error loading: ' + esc(e.message) + permHint(e)); console.error(e); });
  }

  function cardHtml(id, c) {
    var pts = c.pointsAwarded != null ? c.pointsAwarded : KBContrib.pointsFor(c.type);
    var h = '<div class="contrib-card" id="cc-' + id + '"><div>';
    h += '<h3><span class="type-pill">' + esc(KBContrib.TYPE_LABELS[c.type] || c.type) + '</span>' + esc(c.title) + '</h3>';
    h += '<div class="contrib-meta">';
    h += '<strong>By:</strong> ' + esc(c.displayName) + (c.college ? ' · ' + esc(c.college) : '') + '<br>';
    h += '<strong>Subject:</strong> ' + esc(c.subjectCode) + ' — ' + esc(c.subjectName) + ' (' + esc(c.branchName || c.branchId) + ', ' + esc(c.semName || c.sem) + ', ' + esc((c.domain || '').toUpperCase()) + ')<br>';
    h += '<strong>Year of material:</strong> ' + esc(c.academicYear) + ' · <strong>Submitted:</strong> ' + KBContrib.fmtDateTime(submittedMs(c));
    if (c.email) h += '<br><strong>Email:</strong> ' + esc(c.email);
    if (c.description) h += '<br><em style="color:var(--text);">' + esc(c.description) + '</em>';
    h += '</div>';
    if (c.reviewNote) h += '<div class="note-box"><strong>Rejection note:</strong> ' + esc(c.reviewNote) + '</div>';
    if (currentTab === 'pending') {
      h += '<div class="contrib-actions">';
      h += '<button class="btn approve-btn" data-id="' + id + '"><i class="fas fa-check"></i> Approve (+' + pts + ' pts)</button>';
      h += '<button class="secondary-btn reject-btn" data-id="' + id + '"><i class="fas fa-times"></i> Reject</button>';
      h += '</div>';
    } else if (currentTab === 'approved') {
      h += '<div class="contrib-actions"><span class="type-pill" style="background:rgba(52,211,153,0.12); color:var(--success);"><i class="fas fa-check"></i> +' + (c.pointsAwarded || 0) + ' pts' + (c.pioneerBonus ? ' (incl. pioneer bonus)' : '') + '</span></div>';
    }
    h += '</div><div><div class="pdf-wait" id="pdf-' + id + '"><i class="fas fa-file-pdf"></i>&nbsp;Loading preview…</div></div></div>';
    return h;
  }

  function bindCardActions() {
    var approves = main.querySelectorAll('.approve-btn');
    for (var i = 0; i < approves.length; i++) approves[i].addEventListener('click', function () { doApprove(this.dataset.id); });
    var rejects = main.querySelectorAll('.reject-btn');
    for (var j = 0; j < rejects.length; j++) rejects[j].addEventListener('click', function () { doReject(this.dataset.id); });
    var ids = main.querySelectorAll('[id^="pdf-"]');
    for (var k = 0; k < ids.length; k++) loadPreview(ids[k].id.slice(4));
  }

  function loadPreview(id) {
    var box = document.getElementById('pdf-' + id); if (!box) return;
    firebase.firestore().collection('contributions').doc(id).get().then(function (snap) {
      if (!snap.exists || !snap.data().filePath) { box.innerHTML = 'No file'; return; }
      return firebase.storage().ref(snap.data().filePath).getDownloadURL().then(function (url) {
        box.outerHTML = '<iframe class="pdf-frame" src="' + url + '#toolbar=0" title="PDF preview"></iframe>';
      });
    }).catch(function (e) { box.innerHTML = '<span style="color:var(--danger); font-size:0.8rem;">Preview unavailable: ' + esc(e.code || e.message) + '</span>'; });
  }

  function doApprove(id) {
    var card = document.getElementById('cc-' + id);
    var btn = card ? card.querySelector('.approve-btn') : null;
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Approving…'; }
    firebase.firestore().collection('contributions').doc(id).get().then(function (snap) {
      var c = snap.data();
      KBContrib.approvalsToday(c.uid, function (n) {
        if (n >= KBContrib.DAILY_APPROVAL_CAP) {
          if (!confirm(c.displayName + ' already has ' + n + ' approvals today (cap is ' + KBContrib.DAILY_APPROVAL_CAP + '). Approve anyway?')) {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Approve'; }
            return;
          }
        }
        KBContrib.awardApproval(id, function (err, result) {
          if (err) { alert('Approval failed: ' + err.message); if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Approve'; } return; }
          var done = function () { alert('Approved. +' + result.points + ' points awarded' + (result.pioneerBonus ? ' (includes first-for-subject bonus)' : '') + '.'); loadStats(); loadList(); };
          if (c.filePath) {
            firebase.storage().ref(c.filePath).updateMetadata({ contentType: 'application/pdf', customMetadata: { uid: c.uid, status: 'approved' } }).then(done).catch(function (e) {
              console.error('metadata update failed', e); alert('Points awarded, but storage metadata update failed — file may not be publicly downloadable yet. Fix manually: set status=approved metadata on ' + c.filePath); done();
            });
          } else { done(); }
        });
      });
    }).catch(function(e){ alert(e.message); if (btn) { btn.disabled=false; btn.innerHTML='<i class="fas fa-check"></i> Approve'; } });
  }

  function doReject(id) {
    var note = prompt('Rejection reason (shown to the student):', 'Please upload a clearer scan or your own original material.');
    if (note === null) return;
    var card = document.getElementById('cc-' + id);
    var btn = card ? card.querySelector('.reject-btn') : null;
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>'; }
    KBContrib.rejectContribution(id, note, function (err) { if (err) { alert('Failed: ' + err.message); if (btn) { btn.disabled = false; } return; } loadStats(); loadList(); });
  }

  function loadRewards() {
    firebase.firestore().collection('rewards').get().then(function (qs) {
      loadingList = false; var rewards=[]; qs.forEach(function(doc){ rewards.push({id:doc.id,d:doc.data()||{}}); }); rewards.sort(function(a,b){ return Number(a.d.costPoints||0)-Number(b.d.costPoints||0); });
      var h = '<div class="form-section" style="margin-top:6px;"><h2><i class="fas fa-plus-circle"></i> Add Reward</h2><div class="mini-form">';
      h += inputHtml('rw-title', 'Title', 'e.g. Amazon ₹100 Voucher'); h += inputHtml('rw-cost', 'Point cost', 'e.g. 1000', 'number'); h += inputHtml('rw-type', 'Type (voucher/coupon/certificate/merch/perk)', 'e.g. voucher'); h += inputHtml('rw-sponsor', 'Sponsor name (optional)', 'e.g. Testbook'); h += inputHtml('rw-stock', 'Stock (optional)', 'e.g. 10', 'number');
      h += '<div class="input-group full-width"><label>Description</label><textarea id="rw-desc" rows="2"></textarea></div></div><div class="actions" style="margin-top: 12px; justify-content:flex-end;"><button id="rw-add-btn"><i class="fas fa-plus"></i> Add</button></div></div>';
      rewards.forEach(function(it){ var r=it.d; h += '<div class="reward-row"><div class="grow"><strong>'+esc(r.title)+'</strong> — '+Number(r.costPoints||0)+' pts<br><span style="color:var(--text-muted); font-size:0.78rem;">'+esc(r.description||'')+(r.sponsorName?' · Sponsored by '+esc(r.sponsorName):'')+(r.stock!=null?' · Stock: '+r.stock:'')+'</span></div><span class="type-pill">'+esc(r.status||'active')+'</span><button class="secondary-btn rw-toggle" data-id="'+it.id+'" data-status="'+esc(r.status||'active')+'"><i class="fas fa-toggle-on"></i> Toggle</button><button class="secondary-btn rw-del" data-id="'+it.id+'"><i class="fas fa-trash"></i></button></div>'; });
      if (!rewards.length) h += emptyHtml('No rewards yet.');
      main.innerHTML = h;
      document.getElementById('rw-add-btn').addEventListener('click', addReward);
      main.querySelectorAll('.rw-toggle').forEach(function(btn){ btn.addEventListener('click', function(){ toggleReward(this.dataset.id, this.dataset.status); }); });
      main.querySelectorAll('.rw-del').forEach(function(btn){ btn.addEventListener('click', function(){ if (confirm('Delete this reward?')) delReward(this.dataset.id); }); });
    }).catch(function (e) { loadingList = false; main.innerHTML = emptyHtml('Error: ' + esc(e.message) + permHint(e)); });
  }

  function addReward() {
    var t = document.getElementById('rw-title').value.trim(); var cost = parseInt(document.getElementById('rw-cost').value, 10); var type = document.getElementById('rw-type').value.trim() || 'voucher';
    var sponsor = document.getElementById('rw-sponsor').value.trim(); var stock = document.getElementById('rw-stock').value; var desc = document.getElementById('rw-desc').value.trim();
    if (!t || !cost) { alert('Title and point cost required.'); return; }
    firebase.firestore().collection('rewards').add({ title: t, description: desc, costPoints: cost, type: type, sponsorName: sponsor, stock: stock === '' ? null : parseInt(stock, 10), status: 'active', createdAt: Date.now() }).then(function () { loadList(); }).catch(function (e) { alert(e.message); });
  }
  function toggleReward(id, status) { firebase.firestore().collection('rewards').doc(id).update({ status: status === 'active' ? 'retired' : 'active' }).then(loadList).catch(function (e) { alert(e.message); }); }
  function delReward(id) { firebase.firestore().collection('rewards').doc(id).delete().then(loadList).catch(function (e) { alert(e.message); }); }

  function loadRedemptions() {
    Promise.all(['redemptionRequests', 'redemptions'].map(function (name) { return firebase.firestore().collection(name).get().catch(function(){ return {forEach:function(){}, _name:name}; }).then(function(qs){ qs._name=name; return qs; }); })).then(function (snapshots) {
      loadingList = false; var rows = []; var seen = {};
      snapshots.forEach(function (qs) { qs.forEach(function (doc) { var key=qs._name+'/'+doc.id; if (seen[key]) return; seen[key]=true; var r = doc.data() || {}; rows.push({ collection: qs._name, id: doc.id, data: r, time: submittedMs(r) }); }); });
      if (!rows.length) { main.innerHTML = emptyHtml('No redemption requests yet.'); return; }
      rows.sort(function (a, b) { return b.time - a.time; }); rows = rows.slice(0, 100);
      var h = ''; rows.forEach(function (row) { var r = row.data; var note = r.note || r.code || ''; h += '<div class="redemp-row"><div class="grow"><strong>' + esc(r.userName || r.displayName || r.uid) + '</strong> requested <strong>' + esc(r.rewardTitle || r.rewardId) + '</strong><br><span style="color:var(--text-muted); font-size:0.78rem;">' + KBContrib.fmtDateTime(r.createdAt) + (note ? ' · code: <code>' + esc(note) + '</code>' : '') + '</span></div><span class="type-pill">' + esc(r.status) + '</span>'; if (r.status === 'requested') { h += '<button class="btn ful-btn" data-collection="' + row.collection + '" data-id="' + row.id + '"><i class="fas fa-paper-plane"></i> Fulfil</button><button class="secondary-btn rej-btn" data-collection="' + row.collection + '" data-id="' + row.id + '"><i class="fas fa-times"></i> Reject</button>'; } h += '</div>'; });
      main.innerHTML = h;
      main.querySelectorAll('.ful-btn').forEach(function(btn){ btn.addEventListener('click', function () { fulfil(this.dataset.collection, this.dataset.id); }); });
      main.querySelectorAll('.rej-btn').forEach(function(btn){ btn.addEventListener('click', function () { rejectRedemp(this.dataset.collection, this.dataset.id); }); });
    }).catch(function (e) { loadingList = false; main.innerHTML = emptyHtml('Error: ' + esc(e.message) + permHint(e)); });
  }

  function fulfil(collection, id) { var code = prompt('Enter the voucher / coupon code to send (or a fulfillment note):'); if (!code) return; var now = Date.now(); firebase.firestore().collection(collection).doc(id).update({ status: 'fulfilled', note: code, code: code, handledAt: now, handledBy: adminUser.uid, fulfilledAt: now, fulfilledBy: adminUser.uid }).then(loadList).catch(function (e) { alert(e.message); }); }
  function rejectRedemp(collection, id) { var note = prompt('Reason for rejection:', 'Not enough stock right now.'); if (note === null) return; var now = Date.now(); firebase.firestore().collection(collection).doc(id).update({ status: 'rejected', note: note, code: note, handledAt: now, handledBy: adminUser.uid, fulfilledAt: now, fulfilledBy: adminUser.uid }).then(loadList).catch(function (e) { alert(e.message); }); }

  function inputHtml(id, label, placeholder, type) { return '<div class="input-group"><label>' + label + '</label><input type="' + (type || 'text') + '" id="' + id + '" placeholder="' + placeholder + '"></div>'; }
  function permHint(e) { return (e && e.code === 'permission-denied') ? '<br><span style="font-size:12px;">Permission denied: deploy Firestore rules and ensure this UID is admin in Firestore.</span>' : ''; }
  function emptyHtml(msg) { return '<div style="text-align:center; padding: 40px; color: var(--text-muted);"><i class="fas fa-inbox" style="font-size:2rem; opacity:0.4; display:block; margin-bottom:10px;"></i>' + msg + '</div>'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
})();
