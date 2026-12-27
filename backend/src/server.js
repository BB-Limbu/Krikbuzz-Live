import "dotenv/config";
import http from "node:http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import mongoose from "mongoose";
import { User, Ball, Prediction, Chat, Counter } from "./models.js";
import { setupRealtime, publishEvent } from "./realtime.js";
import { ballCommentary, moderateChat, askMatch } from "./ai.js";

const app = express();
const server = http.createServer(app);
const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32)
  throw new Error("JWT_SECRET must be set and at least 32 characters.");
app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN?.split(",") || "http://localhost:3000",
  }),
);
app.use(express.json({ limit: "32kb" }));
app.use(
  "/api/auth",
  rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

const asyncRoute = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
const tokenFor = (user) =>
  jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });
function auth(req, res, next) {
  const token = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7)
    : null;
  if (!token)
    return res.status(401).json({ error: "Authentication required." });
  try {
    req.auth = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token." });
  }
}
const admin = (req, res, next) =>
  req.auth?.role === "admin"
    ? next()
    : res.status(403).json({ error: "Admin access required." });
const safeUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
});

app.get("/api/health", (req, res) => res.json({ status: "ok" }));
app.post(
  "/api/auth/signup",
  asyncRoute(async (req, res) => {
    const { email, password, name } = req.body || {};
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || "") ||
      typeof password !== "string" ||
      password.length < 8 ||
      typeof name !== "string" ||
      name.trim().length < 2
    )
      return res
        .status(400)
        .json({
          error:
            "Provide a valid email, a name (2+ characters), and password (8+ characters).",
        });
    const normalized = email.toLowerCase().trim();
    if (await User.exists({ email: normalized }))
      return res.status(409).json({ error: "Email is already registered." });
    const admins = (process.env.ADMIN_EMAILS || "")
      .split(",")
      .map((x) => x.trim().toLowerCase());
    const user = await User.create({
      email: normalized,
      name: name.trim(),
      passwordHash: await bcrypt.hash(password, 12),
      role: admins.includes(normalized) ? "admin" : "fan",
    });
    res.status(201).json({ token: tokenFor(user), user: safeUser(user) });
  }),
);
app.post(
  "/api/auth/login",
  asyncRoute(async (req, res) => {
    const { email, password } = req.body || {};
    const user = await User.findOne({
      email: String(email || "")
        .toLowerCase()
        .trim(),
    });
    if (
      !user ||
      !(await bcrypt.compare(String(password || ""), user.passwordHash))
    )
      return res.status(401).json({ error: "Email or password is incorrect." });
    res.json({ token: tokenFor(user), user: safeUser(user) });
  }),
);

app.get(
  "/api/matches",
  asyncRoute(async (req, res) => {
    const last = await Ball.findOne({ matchId: "demo" })
      .sort({ seq: -1 })
      .lean();
    const balls = await Ball.find({ matchId: "demo" }).sort({ seq: 1 }).lean();
    res.json([scorecard("demo", balls, last)]);
  }),
);
function scorecard(id, balls, last) {
  const runs = balls.reduce((s, b) => s + b.runs, 0),
    wickets = balls.filter((b) => b.wicket).length;
  const legal = balls.filter((b) => b.legal).length;
  return {
    id,
    name: "Krickbuzz Live Demo",
    status: "LIVE",
    runs,
    wickets,
    overs: `${Math.floor(legal / 6)}.${legal % 6}`,
    legalBalls: legal,
    runRate: legal ? Number((runs / (legal / 6)).toFixed(2)) : 0,
    lastSeq: last?.seq || 0,
    innings: last?.innings || 1,
  };
}
app.get(
  "/api/matches/:id/balls",
  asyncRoute(async (req, res) => {
    const since = Math.max(0, Number(req.query.since || 0));
    const balls = await Ball.find({
      matchId: req.params.id,
      seq: { $gt: since },
    })
      .sort({ seq: 1 })
      .limit(500)
      .lean();
    res.json({ balls });
  }),
);

app.post(
  "/api/matches/:id/predictions",
  auth,
  asyncRoute(async (req, res) => {
    const { innings, over, bucket } = req.body || {};
    if (
      !Number.isInteger(innings) ||
      innings < 1 ||
      !Number.isInteger(over) ||
      over < 0 ||
      !["0-5", "6-10", "11+"].includes(bucket)
    )
      return res
        .status(400)
        .json({ error: "innings, over and a valid bucket are required." });
    const started = await Ball.exists({
      matchId: req.params.id,
      innings,
      over,
    });
    if (started)
      return res
        .status(409)
        .json({
          error: "This over has already started; predictions are locked.",
        });
    try {
      const prediction = await Prediction.create({
        matchId: req.params.id,
        userId: req.auth.sub,
        innings,
        over,
        bucket,
      });
      res.status(201).json({ prediction });
    } catch (e) {
      if (e.code === 11000)
        return res
          .status(409)
          .json({ error: "You already predicted this over." });
      throw e;
    }
  }),
);
app.get(
  "/api/matches/:id/leaderboard",
  asyncRoute(async (req, res) => {
    const rows = await Prediction.aggregate([
      { $match: { matchId: req.params.id } },
      {
        $group: {
          _id: "$userId",
          points: { $sum: "$points" },
          predictions: { $sum: 1 },
          correct: { $sum: { $cond: [{ $gt: ["$points", 0] }, 1, 0] } },
        },
      },
      { $sort: { points: -1, correct: -1 } },
      { $limit: 50 },
      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "user",
        },
      },
      { $unwind: "$user" },
      {
        $project: {
          _id: 0,
          userId: "$_id",
          name: "$user.name",
          points: 1,
          predictions: 1,
          correct: 1,
        },
      },
    ]);
    res.json({ leaderboard: rows });
  }),
);

const chatLimiter = new Map();
app.get(
  "/api/matches/:id/chat",
  asyncRoute(async (req, res) => {
    const messages = await Chat.find({ matchId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate("userId", "name")
      .lean();
    res.json({
      messages: messages
        .reverse()
        .map((m) => ({
          id: m._id,
          name: m.userId?.name || m.name,
          text: m.text,
          createdAt: m.createdAt,
        })),
    });
  }),
);
app.post(
  "/api/matches/:id/chat",
  auth,
  asyncRoute(async (req, res) => {
    const text = String(req.body?.text || "").trim();
    if (!text || text.length > 500)
      return res
        .status(400)
        .json({ error: "Message must be 1–500 characters." });
    const key = req.auth.sub,
      now = Date.now(),
      recent = (chatLimiter.get(key) || []).filter((t) => now - t < 10_000);
    if (recent.length >= 5)
      return res
        .status(429)
        .json({ error: "Slow down: maximum 5 messages per 10 seconds." });
    recent.push(now);
    chatLimiter.set(key, recent);
    const verdict = await moderateChat(text);
    if (!verdict.allowed)
      return res.status(422).json({ error: verdict.reason });
    const user = await User.findById(req.auth.sub);
    const message = await Chat.create({
      matchId: req.params.id,
      userId: user._id,
      name: user.name,
      text,
    });
    const event = {
      type: "chat",
      matchId: req.params.id,
      message: {
        id: message.id,
        name: user.name,
        text,
        createdAt: message.createdAt,
      },
    };
    await publishEvent(event);
    res.status(201).json({ message: event.message });
  }),
);
app.post(
  "/api/matches/:id/ask",
  auth,
  asyncRoute(async (req, res) => {
    const question = String(req.body?.question || "").trim();
    if (!question || question.length > 300)
      return res
        .status(400)
        .json({ error: "Question must be 1–300 characters." });
    res.json({ answer: await askMatch(question, req.params.id) });
  }),
);

async function scoreCompletedOvers(matchId) {
  const balls = await Ball.find({ matchId }).sort({ seq: 1 }).lean();
  const groups = new Map();
  for (const b of balls) {
    const key = `${b.innings}:${b.over}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }
  for (const [key, group] of groups) {
    const [innings, over] = key.split(":").map(Number);
    const ended = group.some((b) => b.over > over || b.innings > innings);
    if (!ended) continue;
    const total = group.reduce((s, b) => s + b.runs, 0);
    const actual = total <= 5 ? "0-5" : total <= 10 ? "6-10" : "11+";
    const order = ["0-5", "6-10", "11+"];
    const preds = await Prediction.find({
      matchId,
      innings,
      over,
      scored: false,
    });
    for (const p of preds) {
      const distance = Math.abs(
        order.indexOf(p.bucket) - order.indexOf(actual),
      );
      p.points = distance === 0 ? 10 : distance === 1 ? 3 : 0;
      p.scored = true;
      await p.save();
    }
  }
}
let simulationBusy = false;
export async function simulateBall(matchId = "demo") {
  if (simulationBusy) return null;
  simulationBusy = true;
  try {
    const last = await Ball.findOne({ matchId }).sort({ seq: -1 }).lean();
    const seq = (last?.seq || 0) + 1;
    const legal = Math.random() > 0.08;
    const outcomes = [0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 6];
    const batRuns =
      Math.random() < 0.12
        ? 0
        : outcomes[Math.floor(Math.random() * outcomes.length)];
    const wicket = Math.random() < 0.035;
    const extras = legal ? 0 : 1;
    const legalBefore = last
      ? await Ball.countDocuments({ matchId, legal: true })
      : 0;
    const over = Math.floor(legalBefore / 6),
      ballInOver = (legalBefore % 6) + 1;
    const ball = {
      matchId,
      seq,
      innings: 1,
      over,
      ballInOver,
      batter: ["A. Sharma", "R. Patel", "M. Khan"][Math.floor(seq / 7) % 3],
      bowler: ["J. Singh", "D. Perera", "S. Thapa"][Math.floor(seq / 11) % 3],
      batRuns,
      extras,
      extraType: legal ? "" : "wide",
      runs: batRuns + extras,
      wicket,
      wicketType: wicket ? "caught" : "",
      legal,
    };
    const commentary = await ballCommentary(ball).catch(() => "");
    ball.commentary = commentary;
    const saved = await Ball.create(ball);
    const event = { type: "ball", ...saved.toObject() };
    await publishEvent(event);
    // AI generation has completed here, but it is not on the critical path of any subsequent delivery.
    await scoreCompletedOvers(matchId);
    return event;
  } finally {
    simulationBusy = false;
  }
}
app.post(
  "/api/matches/:id/simulate",
  auth,
  admin,
  asyncRoute(async (req, res) => {
    const event = await simulateBall(req.params.id);
    res.status(201).json({ ball: event });
  }),
);
app.use((err, req, res, next) => {
  console.error(err);
  if (err.name === "ValidationError")
    return res.status(400).json({ error: "Invalid data." });
  res.status(500).json({ error: "Internal server error." });
});

async function start() {
  await mongoose.connect(
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/krickbuzz_live",
  );
  await setupRealtime(server);
  server.listen(PORT, () =>
    console.log(`Krickbuzz Live API listening on ${PORT}`),
  );
  if (process.env.SIMULATOR_ENABLED !== "false") {
    const interval = Math.max(
      1000,
      Number(process.env.SIMULATOR_INTERVAL_MS || 2500),
    );
    setInterval(
      () =>
        simulateBall("demo").catch((e) =>
          console.error("Simulator:", e.message),
        ),
      interval,
    );
  }
}
start().catch((err) => {
  console.error(err);
  process.exit(1);
});
