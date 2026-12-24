import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api, WS } from "./api.js";

const bucketOptions = ["0-5", "6-10", "11+"];

function AuthPanel({ onAuth }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const data = await api(`/api/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify(
          mode === "signup" ? { name, email, password } : { email, password },
        ),
      });
      localStorage.setItem("krikbuzz_token", data.token);
      onAuth(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-card">
      <div className="eyebrow">JOIN THE CROWD</div>
      <h2>{mode === "login" ? "Welcome back" : "Create your fan account"}</h2>
      <form onSubmit={submit}>
        {mode === "signup" && (
          <label>
            Your name
            <input
              required
              minLength="2"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            required
            minLength="8"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Please wait…" : mode === "login" ? "Log in" : "Sign up"}
        </button>
      </form>
      <button
        className="text-button"
        onClick={() => {
          setMode(mode === "login" ? "signup" : "login");
          setError("");
        }}
      >
        {mode === "login"
          ? "New here? Create an account"
          : "Already registered? Log in"}
      </button>
    </section>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chat, setChat] = useState([]);
  const [chatText, setChatText] = useState("");
  const [prediction, setPrediction] = useState("0-5");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [socketState, setSocketState] = useState("connecting");
  const wsRef = useRef(null);
  const lastSeq = useRef(0);
  const reconnectTimer = useRef(null);

  const refreshMatch = useCallback(async () => {
    const data = await api("/api/matches");
    const found = data.matches.find((m) => m.id === "demo") || data.matches[0];
    setMatch(found || null);
    return found;
  }, []);

  const refreshSideData = useCallback(async () => {
    const [board, messages] = await Promise.all([
      api("/api/matches/demo/leaderboard"),
      api("/api/matches/demo/chat"),
    ]);
    setLeaderboard(board.leaderboard);
    setChat(messages.messages);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("krikbuzz_token");
    if (token)
      api("/api/matches")
        .then(() => {
          // User details are refreshed on next login; token remains valid for protected actions.
          setUser({ name: "Fan", role: "fan" });
        })
        .catch(() => localStorage.removeItem("krikbuzz_token"));
    Promise.all([refreshMatch(), refreshSideData()])
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [refreshMatch, refreshSideData]);

  useEffect(() => {
    if (!match) return;
    let active = true;
    const connect = async () => {
      setSocketState("connecting");
      try {
        const history = await api(
          `/api/matches/${match.id}/balls?since=${lastSeq.current}`,
        );
        if (!active) return;
        for (const ball of history.balls) addBall(ball);
      } catch (err) {
        setError(err.message);
      }
      if (!active) return;
      const socket = new WebSocket(
        `${WS}/ws?matchId=${encodeURIComponent(match.id)}&since=${lastSeq.current}`,
      );
      wsRef.current = socket;
      socket.onopen = () => setSocketState("live");
      socket.onmessage = (event) => {
        const payload = JSON.parse(event.data);
        if (payload.type === "ball") addBall(payload);
        if (payload.type === "commentary") {
          setBalls((current) =>
            current.map((b) =>
              b.seq === payload.seq
                ? { ...b, commentary: payload.commentary }
                : b,
            ),
          );
        }
        if (payload.type === "chat")
          setChat((current) =>
            [
              ...current.filter((m) => m.id !== payload.message.id),
              payload.message,
            ].slice(-50),
          );
      };
      socket.onclose = () => {
        setSocketState("reconnecting");
        if (active) reconnectTimer.current = setTimeout(connect, 1200);
      };
      socket.onerror = () => socket.close();
    };
    connect();
    return () => {
      active = false;
      clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [match?.id]);

  function addBall(ball) {
    if (!ball?.seq || ball.seq <= lastSeq.current) return;
    lastSeq.current = ball.seq;
    setBalls((current) => [...current, ball].slice(-80));
    refreshMatch().catch(() => {});
    refreshSideData().catch(() => {});
  }

  const legalBalls = match?.legal_balls || 0;
  const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  const runRate = legalBalls
    ? (match.runs / (legalBalls / 6)).toFixed(2)
    : "0.00";
  const currentOver =
    Math.floor(legalBalls / 6) + (legalBalls % 6 === 0 ? 1 : 2);

  async function sendPrediction(e) {
    e.preventDefault();
    try {
      await api(`/api/matches/${match.id}/predictions`, {
        method: "POST",
        body: JSON.stringify({
          innings: match.innings,
          over: currentOver,
          bucket: prediction,
        }),
      });
      setError("Prediction saved for the next over.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function sendChat(e) {
    e.preventDefault();
    if (!chatText.trim()) return;
    try {
      await api(`/api/matches/${match.id}/chat`, {
        method: "POST",
        body: JSON.stringify({ text: chatText }),
      });
      setChatText("");
      refreshSideData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function askMatch(e) {
    e.preventDefault();
    setAnswer("");
    try {
      const data = await api(`/api/matches/${match.id}/ask`, {
        method: "POST",
        body: JSON.stringify({ question }),
      });
      setAnswer(data.answer);
    } catch (err) {
      setAnswer(err.message);
    }
  }

  function logout() {
    localStorage.removeItem("krikbuzz_token");
    setUser(null);
  }

  if (loading)
    return (
      <main className="shell">
        <div className="loading">Loading Krikbuzz Live…</div>
      </main>
    );

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#">
          <span className="brand-mark">K</span>
          <span>
            KRIKBUZZ <b>LIVE</b>
          </span>
        </a>
        <div className="top-actions">
          <span
            className={`live-pill ${socketState === "live" ? "" : "muted"}`}
          >
            <i />
            {socketState}
          </span>
          {user ? (
            <button className="text-button" onClick={logout}>
              Log out
            </button>
          ) : (
            <span className="guest-label">Guest mode</span>
          )}
        </div>
      </header>

      {error && (
        <div className="notice" role="status">
          <span>{error}</span>
          <button onClick={() => setError("")} aria-label="Dismiss message">
            ×
          </button>
        </div>
      )}

      <section className="hero">
        <div>
          <div className="eyebrow">THE GAME, AS IT HAPPENS</div>
          <h1>
            Every ball.
            <br />
            <em>Every moment.</em>
          </h1>
          <p>
            Follow the action, call the next over and back your cricket
            instincts.
          </p>
        </div>
        <div className="hero-stamp">
          BALL
          <br />
          <strong>BY</strong>
          <br />
          BALL
        </div>
      </section>

      {match && (
        <section className="score-card">
          <div className="score-meta">
            <span className="live-label">
              <i /> LIVE MATCH
            </span>
            <span>INNINGS {match.innings}</span>
            <span>DEMO FIXTURE</span>
          </div>
          <div className="teams">
            <div>
              <div className="team-icon">KK</div>
              <span className="team-name">{match.batting_team}</span>
            </div>
            <div className="score-main">
              <strong>
                {match.runs}
                <small>/{match.wickets}</small>
              </strong>
              <span>{overs} OVERS</span>
            </div>
            <div className="opponent">
              <div className="team-icon alt">PP</div>
              <span className="team-name">
                {match.batting_team === match.team_a
                  ? match.team_b
                  : match.team_a}
              </span>
            </div>
          </div>
          <div className="score-footer">
            <span>
              RUN RATE <b>{runRate}</b>
            </span>
            <span>
              LEGAL BALLS <b>{legalBalls}</b>
            </span>
            <span>
              LAST BALL{" "}
              <b>
                {balls.at(-1)?.total_runs ?? "—"}
                {balls.at(-1)?.wicket ? " W" : ""}
              </b>
            </span>
          </div>
        </section>
      )}

      <div className="content-grid">
        <div className="main-column">
          <section className="panel">
            <div className="section-heading">
              <div>
                <div className="eyebrow">LIVE COMMENTARY</div>
                <h2>Ball-by-ball</h2>
              </div>
              <span className="count">{balls.length} recent</span>
            </div>
            <div className="ball-feed" aria-live="polite">
              {balls.length === 0 ? (
                <p className="empty">Waiting for the first delivery…</p>
              ) : (
                [...balls].reverse().map((ball) => (
                  <article className="ball-row" key={ball.seq}>
                    <span className="ball-number">
                      {ball.over_number}.{ball.ball_in_over}
                    </span>
                    <span
                      className={`ball-result ${ball.wicket ? "wicket" : ball.total_runs === 4 || ball.total_runs === 6 ? "boundary" : ""}`}
                    >
                      {ball.wicket ? "W" : ball.total_runs}
                    </span>
                    <div className="ball-detail">
                      <strong>{ball.batter}</strong>
                      <span>
                        {ball.bowler} ·{" "}
                        {ball.legal ? "Legal delivery" : "Extra delivery"}
                      </span>
                      {ball.commentary && <p>{ball.commentary}</p>}
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>

          <section className="panel ask-panel">
            <div className="eyebrow">MATCH INTELLIGENCE</div>
            <h2>Ask the match</h2>
            <p className="muted-copy">
              Get answers grounded in the live scorecard and stored deliveries.
            </p>
            <form className="ask-form" onSubmit={askMatch}>
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Who is the top scorer?"
                aria-label="Ask a question about the match"
                required
              />
              <button className="primary" type="submit">
                Ask ↗
              </button>
            </form>
            {answer && (
              <div className="answer" role="status">
                <b>KRiK AI</b>
                <p>{answer}</p>
              </div>
            )}
          </section>
        </div>

        <aside className="side-column">
          <section className="panel prediction-panel">
            <div className="eyebrow">MAKE YOUR CALL</div>
            <h2>Predict the over</h2>
            <p className="muted-copy">
              How many runs will come in over {currentOver}?
            </p>
            <form onSubmit={sendPrediction}>
              <div className="bucket-list">
                {bucketOptions.map((bucket) => (
                  <label
                    key={bucket}
                    className={prediction === bucket ? "selected" : ""}
                  >
                    <input
                      type="radio"
                      name="bucket"
                      value={bucket}
                      checked={prediction === bucket}
                      onChange={() => setPrediction(bucket)}
                    />
                    <strong>{bucket}</strong>
                    <span>RUNS</span>
                  </label>
                ))}
              </div>
              <button className="primary full" disabled={!user}>
                {" "}
                {user ? "Lock prediction" : "Log in to predict"}{" "}
              </button>
            </form>
            <p className="tiny">10 points for exact · 3 points for adjacent</p>
          </section>

          <section className="panel leaderboard-panel">
            <div className="section-heading">
              <div>
                <div className="eyebrow">FAN RANKINGS</div>
                <h2>Leaderboard</h2>
              </div>
              <span className="trophy">♛</span>
            </div>
            {leaderboard.length ? (
              leaderboard.slice(0, 6).map((entry, i) => (
                <div className="leader-row" key={entry.id}>
                  <span className="rank">{String(i + 1).padStart(2, "0")}</span>
                  <span className="leader-name">{entry.name}</span>
                  <b>
                    {entry.points} <small>PTS</small>
                  </b>
                </div>
              ))
            ) : (
              <p className="empty">
                Predictions will appear here. Be the first to play.
              </p>
            )}
          </section>

          <section className="panel chat-panel">
            <div className="eyebrow">FAN ZONE</div>
            <h2>Match chat</h2>
            <div className="chat-feed" aria-live="polite">
              {chat.length ? (
                chat.slice(-15).map((msg) => (
                  <div className="chat-message" key={msg.id}>
                    <b>{msg.name}</b>
                    <p>{msg.text}</p>
                  </div>
                ))
              ) : (
                <p className="empty">
                  No messages yet. Start the conversation.
                </p>
              )}
            </div>
            <form className="chat-form" onSubmit={sendChat}>
              <input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder={user ? "Say something…" : "Log in to chat"}
                aria-label="Chat message"
                maxLength={300}
                disabled={!user}
              />
              <button
                aria-label="Send chat message"
                disabled={!user || !chatText.trim()}
              >
                ↑
              </button>
            </form>
            <p className="tiny">Be respectful · 5 messages per 10 seconds</p>
          </section>
        </aside>
      </div>
      <footer>
        <span>© 2026 KRIKBUZZ LIVE</span>
        <span>BUILT FOR THE LOVE OF CRICKET</span>
      </footer>
      {!user && (
        <div className="auth-wrap">
          <AuthPanel onAuth={setUser} />
        </div>
      )}
    </main>
  );
}

export default App;
