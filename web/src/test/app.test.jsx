// App wiring tests with a fake fetch: the page renders the matrix, runs a check, surfaces errors honestly.
// No network: fetch is replaced per test; the shapes come from the real API contract.
import { render, screen, within, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import React from "react";
import App from "../App.jsx";

const INFO = {
  app: "trusted-issuers", name: "Trusted Issuers LAB", tier: "Tester", version: "0.1.0",
  source: "mock", realAvailable: false, simulated: true, banner: "SIMULATED: every token here is minted and checked inside this app with its own keys.",
};

const SURFACES = [
  { id: "p1-exchange", letter: "A", name: "PingOne token exchange: trusted issuers" },
  { id: "pf-idjag", letter: "D", name: "PingFederate: ID-JAG trusted IdP" },
];
const ISSUERS = [
  { id: "p1-env", name: "Another PingOne environment" },
  { id: "pf", name: "PingFederate" },
  { id: "okta", name: "Okta" },
];
const CELLS = [
  { issuer: "p1-env", surface: "p1-exchange", status: "supported", evidence: "docs", source: "p1-ti-exchange", note: "Named in the docs." },
  { issuer: "okta", surface: "p1-exchange", status: "configurable", evidence: "docs", source: "p1-ti-exchange", note: "Third-party issuers are configurable." },
  { issuer: "pf", surface: "p1-exchange", status: "na", evidence: "unverified", source: "p1-ti-exchange", note: "Not applicable here." },
  { issuer: "pf", surface: "pf-idjag", status: "supported", evidence: "measured", source: "pf-idjag", note: "Measured on a real tenant." },
];
const MUTATIONS = [
  { id: "none", label: "Nothing wrong", what: "A well-formed token.", teaches: "The baseline." },
  { id: "tampered-signature", label: "Tampered signature", what: "One byte of the signature flipped.", teaches: "Signatures bind claims." },
];
const EVIDENCE = { tags: [{ id: "docs", what: "Written in product docs." }, { id: "measured", what: "Ran against a real tenant." }] };

const EVIDENCE_SET = { id: "evidence", ...EVIDENCE };
const SURFACES_SET = { id: "surfaces", surfaces: SURFACES };
const ISSUERS_SET = { id: "issuers", issuers: ISSUERS };
const MATRIX_SET = { id: "matrix", cells: CELLS };
const BREAKITS_SET = { id: "breakits", mutations: MUTATIONS };
const DATA_IDS = ["evidence", "surfaces", "issuers", "matrix", "breakits"];
const SETS = { evidence: EVIDENCE_SET, surfaces: SURFACES_SET, issuers: ISSUERS_SET, matrix: MATRIX_SET, breakits: BREAKITS_SET };
const DATA = { sets: DATA_IDS };

const CHECK_OK = { input: { issuer: "p1-env", surface: "p1-exchange", mutation: "none", tokenType: "t", pasted: false }, now: 1,
  cell: CELLS[0], trustConfig: { trustedIssuer: { issuer: "https://x.example" } }, token: { raw: "a.b.c", label: "mock" },
  header: { alg: "RS256", typ: "JWT", kid: "k1" }, claims: { iss: "https://x.example" }, verdict: "accepted",
  // the API's real shape (server/src/verify.js): each check carries status, not pass
  checks: [{ id: "type", status: "pass" }, { id: "form", status: "pass" }], response: { http: 200, body: {} }, lesson: "The baseline: every check passes.",
  expected: { verdict: "accepted" }, matchesExpected: true };

function fakeFetch(routes) {
  return vi.fn(async (url, opts) => {
    const hit = routes[url] ?? routes[url.split("?")[0]];
    if (!hit) throw new Error(`unexpected fetch ${url}`);
    if (hit.fail) return { ok: false, status: hit.status ?? 400, json: async () => hit.body ?? { error: "bad", message: hit.fail } };
    return { ok: true, status: 200, json: async () => (typeof hit === "function" ? hit(opts ? JSON.parse(opts.body) : undefined) : hit) };
  });
}

beforeEach(() => {
  globalThis.fetch = fakeFetch({
    "/api/info": INFO,
    "/api/data": DATA,
    ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])),
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("App: the matrix and the run", () => {
  test("renders the surfaces, issuers of the first surface and cell status, with no simulation banner", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("cell-status")).toBeInTheDocument());
    expect(screen.queryByTestId("sim-banner")).toBeNull();
    expect(document.querySelector(".banner:not(.banner--error)")).toBeNull();
    expect(screen.getByTestId("surface-p1-exchange")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("issuer-p1-env")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("cell-status")).toHaveTextContent("Supported");
    expect(screen.getByTestId("cell-evidence")).toHaveTextContent("evidence: docs");
    expect(screen.getByTestId("cell-note")).toHaveTextContent("Named in the docs.");
  });

  test("running the check posts the picked cell and shows verdict, lesson and result", async () => {
    const run = vi.fn(() => CHECK_OK);
    globalThis.fetch = fakeFetch({ "/api/info": INFO, "/api/data": DATA, ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])), "/api/check": run });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("run")).toBeEnabled());
    fireEvent.click(screen.getByTestId("run"));
    expect(await screen.findByTestId("verdict")).toHaveTextContent("accepted");
    expect(screen.getByTestId("matches")).toHaveTextContent("true");
    expect(screen.getByTestId("lesson")).toHaveTextContent("baseline");
    expect(run).toHaveBeenCalled();
  });

  test("a mutation choice travels in the POST body", async () => {
    let seen;
    globalThis.fetch = fakeFetch({
      "/api/info": INFO, "/api/data": DATA, ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])),
      "/api/check": (body) => { seen = body; return CHECK_OK; },
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("run")).toBeEnabled());
    fireEvent.change(screen.getByTestId("mutation"), { target: { value: "tampered-signature" } });
    fireEvent.click(screen.getByTestId("run"));
    await screen.findByTestId("verdict");
    expect(seen.mutation).toBe("tampered-signature");
  });

  test("the checks-passed counter reads the API's check status, so an accepted run shows every check", async () => {
    globalThis.fetch = fakeFetch({
      "/api/info": INFO, "/api/data": DATA, ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])),
      "/api/check": CHECK_OK,
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("run")).toBeEnabled());
    fireEvent.click(screen.getByTestId("run"));
    await screen.findByTestId("verdict");
    expect(screen.getByTestId("verdict-line")).toHaveTextContent("2/2 checks passed");
  });

  test("an na cell disables Run and says why; its issuer still shows in the tree", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("run")).toBeEnabled());
    fireEvent.click(screen.getByTestId("issuer-pf"));
    expect(screen.getByTestId("cell-status")).toHaveTextContent("Not applicable");
    expect(screen.getByTestId("run")).toBeDisabled();
    expect(screen.getByTestId("na-reason")).toBeInTheDocument();
  });

  test("paste mode: the token goes in the body and the mutation picker is disabled", async () => {
    let seen;
    globalThis.fetch = fakeFetch({
      "/api/info": INFO, "/api/data": DATA, ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])),
      "/api/check": (body) => { seen = body; return CHECK_OK; },
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("run")).toBeEnabled());
    fireEvent.click(screen.getByTestId("use-paste"));
    expect(screen.getByTestId("mutation")).toBeDisabled();
    fireEvent.change(screen.getByTestId("paste-box"), { target: { value: "eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJoIn0.c2ln" } });
    fireEvent.click(screen.getByTestId("run"));
    await screen.findByTestId("verdict");
    expect(seen.token).toBe("eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJoIn0.c2ln");
    expect(seen.mutation).toBe("none");
  });

  test("a server refusal is shown verbatim, not a stack", async () => {
    globalThis.fetch = fakeFetch({
      "/api/info": INFO, "/api/data": DATA, ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])),
      "/api/check": { fail: "Give a token or a break-it, not both.", status: 400 },
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("run")).toBeEnabled());
    fireEvent.click(screen.getByTestId("use-paste"));
    fireEvent.change(screen.getByTestId("paste-box"), { target: { value: "x.y.z" } });
    fireEvent.click(screen.getByTestId("run"));
    expect(await screen.findByTestId("run-error")).toHaveTextContent("Give a token or a break-it, not both.");
  });

  test("data that fails to load shows an error card, not a blank page", async () => {
    globalThis.fetch = fakeFetch({ "/api/info": INFO, "/api/data": { fail: "boom", status: 500 } });
    render(<App />);
    expect(await screen.findByTestId("load-error")).toHaveTextContent("did not load");
    expect(screen.getByRole("banner") ?? screen.getByTestId("load-error")).toBeInTheDocument();
  });

  test("real mode: the probe panel appears only when realAvailable, and probes the picked issuer", async () => {
    let seen;
    globalThis.fetch = fakeFetch({
      "/api/info": { ...INFO, realAvailable: true },
      "/api/data": DATA, ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])),
      "/api/probe": (body) => { seen = body; return { issuer: body.issuer, discovery: "ok" }; },
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("probe-run")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("probe-run"));
    await screen.findByTestId("probe-box");
    expect(seen.issuer).toBe("p1-env");
  });

  test("real mode off: an honest note instead of the panel", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("real-off")).toBeInTheDocument());
    expect(screen.queryByTestId("probe-run")).toBeNull();
  });

  test("reset clears the result and says so", async () => {
    let resetHit = false;
    globalThis.fetch = fakeFetch({
      "/api/info": INFO, "/api/data": DATA, ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])),
      "/api/check": CHECK_OK,
      "/api/reset": () => { resetHit = true; return { ok: true, reset: true, cleared: 2 }; },
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("run")).toBeEnabled());
    fireEvent.click(screen.getByTestId("run"));
    await screen.findByTestId("verdict");
    fireEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.queryByTestId("verdict")).toBeNull());
    expect(resetHit).toBe(true);
    expect(screen.getByTestId("reset-note")).toHaveTextContent("2 runs cleared");
  });
});

describe("Real-or-mock modal", () => {
  const routes = (info, extra = {}) => ({ "/api/info": info, "/api/data": DATA, ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])), ...extra });
  beforeEach(() => sessionStorage.clear());

  test("opens on MOCK with the SIMULATED line, and the old banner is gone", async () => {
    render(<App />);
    const m = await screen.findByTestId("mode-modal");
    expect(m).toHaveAttribute("data-mode", "mock");
    expect(m).toHaveTextContent(/^MOCK/);
    expect(m).toHaveTextContent(/SIMULATED: every token here is minted and checked inside this app with its own keys/);
    expect(m).toHaveTextContent(/nothing calls PingOne, PingFederate, Privilege or any tenant/);
    expect(m).toHaveTextContent(/Each claim says where it comes from/);
    expect(screen.queryByTestId("sim-banner")).toBeNull();
  });

  test("closes on Got it and stays closed after a same-session reload", async () => {
    const first = render(<App />);
    fireEvent.click(await screen.findByTestId("mode-modal-ok"));
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    first.unmount();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("cell-status")).toBeInTheDocument());
    expect(screen.queryByTestId("mode-modal")).toBeNull();
  });

  test("opens on REAL when the lab is in Real, naming what is real and what stays simulated; it waits for /api/info so MOCK never flashes first", async () => {
    globalThis.fetch = fakeFetch(routes({ ...INFO, source: "real", realAvailable: true }));
    const inner = globalThis.fetch;
    let release; const gate = new Promise((r) => { release = r; });
    globalThis.fetch = (u, o) => (u === "/api/info" ? gate.then(() => inner(u, o)) : inner(u, o));
    render(<App />);
    await new Promise((r) => { setTimeout(r, 30); });
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    release();
    const m = await screen.findByTestId("mode-modal");
    expect(m).toHaveAttribute("data-mode", "real");
    expect(m).toHaveTextContent(/^REAL/);
    expect(m).toHaveTextContent(/discovery probe/);
    expect(m).toHaveTextContent(/sends the issuer's name, not a URL/);
    expect(m).toHaveTextContent(/nothing leaves this machine from this page/);
    expect(m).toHaveTextContent(/simulated, minted and checked inside this app/);
    expect(m).not.toHaveTextContent(/you type/);
    expect(m).not.toHaveTextContent(/after a confirm/);
  });

  test("when /api/info fails the mode is unknown: no modal, the load error shows, never a wrong MOCK", async () => {
    globalThis.fetch = fakeFetch({});
    render(<App />);
    await screen.findByTestId("load-error");
    await new Promise((r) => { setTimeout(r, 30); });
    expect(screen.queryByTestId("mode-modal")).toBeNull();
  });

  test("switching Mock to Real shows REAL even though MOCK was dismissed", async () => {
    globalThis.fetch = fakeFetch(routes({ ...INFO, realAvailable: true }, { "/api/mode": () => ({ ...INFO, source: "real", realAvailable: true }) }));
    render(<App />);
    fireEvent.click(await screen.findByTestId("mode-modal-ok"));
    fireEvent.change(screen.getByTestId("mode-select"), { target: { value: "real" } });
    const m = await screen.findByTestId("mode-modal");
    expect(m).toHaveAttribute("data-mode", "real");
  });
});

// The header's Shelf link back to the Demo Shelf (owner, 2026-12-03): <ShelfLink/> in the TopMenu asks GET /api/shelf, which answers from SHELF_URL.
describe("App: the Shelf link", () => {
  const routes = (shelf) => ({ "/api/info": INFO, "/api/data": DATA, ...Object.fromEntries(DATA_IDS.map((id) => [`/api/data/${id}`, SETS[id]])), "/api/shelf": shelf });

  test("shows once in the header and opens the Demo Shelf in a new tab", async () => {
    globalThis.fetch = fakeFetch(routes({ shelfUrl: "https://shelf.example:8443/demo-shelf" }));
    render(<App />);
    const header = document.querySelector("header");
    const link = await within(header).findByRole("link", { name: "Shelf" });
    expect(link).toHaveAttribute("href", "https://shelf.example:8443/demo-shelf");
    expect(link).toHaveAttribute("target", "_blank");
    expect(within(header).getAllByRole("link", { name: "Shelf" })).toHaveLength(1);
  });

  test("asks /api/shelf with the lab cookie (credentials same-origin), so behind the lab-proxy this lab answers, not the Demo Shelf", async () => {
    globalThis.fetch = fakeFetch(routes({ shelfUrl: "https://shelf.example:8443/demo-shelf" }));
    render(<App />);
    await waitFor(() => expect(globalThis.fetch.mock.calls.some(([u]) => u === "/api/shelf")).toBe(true));
    const [, init] = globalThis.fetch.mock.calls.find(([u]) => u === "/api/shelf");
    expect(init).toMatchObject({ credentials: "same-origin" });
  });

  test("without a shelf URL there is no link, never a broken one", async () => {
    globalThis.fetch = fakeFetch(routes({ shelfUrl: null }));
    render(<App />);
    await waitFor(() => expect(globalThis.fetch.mock.calls.some(([u]) => u === "/api/shelf")).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("link", { name: "Shelf" })).toBeNull();
  });
});
