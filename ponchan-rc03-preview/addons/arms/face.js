// addons/arms/face.js - Face02 3-axis manual control (RC06, 2026-12-12).
// Independent module: builds its panel into the aside and exposes
// window.FaceControl.opts() for app.js. Removing this script tag disables
// manual face control (auto tracks only). Manual locks, including 0deg,
// take priority over automatic nod/tilt/yaw.
(() => {
  const axes = [
    { key: 'yaw', label: 'Yaw 左右', min: -15, max: 15 },
    { key: 'pitch', label: 'Pitch 上下', min: -4.5, max: 6 },
    { key: 'roll', label: 'Roll 傾き', min: -4, max: 4 },
  ];
  const locks = [null, null, null];
  const aside = document.querySelector('aside');
  if (!aside) return;
  const panel = document.createElement('div');
  panel.id = 'facePanel';
  panel.innerHTML = '<div class="rule"></div><h2>顔の3軸（Face 02）</h2>' +
    axes.map((a, i) =>
      '<label style="display:flex;align-items:center;gap:6px">' + a.label +
      ' <input id="face_' + a.key + '" type="range" min="' + a.min + '" max="' + a.max +
      '" step="0.5" value="0" style="flex:1"> <output id="face_' + a.key + '_v">自動</output></label>'
    ).join('') +
    '<div class="poses"><button id="faceReset" type="button">正面復帰（手動解除）</button>' +
    '<button id="faceZero" type="button">3軸0°固定</button></div>' +
    '<label><input id="faceAutoNod" type="checkbox" checked>自動頷き</label> ' +
    '<label><input id="faceAutoTilt" type="checkbox" checked>自動傾斜</label>' +
    '<p class="hint">スライダーを動かすとその軸は手動固定（0°含む）。通常域 Yaw±15° / Pitch±4.5° / Roll±2°、Pitch下6°とRoll±4°は限界確認用。</p>';
  const hint = aside.querySelector('.hint');
  if (hint) aside.insertBefore(panel, hint); else aside.appendChild(panel);
  const outs = axes.map(a => document.getElementById('face_' + a.key + '_v'));
  axes.forEach((a, i) => {
    document.getElementById('face_' + a.key).addEventListener('input', e => {
      locks[i] = Number(e.target.value);
      outs[i].textContent = locks[i].toFixed(1) + '°';
    });
  });
  document.getElementById('faceReset').addEventListener('click', () => {
    axes.forEach((a, i) => {
      locks[i] = null;
      document.getElementById('face_' + a.key).value = 0;
      outs[i].textContent = '自動';
    });
  });
  document.getElementById('faceZero').addEventListener('click', () => {
    axes.forEach((a, i) => {
      locks[i] = 0;
      document.getElementById('face_' + a.key).value = 0;
      outs[i].textContent = '0.0°';
    });
  });
  window.FaceControl = {
    opts: () => ({
      locks: [...locks],
      autoNod: document.getElementById('faceAutoNod').checked,
      autoTilt: document.getElementById('faceAutoTilt').checked,
    }),
  };
})();
