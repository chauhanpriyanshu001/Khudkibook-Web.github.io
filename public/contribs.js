// contribs.js — approved student contributions on subject pages.
// Reads Firestore live so an approval in the app or the admin console shows up
// on the website immediately, without rebuilding the static site.
(function () {
  'use strict';

  if (window.__KB_CONTRIBS_READY__) return;
  window.__KB_CONTRIBS_READY__ = true;

  var host = document.querySelector('[data-subject-contribs]');
  if (!host) return;
  var code = (host.getAttribute('data-subject-contribs') || '').trim();
  if (!code) return;

  var TYPES = {
    notes: 'Notes',
    practical: 'Practical',
    pyq: 'PYQ',
    'paper-solution': 'Paper solution'
  };

  var style = document.createElement('style');
  style.textContent = [
    '.kb-contribs-section{margin:26px 0 8px;}',
    '.kb-contribs-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:12px;}',
    '.kb-contribs-head h2{margin:0;font-size:1.15rem;}',
    '.kb-contribs-head span{font-size:.8rem;color:var(--text-muted,#888);}',
    '.kb-contrib-card{display:flex;align-items:center;gap:12px;padding:12px 14px;margin-bottom:10px;border:1px solid var(--border,#ddd);border-radius:12px;background:var(--card-bg-solid,transparent);}',
    '.kb-contrib-card .kb-contrib-body{flex:1;min-width:0;}',
    '.kb-contrib-card h3{margin:0 0 4px;font-size:.95rem;line-height:1.35;}',
    '.kb-contrib-card p{margin:0;font-size:.78rem;color:var(--text-muted,#888);line-height:1.5;}',
    '.kb-contrib-pill{display:inline-block;font-size:.65rem;font-weight:700;text-transform:uppercase;letter-spacing:.04em;background:rgba(99,102,241,.12);color:#6366f1;border-radius:6px;padding:2px 7px;margin-right:6px;}',
    '.kb-contrib-link{flex:none;text-decoration:none;font-size:.8rem;font-weight:700;padding:8px 14px;border-radius:8px;background:var(--accent,#4f46e5);color:#fff;}'
  ].join('');
  document.head.appendChild(style);

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function millis(value) {
    if (!value) return 0;
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (value instanceof Date) return value.getTime();
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (typeof window.loadScript === 'function') {
        window.loadScript(src).then(resolve, reject);
        return;
      }
      var existing = document.querySelector('script[src="' + src + '"]');
      if (existing) { resolve(); return; }
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function firebaseReady() {
    return typeof firebase !== 'undefined' &&
      firebase.apps && firebase.apps.length &&
      typeof firebase.firestore === 'function';
  }

  function waitForFirebase(attempt) {
    if (firebaseReady()) return Promise.resolve();
    if (typeof window.ensureFirebase === 'function') {
      return new Promise(function (resolve) {
        window.ensureFirebase(function () { resolve(); });
      });
    }
    if (attempt > 30) return Promise.reject(new Error('Firebase unavailable'));
    return new Promise(function (resolve) {
      setTimeout(function () { waitForFirebase(attempt + 1).then(resolve, resolve); }, 150);
    });
  }

  function fileUrl(data) {
    if (data.downloadUrl) return Promise.resolve(data.downloadUrl);
    var path = data.filePath || data.storagePath || '';
    if (!path || typeof firebase.storage !== 'function') return Promise.resolve('');
    return firebase.storage().ref(path).getDownloadURL().catch(function () { return ''; });
  }

  function card(data) {
    var urlPromise = fileUrl(data);
    var cardEl = el('div', 'kb-contrib-card');
    var body = el('div', 'kb-contrib-body');
    var heading = el('h3');
    heading.appendChild(el('span', 'kb-contrib-pill', TYPES[data.type] || 'Shared'));
    heading.appendChild(document.createTextNode(data.title || data.fileName || 'Study material'));

    var meta = [];
    if (data.displayName) meta.push('by ' + data.displayName);
    var year = data.academicYear || data.year || '';
    if (year) meta.push(year);
    if (data.description) meta.push(data.description);
    body.appendChild(heading);
    body.appendChild(el('p', null, meta.join(' · ')));
    cardEl.appendChild(body);

    urlPromise.then(function (url) {
      if (!url) return;
      var link = el('a', 'kb-contrib-link', 'Open PDF');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      cardEl.appendChild(link);
    });
    return cardEl;
  }

  waitForFirebase(0)
    .then(function () {
      if (typeof firebase.storage !== 'function') {
        return loadScript('https://cdnjs.cloudflare.com/ajax/libs/firebase/7.14.1-0/firebase-storage.js');
      }
    })
    .then(function () {
      firebase.firestore()
        .collection('contributions')
        .where('subjectCode', '==', code)
        .where('status', '==', 'approved')
        .limit(12)
        .onSnapshot(function (snapshot) {
          var docs = [];
          snapshot.forEach(function (doc) { docs.push(doc.data()); });
          host.textContent = '';
          if (!docs.length) return;
          docs.sort(function (a, b) {
            return millis(b.createdAt || b.submittedAt) - millis(a.createdAt || a.submittedAt);
          });

          var head = el('div', 'kb-contribs-head');
          head.appendChild(el('h2', null, 'Student contributions'));
          head.appendChild(el('span', null, 'Shared by students · approved by moderators'));
          host.appendChild(head);
          docs.forEach(function (data) { host.appendChild(card(data)); });
        }, function (error) {
          console.warn('contribs.js snapshot:', error && error.message ? error.message : error);
        });
    })
    .catch(function (error) {
      console.warn('contribs.js:', error && error.message ? error.message : error);
    });
})();
