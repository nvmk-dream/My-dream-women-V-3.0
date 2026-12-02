import { Router, type IRouter } from "express";

interface RelayEntry {
  status: string;
  runId: string | null;
  url: string | null;
  gpu: string | null;
  error: string | null;
  detail: string | null;
  updatedAt: number;
}

const TTL_MS = 12 * 60 * 60 * 1000;
const MAX_ENTRIES = 200;
const relayMap = new Map<string, RelayEntry>();

function pruneRelay() {
  const now = Date.now();
  for (const [k, v] of relayMap.entries()) {
    if (now - v.updatedAt > TTL_MS) relayMap.delete(k);
  }
  while (relayMap.size > MAX_ENTRIES) {
    const oldest = relayMap.keys().next().value;
    if (!oldest) break;
    relayMap.delete(oldest);
  }
}

const CHANNEL_RE = /^[a-zA-Z0-9_-]{12,64}$/;
const router: IRouter = Router();

router.post("/comfy-relay/:channel", (req, res) => {
  const channel = String(req.params.channel || "");
  if (!CHANNEL_RE.test(channel)) {
    res.status(400).json({ ok: false, error: "Invalid relay channel" });
    return;
  }
  pruneRelay();
  const body = (req.body && typeof req.body === "object") ? req.body : {};
  const rawUrl = typeof body.url === "string" ? body.url.trim().replace(/\/+$/, "") : "";
  const safeUrl = /^https:\/\/[a-zA-Z0-9.-]+\.[a-z]{2,}$/i.test(rawUrl) ? rawUrl : null;
  const rawRunId = typeof body.runId === "string" ? body.runId.trim().slice(0, 64) : "";
  const entry: RelayEntry = {
    status: typeof body.status === "string" ? body.status.slice(0, 64) : "unknown",
    runId: rawRunId || null,
    url: safeUrl,
    gpu: typeof body.gpu === "string" ? body.gpu.slice(0, 120) : null,
    error: typeof body.error === "string" ? body.error.slice(0, 400) : null,
    detail: typeof body.detail === "string" ? body.detail.slice(0, 400) : null,
    updatedAt: Date.now(),
  };
  relayMap.set(channel, entry);
  res.json({ ok: true, data: entry });
});

router.get("/comfy-relay/:channel", (req, res) => {
  const channel = String(req.params.channel || "");
  if (!CHANNEL_RE.test(channel)) {
    res.status(400).json({ ok: false, error: "Invalid relay channel" });
    return;
  }
  pruneRelay();
  const entry = relayMap.get(channel) || null;
  res.json({ ok: true, found: Boolean(entry), data: entry });
});

export default router;
