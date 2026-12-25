import { GoogleGenerativeAI } from "@google/generative-ai";

let model;
function getModel() {
  if (!process.env.GEMINI_API_KEY) return null;
  if (!model) {
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    model = genAI.getGenerativeModel({ model: process.env.GEMINI_MODEL || "gemini-2.0-flash" });
  }
  return model;
}

export function fallbackCommentary(ball) {
  const result = ball.wicket ? "wicket" : ball.total_runs === 0 ? "dot ball" :
    ball.total_runs === 4 ? "four" : ball.total_runs === 6 ? "six" : `${ball.total_runs} run${ball.total_runs === 1 ? "" : "s"}`;
  return `${ball.batter} — ${result} off ${ball.bowler}.`;
}

export async function makeCommentary(ball) {
  const ai = getModel();
  if (!ai) return fallbackCommentary(ball);
  try {
    const prompt = `Write one concise cricket commentary line using ONLY these delivery facts. Do not infer match context or invent facts. Batter: ${ball.batter}; bowler: ${ball.bowler}; batter runs: ${ball.runs_batter}; extras: ${ball.extras}; total: ${ball.total_runs}; wicket: ${Boolean(ball.wicket)}; legal: ${Boolean(ball.legal)}.`;
    const result = await ai.generateContent(prompt);
    return result.response.text().trim().slice(0, 240) || fallbackCommentary(ball);
  } catch {
    return fallbackCommentary(ball);
  }
}

export async function moderateMessage(text) {
  const ai = getModel();
  if (ai) {
    try {
      const result = await ai.generateContent(
        `Classify this fan chat message for targeted harassment, hate, threats, or explicit abuse. Reply only ALLOW or BLOCK. Message: ${String(text).slice(0, 500)}`
      );
      return !/BLOCK/i.test(result.response.text());
    } catch { /* use local fallback */ }
  }
  const blocked = /\b(kill yourself|racial slur|go die|i will hurt you)\b/i.test(text);
  return !blocked;
}
