import { Router } from "express";

const router = Router();

router.get("/app-config", (_req, res) => {
  const baseGemini =
    process.env["GEMINI_API_KEY"] ||
    process.env["AI_INTEGRATIONS_GEMINI_API_KEY"] ||
    "";

  // (For chat) pool — GEMINI_API_KEY_1..50 (compact trailing empties, keep at least 13)
  let maxChatSlot = 13;
  for (let i = 14; i <= 50; i++) {
    if (process.env[`GEMINI_API_KEY_${i}`]?.trim()) maxChatSlot = i;
  }
  const geminiKeys: string[] = [];
  for (let i = 1; i <= maxChatSlot; i++) {
    const slotKey = process.env[`GEMINI_API_KEY_${i}`]?.trim() || "";
    geminiKeys.push(slotKey || (i === 1 ? baseGemini : ""));
  }
  if (!geminiKeys[0] && baseGemini) geminiKeys[0] = baseGemini;

  // (Multimedia) pool — MULTIMEDIA_GEMINI_KEY_1..20 (compact trailing empties, keep at least 7)
  let maxMmSlot = 7;
  for (let i = 8; i <= 20; i++) {
    if (process.env[`MULTIMEDIA_GEMINI_KEY_${i}`]?.trim()) maxMmSlot = i;
  }
  const multimediaGeminiKeys: string[] = [];
  for (let i = 1; i <= maxMmSlot; i++) {
    multimediaGeminiKeys.push(process.env[`MULTIMEDIA_GEMINI_KEY_${i}`]?.trim() || "");
  }

  res.json({
    githubToken: process.env["GITHUB_KEY"] || null,
    hfToken: process.env["HUGGING_FACE_KEY"] || null,
    openrouterKey: process.env["OPENROUTER_API_KEY"] || process.env["OPEN_ROTTER_API_KEY"] || null,
    groqKey: process.env["GROQ_KEY"] || null,
    cloudinary: {
      cloudName: process.env["CLOUDINARY_CLOUD_NAME"] || null,
      apiKey: process.env["API_KEY"] || null,
      apiSecret: process.env["API_SECRET"] || null,
    },
    geminiKeys,
    multimediaGeminiKeys,
    defaultServerUrl: "https://my-dream-women-v-3-0.onrender.com",
  });
});

export default router;
