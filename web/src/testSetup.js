import "@testing-library/jest-dom/vitest";

// The Real-or-mock modal opens on every fresh session: the page tests start with it dismissed (the modal's own tests clear these keys).
beforeEach(() => { try { sessionStorage.setItem("ti-mode-seen-mock", "1"); sessionStorage.setItem("ti-mode-seen-real", "1"); } catch { /* no sessionStorage */ } });
afterEach(() => { try { sessionStorage.clear(); } catch { /* no sessionStorage */ } });

// A very large payload path in JsonPane reads layout; jsdom has none, so give it the few browser APIs it reads.
class RO { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
Object.defineProperties(HTMLElement.prototype, {
  offsetWidth: { configurable: true, get() { return 200; } },
  offsetHeight: { configurable: true, get() { return 80; } },
});

// Some Node versions expose a half-working global localStorage that shadows jsdom's; use a plain in-memory one.
if (typeof globalThis.localStorage?.clear !== "function") {
  const store = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() },
  });
}
