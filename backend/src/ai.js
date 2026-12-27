import { GoogleGenerativeAI } from '@google/generative-ai';
import { Ball } from './models.js';

let model;
if (process.env.GEMINI_API_KEY) {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  model = genAI.getGenerativeModel({ model: process.env.GEMINI_MODEL || 'gemini-3.6-flash' });
}

async function generate(prompt, fallback) {
  if (!model) return fallback;
  try {
    const result = await model.generateContent(prompt);
    return result.response.text().trim().slice(0, 700) || fallback;
  } catch (err) {
    console.error('AI provider error:', err.message);
    return fallback;
  }
}

export function ballCommentary(ball) {
  const facts = JSON.stringify({
    over: ball.over, ball: ball.ballInOver, batter: ball.batter, bowler: ball.bowler,
    runs: ball.runs, batRuns: ball.batRuns, extras: ball.extras,
    extraType: ball.extraType, wicket: ball.wicket, wicketType: ball.wicketType
  });
  return generate(
    `Write one concise cricket commentary sentence using only these facts. Do not infer match context or invent facts: ${facts}`,
    ball.wicket ? `Wicket! ${ball.batter} is out.` : ball.runs ? `${ball.batter} adds ${ball.runs} run${ball.runs === 1 ? '' : 's'}.` : `${ball.bowler} keeps it tight; no run.`
  );
}

export async function moderateChat(text) {
  if (!model) {
    const blocked = /\b(fuck|shit|bitch|cunt|kill yourself|racial slur)\b/i.test(text);
    return { allowed: !blocked, reason: blocked ? 'Please keep the chat respectful.' : '' };
  }
  const verdict = await generate(
    `You moderate a public cricket fan chat. Return exactly SAFE or BLOCK. Block threats, hate, harassment, sexual exploitation, doxxing, and severe profanity. Text: ${JSON.stringify(text)}`,
    'SAFE'
  );
  const allowed = /^SAFE\b/i.test(verdict);
  return { allowed, reason: allowed ? '' : 'Message blocked by chat moderation.' };
}

export async function askMatch(question, matchId) {
  const balls = await Ball.find({ matchId }).sort({ seq: 1 }).lean();
  if (!balls.length) return 'There is not enough match data to answer that yet.';
  const totalRuns = balls.reduce((s, b) => s + b.runs, 0);
  const wickets = balls.filter(b => b.wicket).length;
  const legalBalls = balls.filter(b => b.legal).length;
  const batterStats = {};
  for (const b of balls) {
    batterStats[b.batter] ??= { runs: 0, balls: 0 };
    batterStats[b.batter].runs += b.batRuns;
    if (b.legal) batterStats[b.batter].balls++;
  }
  const top = Object.entries(batterStats).sort((a,b) => b[1].runs-a[1].runs)[0];
  const facts = {
    totalRuns, wickets, overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    topScorer: top ? { name: top[0], runs: top[1].runs } : null,
    batters: batterStats
  };
  const q = question.toLowerCase();
  if (/top scorer|most runs|highest run/.test(q)) return top ? `${top[0]} is the top scorer with ${top[1].runs} runs.` : 'The stored data does not identify a top scorer.';
  if (/score|how many runs|total runs/.test(q)) return `The stored score is ${totalRuns}/${wickets} in ${facts.overs} overs.`;
  if (/wicket|out/.test(q)) return `The stored innings has ${wickets} wicket${wickets === 1 ? '' : 's'}.`;
  if (/over|overs|run rate/.test(q)) return `The innings has ${facts.overs} overs completed.`;
  const context = JSON.stringify(facts);
  return generate(
    `Answer the question only from this JSON data. If it cannot be answered, say "The stored match data cannot answer that yet." Do not invent numbers. Data: ${context}\nQuestion: ${question}`,
    'The stored match data cannot answer that yet.'
  );
}
