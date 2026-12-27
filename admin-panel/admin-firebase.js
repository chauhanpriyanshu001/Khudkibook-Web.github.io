/* Admin Firebase dashboard module (compat SDK v7). */
(function () {
  'use strict';

  var CFG = (window.KBAdmin && window.KBAdmin.CFG) || {
    apiKey: 'AIzaSyCOtzUhhTUVpFcieuCNWJ1F6IG4uyM5D8I',
    authDomain: 'khudkibook-7c412.firebaseapp.com',
    projectId: 'khudkibook-7c412',
    storageBucket: 'khudkibook-7c412.firebasestorage.app',
    messagingSenderId: '545584931269',
    appId: '1:545584931269:web:bce2eda6f613007ae82bac'
  };

  var state = {
    user: null,
    isAdmin: false,
    tab: 'requests',
    users: [],
    usersLoaded: false,
    usersLoading: false,
    requests: [],
    requestFilters: { search: '', branch: '', semester: '', year: '', status: '' },
    userFilters: { search: '', university: '', course: '', branch: '', semester: '', role: 'all', page: 1, pageSize: 50 }
  };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]; }); };

  function initApp() {
    if (typeof firebase === 'undefined') return false;
    if (!firebase.apps.length) firebase.initializeApp(CFG);
    return true;
  }
  function db() { return firebase.firestore(); }
  function setAuthMsg(msg, isErr) { var el = $('fb-auth-msg'); if (!el) return; el.innerHTML = msg || ''; el.style.color = isErr ? 'var(--danger)' : 'var(--text-muted)'; }

  function showSignedOut() {
    state.user = null; state.isAdmin = false;
    state.users = []; state.usersLoaded = false; state.usersLoading = false;
    state.requests = [];
    state.requestFilters = { search: '', branch: '', semester: '', year: '', status: '' };
    state.userFilters = { search: '', university: '', course: '', branch: '', semester: '', role: 'all', page: 1, pageSize: 50 };
    var usersWrap = $('fb-users'); if (usersWrap) usersWrap.innerHTML = '';
    $('fb-login').style.display = '';
    $('fb-panels').style.display = 'none';
    $('fb-auth-card').style.display = '';
    $('fb-user-pill').textContent = 'Not signed in';
    var top = $('fb-logout-btn-top'); if (top) top.style.display = 'none';
    setAuthMsg('');
  }
  function showSignedIn(user) {
    $('fb-login').style.display = 'none';
    $('fb-panels').style.display = '';
    $('fb-auth-card').style.display = 'none';
    $('fb-user-pill').textContent = (user.email || user.uid) + (state.isAdmin ? ' (admin)' : '');
    var top = $('fb-logout-btn-top'); if (top) top.style.display = '';
  }

  function bind() {
    var loginBtn = $('fb-login-btn');
    if (loginBtn) loginBtn.addEventListener('click', function () {
      if (!initApp()) return setAuthMsg('Firebase SDK unavailable.', true);
      var email = $('fb-email').value.trim(), pass = $('fb-pass').value;
      if (!email || !pass) return setAuthMsg('Enter email and password.', true);
      setAuthMsg('Signing in...');
      firebase.auth().signInWithEmailAndPassword(email, pass).then(function () { $('fb-pass').value=''; })
        .catch(function (e) { setAuthMsg(esc(e.message || 'Login failed'), true); });
    });
    var pass = $('fb-pass'); if (pass) pass.addEventListener('keydown', function (e) { if (e.key === 'Enter') loginBtn.click(); });
    var logoutBtn = $('fb-logout-btn');
    if (logoutBtn) logoutBtn.addEventListener('click', function () { if (initApp()) firebase.auth().signOut(); });
    document.querySelectorAll('[data-fb-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('[data-fb-tab]').forEach(function (b) { b.classList.toggle('active', b === btn); });
        state.tab = btn.getAttribute('data-fb-tab');
        loadTab(state.tab);
      });
    });
    var refresh = $('fb-refresh-btn');
    if (refresh) refresh.addEventListener('click', function () { loadTab(state.tab, true); loadOverview(); });
  }

  function fmtTs(v) { if (!v) return '—'; try { var d = typeof v.toDate === 'function' ? v.toDate() : new Date(v); return isNaN(d.getTime()) ? '—' : d.toLocaleString(); } catch (e) { return '—'; } }
  function short(s, n) { s = String(s || ''); return s.length > n ? s.slice(0,n-1) + '…' : s; }
  function toMs(v){ if(!v) return 0; if(typeof v.toDate==='function') return v.toDate().getTime(); if(v instanceof Date) return v.getTime(); var n=Number(v); return isFinite(n)?n:0; }

  function table(headers, rowsHtml, emptyMsg) {
    if (!rowsHtml) return '<div class="fb-empty">' + esc(emptyMsg || 'No records found.') + '</div>';
    return '<div class="fb-table-wrap"><table class="fb-table"><thead><tr>' + headers.map(function(h){return '<th>'+esc(h)+'</th>';}).join('') + '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>';
  }
  function fbErr(e, extra) {
    var msg=esc((e&&e.message)||e||'Unknown error');
    var hint=(e&&e.code==='permission-denied')?'<div class="fb-sub" style="margin-top:8px;">Permission denied. This account must be allowed by Firestore rules (<code>admins/{uid}</code> or <code>users/{uid}.isAdmin=true</code>) and rules must be deployed for project <code>'+esc(CFG.projectId)+'</code>.</div>':'';
    return '<div class="fb-empty">Could not load: '+msg+hint+(extra?'<div class="fb-sub" style="margin-top:8px;">'+extra+'</div>':'')+'</div>';
  }

  function loadOverview() {
    if (!state.isAdmin) return;
    [['users','fb-stat-users'],['contributions','fb-stat-contribs'],['solutionRequests','fb-stat-requests'],['feedback','fb-stat-feedback'],['reports','fb-stat-reports'],['rewards','fb-stat-rewards']].forEach(function (t) {
      db().collection(t[0]).get().then(function (qs) { var el=$(t[1]); if(el) el.textContent = String(qs.size); }).catch(function(){});
    });
    db().collection('contributions').where('status','==','pending').get().then(function(qs){ var el=$('fb-stat-pending'); if(el) el.textContent=String(qs.size); }).catch(function(){});
  }

  function loadTab(tab, force) {
    if (!state.isAdmin) return;
    document.querySelectorAll('.fb-tab-panel').forEach(function (p) { p.style.display = (p.id === 'fb-' + tab) ? '' : 'none'; });
    var map = { requests: loadRequests, users: loadUsers, contributions: loadContributions, feedback: loadFeedback, reports: loadReports, redemptions: loadRedemptions, rewards: loadRewards };
    if (tab === 'users') loadUsers(force);
    else (map[tab] || loadRequests)();
  }

  function requestFilterOptions(field) {
    var values = {};
    (state.requests || []).forEach(function (item) {
      var r = item.data || {};
      var value = field === 'year' ? String(r.year || 'Any year').trim() :
        field === 'status' ? String(r.status || 'new').trim().toLowerCase() :
        String(r[field] || '').trim();
      if (value) values[value] = true;
    });
    return Object.keys(values).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
  }

  function renderRequests(preserveFocus) {
    var wrap = $('fb-requests');
    if (!wrap) return;
    var filters = state.requestFilters;
    var active = preserveFocus ? document.activeElement : null;
    var activeId = active && wrap.contains(active) ? active.id : '';
    var selectionStart = active && typeof active.selectionStart === 'number' ? active.selectionStart : null;
    var selectionEnd = active && typeof active.selectionEnd === 'number' ? active.selectionEnd : null;
    var list = state.requests || [];
    var q = String(filters.search || '').trim().toLowerCase();
    var filtered = list.filter(function (item) {
      var r = item.data || {};
      var year = String(r.year || 'Any year').trim();
      var status = String(r.status || 'new').trim().toLowerCase();
      var haystack = [r.subject, r.code, r.branch, r.sem, r.year, r.email, r.message, status].join(' ').toLowerCase();
      return (!q || haystack.indexOf(q) !== -1)
        && (!filters.branch || String(r.branch || '').trim() === filters.branch)
        && (!filters.semester || String(r.sem || '').trim() === filters.semester)
        && (!filters.year || year === filters.year)
        && (!filters.status || status === filters.status);
    });
    var rows = '';
    filtered.forEach(function (item) {
      var r = item.data || {};
      var status = String(r.status || 'new').trim().toLowerCase();
      var done = status === 'done';
      rows += '<tr>' +
        '<td><strong>' + esc(r.subject || '') + '</strong><div class="fb-sub">' + esc(r.branch || '') + (r.sem ? ' · ' + esc(r.sem) : '') + '</div></td>' +
        '<td><code>' + esc(r.code || '') + '</code></td>' +
        '<td>' + esc(r.year || 'Any') + '</td>' +
        '<td>' + esc(r.email || '—') + '<div class="fb-sub">' + esc(short(r.message || '', 80)) + '</div></td>' +
        '<td>' + esc(fmtTs(r.createdAt)) + '</td>' +
        '<td><span class="fb-pill ' + (done ? 'ok' : 'warn') + '">' + esc(status) + '</span></td>' +
        '<td><button class="secondary-btn fb-mini" data-req-toggle="' + esc(item.id) + '" data-status="' + (done ? 'new' : 'done') + '">' + (done ? 'Reopen' : 'Mark done') + '</button></td>' +
      '</tr>';
    });
    wrap.innerHTML =
      '<div class="fb-user-filters fb-request-filters">' +
        '<label class="fb-user-filter fb-user-search"><span>Search requests</span><input id="fb-request-search" class="fb-search" placeholder="Subject, code, student, email or note…" value="' + esc(filters.search) + '"></label>' +
        userSelect('fb-request-branch', 'Branch', requestFilterOptions('branch'), filters.branch) +
        userSelect('fb-request-semester', 'Semester', requestFilterOptions('sem'), filters.semester) +
        userSelect('fb-request-year', 'Year', requestFilterOptions('year'), filters.year) +
        userSelect('fb-request-status', 'Status', requestFilterOptions('status'), filters.status) +
      '</div>' +
      table(['Subject','Code','Year','Student','Requested','Status','Action'], rows, 'No paper requests match these filters.') +
      '<div class="fb-pagination"><span class="fb-sub">Showing ' + filtered.length + ' of ' + list.length + ' loaded requests.</span></div>';
    function bindFilter(id, key, isSearch) {
      var control = $(id);
      if (!control) return;
      control.addEventListener(isSearch ? 'input' : 'change', function () {
        filters[key] = control.value;
        renderRequests(isSearch);
      });
    }
    bindFilter('fb-request-search', 'search', true);
    bindFilter('fb-request-branch', 'branch', false);
    bindFilter('fb-request-semester', 'semester', false);
    bindFilter('fb-request-year', 'year', false);
    bindFilter('fb-request-status', 'status', false);
    wrap.querySelectorAll('[data-req-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-req-toggle');
        var status = btn.getAttribute('data-status');
        btn.disabled = true;
        db().collection('solutionRequests').doc(id).update({ status: status }).then(loadRequests).catch(function (e) {
          alert(e.message);
          btn.disabled = false;
        });
      });
    });
    if (activeId) {
      var restored = $(activeId);
      if (restored) {
        restored.focus();
        if (selectionStart !== null && typeof restored.setSelectionRange === 'function') restored.setSelectionRange(selectionStart, selectionEnd);
      }
    }
  }

  function loadRequests() {
    var wrap = $('fb-requests');
    wrap.innerHTML = '<div class="fb-empty">Loading requests…</div>';
    db().collection('solutionRequests').orderBy('createdAt', 'desc').limit(200).get().then(function (qs) {
      $('fb-stat-requests').textContent = String(qs.size);
      state.requests = [];
      qs.forEach(function (doc) { state.requests.push({ id: doc.id, data: doc.data() || {} }); });
      renderRequests();
    }).catch(function (e) { wrap.innerHTML = fbErr(e); });
  }

  function loadUsers(force) {
    var wrap = $('fb-users');
    if (state.usersLoading) return;
    if (state.usersLoaded && !force) { renderUsers(); return; }
    state.usersLoading = true;
    wrap.innerHTML = '<div class="fb-empty">Loading all users…</div>';
    db().collection('users').get().then(function (qs) {
      var list=[]; qs.forEach(function(doc){ list.push({id:doc.id, d:doc.data()||{}}); });
      list.sort(function(a,b){ return String(a.d.email||a.d.displayName||a.id).localeCompare(String(b.d.email||b.d.displayName||b.id)); });
      state.users = list;
      state.usersLoaded = true;
      state.usersLoading = false;
      state.userFilters.page = 1;
      $('fb-stat-users').textContent = String(list.length);
      renderUsers();
    }).catch(function(e){
      state.usersLoading = false;
      wrap.innerHTML = fbErr(e);
    });
  }

  function userField(d, primary, fallback) {
    return String((d && (d[primary] || (fallback && d[fallback]))) || '').trim();
  }

  function userFilterOptions(field) {
    var values = {};
    (state.users || []).forEach(function (it) {
      var d = it.d || {};
      var value = field === 'university' ? userField(d, 'university', 'college') :
        field === 'course' ? userField(d, 'course', 'courseName') :
        field === 'branch' ? userField(d, 'branch', 'branchName') :
        userField(d, 'semester', 'semesterName');
      if (value) values[value] = true;
    });
    return Object.keys(values).sort(function (a,b) { return a.localeCompare(b); });
  }

  function userSelect(id, label, options, selected) {
    return '<label class="fb-user-filter"><span>'+esc(label)+'</span><select id="'+id+'" class="fb-select">' +
      '<option value="">All</option>' + options.map(function (value) {
        return '<option value="'+esc(value)+'"'+(value===selected?' selected':'')+'>'+esc(value)+'</option>';
      }).join('') + '</select></label>';
  }

  function renderUsers(preserveFocus) {
    var wrap = $('fb-users');
    var filters = state.userFilters;
    var active = preserveFocus ? document.activeElement : null;
    var activeId = active && wrap.contains(active) ? active.id : '';
    var selectionStart = active && typeof active.selectionStart === 'number' ? active.selectionStart : null;
    var selectionEnd = active && typeof active.selectionEnd === 'number' ? active.selectionEnd : null;
    var list = state.users || [];
    var q = String(filters.search || '').trim().toLowerCase();
    var adminCheck = window.KBAdmin && window.KBAdmin.isAdminValue ? window.KBAdmin.isAdminValue : function(v){return v === true;};
    var filtered = list.filter(function(it){
      var d = it.d || {};
      var university = userField(d, 'university', 'college');
      var course = userField(d, 'course', 'courseName');
      var branch = userField(d, 'branch', 'branchName');
      var semester = userField(d, 'semester', 'semesterName');
      var isAdmin = adminCheck(d.isAdmin);
      var haystack = [it.id,d.email,d.displayName,d.username,d.name,d.university,d.college,d.course,d.courseName,d.branch,d.branchName,d.semester,d.semesterName].join(' ').toLowerCase();
      return (!q || haystack.indexOf(q) !== -1)
        && (!filters.university || university === filters.university)
        && (!filters.course || course === filters.course)
        && (!filters.branch || branch === filters.branch)
        && (!filters.semester || semester === filters.semester)
        && (filters.role === 'all' || (filters.role === 'admin' ? isAdmin : !isAdmin));
    });
    var pageSize = Math.max(1, parseInt(filters.pageSize, 10) || 50);
    var pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
    filters.page = Math.min(Math.max(1, parseInt(filters.page, 10) || 1), pageCount);
    var start = (filters.page - 1) * pageSize;
    var pageUsers = filtered.slice(start, start + pageSize);
    var rows='';
    pageUsers.forEach(function(it){ var d=it.d || {};
      rows += '<tr>' +
        '<td><strong>'+esc(d.displayName||d.username||'—')+'</strong><div class="fb-sub">'+esc(d.email||'')+'</div><div class="fb-sub mono">'+esc(it.id)+'</div></td>' +
        '<td>'+esc(userField(d, 'university', 'college'))+'<div class="fb-sub">'+esc(userField(d, 'course', 'courseName'))+'</div></td>' +
        '<td>'+esc(userField(d, 'branch', 'branchName'))+'<div class="fb-sub">'+esc(userField(d, 'semester', 'semesterName'))+'</div></td>' +
        '<td>'+(Number(d.points||0)||0)+'</td><td>'+(Number(d.contributionsCount||0)||0)+'</td>' +
        '<td>'+(adminCheck(d.isAdmin)?'<span class="fb-pill ok">admin</span>':'<span class="fb-pill">user</span>')+'</td></tr>';
    });
    var first = filtered.length ? start + 1 : 0;
    var last = Math.min(start + pageUsers.length, filtered.length);
    wrap.innerHTML =
      '<div class="fb-user-filters">' +
        '<label class="fb-user-filter fb-user-search"><span>Search all users</span><input id="fb-user-search" class="fb-search" placeholder="Name, email, username, UID…" value="'+esc(filters.search)+'"></label>' +
        userSelect('fb-user-university','University',userFilterOptions('university'),filters.university) +
        userSelect('fb-user-course','Course',userFilterOptions('course'),filters.course) +
        userSelect('fb-user-branch','Branch',userFilterOptions('branch'),filters.branch) +
        userSelect('fb-user-semester','Semester',userFilterOptions('semester'),filters.semester) +
        '<label class="fb-user-filter"><span>Role</span><select id="fb-user-role" class="fb-select">' +
          '<option value="all"'+(filters.role==='all'?' selected':'')+'>All roles</option>' +
          '<option value="admin"'+(filters.role==='admin'?' selected':'')+'>Admins</option>' +
          '<option value="user"'+(filters.role==='user'?' selected':'')+'>Users</option>' +
        '</select></label>' +
        '<label class="fb-user-filter"><span>Rows per page</span><select id="fb-user-page-size" class="fb-select">' +
          [25,50,100,200].map(function(n){return '<option value="'+n+'"'+(pageSize===n?' selected':'')+'>'+n+'</option>';}).join('') +
        '</select></label>' +
      '</div>' +
      '<div id="fb-users-results">' + table(['User','University/Course','Branch/Sem','Points','Contribs','Role'], rows, 'No users match these filters.') + '</div>' +
      '<div class="fb-pagination">' +
        '<span class="fb-sub">Showing '+first+'–'+last+' of '+filtered.length+' matching users · '+list.length+' total</span>' +
        '<div class="fb-pagination-actions"><button type="button" class="secondary-btn fb-mini" id="fb-users-prev"'+(filters.page<=1?' disabled':'')+'>Previous</button>' +
          '<span class="fb-sub">Page '+filters.page+' of '+pageCount+'</span>' +
          '<button type="button" class="secondary-btn fb-mini" id="fb-users-next"'+(filters.page>=pageCount?' disabled':'')+'>Next</button></div>' +
      '</div>';
    function bindFilter(id, key, isSearch) {
      var control = $(id);
      if (!control) return;
      var eventName = isSearch ? 'input' : 'change';
      control.addEventListener(eventName, function(){
        filters[key] = control.value;
        filters.page = 1;
        renderUsers(isSearch);
      });
    }
    bindFilter('fb-user-search','search',true);
    bindFilter('fb-user-university','university',false);
    bindFilter('fb-user-course','course',false);
    bindFilter('fb-user-branch','branch',false);
    bindFilter('fb-user-semester','semester',false);
    bindFilter('fb-user-role','role',false);
    bindFilter('fb-user-page-size','pageSize',false);
    var prev = $('fb-users-prev'), next = $('fb-users-next');
    if (prev) prev.addEventListener('click', function(){ filters.page--; renderUsers(); });
    if (next) next.addEventListener('click', function(){ filters.page++; renderUsers(); });
    if (activeId) {
      var restored = $(activeId);
      if (restored) {
        restored.focus();
        if (selectionStart !== null && typeof restored.setSelectionRange === 'function') {
          restored.setSelectionRange(selectionStart, selectionEnd);
        }
      }
    }
  }

  function loadContributions() {
    var wrap = $('fb-contributions'); wrap.innerHTML = '<div class="fb-empty">Loading contributions…</div>';
    db().collection('contributions').orderBy('submittedAt','desc').limit(150).get().catch(function(){ return db().collection('contributions').limit(150).get(); }).then(function(qs){
      var list=[]; qs.forEach(function(doc){ list.push({id:doc.id,d:doc.data()||{}}); });
      list.sort(function(a,b){ return toMs(b.d.submittedAt||b.d.createdAt)-toMs(a.d.submittedAt||a.d.createdAt); });
      var rows=''; list.forEach(function(it){ var c=it.d; var st=c.status||'pending'; var pill = st==='approved'?'ok':(st==='rejected'?'danger':'warn');
        rows += '<tr><td><strong>'+esc(c.title||c.fileName||'Untitled')+'</strong><div class="fb-sub">'+esc(c.subjectName||'')+' ('+esc(c.subjectCode||'')+')</div></td>'+
          '<td>'+esc(c.displayName||c.uid||'')+'<div class="fb-sub">'+esc(c.email||'')+'</div></td>'+
          '<td>'+esc(c.type||'')+'</td><td><span class="fb-pill '+pill+'">'+esc(st)+'</span></td>'+
          '<td>'+esc(fmtTs(c.submittedAt||c.createdAt))+'</td>'+
          '<td>'+(c.filePath ? '<button class="secondary-btn fb-mini" data-open-file="'+esc(c.filePath)+'">Open file</button>' : '<span class="fb-sub">No file</span>')+'</td></tr>';
      });
      wrap.innerHTML = table(['Contribution','Student','Type','Status','Submitted','File'], rows, 'No contributions found.');
      wrap.querySelectorAll('[data-open-file]').forEach(function(btn){ btn.addEventListener('click', function(){ var path=btn.getAttribute('data-open-file'); btn.disabled=true; firebase.storage().ref(path).getDownloadURL().then(function(url){ window.open(url,'_blank'); }).catch(function(e){ alert(e.message); }).finally(function(){ btn.disabled=false; }); }); });
    }).catch(function(e){ wrap.innerHTML = fbErr(e); });
  }

  function loadFeedback() {
    var wrap = $('fb-feedback'); wrap.innerHTML = '<div class="fb-empty">Loading feedback…</div>';
    Promise.all([db().collection('feedback').limit(120).get().catch(function(){return {forEach:function(){}};}), db().collection('feedbacks').limit(120).get().catch(function(){return {forEach:function(){}};})]).then(function(res){
      var list=[]; res[0].forEach(function(doc){ list.push(Object.assign({id:doc.id,_col:'feedback'}, doc.data()||{})); }); res[1].forEach(function(doc){ list.push(Object.assign({id:doc.id,_col:'feedbacks'}, doc.data()||{})); });
      list.sort(function(a,b){ return toMs(b.timestamp||b.createdAt)-toMs(a.timestamp||a.createdAt); });
      var rows=''; list.forEach(function(f){ rows += '<tr><td>'+esc(f.email||f.name||'—')+'</td><td>'+esc(short(f.message||f.feedback||'',180))+'</td><td>'+esc(fmtTs(f.timestamp||f.createdAt))+'</td><td><span class="fb-pill">'+esc(f._col)+'</span></td></tr>'; });
      $('fb-stat-feedback').textContent = String(list.length);
      wrap.innerHTML = table(['From','Message','Time','Collection'], rows, 'No feedback found.');
    }).catch(function(e){ wrap.innerHTML = fbErr(e); });
  }

  function loadReports() {
    var wrap = $('fb-reports'); wrap.innerHTML = '<div class="fb-empty">Loading reports…</div>';
    db().collection('reports').limit(120).get().then(function(qs){
      var list=[]; qs.forEach(function(doc){ list.push({id:doc.id,d:doc.data()||{}}); }); list.sort(function(a,b){ return toMs(b.d.createdAt)-toMs(a.d.createdAt); });
      $('fb-stat-reports').textContent = String(list.length);
      var rows=''; list.forEach(function(it){ var r=it.d; rows += '<tr><td>'+esc(r.reason||r.type||'Report')+'<div class="fb-sub">'+esc(short(r.message||r.details||'',120))+'</div></td><td class="mono">'+esc(short(r.reporterId||'',18))+'</td><td class="mono">'+esc(short(r.targetId||r.messageId||'',18))+'</td><td>'+esc(fmtTs(r.createdAt))+'</td></tr>'; });
      wrap.innerHTML = table(['Reason','Reporter','Target','Time'], rows, 'No reports found.');
    }).catch(function(e){ wrap.innerHTML = fbErr(e); });
  }

  function loadRedemptions() {
    var wrap = $('fb-redemptions'); wrap.innerHTML = '<div class="fb-empty">Loading redemptions…</div>';
    Promise.all(['redemptionRequests','redemptions'].map(function(name){ return db().collection(name).limit(120).get().catch(function(){ return {forEach:function(){},_name:name}; }).then(function(qs){ qs._name=name; return qs; }); })).then(function(snaps){
      var list=[], seen={}; snaps.forEach(function(qs){ qs.forEach(function(doc){ var key=qs._name+'/'+doc.id; if(seen[key]) return; seen[key]=true; list.push({col:qs._name,id:doc.id,d:doc.data()||{}}); }); });
      list.sort(function(a,b){ return toMs(b.d.createdAt)-toMs(a.d.createdAt); });
      var rows=''; list.forEach(function(it){ var r=it.d; var st=r.status||'requested'; var pill=st==='fulfilled'?'ok':(st==='rejected'?'danger':'warn');
        rows += '<tr><td><strong>'+esc(r.rewardTitle||r.rewardId||'—')+'</strong><div class="fb-sub">'+esc(r.userName||r.displayName||r.uid||'')+'</div></td><td><span class="fb-pill '+pill+'">'+esc(st)+'</span></td><td>'+esc(fmtTs(r.createdAt))+'</td><td>'+esc(short(r.note||r.code||'',60))+'</td><td>'+(st==='requested'?'<button class="secondary-btn fb-mini" data-red-fulfil="'+esc(it.col+'::'+it.id)+'">Fulfil</button> <button class="secondary-btn fb-mini" data-red-reject="'+esc(it.col+'::'+it.id)+'">Reject</button>':'<span class="fb-sub">Handled</span>')+'</td></tr>'; });
      wrap.innerHTML = table(['Reward / User','Status','Requested','Note','Action'], rows, 'No redemption requests yet.');
      wrap.querySelectorAll('[data-red-fulfil]').forEach(function(btn){ btn.addEventListener('click', function(){ handleRedemption(btn.getAttribute('data-red-fulfil'),'fulfilled'); }); });
      wrap.querySelectorAll('[data-red-reject]').forEach(function(btn){ btn.addEventListener('click', function(){ handleRedemption(btn.getAttribute('data-red-reject'),'rejected'); }); });
    }).catch(function(e){ wrap.innerHTML = fbErr(e); });
  }

  function handleRedemption(key, status) {
    var parts = String(key).split('::'); var col=parts[0], id=parts[1];
    var note = prompt(status==='fulfilled' ? 'Fulfillment code/note:' : 'Rejection reason:', status==='fulfilled'?'':'Not enough stock right now.');
    if (note === null) return;
    var now = Date.now();
    db().collection(col).doc(id).update({status:status, note:note, code:note, handledAt:now, handledBy:(state.user&&state.user.uid)||null, fulfilledAt:now, fulfilledBy:(state.user&&state.user.uid)||null}).then(loadRedemptions).catch(function(e){ alert(e.message); });
  }

  function loadRewards() {
    var wrap = $('fb-rewards'); wrap.innerHTML = '<div class="fb-empty">Loading rewards…</div>';
    db().collection('rewards').get().then(function(qs){
      var list=[]; qs.forEach(function(doc){ list.push({id:doc.id,d:doc.data()||{}}); }); list.sort(function(a,b){ return Number(a.d.costPoints||0)-Number(b.d.costPoints||0); });
      $('fb-stat-rewards').textContent = String(list.length);
      var rows=''; list.forEach(function(it){ var r=it.d; rows += '<tr><td><strong>'+esc(r.title||'')+'</strong><div class="fb-sub">'+esc(short(r.description||'',90))+'</div></td><td>'+Number(r.costPoints||0)+'</td><td>'+esc(r.type||'')+'</td><td><span class="fb-pill '+(r.status==='active'?'ok':'warn')+'">'+esc(r.status||'active')+'</span></td><td><button class="secondary-btn fb-mini" data-rw-toggle="'+esc(it.id)+'" data-status="'+esc(r.status||'active')+'">Toggle</button></td></tr>'; });
      wrap.innerHTML = '<div class="fb-toolbar"><button class="secondary-btn" id="fb-add-reward"><i class="fas fa-plus"></i> Add reward</button></div>' + table(['Reward','Points','Type','Status','Action'], rows, 'No rewards yet.');
      var add=$('fb-add-reward'); if(add) add.addEventListener('click', addRewardPrompt);
      wrap.querySelectorAll('[data-rw-toggle]').forEach(function(btn){ btn.addEventListener('click', function(){ var id=btn.getAttribute('data-rw-toggle'); var st=btn.getAttribute('data-status'); db().collection('rewards').doc(id).update({status: st==='active'?'retired':'active'}).then(loadRewards).catch(function(e){ alert(e.message); }); }); });
    }).catch(function(e){ wrap.innerHTML = fbErr(e); });
  }

  function addRewardPrompt() {
    var title = prompt('Reward title:'); if(!title) return;
    var cost = parseInt(prompt('Point cost:', '100')||'0',10); if(!cost) return;
    var type = prompt('Type (voucher/coupon/certificate/merch/perk):','voucher') || 'voucher';
    var desc = prompt('Description:','') || '';
    db().collection('rewards').add({title:title,costPoints:cost,type:type,description:desc,status:'active',stock:null,sponsorName:'',createdAt:Date.now()}).then(loadRewards).catch(function(e){ alert(e.message); });
  }

  function boot() {
    bind();
    if (!initApp()) { setAuthMsg('Firebase SDK not loaded.', true); return; }
    firebase.auth().onAuthStateChanged(function (user) {
      if (!user) { showSignedOut(); return; }
      state.user = user;
      setAuthMsg('Checking admin access...');
      window.KBAdmin.getAdminStatus(user, function (status) {
        state.isAdmin = !!status.isAdmin;
        if (!status.isAdmin) {
          $('fb-login').style.display = '';
          $('fb-panels').style.display = 'none';
          $('fb-auth-card').style.display = '';
          $('fb-user-pill').textContent = (user.email || user.uid) + ' (no admin access)';
          var debug = 'Signed in as <code>'+esc(user.email||user.uid)+'</code> but no admin access found.<br>' +
            'UID: <code>'+esc(user.uid)+'</code><br>' +
            'users/{uid} exists: <code>'+esc(String(status.checks.userDocExists))+'</code>, users.isAdmin: <code>'+esc(String(status.checks.userIsAdmin))+'</code>, admins/{uid} exists: <code>'+esc(String(status.checks.adminDocExists))+'</code>.' +
            '<div class="fb-sub" style="margin-top:8px;">Fix: in Firestore set <code>users/'+esc(user.uid)+'/isAdmin</code> to boolean <code>true</code> (or create <code>admins/'+esc(user.uid)+'</code>). Also deploy the latest <code>firestore.rules</code> to project <code>'+esc(CFG.projectId)+'</code>.</div>';
          setAuthMsg(debug, true);
          return;
        }
        showSignedIn(user);
        setAuthMsg('Admin access granted via ' + esc(status.reason) + '.', false);
        loadOverview();
        loadTab(state.tab);
      });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
