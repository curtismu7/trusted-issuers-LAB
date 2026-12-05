// The chat panel: sends to /api/chat, renders the agent's reply with its run chip and evidence
// label, shows the honest SIMULATED/REAL note, and never breaks on a failed call.
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import ChatPanel from "../components/ChatPanel.jsx";

const INFO = {
  app: "trusted-issuers", name: "Trusted Issuers LAB", tier: "Tester", version: "0.1.0",
  source: "mock", realAvailable: false, simulated: true, banner: "b", counts: {},
};
const CHAT_META = { mode: "mock", agent: { configured: false, model: null, reason: "Set TI_ANTHROPIC_API_KEY …" }, limits: { messageChars: 2000 } };
const CHAT_OK = {
  mode: "mock",
  reply: 'Refused at the signature check. The measured text for this cause: "JWT signature verification failed" (source: measured).',
  run: { issuer: "okta", surface: "p1-exchange", mutation: "tampered-signature", verdict: "refused", stage: "signature", message: "JWT signature verification failed", messageSource: "measured" },
};

beforeEach(() => {
  globalThis.fetch = vi.fn(async (url) => {
    const u = String(url);
    if (u.includes("/api/info")) return { ok: true, status: 200, json: async () => INFO };
    if (u.includes("/api/chat/meta")) return { ok: true, status: 200, json: async () => CHAT_META };
    if (u.includes("/api/chat")) return { ok: true, status: 200, json: async () => CHAT_OK };
    throw new Error(`unexpected fetch ${u}`);
  });
});
afterEach(() => { vi.restoreAllMocks(); });

describe("ChatPanel", () => {
  test("renders the SIMULATED note and the starter prompts when empty", async () => {
    render(<ChatPanel mode="mock" />);
    expect(await screen.findByTestId("chat-note")).toHaveTextContent(/SIMULATED agent\. No model is called/);
    expect(screen.getAllByTestId("chat-starter").length).toBe(4);
    expect(screen.queryByTestId("chat-real-off")).toBeNull();
  });

  test("a sent message runs a turn and shows the reply with verdict, stage and evidence label", async () => {
    render(<ChatPanel mode="mock" />);
    fireEvent.change(await screen.findByTestId("chat-input"), { target: { value: "run okta on the PingOne exchange with a tampered signature" } });
    fireEvent.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-msg-you").length).toBe(1));
    await waitFor(() => expect(screen.getAllByTestId("chat-msg-agent").length).toBe(1));
    expect(screen.getByTestId("chat-run")).toHaveTextContent(/refused/);
    expect(screen.getByTestId("chat-run")).toHaveTextContent("signature");
    expect(screen.getByTestId("chat-run")).toHaveTextContent("evidence: measured");
    expect(screen.getByTestId("chat-log")).toHaveTextContent(/"JWT signature verification failed"/);
  });

  test("the sent body carries message and clipped history", async () => {
    const calls = [];
    globalThis.fetch = vi.fn(async (url, init) => {
      const u = String(url);
      if (u.includes("/api/chat") && init?.method === "POST") { calls.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => CHAT_OK }; }
      if (u.includes("/api/chat/meta")) return { ok: true, status: 200, json: async () => CHAT_META };
      return { ok: true, status: 200, json: async () => INFO };
    });
    render(<ChatPanel mode="mock" />);
    fireEvent.change(await screen.findByTestId("chat-input"), { target: { value: "first" } });
    fireEvent.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(calls.length).toBe(1));
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "second" } });
    fireEvent.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls[1].message).toBe("second");
    expect(calls[1].history.at(-1)).toEqual({ role: "assistant", text: CHAT_OK.reply });
    expect(calls[1].history.length).toBeLessThanOrEqual(40);
  });

  test("a failed chat call shows the server's message as an agent error, and the panel keeps working", async () => {
    globalThis.fetch = vi.fn(async (url, init) => {
      const u = String(url);
      if (u.includes("/api/chat") && init?.method === "POST") return { ok: false, status: 503, json: async () => ({ error: "agent_not_configured", message: "Set TI_ANTHROPIC_API_KEY …" }) };
      if (u.includes("/api/chat/meta")) return { ok: true, status: 200, json: async () => CHAT_META };
      return { ok: true, status: 200, json: async () => INFO };
    });
    render(<ChatPanel mode="mock" />);
    fireEvent.change(await screen.findByTestId("chat-input"), { target: { value: "run okta on p1-exchange" } });
    fireEvent.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-msg-agent").length).toBe(1));
    expect(screen.getByTestId("chat-log")).toHaveTextContent(/Set TI_ANTHROPIC_API_KEY/);
    // the panel keeps working: a new message can be typed and sent
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "run pf on pf-idjag" } });
    expect(screen.getByTestId("chat-send").disabled).toBe(false);
  });

  test("Real mode: the note says REAL and, when the key is missing, the how-to is shown", async () => {
    render(<ChatPanel mode="real" />);
    expect(await screen.findByTestId("chat-note")).toHaveTextContent(/REAL agent/);
    expect(await screen.findByTestId("chat-real-off")).toHaveTextContent(/TI_ANTHROPIC_API_KEY/);
  });
});
