import { afterEach, expect, test, vi } from "vitest";
import { JSDOM } from "jsdom";

const surface = vi.hoisted(() => ({
  render: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  pixelRatio: vi.fn(),
}));
vi.mock("three", async (original) => {
  const actual = await original();
  return {
    ...actual,
    WebGLRenderer: class {
      constructor() {
        if (surface.unavailable) throw new Error("WebGL unavailable");
      }
      domElement = document.createElement("canvas");
      shadowMap = {};
      setPixelRatio = surface.pixelRatio;
      setSize = surface.resize;
      render = surface.render;
      dispose = surface.dispose;
    },
    Raycaster: class {
      setFromCamera() {}
      intersectObjects(meshes) {
        return surface.pick && meshes[0] ? [{ object: meshes[0] }] : [];
      }
      ray = {
        intersectPlane() {
          return surface.hit ? new actual.Vector3(...surface.hit) : null;
        },
      };
    },
  };
});

vi.mock("three/addons/geometries/ConvexGeometry.js", async (original) => {
  const actual = await original();
  return {
    ...actual,
    ConvexGeometry: class extends actual.ConvexGeometry {
      constructor(points) {
        if (surface.geometryUnavailable) throw new Error("Fixture rejected convex mesh");
        super(points);
      }
    },
  };
});

vi.mock("three/addons/controls/OrbitControls.js", async () => {
  const { Vector3 } = await import("three");
  return {
    OrbitControls: class {
      target = new Vector3();
      update() {}
      dispose() {}
    },
  };
});

let dom;
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dom?.window.close();
});

function mount({ unavailable = false, audioDenied = false } = {}) {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const now = { value: 100 };
  vi.spyOn(performance, "now").mockImplementation(() => now.value);
  vi.spyOn(Math, "random").mockReturnValue(0.34);
  surface.unavailable = unavailable;
  surface.geometryUnavailable = false;
  surface.pick = true;
  surface.hit = [0, 0, 0];
  surface.render.mockClear();
  surface.resize.mockClear();
  surface.dispose.mockClear();
  surface.pixelRatio.mockClear();
  dom = new JSDOM('<div id="app"></div><section id="fixture"></section>', {
    url: "http://127.0.0.1/",
  });
  const { window } = dom;
  const { document } = window;
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  window.HTMLElement.prototype.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 800,
    height: 600,
    right: 800,
    bottom: 600,
  });
  window.HTMLCanvasElement.prototype.getContext = () => ({
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {},
  });
  const pointers = new Set();
  window.HTMLCanvasElement.prototype.setPointerCapture = (id) =>
    pointers.add(id);
  window.HTMLCanvasElement.prototype.hasPointerCapture = (id) =>
    pointers.has(id);
  window.HTMLCanvasElement.prototype.releasePointerCapture = (id) =>
    pointers.delete(id);
  const frames = new Map();
  let nextFrame = 1,
    onResize;
  const audio = vi.fn();
  const param = () => ({
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  class Audio {
    constructor() {
      if (audioDenied) throw new Error("Audio unavailable");
    }
    currentTime = 0;
    resume() {}
    createOscillator() {
      return {
        frequency: param(),
        connect: (gain) => gain,
        start: audio,
        stop() {},
      };
    }
    createGain() {
      return { gain: param(), connect() {} };
    }
  }
  const globals = {
    window,
    document,
    AudioContext: Audio,
    ResizeObserver: class {
      constructor(callback) {
        onResize = callback;
      }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame(callback) {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
  };
  for (const name of [
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "HTMLButtonElement",
  ])
    globals[name] = window[name];
  for (const [name, value] of Object.entries(globals))
    vi.stubGlobal(name, value);
  const $ = (id) => document.querySelector(id);
  return {
    $,
    window,
    audio,
    pointers,
    click(s) {
      $(s).click();
    },
    text(s) {
      return $(s).textContent;
    },
    set(s, value) {
      $(s).value = String(value);
      $(s).dispatchEvent(new window.Event("input", { bubbles: true }));
    },
    key(key, settings = {}, target = document.body) {
      target.dispatchEvent(
        new window.KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
          ...settings,
        }),
      );
    },
    pointer(type, settings = {}) {
      $(".sandbox-canvas").dispatchEvent(
        new window.PointerEvent(type, {
          pointerType: "mouse",
          pointerId: 1,
          button: 0,
          clientX: 100,
          clientY: 100,
          bubbles: true,
          cancelable: true,
          ...settings,
        }),
      );
    },
    tick() {
      now.value += 16;
      const current = [...frames.values()];
      frames.clear();
      for (const callback of current) callback(now.value);
    },
    pendingFrame() {
      return [...frames.values()].at(-1);
    },
    resize() {
      onResize();
    },
    state() {
      return window.__toybox.getState();
    },
  };
}

test("switch presets and view controls, create toys inside their slice, and enforce capacity", async () => {
  const h = mount();
  await import("./main");
  expect(h.state().preset).toBe("playground");
  h.click('[data-preset="orbit"]');
  expect(h.state().gravity).toBe(false);
  h.click("#gravity");
  expect(h.state().gravity).toBe(true);
  h.click("#gravity");
  expect(h.state().gravity).toBe(false);
  h.click("#reset-camera");
  h.click("#shuffle");
  expect(h.text("#toast")).toMatch(/shake-up/i);
  h.click("#pause");
  expect(h.state().paused).toBe(true);
  h.click("#wireframe");
  expect(h.state().wireframe).toBe(true);
  h.set("#w-slider", 3);
  h.tick();
  expect(h.$("#empty-slice").hidden).toBe(false);
  h.click('[data-shape="tesseract"]');
  expect(h.state().sliceW).toBeLessThan(3);
  expect(h.text("#toast")).toMatch(/nearest slice/i);
  expect(h.$("#selection-panel").hidden).toBe(false);
  h.set("#object-w", 0.25);
  expect(h.text("#object-w-value")).toBe("0.25");
  h.click("#rotate-selected");
  const id = h.state().selectedId;
  h.click("#remove-selected");
  expect(h.state().bodies.some((b) => b.id === id)).toBe(false);
  h.set("#object-w", 0.5);
  h.click("#find-toys");
  expect(h.state().sliceW).toBe(0);
  const add = '[data-shape="hypersphere"]';
  while (h.state().bodies.length < 35) h.click(add);
  h.click(add);
  expect(h.state().bodies).toHaveLength(35);
  expect(h.text("#toast")).toMatch(/toybox is full/i);
  vi.advanceTimersByTime(2300);
  expect(h.$("#toast").classList.contains("visible")).toBe(false);
  h.click("#reset-scene");
  expect(h.state().bodies.length).toBeLessThan(35);
});

test("shortcuts respect focused controls and modals; sweep resumes after closing", async () => {
  const h = mount();
  await import("./main");
  h.key("t", { ctrlKey: true });
  h.key("t", {}, h.$("#w-slider"));
  expect(h.state().mode).toBe("grab");
  h.key("t");
  expect(h.state().mode).toBe("rotate");
  h.key("g");
  h.click("#rotate-mode");
  h.click("#grab-mode");
  h.key(" ", { code: "Space" }, h.$("#pause"));
  expect(h.state().paused).toBe(false);
  h.key(" ", { code: "Space" });
  expect(h.state().paused).toBe(true);
  h.key("v");
  expect(h.state().wireframe).toBe(true);
  h.key("ArrowLeft");
  expect(h.state().sliceW).toBeLessThan(0);
  h.key("ArrowRight");
  expect(h.state().sliceW).toBeCloseTo(0);
  h.click("#auto-explore");
  h.tick();
  const before = h.state().sliceW;
  expect(before).toBeGreaterThan(0);
  h.click("#help-button");
  h.key("t");
  h.tick();
  expect(h.state().mode).toBe("grab");
  expect(h.state().sliceW).toBe(before);
  h.$("#help-dialog").dispatchEvent(
    new h.window.MouseEvent("click", {
      clientX: 900,
      clientY: 700,
      bubbles: true,
    }),
  );
  expect(h.$("#help-dialog").open).toBe(false);
  h.tick();
  expect(h.state().sliceW).toBeGreaterThan(before);
  h.click("#learn-button");
  h.click("#help-dialog [data-close-dialog]");
  h.click("#about-button");
  h.click("#about-dialog [data-close-dialog]");
  h.click('[data-shape="tesseract"]');
  h.key("Delete");
  expect(h.state().selectedId).toBeNull();
  h.click('[data-shape="hypersphere"]');
  h.key("Escape");
  h.click('[data-shape="hypersphere"]');
  h.click("#deselect");
  expect(h.state().selectedId).toBeNull();
  h.key("r");
  expect(h.state().sliceW).toBe(0);
});

test("audio is opt-in and remains optional if the platform refuses it", async () => {
  const h = mount();
  await import("./main");
  h.click("#sound-toggle");
  expect(h.audio).toHaveBeenCalledOnce();
  h.click("#sound-toggle");
  h.click("#shuffle");
  expect(h.audio).toHaveBeenCalledOnce();
});

test("blocked audio does not stop play", async () => {
  const h = mount({ audioDenied: true });
  await import("./main");
  h.click("#sound-toggle");
  h.click("#shuffle");
  expect(h.text("#toast")).toMatch(/shake-up/i);
});

test("without a WebGL context the canvas presents a useful failure message", async () => {
  const h = mount({ unavailable: true });
  await expect(import("./main")).rejects.toThrow("WebGL unavailable");
  expect(h.text(".webgl-error")).toMatch(/needs WebGL/i);
});

test("sandbox releases, cancels, rotates and disposes while restoring locked state", async () => {
  const h = mount();
  const { Sandbox } = await import("./sandbox");
  const { createBody } = await import("./physics");
  const onSelect = vi.fn(),
    onStats = vi.fn();
  const container = h.$("#fixture");
  Object.defineProperties(container, {
    clientWidth: { value: 1400 },
    clientHeight: { value: 900 },
  });
  const sandbox = new Sandbox(container, { onSelect, onStats });
  const toy = createBody("tesseract", 4, "#fff", [0, 1.5, 0, 0]);
  toy.locked = false;
  sandbox.setBodies([toy]);
  expect(onStats).toHaveBeenLastCalledWith(1, 1);
  expect(sandbox.getProjectedBodies()[0]).toMatchObject({
    id: 4,
    visible: true,
  });
  h.pointer("pointerdown", { button: 2 });
  expect(toy.locked).toBe(false);
  surface.pick = false;
  h.pointer("pointermove");
  h.pointer("pointerdown");
  expect(onSelect).toHaveBeenLastCalledWith(null);
  surface.pick = true;
  h.pointer("pointermove");
  h.pointer("pointermove", { pointerType: "touch" });
  h.pointer("pointerdown");
  h.pointer("pointerdown", { pointerId: 2 });
  expect(h.pointers.has(1)).toBe(true);
  expect(toy.locked).toBe(true);
  h.pointer("pointermove", { pointerId: 2 });
  surface.hit = null;
  h.pointer("pointermove", { clientX: 120 });
  surface.hit = [0.8, 0.6, 0];
  h.pointer("pointermove", { clientX: 150 });
  h.pointer("pointerup", { pointerId: 2 });
  h.pointer("pointerup");
  expect(toy.locked).toBe(false);
  expect(toy.velocity[0]).toBeGreaterThan(0);
  expect(h.pointers.size).toBe(0);

  sandbox.setMode("rotate");
  h.pointer("pointermove");
  surface.hit = null;
  h.pointer("pointerdown");
  h.pointer("pointermove", { clientX: 145, clientY: 130 });
  expect(toy.rotation[0]).not.toBe(0);
  h.pointer("pointercancel", { pointerId: 2 });
  expect(toy.locked).toBe(true);
  h.pointer("pointercancel");
  expect(toy.velocity).toEqual([0, 0, 0, 0]);
  expect(toy.locked).toBe(false);

  sandbox.setMode("grab");
  h.pointer("pointerdown");
  h.window.dispatchEvent(new h.window.Event("blur"));
  expect(toy.locked).toBe(false);
  h.pointer("pointerdown");
  sandbox.removeSelected();
  expect(sandbox.bodies).toEqual([]);
  expect(h.pointers.size).toBe(0);
  sandbox.rotateSelected();
  sandbox.removeSelected();
  const context = new h.window.Event("contextmenu", { cancelable: true });
  h.$(".sandbox-canvas").dispatchEvent(context);
  expect(context.defaultPrevented).toBe(true);
  sandbox.addBody(createBody("hypersphere", 5, "#fff", [0, 1.5, 0, 0]));
  sandbox.setGravity(false);
  sandbox.setSlice(0.3);
  h.tick();
  h.tick();
  h.resize();
  expect(surface.resize).toHaveBeenLastCalledWith(1400, 900, false);
  expect(surface.render).toHaveBeenCalled();
  sandbox.dispose();
  expect(surface.dispose).toHaveBeenCalledOnce();
  expect(h.$(".sandbox-canvas")).toBeNull();
});

test("the frame loop keeps the selected object's fourth coordinate in sync",async()=>{
  const h=mount();
  await import("./main");
  h.click('[data-shape="hypersphere"]');
  const current=h.state().bodies.find(b=>b.id===h.state().selectedId);
  expect(current).toBeDefined();
  h.$("#object-w-value").textContent="stale";
  h.tick();
  expect(h.text("#object-w-value")).toBe(Number(h.$("#object-w").value).toFixed(2));
  expect(h.text("#object-w-value")).not.toBe("stale");
});

test("vertical dialog backdrops close, but clicks inside do not",async()=>{
  const h=mount();
  await import("./main");
  for(const y of [300,-1,601]){
    h.click("#help-button");
    h.$("#help-dialog").dispatchEvent(new h.window.MouseEvent("click",{clientX:400,clientY:y,bubbles:true}));
    expect(h.$("#help-dialog").open).toBe(y===300);
    if(y===300)h.$("#help-dialog").close();
  }
  const projected=h.window.__toybox.getProjectedBodies();
  expect(projected.length).toBe(h.state().bodies.length);
  expect(projected.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))).toBe(true);
});

test("a rejected convex mesh hides its toy until the next valid slice", async () => {
  const h = mount();
  const { Sandbox } = await import("./sandbox");
  const { createBody } = await import("./physics");
  const stats = vi.fn();
  const sandbox = new Sandbox(h.$("#fixture"), { onSelect: vi.fn(), onStats: stats });
  const toy = createBody("tesseract", 7, "#fff", [0, 2, 0, 0]);
  sandbox.setPaused(true);
  surface.geometryUnavailable = true;
  sandbox.setBodies([toy]);
  expect(stats).toHaveBeenLastCalledWith(0, 1);
  expect(sandbox.getProjectedBodies()[0].visible).toBe(false);
  surface.geometryUnavailable = false;
  sandbox.setSlice(0.1);
  h.tick();
  expect(sandbox.getProjectedBodies()[0].visible).toBe(true);
  sandbox.dispose();
});

test("locked toys are not scattered and stale frames cannot render after disposal", async () => {
  const h = mount();
  const { Sandbox } = await import("./sandbox");
  const { createBody } = await import("./physics");
  const sandbox = new Sandbox(h.$("#fixture"), { onSelect: vi.fn(), onStats: vi.fn() });
  const locked = createBody("hypersphere", 1, "#fff", [0, 2, 0, 0]);
  const moving = createBody("hypersphere", 2, "#fff", [2, 2, 0, 0]);
  locked.locked = true;
  sandbox.setBodies([locked, moving]);
  sandbox.scatter();
  expect(locked.velocity).toEqual([0, 0, 0, 0]);
  expect(moving.velocity[1]).toBeGreaterThan(0);
  const pending = h.pendingFrame();
  expect(typeof pending).toBe("function");
  sandbox.dispose();
  const renders = surface.render.mock.calls.length;
  pending(150);
  expect(surface.render.mock.calls.length).toBe(renders);
});

test("unknown interface icon names keep the cube fallback", async () => {
  const { icon } = await import("./icons");
  expect(icon("unsupported-icon-name")).toBe(icon("cube"));
});

test("renderer uses a one-pixel ratio fallback and a lost capture releases the toy", async () => {
  const h = mount();
  Object.defineProperty(h.window, "devicePixelRatio", { configurable: true, value: 0 });
  const { Sandbox } = await import("./sandbox");
  const { createBody } = await import("./physics");
  const sandbox = new Sandbox(h.$("#fixture"), { onSelect: vi.fn(), onStats: vi.fn() });
  expect(surface.pixelRatio).toHaveBeenLastCalledWith(1);
  const toy = createBody("tesseract", 8, "#fff", [0, 2, 0, 0]);
  toy.locked = false;
  sandbox.setBodies([toy]);
  h.pointer("pointerdown");
  expect(toy.locked).toBe(true);
  h.$(".sandbox-canvas").releasePointerCapture(1);
  h.pointer("lostpointercapture");
  expect(toy.locked).toBe(false);
  expect(toy.velocity).toEqual([0, 0, 0, 0]);
  sandbox.dispose();
});

test("a newly queued toy is absent from projected visibility until the next frame", async () => {
  const h = mount();
  const { Sandbox } = await import("./sandbox");
  const { createBody } = await import("./physics");
  const sandbox = new Sandbox(h.$("#fixture"), { onSelect: vi.fn(), onStats: vi.fn() });
  sandbox.setPaused(true);
  const body = createBody("hypersphere", 31, "#fff", [0, 2, 0, 0]);
  sandbox.bodies.push(body);
  expect(sandbox.getProjectedBodies()[0]).toMatchObject({ id: 31, visible: false });
  h.tick();
  expect(sandbox.getProjectedBodies()[0]).toMatchObject({ id: 31, visible: true });
  sandbox.dispose();
});
