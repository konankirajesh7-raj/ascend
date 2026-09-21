import { dailySummaryPrompt, weeklySummaryPrompt } from './prompts';
import { generateGemini } from './gemini';
import { generateGroq } from './groq';

async function generate(prompt: string) {
  try { return await generateGemini(prompt, { timeoutMs: 30_000 }); }
  catch { return generateGroq(prompt, { timeoutMs: 10_000 }); }
}

export function generateDailySummary(data: unknown, tone = 'balanced') {
  return generate(dailySummaryPrompt(data, tone));
}

export function generateWeeklySummary(data: unknown, tone = 'balanced') {
  return generate(weeklySummaryPrompt(data, tone));
}
