/* GTG Fitness - Attendance QR scanner (trainer, admin, owner Attendance pages).
 *
 * Adds a "Scan Member QR" card above the check-in / out log. The staff member points the camera
 * at the QR code on the member's Attendance page (or types the 6-letter code under it).
 * The first scan checks the member IN, scanning again checks them OUT
 * (GTG_ATTENDANCE_QR.scan in attendance-qr.js does the checking and writes the log).
 *
 * Load after attendance-channel.js and attendance-qr.js:
 *   <link rel="stylesheet" href="attendance-scanner.css" />
 *   <script src="attendance-qr.js"></script>
 *   <script src="attendance-scanner.js"></script>
 */
(function () {
  'use strict';

  var JSQR_URL = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
  var SYNC_KEYS = ['gtg_attendance_qr', 'gtg_attendance_channel_v1'];
  var PAUSE_MS = 3000;                       // ignore the same code for a moment after a scan

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // newest member codes + log from the database before checking a code
  function fresh() {
    return window.GTGDB && GTGDB.refresh ? GTGDB.refresh(SYNC_KEYS) : Promise.resolve(false);
  }

  var jsqrLoading = null;
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    if (jsqrLoading) return jsqrLoading;
    jsqrLoading = new Promise(function (ok, fail) {
      var s = document.createElement('script');
      s.src = JSQR_URL;
      s.onload = function () { window.jsQR ? ok(window.jsQR) : fail(new Error('jsQR missing')); };
      s.onerror = function () { jsqrLoading = null; fail(new Error('Could not load the QR reader.')); };
      document.head.appendChild(s);
    });
    return jsqrLoading;
  }

  function mount(host) {
    var card = el('section', 'card att-scan');
    card.setAttribute('aria-labelledby', 'att-scan-heading');
    var head = el('div', 'att-scan__head');
    var h = el('h2', 'card-heading', 'Scan Member QR');
    h.id = 'att-scan-heading';
    var toggle = el('button', 'btn btn-navy', 'Open Camera');
    toggle.type = 'button';
    head.appendChild(h); head.appendChild(toggle);

    var hint = el('p', 'att-scan__hint',
      'Point the camera at the QR code on the member\'s Attendance page. First scan checks them in, the next scan checks them out.');

    var stage = el('div', 'att-scan__stage');
    stage.hidden = true;
    var video = el('video', 'att-scan__video');
    video.setAttribute('playsinline', ''); video.muted = true;
    var frame = el('div', 'att-scan__frame');
    stage.appendChild(video); stage.appendChild(frame);

    var form = el('form', 'att-scan__manual');
    var label = el('label', 'visually-hidden', 'Code under the QR');
    label.setAttribute('for', 'att-scan-code');
    var input = el('input', 'att-scan__input');
    input.id = 'att-scan-code'; input.placeholder = 'Or type the 6-letter code'; input.maxLength = 6;
    input.autocomplete = 'off'; input.setAttribute('autocapitalize', 'characters');
    var submit = el('button', 'btn btn-navy', 'Check');
    submit.type = 'submit';
    form.appendChild(label); form.appendChild(input); form.appendChild(submit);

    var result = el('p', 'att-scan__result');
    result.setAttribute('role', 'status'); result.setAttribute('aria-live', 'polite');

    card.appendChild(head); card.appendChild(hint); card.appendChild(stage);
    card.appendChild(form); card.appendChild(result);
    host.parentNode.insertBefore(card, host);

    /* ---------- result ---------- */
    function show(kind, text) {
      result.className = 'att-scan__result att-scan__result--' + kind;
      result.textContent = text;
    }
    var busy = false, lastCode = '', lastAt = 0;

    function handle(codeText) {
      if (busy) return;
      if (codeText === lastCode && Date.now() - lastAt < PAUSE_MS) return;
      lastCode = codeText; lastAt = Date.now();
      busy = true;
      show('wait', 'Checking code...');
      fresh().then(function () {
        var api = window.GTG_ATTENDANCE_QR;
        if (!api) { show('err', 'Attendance is not available on this page.'); return; }
        var r = api.scan(codeText);
        if (!r.ok) { show('err', r.reason); return; }
        var rec = (api.byShortCode && api.byShortCode(codeText.split('|')[2])) || {};
        var who = rec.name || r.userId;
        var at = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        show('ok', (r.action === 'in' ? 'Checked IN: ' : 'Checked OUT: ') + who + ' (' + at + ')');
        if (navigator.vibrate) { try { navigator.vibrate(120); } catch (e) { /* ignore */ } }
      }).then(function () { busy = false; }, function () { busy = false; show('err', 'Could not check the code. Try again.'); });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var short = input.value.trim().toUpperCase();
      if (short.length !== 6) { show('err', 'Type the 6-letter code shown under the member\'s QR.'); return; }
      show('wait', 'Checking code...');
      fresh().then(function () {
        var api = window.GTG_ATTENDANCE_QR;
        var rec = api && api.byShortCode ? api.byShortCode(short) : null;
        if (!rec) { show('err', 'Code not recognised. Ask the member to generate a new QR.'); return; }
        lastCode = ''; input.value = '';
        handle(rec.code);
      });
    });

    /* ---------- camera ---------- */
    var stream = null, timer = null, detector = null, canvas = null, ctx = null;

    function stop() {
      clearInterval(timer); timer = null;
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null; video.srcObject = null;
      stage.hidden = true; toggle.textContent = 'Open Camera';
    }

    function readFrame() {
      if (!stream || video.readyState < 2 || busy) return;
      if (detector) {
        detector.detect(video).then(function (codes) {
          if (codes && codes[0] && codes[0].rawValue) handle(codes[0].rawValue);
        }).catch(function () { /* next frame */ });
        return;
      }
      var w = video.videoWidth, hgt = video.videoHeight;
      if (!w || !hgt) return;
      var scale = Math.min(1, 640 / w);
      canvas.width = Math.round(w * scale); canvas.height = Math.round(hgt * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (code && code.data) handle(code.data);
    }

    function start() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        show('err', 'This browser cannot open the camera. Type the code instead.');
        return;
      }
      toggle.disabled = true;
      show('wait', 'Opening camera...');
      var reader = ('BarcodeDetector' in window)
        ? window.BarcodeDetector.getSupportedFormats().then(function (f) {
            if (f.indexOf('qr_code') > -1) { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); return; }
            return loadJsQR();
          }).catch(loadJsQR)
        : loadJsQR();
      reader.then(function () {
        if (!detector) { canvas = document.createElement('canvas'); ctx = canvas.getContext('2d', { willReadFrequently: true }); }
        return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      }).then(function (s) {
        stream = s; video.srcObject = s;
        return video.play();
      }).then(function () {
        stage.hidden = false; toggle.textContent = 'Close Camera';
        show('wait', 'Ready - show the member\'s QR to the camera.');
        timer = setInterval(readFrame, 250);
      }).catch(function (err) {
        stop();
        var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        show('err', denied ? 'Camera permission was blocked. Allow the camera for this site, or type the code.'
                           : (err && err.message) || 'Could not open the camera. Type the code instead.');
      }).then(function () { toggle.disabled = false; });
    }

    toggle.addEventListener('click', function () { if (stream) stop(); else start(); });
    window.addEventListener('pagehide', stop);
    document.addEventListener('visibilitychange', function () { if (document.hidden && stream) stop(); });
  }

  function init() {
    var host = document.querySelector('[data-attendance-channel]');
    var actor = host && host.getAttribute('data-actor');
    if (!host || ['trainer', 'admin', 'owner'].indexOf(actor) < 0) return;   // staff pages only
    if (document.querySelector('.app-main.is-locked')) return;                // page blocked for this login (auth.js)
    if (window.GTGDB && GTGDB.enabled) {                                      // real logins: staff only
      var s = GTGDB.session(), role = s && s.profile && s.profile.role;
      if (['trainer', 'admin', 'owner'].indexOf(role) < 0) return;
    }
    mount(host);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
