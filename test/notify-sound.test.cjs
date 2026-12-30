// dsh-notify-sound 离线回归测试：在插件根目录运行 `npm test`（或 `node --test`）。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const clientPath = path.join(__dirname, "..", "lib", "client.cjs");
const source = fs.readFileSync(clientPath, "utf8");

const KINDS = {
  done: { detail: "done-detail" },
  confirm: { detail: "confirm-detail" },
  error: { detail: "error-detail" },
};

let compiled;
function compileTrackSessions(prefs, playChime) {
  if (compiled === undefined) {
    const start = source.indexOf("function trackSessions(ctx, store) {");
    assert.ok(start >= 0, "lib/client.cjs 里找不到 trackSessions");
    let depth = 0;
    let end = -1;
    for (let i = source.indexOf("{", start); i < source.length; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    assert.ok(end > start, "trackSessions 函数体不完整");
    compiled = new Function("prefs", "playChime", "KINDS", source.slice(start, end + 1) + "\nreturn trackSessions;");
  }
  return compiled(prefs, playChime, KINDS);
}

let noticeStoreCompiled;
function compileNoticeStore() {
  if (noticeStoreCompiled === undefined) {
    const start = source.indexOf("class NoticeStore {");
    assert.ok(start >= 0, "lib/client.cjs 里找不到 NoticeStore");
    let depth = 0;
    let end = -1;
    for (let i = source.indexOf("{", start); i < source.length; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    assert.ok(end > start, "NoticeStore 类不完整");
    noticeStoreCompiled = new Function("KINDS", "NOTICE_TTL_MS", "MIN_GAP_MS", source.slice(start, end + 1) + "\nreturn NoticeStore;")(
      KINDS,
      20000,
      1500
    );
  }
  return noticeStoreCompiled;
}

/** 走真实模块入口，取 factory 导出的 apply / inject（不渲染界面）。 */
function loadExports() {
  let definition;
  const window = {
    __ModuleLoader__: {
      load(value) {
        definition = value;
      },
    },
    addEventListener() {},
    removeEventListener() {},
  };
  vm.runInNewContext(source, { window, console }, { filename: clientPath });
  assert.ok(definition !== undefined, "client.cjs 应通过 window.__ModuleLoader__.load 注册");
  assert.equal(definition.id, "dsh-notify-sound");
  return definition.factory((name) => {
    assert.equal(name, "react", "factory 只应 require react");
    return { createElement: () => null };
  });
}

const base = (patch = {}) => ({
  running: true,
  pendingInteraction: undefined,
  completionUnread: false,
  completionFailed: false,
  ...patch,
});

function createHarness({ getService, prefs = { banner: true, sound: true }, allowSound = true }) {
  const session = { snapshot: new Map(), listener: null };
  const service = {
    getSnapshot: () => session.snapshot,
    subscribe(listener) {
      session.listener = listener;
      return () => {
        if (session.listener === listener) session.listener = null;
      };
    },
  };
  const pushes = [];
  const sounds = [];
  const state = { ...prefs };
  const trackSessions = compileTrackSessions(
    { getSnapshot: () => state },
    () => {
      sounds.push(1);
    }
  );
  const store = {
    push(kind, detail) {
      pushes.push([kind, detail]);
    },
    allowSound: () => allowSound,
  };
  const ctx = { get: (name) => getService(name, service) };
  const dispose = trackSessions(ctx, store);
  return {
    pushes,
    sounds,
    state,
    subscribed: () => session.listener !== null,
    emit(snapshot) {
      session.snapshot = snapshot;
      if (session.listener !== null) session.listener();
    },
    dispose: () => {
      if (typeof dispose === "function") dispose();
    },
  };
}

test("inject 不要求 uiSession 状态服务（旧版也能激活）", () => {
  const exports = loadExports();
  assert.ok(Array.isArray(exports.inject));
  assert.deepEqual([...exports.inject].sort(), ["sessions", "slots"]);
  assert.equal(exports.inject.includes("uiSession:sessionStatus"), false);
  assert.equal(exports.inject.includes("uiSession.sessionStatus"), false);
  assert.equal(typeof exports.apply, "function");
});

test("0.4.0：优先取冒号键 uiSession:sessionStatus，running→false 触发完成通知与声音", () => {
  const asked = [];
  const h = createHarness({
    getService(name, service) {
      asked.push(name);
      if (name === "uiSession:sessionStatus") return service;
      if (name === "uiSession.sessionStatus") throw new Error("colon key already worked; must not fall back");
      if (name === "uiSession") throw new Error('cannot get property "uiSession" without inject');
      return undefined;
    },
  });
  assert.equal(h.subscribed(), true);
  assert.deepEqual(asked, ["uiSession:sessionStatus"]);
  h.emit(new Map([["s1", base()]])); // 首次观测只做基线
  assert.deepEqual(h.pushes, []);
  h.emit(new Map([["s1", base({ running: false })]]));
  assert.deepEqual(h.pushes, [["done", "done-detail"]]);
  assert.equal(h.sounds.length, 1);
  h.dispose();
});

test("0.3.x：冒号键不存在时回退到点号服务 uiSession.sessionStatus", () => {
  const asked = [];
  const h = createHarness({
    getService(name, service) {
      asked.push(name);
      if (name === "uiSession:sessionStatus") throw new Error("no such service");
      if (name === "uiSession.sessionStatus") return service;
      if (name === "uiSession") throw new Error("dot key already worked; must not fall back");
      return undefined;
    },
  });
  assert.equal(h.subscribed(), true);
  assert.deepEqual(asked, ["uiSession:sessionStatus", "uiSession.sessionStatus"]);
  h.emit(new Map([["s2", base()]]));
  h.emit(new Map([["s2", base({ running: false })]]));
  assert.deepEqual(h.pushes, [["done", "done-detail"]]);
  h.dispose();
});

test("更旧版本：冒号与点号服务都没有时回退到 uiSession.sessionStatus 属性", () => {
  const h = createHarness({
    getService(name, service) {
      if (name === "uiSession") return { sessionStatus: service };
      return undefined;
    },
  });
  assert.equal(h.subscribed(), true);
  h.emit(new Map([["s3", base()]]));
  h.emit(new Map([["s3", base({ running: false })]]));
  assert.deepEqual(h.pushes, [["done", "done-detail"]]);
  h.dispose();
});

test("completionFailed+completionUnread 判为 error，旧字段 error 也兼容", () => {
  const h = createHarness({
    getService(name, service) {
      if (name === "uiSession:sessionStatus") return service;
      return undefined;
    },
  });
  h.emit(new Map([["s1", base()]]));
  h.emit(new Map([["s1", base({ running: false, completionUnread: true, completionFailed: true })]]));
  assert.deepEqual(h.pushes.at(-1), ["error", "error-detail"]);

  h.emit(new Map([["s1", base()]]));
  h.emit(new Map([["s1", base({ running: false, completionUnread: true, error: true })]]));
  assert.deepEqual(h.pushes.at(-1), ["error", "error-detail"]);
  assert.equal(h.pushes.length, 2);
  h.dispose();
});

test("待确认出现时判为 confirm", () => {
  const h = createHarness({
    getService(name, service) {
      if (name === "uiSession:sessionStatus") return service;
      return undefined;
    },
  });
  h.emit(new Map([["s1", base()]]));
  h.emit(new Map([["s1", base({ pendingInteraction: { kind: "approval" } })]]));
  assert.deepEqual(h.pushes, [["confirm", "confirm-detail"]]);
  assert.equal(h.sounds.length, 1);
  h.dispose();
});

test("偏好开关：关通知条只出声，关声音只弹通知条", () => {
  for (const scenario of [
    { prefs: { banner: false, sound: true }, pushes: [], sounds: 1 },
    { prefs: { banner: true, sound: false }, pushes: [["done", "done-detail"]], sounds: 0 },
  ]) {
    const h = createHarness({
      prefs: scenario.prefs,
      getService(name, service) {
        if (name === "uiSession:sessionStatus") return service;
        return undefined;
      },
    });
    h.emit(new Map([["s1", base()]]));
    h.emit(new Map([["s1", base({ running: false })]]));
    assert.deepEqual(h.pushes, scenario.pushes);
    assert.equal(h.sounds.length, scenario.sounds);
    h.dispose();
  }
});

test("服务晚到：500ms 轮询，就绪后订阅并正常提醒", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"] });
  let ready = false;
  const h = createHarness({
    getService(name, service) {
      if (name === "uiSession:sessionStatus") return ready ? service : undefined;
      return undefined;
    },
  });
  assert.equal(h.subscribed(), false);
  ready = true;
  t.mock.timers.tick(500);
  assert.equal(h.subscribed(), true);
  h.emit(new Map([["s1", base()]]));
  h.emit(new Map([["s1", base({ running: false })]]));
  assert.deepEqual(h.pushes, [["done", "done-detail"]]);
  h.dispose();
});

test("合并后的通知条会重新计时，并在合并后 20 秒自动消失", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const NoticeStore = compileNoticeStore();
  const store = new NoticeStore();
  store.push("done");
  t.mock.timers.tick(1000);
  store.push("done"); // 4 秒内同类合并，id 变化
  assert.equal(store.getSnapshot().length, 1);
  assert.equal(store.getSnapshot()[0].count, 2);
  t.mock.timers.tick(19000); // 距首次 20 秒，旧定时器不应关掉合并后的新 id
  assert.equal(store.getSnapshot().length, 1);
  t.mock.timers.tick(1000); // 距合并 20 秒
  assert.equal(store.getSnapshot().length, 0);
});
