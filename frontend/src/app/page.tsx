"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "https://krikbuzz-live-peach-one.vercel.app/";
const WS = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:4000";
type User = { id: string; name: string; email: string; role: string };
type Ball = {
  seq: number;
  over: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  runs: number;
  batRuns: number;
  extras: number;
  wicket: boolean;
  legal: boolean;
  commentary: string;
  extraType?: string;
};
type Message = { id: string; name: string; text: string; createdAt: string };
type Match = {
  id: string;
  name: string;
  status: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  lastSeq: number;
};

async function request(
  path: string,
  options: RequestInit = {},
  token?: string,
) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
export default function Home() {
  const [user, setUser] = useState<User | null>(null),
    [token, setToken] = useState("");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState("");
  const [mode, setMode] = useState<"login" | "signup">("login"),
    [authError, setAuthError] = useState("");
  const [match, setMatch] = useState<Match | null>(null),
    [balls, setBalls] = useState<Ball[]>([]);
  const [messages, setMessages] = useState<Message[]>([]),
    [chatText, setChatText] = useState("");
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [bucket, setBucket] = useState("6-10"),
    [predictionMessage, setPredictionMessage] = useState("");
  const [question, setQuestion] = useState("Who is the top scorer?"),
    [answer, setAnswer] = useState("");
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("feed");
  const bottom = useRef<HTMLDivElement>(null),
    lastSeq = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const [m, b, c, l] = await Promise.all([
        request("/api/matches"),
        request("/api/matches/demo/balls?since=0"),
        request("/api/matches/demo/chat"),
        request("/api/matches/demo/leaderboard"),
      ]);
      setMatch(m[0]);
      setBalls(b.balls);
      lastSeq.current = b.balls.at(-1)?.seq || 0;
      setMessages(c.messages);
      setLeaderboard(l.leaderboard);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    let socket: WebSocket | undefined,
      retry: number | undefined,
      stopped = false;
    const connect = () => {
      socket = new WebSocket(`${WS}/ws?matchId=demo&since=${lastSeq.current}`);
      socket.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data.type === "ball" && data.seq > lastSeq.current) {
            lastSeq.current = data.seq;
            setBalls((old) =>
              [...old.filter((b) => b.seq !== data.seq), data].slice(-150),
            );
            setMatch((old) =>
              old
                ? {
                    ...old,
                    runs: old.runs + data.runs,
                    wickets: old.wickets + (data.wicket ? 1 : 0),
                    lastSeq: data.seq,
                  }
                : old,
            );
          } else if (data.type === "chat")
            setMessages((old) => [...old, data.message].slice(-100));
        } catch {}
      };
      socket.onclose = () => {
        if (!stopped) retry = window.setTimeout(connect, 1200);
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function authenticate(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    try {
      const data = await request(
        `/api/auth/${mode === "signup" ? "signup" : "login"}`,
        { method: "POST", body: JSON.stringify({ email, password, name }) },
      );
      setToken(data.token);
      setUser(data.user);
      setPassword("");
    } catch (e: any) {
      setAuthError(e.message);
    }
  }
  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatText.trim() || !token) return;
    setBusy(true);
    setError("");
    try {
      const d = await request(
        "/api/matches/demo/chat",
        { method: "POST", body: JSON.stringify({ text: chatText }) },
        token,
      );
      setMessages((old) => [...old, d.message]);
      setChatText("");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function predict() {
    if (!token) return;
    setBusy(true);
    setPredictionMessage("");
    try {
      await request(
        "/api/matches/demo/predictions",
        {
          method: "POST",
          body: JSON.stringify({
            innings: 1,
            over: Math.floor((match?.lastSeq || 0) / 6),
            bucket,
          }),
        },
        token,
      );
      setPredictionMessage("Prediction submitted!");
      const l = await request("/api/matches/demo/leaderboard");
      setLeaderboard(l.leaderboard);
    } catch (e: any) {
      setPredictionMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function ask() {
    if (!token) {
      setAnswer("Log in to ask the match.");
      return;
    }
    setBusy(true);
    setAnswer("");
    try {
      const d = await request(
        "/api/matches/demo/ask",
        { method: "POST", body: JSON.stringify({ question }) },
        token,
      );
      setAnswer(d.answer);
    } catch (e: any) {
      setAnswer(e.message);
    } finally {
      setBusy(false);
    }
  }
  const recent = useMemo(() => [...balls].reverse().slice(0, 30), [balls]);
  if (!user)
    return (
      <main className="shell">
        <header className="topbar">
          <div className="brand">
            Krikbuzz <span>Live.</span>
          </div>
          <div className="live">MATCH CENTRE</div>
        </header>
        <section className="panel auth">
          <div className="eyebrow">WELCOME TO THE GAME</div>
          <h1
            style={{
              fontFamily: "Space Grotesk",
              fontSize: 32,
              margin: "8px 0",
            }}
          >
            Every ball. Every fan.
          </h1>
          <p className="muted">
            Join the live match, make your call and talk cricket.
          </p>
          <form onSubmit={authenticate}>
            {mode === "signup" && (
              <label>
                Name
                <input
                  className="field"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                />
              </label>
            )}
            <label style={{ display: "block", marginTop: 14 }}>
              Email
              <input
                className="field"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@email.com"
              />
            </label>
            <label style={{ display: "block", marginTop: 14 }}>
              Password
              <input
                className="field"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
            </label>
            {authError && (
              <p className="error" role="alert">
                {authError}
              </p>
            )}
            <button className="btn" style={{ width: "100%", marginTop: 18 }}>
              {mode === "signup" ? "Create account" : "Log in"}
            </button>
          </form>
          <p className="muted" style={{ fontSize: 13, textAlign: "center" }}>
            {mode === "login"
              ? "New to Krickbuzz?"
              : "Already have an account?"}{" "}
            <button
              className="tab"
              onClick={() => {
                setMode(mode === "login" ? "signup" : "login");
                setAuthError("");
              }}
            >
              {mode === "login" ? "Sign up" : "Log in"}
            </button>
          </p>
        </section>
      </main>
    );

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <div className="brand">
            Krikbuzz <span>Live</span>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            THE FAN-FIRST CRICKET EXPERIENCE
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="live">LIVE NOW</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 5 }}>
            {user.name} · {user.role}
            <button
              className="tab"
              style={{ marginLeft: 8 }}
              onClick={() => {
                setUser(null);
                setToken("");
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
          <button className="tab" onClick={() => setError("")}>
            Dismiss
          </button>
        </p>
      )}
      <section className="panel hero">
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div className="eyebrow">LIVE MATCH INNINGS </div>
          <span className="live">BALL BY BALL</span>
        </div>
        <div className="score">
          {match?.runs ?? 0}
          <small>/{match?.wickets ?? 0}</small>
        </div>
        <div className="stats">
          <div className="stat">
            <strong>{match?.overs ?? "0.0"}</strong>
            <span>Overs</span>
          </div>
          <div className="stat">
            <strong>{match?.runRate ?? "0.00"}</strong>
            <span>Run rate</span>
          </div>
          <div className="stat">
            <strong>{match?.lastSeq ?? 0}</strong>
            <span>Deliveries</span>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>
          Krikbuzz Live · Auto-updating scoreboard
        </p>
      </section>
      <nav className="tabs" aria-label="Match sections">
        {[
          ["feed", "Ball feed"],
          ["predict", "Predict"],
          ["chat", "Fan chat"],
          ["ask", "Ask the match"],
          ["rank", "Leaderboard"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={`tab ${tab === id ? "active" : ""}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <section className="grid">
        <div className="panel">
          {tab === "feed" && (
            <>
              <h2 className="sectionTitle">
                Ball-by-ball{" "}
                <span
                  className="muted"
                  style={{ fontSize: 12, fontWeight: 400 }}
                >
                  newest first
                </span>
              </h2>
              {loading ? (
                <p className="muted">Loading deliveries…</p>
              ) : recent.length === 0 ? (
                <p className="muted">Waiting for the first ball…</p>
              ) : (
                <div className="feed" aria-live="polite">
                  {recent.map((b) => (
                    <div className="delivery" key={b.seq}>
                      <span className="overTag">
                        {b.over}.{b.ballInOver}
                      </span>
                      <span
                        className={`run ${b.wicket ? "wicket" : b.runs >= 4 ? "boundary" : ""}`}
                      >
                        {b.wicket ? "W" : b.runs}
                      </span>
                      <div>
                        <div className="commentary">
                          {b.commentary ||
                            `${b.bowler} to ${b.batter}: ${b.runs} run(s)`}
                        </div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {b.batter} · {b.bowler}
                          {b.extraType ? ` · ${b.extraType}` : ""}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {tab === "predict" && (
            <>
              <h2 className="sectionTitle">Predict the over</h2>
              <p className="muted">
                Pick the total runs for the next over. Predictions lock when
                that over begins.
              </p>
              <div className="pills">
                {["0-5", "6-10", "11+"].map((x) => (
                  <button
                    key={x}
                    className={`pill ${bucket === x ? "selected" : ""}`}
                    onClick={() => setBucket(x)}
                  >
                    {x} runs
                  </button>
                ))}
              </div>
              <button
                className="btn"
                style={{ marginTop: 18 }}
                disabled={busy || !token}
                onClick={predict}
              >
                Submit prediction
              </button>
              {predictionMessage && (
                <p className="success" role="status">
                  {predictionMessage}
                </p>
              )}
              <p className="muted" style={{ fontSize: 12 }}>
                Scoring: 10 points exact bucket · 3 points adjacent bucket.
              </p>
            </>
          )}
          {tab === "chat" && (
            <>
              <h2 className="sectionTitle">
                Fan zone{" "}
                <span
                  className="muted"
                  style={{ fontSize: 12, fontWeight: 400 }}
                >
                   be respectful
                </span>
              </h2>
              <div className="messages" aria-live="polite">
                {messages.length ? (
                  messages.map((m) => (
                    <div className="message" key={m.id}>
                      <b>{m.name}</b>
                      {m.text}
                    </div>
                  ))
                ) : (
                  <p className="muted">
                    No messages yet. Start the conversation.
                  </p>
                )}
                <div ref={bottom} />
              </div>
              <form className="row" onSubmit={sendChat}>
                <input
                  className="field"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  maxLength={500}
                  placeholder={
                    token ? "Say something about the match…" : "Log in to chat"
                  }
                  disabled={!token}
                />
                <button
                  className="btn"
                  disabled={busy || !token || !chatText.trim()}
                >
                  Send
                </button>
              </form>
              <p className="muted" style={{ fontSize: 11 }}>
                5 messages per 10 seconds · AI moderation enabled
              </p>
            </>
          )}
          {tab === "ask" && (
            <>
              <h2 className="sectionTitle">Ask the match</h2>
              <p className="muted">Get answers grounded in the match data.</p>
              <input
                className="field"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={300}
                placeholder="Who is the top scorer?"
              />
              <button
                className="btn"
                style={{ marginTop: 12 }}
                disabled={busy || !question.trim()}
                onClick={ask}
              >
                Ask question
              </button>
              {answer && (
                <div
                  className="panel"
                  style={{ marginTop: 16, padding: 14 }}
                  role="status"
                >
                  <div className="eyebrow">MATCH ANSWER</div>
                  <p style={{ marginBottom: 0 }}>{answer}</p>
                </div>
              )}
            </>
          )}
          {tab === "rank" && (
            <>
              <h2 className="sectionTitle">Fan leaderboard</h2>
              {leaderboard.length ? (
                leaderboard.map((r, i) => (
                  <div className="rank" key={r.userId}>
                    <span>
                      {i + 1}. {r.name}
                    </span>
                    <strong>{r.points} pts</strong>
                  </div>
                ))
              ) : (
                <p className="muted">
                  No scored predictions yet. Be the first on the board.
                </p>
              )}
            </>
          )}
        </div>
        <aside className="panel">
          <h2 className="sectionTitle">Match pulse</h2>
          <div className="eyebrow">LATEST DELIVERY</div>
          {balls.length ? (
            <>
              <div className="score" style={{ fontSize: 38 }}>
                {balls.at(-1)?.runs}
                <small> run(s)</small>
              </div>
              <p className="muted" style={{ fontSize: 13 }}>
                {balls.at(-1)?.commentary}
              </p>
            </>
          ) : (
            <p className="muted">Waiting for the first delivery.</p>
          )}
          <div
            style={{
              borderTop: "1px solid var(--line)",
              marginTop: 18,
              paddingTop: 16,
            }}
          >
            <div className="eyebrow">HOW TO PLAY</div>
            <p className="muted" style={{ fontSize: 13, lineHeight: 1.7 }}>
              Predict each over's run bucket before the first ball. Earn 10
              points for an exact hit or 3 for a neighbouring bucket. Climb the
              leaderboard with every completed over.
            </p>
          </div>
          <button
            className="btn secondary"
            style={{ width: "100%", marginTop: 8 }}
            onClick={refresh}
          >
            Refresh match data
          </button>
        </aside>
      </section>
      <footer className="footer">KRIKBUZZ LIVE · MADE FOR THE FANS</footer>
    </main>
  );
}
