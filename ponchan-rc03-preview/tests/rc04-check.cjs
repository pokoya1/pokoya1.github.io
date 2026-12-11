/* Regression test for the scripts and file routes used by rc04.html. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'rc04.html'), 'utf8');
const pending = new Map();
const loadedImages = new Set();
let nextFrame = 0;
let paints = 0;
const handlers = {};

function element(target = {}) {
  return Object.assign(target, {
    disabled: true, dataset: {}, style: {}, listeners: {}, attributes: {},
    classList: { add() {}, toggle() {} },
    setAttribute(key, value) { this.attributes[key] = value; },
    addEventListener(name, callback) { this.listeners[name] = callback; },
    fire(name, value) { if (value !== undefined) this.value = value; return this.listeners[name]?.({target: this}); }
  });
}
function canvas() {
  let stack = 0;
  const canvas = {width: 1024, height: 1024};
  const context = {
    canvas, clearRect() {},
    drawImage(image, ...args) {
      assert(image && image.width > 0);
      assert(args.every(Number.isFinite));
      paints++;
    },
    setTransform(...args) { assert(args.every(Number.isFinite)); },
    transform(...args) { assert(args.every(Number.isFinite)); },
    translate() {}, scale() {}, rotate() {},
    save() { stack++; }, restore() { assert(stack-- > 0); },
    check() { assert.equal(stack, 0); }
  };
  canvas.getContext = () => context;
  return canvas;
}
const nodes = Object.fromEntries([...page.matchAll(/id="([^"]+)"/g)].map(m => [m[1], element()]));
nodes.stage = element(canvas());
const buttons = [...page.matchAll(/data-test="([^"]+)"/g)].map(m => {
  const button = element();
  button.dataset.test = m[1];
  return button;
});
const document = {
  hidden: false, createElement: canvas, querySelector: () => element(),
  getElementById: id => nodes[id],
  querySelectorAll: query => query === '[data-test]' ? buttons : [...Object.values(nodes), ...buttons],
  addEventListener: (name, callback) => { handlers[name] = callback; }
};
class Image {
  set src(relative) {
    assert(!relative.startsWith('data:'), 'RC04 should use separate image files');
    const file = path.resolve(root, relative);
    assert(file.startsWith(root + path.sep));
    this.width = this.height = 1024;
    if (fs.existsSync(file)) {
      loadedImages.add(relative);
      queueMicrotask(() => this.onload());
    } else queueMicrotask(() => this.onerror());
  }
}
const window = {addEventListener: () => {}};
const context = vm.createContext({window, document, Image,
  requestAnimationFrame: callback => { pending.set(++nextFrame, callback); return nextFrame; },
  cancelAnimationFrame: id => pending.delete(id)
});
for (const match of page.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  vm.runInContext(fs.readFileSync(path.join(root, match[1]), 'utf8'), context, {filename: match[1]});
}

function tick(ms) {
  const frames = [...pending.values()];
  pending.clear();
  for (const fn of frames) fn(ms);
  assert(pending.size <= 1);
  nodes.stage.getContext('2d').check();
}
function click(id) { return nodes[id].fire('click'); }
function input(id, value) { nodes[id].fire('input', value); }

async function main() {
  await new Promise(resolve => setImmediate(resolve));
  assert(window.pawnTest.ready);
  assert.equal(nodes.modeToggle.attributes['aria-pressed'], 'true');
  assert(![...loadedImages].some(name => name.includes('/media/hair/')));
  assert([...loadedImages].some(name => name.includes('/media/arms/')));
  assert([...loadedImages].some(name => name.includes('/media/strings/')));

  const test = window.pawnTest;
  const state = () => window.pawnState;
  const sample = (kind, time) => test.renderAt(time, kind);
  assert(sample('breath', 1.7).breath > .5);
  assert(sample('eyes', .6).eye > 0);
  assert(sample('arms', 2.1).elbowR > 0);
  assert(Math.abs(sample('neck', 1).roll) > 0);
  assert(sample('strings', .8).stringLeft > 0);
  const fullScene = Array.from({length: 301}, (_, i) => sample('scene', i/10));
  assert(fullScene.some(a => a.breath > .5 && a.elbowR+a.elbowL > 0 && Math.abs(a.roll) > .2 && a.mouth !== 'rest'));
  assert(fullScene.some(a => a.breath > .5 && a.elbowR+a.elbowL > 0 && a.eye > 8));

  click('full');
  click('reset');
  assert.equal(state().roll, 0);
  input('breath', 1); input('armR', 8); input('elbowR', 10);
  assert.equal(state().breath, 1);
  assert.equal(state().elbowR, 10);
  click('modeToggle');
  assert(nodes.elbowR.disabled);
  click('modeToggle');
  assert(!nodes.elbowR.disabled);
  await click('splitHair');
  assert.equal(nodes.splitHair.attributes['aria-pressed'], 'true');
  assert([...loadedImages].some(name => name.includes('/media/hair/')));
  click('reset');
  assert.equal(nodes.splitHair.attributes['aria-pressed'], 'false');
  assert.equal(state().breath, 0);
  assert.equal(state().armR, 0);

  input('seek', 9);
  click('play'); click('play');
  assert.equal(pending.size, 1);
  tick(1); tick(1001);
  assert.equal(state().elapsed, 10);
  click('pause');
  assert.equal(pending.size, 0);
  assert.equal(state().elapsed, 10);
  click('play'); tick(1002); tick(1202);
  assert(state().elapsed > 10);
  document.hidden = true;
  handlers.visibilitychange();
  assert.equal(pending.size, 0);
  document.hidden = false;
  click('reset');
  click('play');
  for(let i=0;i<=1800;i++) tick(1000+i*(1000/60));
  assert.equal(state().elapsed, 30);
  assert.equal(state().running, false);
  assert.equal(state().roll, 0);
  assert.equal(state().armR, 0);
  assert.equal(pending.size, 0);
  console.log(JSON.stringify({imageRoutes:loadedImages.size, simulatedFrames:1801, imageDrawCalls:paints,
    playback:true, isolation:true, hairLazyLoad:true, seekPauseResume:true, visibilityPause:true, neutralReturn:true}));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
