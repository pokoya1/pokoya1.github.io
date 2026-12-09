/* RC03 recording addon (Muse, 2026-12-09). Independent module:
   captures the existing #stage canvas only. Does not modify RC02/RC03
   files, motion, or rendering. Loaded only by rc03-rec.html. */
(function () {
  'use strict';
  var MIME_CANDIDATES = [
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm'
  ];
  var MAX_SECONDS = 40;

  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    for (var i = 0; i < MIME_CANDIDATES.length; i++) {
      try { if (MediaRecorder.isTypeSupported(MIME_CANDIDATES[i])) return MIME_CANDIDATES[i]; } catch (e) {}
    }
    return '';
  }
  function stamp() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  function init() {
    var canvas = document.getElementById('stage');
    if (!canvas) return;
    // Panel: place right after the RC03 sway panel if present, else after the canvas block.
    var panel = document.createElement('section');
    panel.id = 'recordPanel';
    panel.innerHTML =
      '<h2>録画（追加モジュール）</h2>' +
      '<div class="line">' +
      '<button id="recBtn" type="button">● 録画開始</button>' +
      '<span id="recInfo" role="status">表示中の画角のまま録画します。録画中の表示切替は避けてください。</span>' +
      '</div>' +
      '<div class="line" id="recResult" hidden><a id="recLink" href="#" download>動画を保存</a><span id="recMeta"></span></div>' +
      '<small>MP4 で記録できる環境では MP4、できない環境では WebM になります。最大 ' + MAX_SECONDS + ' 秒で自動停止します。</small>';
    var swayBtn = document.getElementById('swayToggle');
    var host = swayBtn ? (swayBtn.closest('section') || swayBtn.parentElement) : null;
    if (host && host.parentElement) host.parentElement.insertBefore(panel, host.nextSibling);
    else if (canvas.parentElement) canvas.parentElement.appendChild(panel);

    var btn = document.getElementById('recBtn');
    var info = document.getElementById('recInfo');
    var result = document.getElementById('recResult');
    var link = document.getElementById('recLink');
    var meta = document.getElementById('recMeta');

    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      btn.disabled = true;
      info.textContent = 'このブラウザでは録画（MediaRecorder）に未対応です。';
      return;
    }

    var recorder = null, chunks = [], startedAt = 0, timer = null, lastUrl = null;

    function elapsed() { return startedAt ? (Date.now() - startedAt) / 1000 : 0; }
    function stop() {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
    }
    function start() {
      var mime = pickMime();
      if (mime === null) { info.textContent = 'このブラウザでは録画に未対応です。'; return; }
      chunks = [];
      var stream = canvas.captureStream(30);
      try {
        recorder = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 }) : new MediaRecorder(stream, { videoBitsPerSecond: 4_000_000 });
      } catch (e) {
        info.textContent = '録画を開始できませんでした: ' + e.message;
        return;
      }
      recorder.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
      recorder.onstop = function () {
        clearInterval(timer); timer = null;
        var type = recorder.mimeType || mime || 'video/webm';
        var blob = new Blob(chunks, { type: type });
        var isMp4 = type.indexOf('mp4') >= 0;
        var name = 'ponchan_rc03_' + stamp() + (isMp4 ? '.mp4' : '.webm');
        if (lastUrl) URL.revokeObjectURL(lastUrl);
        lastUrl = URL.createObjectURL(blob);
        link.href = lastUrl; link.download = name;
        link.textContent = '動画を保存（' + name + '）';
        meta.textContent = ' ' + (isMp4 ? 'MP4' : 'WebM') + ' / ' + (blob.size / 1024 / 1024).toFixed(2) + ' MB';
        result.hidden = false;
        window.PawnRecordLast = { blob: blob, type: type, name: name };
        btn.textContent = '● 録画開始';
        info.textContent = '録画が終わりました。下のリンクから保存できます。';
        recorder = null;
      };
      startedAt = Date.now();
      recorder.start(250);
      btn.textContent = '■ 録画停止';
      result.hidden = true;
      info.textContent = '録画中… 0.0 秒';
      timer = setInterval(function () {
        var t = elapsed();
        info.textContent = '録画中… ' + t.toFixed(1) + ' 秒';
        if (t >= MAX_SECONDS) stop();
      }, 250);
    }
    btn.addEventListener('click', function () {
      if (recorder) stop(); else start();
    });
    window.PawnRecord = { start: start, stop: stop, isRecording: function () { return !!recorder; } };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
