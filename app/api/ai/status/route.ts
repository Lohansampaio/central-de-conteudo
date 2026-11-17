import { NextResponse } from "next/server";

export async function GET() {
  const hasGemini = Boolean(
    process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
  );
  const hasClaude = Boolean(process.env.ANTHROPIC_API_KEY);
  const defaultProvider = process.env.AI_PROVIDER || "auto";
  const geminiModel = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
  const anthropicModel = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5";

  return NextResponse.json({
    serverConfigured: hasGemini || hasClaude,
    hasGemini,
    hasClaude,
    defaultProvider,
    geminiModel,
    anthropicModel,
  });
}
