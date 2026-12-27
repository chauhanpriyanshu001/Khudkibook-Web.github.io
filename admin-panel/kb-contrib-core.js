// kb-contrib-core.js — shared contribution/rewards helpers for admin panel.
// Firebase compat SDK (v7) must be loaded before this file.
(function () {
  'use strict';

  var CFG = {
    apiKey: 'AIzaSyCOtzUhhTUVpFcieuCNWJ1F6IG4uyM5D8I',
    authDomain: 'khudkibook-7c412.firebaseapp.com',
    projectId: 'khudkibook-7c412',
    storageBucket: 'khudkibook-7c412.firebasestorage.app',
    messagingSenderId: '545584931269',
    appId: '1:545584931269:web:bce2eda6f613007ae82bac',
    measurementId: 'G-W3YGP01PX3'
  };

  var TYPE_LABELS = {
    notes: 'Notes', practical: 'Practical', pyq: 'PYQ',
    'paper-solution': 'Paper Solution', book: 'Book', other: 'Other'
  };
  var POINTS = { notes: 50, practical: 40, pyq: 30, 'paper-solution': 70, book: 80, other: 20 };
  var DAILY_APPROVAL_CAP = 10;

  function ensureFirebase(services, cb) {
    if (typeof firebase === 'undefined') { alert('Firebase SDK not loaded.'); return; }
    if (!firebase.apps.length) firebase.initializeApp(CFG);
    if (cb) cb();
    return true;
  }

  function db() { return firebase.firestore(); }

  function isAdminValue(v) { return v === true || v === 'true' || v === 1 || v === '1'; }

  function checkIsAdmin(uid, cb) {
    // Check both sources; owner can always read own users/{uid}.
    db().collection('users').doc(uid).get().then(function (userDoc) {
      var userIsAdmin = userDoc.exists && isAdminValue((userDoc.data() || {}).isAdmin);
      if (userIsAdmin) { cb(true); return; }
      // Try admins collection (may be blocked by rules for non-admins; that's ok).
      return db().collection('admins').doc(uid).get().then(function (adminDoc) {
        cb(adminDoc.exists);
      }).catch(function () {
        cb(false);
      });
    }).catch(function () {
      // Fallback: try admins doc directly.
      db().collection('admins').doc(uid).get().then(function (adminDoc) {
        cb(adminDoc.exists);
      }).catch(function () { cb(false); });
    });
  }

  function getAdminStatus(user, cb) {
    var uid = user && user.uid;
    if (!uid) return cb({ isAdmin: false, reason: 'not-signed-in' });
    var result = { isAdmin: false, uid: uid, email: user.email || '', checks: {} };
    db().collection('users').doc(uid).get().then(function (userDoc) {
      result.checks.userDocExists = userDoc.exists;
      result.checks.userIsAdmin = userDoc.exists && isAdminValue((userDoc.data() || {}).isAdmin);
      if (result.checks.userIsAdmin) { result.isAdmin = true; result.reason = 'users.isAdmin'; cb(result); return; }
      return db().collection('admins').doc(uid).get().then(function (adminDoc) {
        result.checks.adminDocExists = adminDoc.exists;
        if (adminDoc.exists) { result.isAdmin = true; result.reason = 'admins/{uid}'; }
        else { result.reason = 'no-admin-record'; }
        cb(result);
      }).catch(function (e) {
        result.checks.adminDocError = e && e.code || String(e);
        result.reason = result.isAdmin ? result.reason : 'no-admin-record';
        cb(result);
      });
    }).catch(function (e) {
      result.checks.userDocError = e && e.code || String(e);
      db().collection('admins').doc(uid).get().then(function (adminDoc) {
        result.checks.adminDocExists = adminDoc.exists;
        result.isAdmin = !!adminDoc.exists;
        result.reason = adminDoc.exists ? 'admins/{uid}' : 'checks-failed';
        cb(result);
      }).catch(function (e2) {
        result.checks.adminDocError = e2 && e2.code || String(e2);
        result.reason = 'checks-failed';
        cb(result);
      });
    });
  }

  function pointsFor(type) { return POINTS[type] || 20; }

  function fmtDateTime(value) {
    if (!value) return '—';
    var d;
    if (typeof value.toDate === 'function') d = value.toDate();
    else if (value instanceof Date) d = value;
    else if (typeof value === 'number') d = new Date(value);
    else if (typeof value === 'string') d = new Date(value);
    else return '—';
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString();
  }

  function startOfTodayMs() {
    var d = new Date(); d.setHours(0,0,0,0); return d.getTime();
  }

  function approvalsToday(uid, cb) {
    var start = startOfTodayMs();
    db().collection('contributions')
      .where('uid', '==', uid).where('status', '==', 'approved').get()
      .then(function (qs) {
        var n = 0;
        qs.forEach(function (doc) {
          var t = doc.data().approvedAt || doc.data().reviewedAt || 0;
          if (typeof t.toDate === 'function') t = t.toDate().getTime();
          if (typeof t === 'number' && t >= start) n++;
        });
        cb(n);
      }).catch(function () { cb(0); });
  }

  function awardApproval(contributionId, cb) {
    var ref = db().collection('contributions').doc(contributionId);
    db().runTransaction(function (tx) {
      return tx.get(ref).then(function (snap) {
        if (!snap.exists) throw new Error('Contribution not found.');
        var c = snap.data();
        if (c.status !== 'pending') throw new Error('Contribution is not pending.');
        var points = pointsFor(c.type);
        var pioneerBonus = 0;
        var userRef = db().collection('users').doc(c.uid);
        return tx.get(userRef).then(function (userSnap) {
          var total = points + pioneerBonus;
          tx.update(ref, {
            status: 'approved',
            pointsAwarded: total,
            pioneerBonus: pioneerBonus > 0,
            approvedAt: firebase.firestore.FieldValue.serverTimestamp(),
            reviewedAt: firebase.firestore.FieldValue.serverTimestamp(),
            reviewedBy: firebase.auth().currentUser ? firebase.auth().currentUser.uid : null
          });
          if (userSnap.exists) {
            tx.update(userRef, {
              points: firebase.firestore.FieldValue.increment(total),
              contributionsCount: firebase.firestore.FieldValue.increment(1)
            });
          }
          var ledgerRef = db().collection('pointsLedger').doc();
          tx.set(ledgerRef, {
            uid: c.uid, delta: total, reason: 'contribution-approved',
            contributionId: contributionId, createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          return { points: total, pioneerBonus: pioneerBonus > 0 };
        });
      });
    }).then(function (result) { cb(null, result); })
      .catch(function (err) { cb(err); });
  }

  function rejectContribution(contributionId, note, cb) {
    db().collection('contributions').doc(contributionId).update({
      status: 'rejected',
      reviewNote: note || '',
      reviewedAt: firebase.firestore.FieldValue.serverTimestamp(),
      reviewedBy: firebase.auth().currentUser ? firebase.auth().currentUser.uid : null
    }).then(function () { cb(null); }).catch(function (err) { cb(err); });
  }

  window.KBAdmin = { CFG: CFG, ensureFirebase: ensureFirebase, checkIsAdmin: checkIsAdmin, getAdminStatus: getAdminStatus, isAdminValue: isAdminValue };
  window.KBContrib = {
    ensureFirebase: ensureFirebase,
    checkIsAdmin: checkIsAdmin,
    getAdminStatus: getAdminStatus,
    pointsFor: pointsFor,
    fmtDateTime: fmtDateTime,
    approvalsToday: approvalsToday,
    awardApproval: awardApproval,
    rejectContribution: rejectContribution,
    TYPE_LABELS: TYPE_LABELS,
    DAILY_APPROVAL_CAP: DAILY_APPROVAL_CAP,
    CFG: CFG
  };
})();
