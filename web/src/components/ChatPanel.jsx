// The chat panel: a presenter drives this lab's checks conversationally. Mock mode's interpreter
// runs the lab's own engine offline (no model, rule 1); Real mode asks the server's key-optional
// agent (TI_ANTHROPIC_API_KEY in the .env). Every reply names the verdict, the failing check and
// the evidence label — the same honesty the result panel shows. The note above the input says
// which one is running (the mode shown is the mode that runs).
import React, { useEffect, useRef, useState } from "react";
import { visible } from "../safeText.js";

const NOTE = {
  mock: { cls: "tichat__note tichat__note--sim", text: "SIMULATED agent. No model is called: it reads your message and runs this lab's own check engine, then reports what it decided." },
  real: { cls: "tichat__note tichat__note--real", text: "REAL agent. Each message calls the model through the Anthropic API (billed to the key in this lab's .env); every check it runs is this lab's real engine." },
};

const STARTERS = [
  "run okta on the PingOne exchange",
  "run aws-sts on Privilege",
  "run eks on Authorize with a tampered signature",
  "run github-actions on privilege-fi with the identity disabled",
];

export default function ChatPanel({ mode }) {
  const [messages, setMessages] = useState([]); // { who: 'you'|'agent', text, run?, error? }
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState(null);
  const listRef = useRef(null);
  const effective = mode === "real" ? "real" : "mock";

  useEffect(() => {
    fetch("/api/chat/meta").then(r => r.json()).then(setMeta).catch(() => setMeta(null));
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight });
  }, [messages]);

  const send = async (raw) => {
    const message = String(raw ?? "").trim();
    if (!message || busy) return;
    setInput("");
    setMessages(m => [...m, { who: "you", text: message }]);
    setBusy(true);
    try {
      const history = messages.filter(m => !m.error).slice(-40).map(m => ({ role: m.who === "you" ? "user" : "assistant", text: m.text }));
      const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message, history }) });
      const j = await r.json();
      if (!r.ok) {
        setMessages(m => [...m, { who: "agent", error: true, text: j.message || `The chat failed (HTTP ${r.status}).` }]);
      } else {
        setMessages(m => [...m, { who: "agent", text: j.reply, run: j.run ?? null, steps: j.steps ?? null }]);
      }
    } catch {
      setMessages(m => [...m, { who: "agent", error: true, text: "The chat could not reach this lab's server." }]);
    } finally {
      setBusy(false);
    }
  };

  const note = NOTE[effective];
  const realOff = effective === "real" && meta && meta.agent.configured === false;

  return (
    <section className="panel tichat" aria-label="Chat with the agent" data-testid="chat-panel">
      <h2 className="h2">Chat with the agent <span className={`tichip ${effective === "real" ? "tichip--ok" : "tichip--info"}`} data-testid="chat-mode-chip">{effective === "real" ? "REAL AGENT" : "SIMULATED"}</span></h2>
      <p className={note.cls} data-testid="chat-note">{note.text}</p>
      {realOff && (
        <p className="error" data-testid="chat-real-off">{visible(meta.agent.reason ?? "")}</p>
      )}
      <div className="tichat__log" ref={listRef} data-testid="chat-log">
        {messages.length === 0 && (
          <div className="tichat__empty">
            <p className="muted">Ask for a check in words. For example:</p>
            <div className="tichat__starters">
              {STARTERS.map(s => (
                <button key={s} type="button" className="tichat__starter" data-testid="chat-starter" onClick={() => send(s)} disabled={busy}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`tichat__msg tichat__msg--${m.who}${m.error ? " tichat__error" : ""}`} data-testid={`chat-msg-${m.who}`}>
            <span className="tichat__who">{m.who === "you" ? "You" : "Agent"}</span>
            <div className="tichat__body">
              <p>{visible(m.text)}</p>
              {m.run && (
                <div className="tichat__run" data-testid="chat-run">
                  <span className={`tichip ${m.run.verdict === "accepted" ? "tichip--ok" : "tichip--danger"}`}>{m.run.verdict}</span>
                  {m.run.stage && <code>{visible(m.run.stage)}</code>}
                  <span className="muted">{visible(m.run.issuer)} × {visible(m.run.surface)} × {visible(m.run.mutation)}</span>
                  <span className="tichip tichip--info">evidence: {visible(m.run.messageSource)}</span>
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <div className="tichat__msg tichat__msg--agent"><span className="tichat__who">Agent</span><div className="tichat__body"><p className="muted" data-testid="chat-busy">Running the check…</p></div></div>}
      </div>
      <form className="tichat__form" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={effective === "real" ? "Ask the agent to run a check…" : "e.g. run okta on the PingOne exchange with a tampered signature"}
          aria-label="Message the agent"
          data-testid="chat-input"
          maxLength={2000}
          disabled={busy}
        />
        <button type="submit" className="primary" disabled={busy || !input.trim()} data-testid="chat-send">{busy ? "…" : "Send"}</button>
      </form>
    </section>
  );
}
