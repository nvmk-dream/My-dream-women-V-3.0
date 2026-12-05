import { Router } from "express";
import { configureCloudinary, type CloudinaryClient } from "../lib/cloudinary-config";

const router = Router();

// ── Track Store (Cloudinary meta — survives Render redeploy + app reinstall) ──
type TrackEntry = { url: string; public_id: string; created_at: string };
const trackCache   = new Map<string, TrackEntry[]>(); // in-memory for speed
const syncedFolders = new Set<string>(); // folders already Admin-API-synced this session

type CachedList = { images: any[]; expiresAt: number };
const LIST_CACHE_TTL_MS = 3 * 60 * 1000;
const listCache = new Map<string, CachedList>();

function invalidateListCache(folder?: string) {
  if (!folder) {
    listCache.clear();
    return;
  }
  const parts = folder.split("/");
  while (parts.length > 0) {
    listCache.delete(parts.join("/"));
    parts.pop();
  }
}

async function fetchAllByFolder(
  cl: CloudinaryClient,
  folder: string,
  resource_type: "image" | "raw",
): Promise<{ ok: boolean; resources: any[] }> {
  const resources: any[] = [];
  let ok = false;

  try {
    let nextCursor: string | undefined = undefined;
    for (let page = 0; page < 20; page++) {
      const opts: any = { max_results: 500, resource_type };
      if (nextCursor) opts.next_cursor = nextCursor;
      const r = await (cl.api as any).resources_by_asset_folder(folder, opts);
      if (Array.isArray(r?.resources)) resources.push(...r.resources);
      nextCursor = r?.next_cursor;
      if (!nextCursor) break;
    }
    ok = true;
  } catch {}

  if (resources.length === 0) {
    try {
      const prefix = folder.endsWith("/") ? folder : folder + "/";
      let nextCursor: string | undefined = undefined;
      for (let page = 0; page < 20; page++) {
        const opts: any = {
          type: "upload",
          resource_type,
          prefix,
          max_results: 500,
        };
        if (nextCursor) opts.next_cursor = nextCursor;
        const r = await cl.api.resources(opts);
        if (Array.isArray(r?.resources)) resources.push(...r.resources);
        nextCursor = r?.next_cursor;
        if (!nextCursor) break;
      }
      ok = true;
    } catch {}
  }

  return { ok, resources };
}

function cfg() {
  return configureCloudinary("Cloudinary");
}

function trackMetaKey(folder: string): string {
  // e.g. "my-girls/storage/breast" → "track_my_girls_storage_breast"
  return "track_" + folder.replace(/[^a-zA-Z0-9]/g, "_");
}

function folderToTag(folder: string): string {
  return "cfl_" + Buffer.from(folder, "utf8").toString("hex");
}

async function fetchRawMetaUrl(key: string, cl: CloudinaryClient): Promise<Response> {
  try {
    const info = await cl.api.resource(`my-girls/meta/${key}`, { resource_type: "raw" });
    return await fetch(info.secure_url + `?_t=${Date.now()}`);
  } catch {
    const cloudName = cl.config().cloud_name || "dazmrxsyc";
    return await fetch(`https://res.cloudinary.com/${cloudName}/raw/upload/my-girls/meta/${key}?_t=${Date.now()}`);
  }
}

async function getTracked(folder: string, cl: CloudinaryClient): Promise<TrackEntry[]> {
  if (trackCache.has(folder)) return trackCache.get(folder)!;
  try {
    const key = trackMetaKey(folder);
    const resp = await fetchRawMetaUrl(key, cl);
    if (!resp.ok) return [];
    const data = await resp.json() as TrackEntry[];
    const raw = Array.isArray(data) ? data : [];
    const prefix = folder + "/";
    const entries = raw.filter(e => typeof e.public_id === "string" && e.public_id.startsWith(prefix));
    trackCache.set(folder, entries);
    if (entries.length !== raw.length) {
      saveTracked(folder, entries, cl).catch(() => {});
    }
    return entries;
  } catch {
    return [];
  }
}

async function saveTracked(folder: string, entries: TrackEntry[], cl: CloudinaryClient): Promise<void> {
  trackCache.set(folder, entries);
  const key = trackMetaKey(folder);
  const b64 = Buffer.from(JSON.stringify(entries)).toString("base64");
  await cl.uploader.upload(`data:application/json;base64,${b64}`, {
    public_id: `my-girls/meta/${key}`,
    resource_type: "raw",
    overwrite: true,
    invalidate: true,
  } as any);
}

// Run Admin API once per server-session per folder in background.
// Merges any photos uploaded while server was sleeping (never tracked) into track store.
async function backgroundSyncFolder(folder: string, cl: CloudinaryClient): Promise<void> {
  if (syncedFolders.has(folder)) return;
  syncedFolders.add(folder);
  try {
    let resources: any[] = [];
    try {
      const r = await (cl.api as any).resources_by_asset_folder(folder, { max_results: 100, resource_type: "image" });
      if (r?.resources?.length) resources = r.resources;
    } catch {}
    if (resources.length === 0) {
      try {
        const r = await cl.api.resources({ type: "upload", resource_type: "image", prefix: folder + "/", max_results: 100 });
        if (r?.resources?.length) resources = r.resources;
      } catch {}
    }
    if (resources.length === 0) return;

    const existing = await getTracked(folder, cl);
    const existingIds = new Set(existing.map((e: TrackEntry) => e.public_id));
    const missing = resources
      .filter((r: any) => !existingIds.has(r.public_id))
      .map((r: any): TrackEntry => ({
        url: r.secure_url,
        public_id: r.public_id,
        created_at: r.created_at || new Date().toISOString(),
      }));
    if (missing.length > 0) {
      await saveTracked(folder, [...missing, ...existing], cl);
    }
  } catch { /* best-effort */ }
}

const PRESET_NAME = "my_girls_upload";
// Project backups contain the installed APK plus project media. The previous
// preset limit was 10 MiB, so a normal ~200 MB APK backup failed after the
// first few chunks even though the native uploader was resumable.
const MAX_BACKUP_BYTES = 500 * 1024 * 1024;
let presetReady = false;

async function ensurePreset() {
  if (presetReady) return;
  const cl = cfg();
  const presetOpts = {
    unsigned: true,
    folder: "",
    use_asset_folder_as_public_id_prefix: true,
    unique_filename: true,
    overwrite: false,
    max_file_size: MAX_BACKUP_BYTES,
  };
  try {
    await cl.api.update_upload_preset(PRESET_NAME, presetOpts);
    presetReady = true;
  } catch {
    try {
      await cl.api.create_upload_preset({ name: PRESET_NAME, ...presetOpts });
      presetReady = true;
    } catch (err: any) {
      if (err?.http_code === 409 || String(err?.message).includes("already exists")) {
        presetReady = true;
      }
    }
  }
}

ensurePreset().catch(() => {/* silent */});

let usageCache: { data: any; expiresAt: number } | null = null;
const USAGE_CACHE_TTL_MS = 2 * 60 * 1000;

router.get("/cloudinary/usage", async (req, res) => {
  try {
    const forceRefresh = req.query["refresh"] === "1";
    if (!forceRefresh && usageCache && usageCache.expiresAt > Date.now()) {
      res.json({ ...usageCache.data, cached: true });
      return;
    }
    const cl = cfg();
    const raw: any = await cl.api.usage();
    const BYTES_PER_GB = 1024 * 1024 * 1024;
    const storageBytes = Number(raw?.storage?.usage ?? 0);
    const bandwidthBytes = Number(raw?.bandwidth?.usage ?? 0);
    const transformsCount = Number(raw?.transformations?.usage ?? 0);
    const storageCredits = Number(raw?.storage?.credits_usage ?? storageBytes / BYTES_PER_GB);
    const bandwidthCredits = Number(raw?.bandwidth?.credits_usage ?? bandwidthBytes / BYTES_PER_GB);
    const transformsCredits = Number(raw?.transformations?.credits_usage ?? transformsCount / 1000);
    const creditsLimit = Number(raw?.credits?.limit ?? 25) || 25;
    const creditsUsage = Number(
      raw?.credits?.usage ?? (storageCredits + bandwidthCredits + transformsCredits),
    );
    const usedPercent = Number(
      raw?.credits?.used_percent ?? Math.min(100, (creditsUsage / creditsLimit) * 100),
    );
    const payload = {
      ok: true,
      plan: String(raw?.plan || "Free"),
      lastUpdated: String(raw?.last_updated || new Date().toISOString()),
      credits: {
        usage: Number(creditsUsage.toFixed(2)),
        limit: Number(creditsLimit.toFixed(2)),
        usedPercent: Number(usedPercent.toFixed(1)),
      },
      storage: {
        bytes: storageBytes,
        gb: Number((storageBytes / BYTES_PER_GB).toFixed(2)),
        creditsUsage: Number(storageCredits.toFixed(2)),
      },
      bandwidth: {
        bytes: bandwidthBytes,
        gb: Number((bandwidthBytes / BYTES_PER_GB).toFixed(2)),
        creditsUsage: Number(bandwidthCredits.toFixed(2)),
      },
      transformations: {
        usage: Math.round(transformsCount),
        creditsUsage: Number(transformsCredits.toFixed(2)),
      },
      resources: Number(raw?.resources ?? raw?.objects?.usage ?? 0),
      derivedResources: Number(raw?.derived_resources ?? 0),
      fetchedAt: Date.now(),
    };
    usageCache = { data: payload, expiresAt: Date.now() + USAGE_CACHE_TTL_MS };
    res.json({ ...payload, cached: false });
  } catch (err: any) {
    const msg = err?.message || err?.error?.message || "Failed to fetch Cloudinary usage";
    res.status(500).json({ ok: false, error: msg });
  }
});

router.get("/cloudinary/config", async (_req, res) => {
  await ensurePreset();
  res.json({
    cloudName: process.env["CLOUDINARY_CLOUD_NAME"],
    uploadPreset: PRESET_NAME,
  });
});

router.post("/cloudinary/upload", async (req, res) => {
  try {
    const { b64_json, mimeType = "image/jpeg", folder = "my-girls" } = req.body as {
      b64_json: string; mimeType?: string; folder?: string;
    };
    if (!b64_json) { res.status(400).json({ error: "b64_json is required" }); return; }
    await ensurePreset();
    const cl = cfg();
    const dataUri = `data:${mimeType};base64,${b64_json}`;
    const result = await cl.uploader.unsigned_upload(dataUri, PRESET_NAME, {
      folder,
      resource_type: "image",
    });
    invalidateListCache(folder);
    res.json({ url: result.secure_url, public_id: result.public_id, width: result.width, height: result.height });
  } catch (err: any) {
    req.log.error({ err }, "Cloudinary upload failed");
    res.status(500).json({ error: err?.message || "Upload failed" });
  }
});

router.get("/cloudinary/list", async (req, res) => {
    try {
      const folder = (req.query["folder"] as string) || "my-girls";
      const forceRefresh = req.query["refresh"] === "1";
      const cached = !forceRefresh ? listCache.get(folder) : undefined;
      if (cached && cached.expiresAt > Date.now()) {
        res.json({ images: cached.images, source: "cloudinary_cached" });
        return;
      }

      const cl = cfg();
      const resources: any[] = [];
      const tracked = await getTracked(folder, cl);

      const [adminImg, adminRaw] = await Promise.all([
        fetchAllByFolder(cl, folder, "image"),
        fetchAllByFolder(cl, folder, "raw"),
      ]);

      const now = Date.now();
      const RECENT_GRACE_MS = 3 * 60 * 1000;

      if (adminImg.ok) {
        resources.push(...adminImg.resources);
        const adminImgIds = new Set(adminImg.resources.map((r: any) => r?.public_id).filter(Boolean));
        for (const item of tracked) {
          if (String(item.url).includes("/raw/upload/")) continue;
          const ts = Date.parse(item.created_at || "");
          if (!adminImgIds.has(item.public_id) && Number.isFinite(ts) && now - ts < RECENT_GRACE_MS) {
            resources.push({
              secure_url: item.url,
              public_id: item.public_id,
              created_at: item.created_at,
              resource_type: "image",
            });
          }
        }
      } else {
        for (const item of tracked) {
          if (String(item.url).includes("/raw/upload/")) continue;
          resources.push({
            secure_url: item.url,
            public_id: item.public_id,
            created_at: item.created_at,
            resource_type: "image",
          });
        }
        try {
          const cloudName = cl.config().cloud_name || "dazmrxsyc";
          const tag = encodeURIComponent(folderToTag(folder));
          const tagResp = await fetch(`https://res.cloudinary.com/${cloudName}/image/list/${tag}.json`);
          if (tagResp.ok) {
            const tagJson = await tagResp.json() as { resources?: any[] };
            for (const r of tagJson.resources ?? []) {
              if (!r?.public_id) continue;
              const ext = r.format ? `.${r.format}` : "";
              resources.push({
                secure_url: `https://res.cloudinary.com/${cloudName}/image/upload/${r.public_id}${ext}`,
                public_id: r.public_id,
                width: r.width,
                height: r.height,
                created_at: r.created_at,
                format: r.format,
                resource_type: "image",
              });
            }
          }
        } catch {}
      }

      if (adminRaw.ok) {
        resources.push(...adminRaw.resources);
      } else {
        for (const item of tracked) {
          if (!String(item.url).includes("/raw/upload/")) continue;
          resources.push({
            secure_url: item.url,
            public_id: item.public_id,
            created_at: item.created_at,
            resource_type: "raw",
          });
        }
      }

      const unique = new Map<string, any>();
      for (const r of resources) {
        if (!r?.public_id || !r?.secure_url) continue;
        const resource_type = r.resource_type || "image";
        unique.set(resource_type + ":" + r.public_id, r);
      }
      const images = Array.from(unique.values())
        .map((r: any) => ({
          url: r.secure_url || r.url,
          public_id: r.public_id,
          width: r.width,
          height: r.height,
          created_at: r.created_at,
          resource_type: r.resource_type || "image",
          format: r.format,
          bytes: r.bytes,
          fileName: r.original_filename || String(r.public_id).split("/").pop(),
        }))
        .sort((a: any, b: any) => String(b.created_at || "").localeCompare(String(a.created_at || "")));

      // Sync authoritative full list back to track store so fallback never truncates to 27
      if (adminImg.ok && images.length > 0) {
        const reconciled: TrackEntry[] = images
          .filter((im: any) => !String(im.public_id).endsWith("/placeholder") && !String(im.public_id).endsWith("/.folder_init"))
          .map((im: any) => ({
            url: im.url,
            public_id: im.public_id,
            created_at: im.created_at || new Date().toISOString(),
          }));
        const oldSig = tracked.map((t) => t.public_id).join("|");
        const newSig = reconciled.map((t) => t.public_id).join("|");
        if (oldSig !== newSig) {
          saveTracked(folder, reconciled, cl).catch(() => {});
        }
      }

      if (adminImg.ok || adminRaw.ok) {
        listCache.set(folder, { images, expiresAt: Date.now() + LIST_CACHE_TTL_MS });
      }
      res.json({ images, source: "cloudinary_image_and_raw" });
    } catch (err: any) {
      req.log.error({ err }, "Cloudinary list failed");
      res.status(500).json({ error: err?.message || "List failed" });
    }
    });

// Lists ZIP/raw project backups separately from image assets.
// Project Gallery uses the image list endpoint, so raw ZIPs need their own
// resource_type=raw query to remain visible after a successful upload.
router.get("/cloudinary/backups", async (req, res) => {
  try {
    // Prefix matching is recursive in Cloudinary, so this includes files in
    // Projects/Apk zip and any other Projects sub-folder.
    const folder = (req.query["folder"] as string) || "my-girls/storage/projects";
    const prefix = folder.endsWith("/") ? folder : `${folder}/`;
    const cl = cfg();
    const resources: any[] = [];
    for (const resource_type of ["raw", "image"] as const) {
      try {
        const result = await cl.api.resources({
          type: "upload",
          resource_type,
          prefix,
          max_results: 500,
        });
        resources.push(...(result.resources || []));
      } catch (err) {
        req.log.warn({ err, resource_type, folder }, "Cloudinary project resource list failed");
      }
    }
    const backups = resources
      .filter((r: any) =>
        r?.public_id &&
        !String(r.public_id).endsWith("/placeholder") &&
        (r.secure_url || r.url)
      )
      .map((r: any) => ({
        url: r.secure_url || r.url,
        public_id: r.public_id,
        fileName: String(r.public_id).startsWith(prefix)
          ? String(r.public_id).slice(prefix.length)
          : String(r.public_id).split("/").pop() || "project-file",
        created_at: r.created_at,
        bytes: r.bytes,
        format: r.format || (r.resource_type === "raw" ? "file" : "image"),
        resource_type: r.resource_type || "image",
      }))
      .sort((a: any, b: any) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    return res.json({ backups });
  } catch (err: any) {
    req.log.error({ err }, "Cloudinary project files list failed");
    return res.status(500).json({ error: err?.message || "Project files list failed" });
  }
});

router.get("/cloudinary/debug-all", async (req, res) => {
  try {
    const cl = cfg();
    const result = await cl.api.resources({ type: "upload", resource_type: "image", prefix: "my-girls/", max_results: 50 });
    res.json({
      total: result.resources?.length,
      paths: result.resources?.map((r: any) => ({ public_id: r.public_id, folder: r.folder, url: r.secure_url?.slice(0, 100) })),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message });
  }
});

router.delete("/cloudinary/delete", async (req, res) => {
  try {
    const { public_id } = req.body as { public_id: string };
    if (!public_id) { res.status(400).json({ error: "public_id is required" }); return; }
    const cl = cfg();

    // The client doesn't tell us whether this is an image or a video, and
    // Cloudinary requires the correct resource_type to actually destroy it —
    // destroying with the wrong type silently no-ops (result !== "ok").
    // Try image first (the common case), then video.
    let result = await cl.uploader.destroy(public_id, { resource_type: "image", invalidate: true });
    if (result?.result !== "ok") {
      result = await cl.uploader.destroy(public_id, { resource_type: "video", invalidate: true });
    }

    // Remove from ALL ancestor folder track stores — otherwise the deleted
    // image reappears on the next sync because parent-folder tracks (e.g.
    // my-girls root) still hold a reference even after the direct-parent
    // track is cleaned. Walk up every level: my-girls/kavya/breast →
    // my-girls/kavya → my-girls.
    const parts = public_id.split('/');
    parts.pop(); // strip filename, keep folder segments only
    while (parts.length > 0) {
      const folder = parts.join('/');
      try {
        const existing = await getTracked(folder, cl);
        const filtered = existing.filter(e => e.public_id !== public_id);
        if (filtered.length !== existing.length) {
          await saveTracked(folder, filtered, cl);
        }
      } catch { /* best-effort */ }
      listCache.delete(folder);
      parts.pop(); // move up one level
    }
    for (const [k, v] of listCache.entries()) {
      const next = v.images.filter((im: any) => im.public_id !== public_id);
      if (next.length !== v.images.length) listCache.set(k, { ...v, images: next });
    }

    res.json({ success: true, result: result?.result });
  } catch (err: any) {
    req.log.error({ err }, "Cloudinary delete failed");
    res.status(500).json({ error: err?.message || "Delete failed" });
  }
});

router.get("/cloudinary/videos", async (req, res) => {
  try {
    const folder = (req.query["folder"] as string) || "my-girls/videos";
    const cl = cfg();
    let resources: any[] = [];
    try {
      const r1 = await (cl.api as any).resources_by_asset_folder(folder, { max_results: 100, resource_type: "video" });
      if (r1?.resources?.length) resources = r1.resources;
    } catch {}
    if (resources.length === 0) {
      try {
        const r2 = await cl.api.resources({ type: "upload", resource_type: "video", prefix: folder + "/", max_results: 100 });
        if (r2?.resources?.length) resources = r2.resources;
      } catch {}
    }
    // NOTE: a fallback using `resources({ asset_folder: folder })` used to exist here.
    // Cloudinary's generic resources() endpoint silently ignores an `asset_folder` filter,
    // so it returned unfiltered account-wide results instead of an empty/real list. Removed.
    if (resources.length === 0) {
      try {
        const parentParts = folder.split("/");
        const subname = parentParts.pop() || "";
        const parentFolder = parentParts.join("/") || "my-girls/videos";
        const r4 = await cl.api.resources({ type: "upload", resource_type: "video", prefix: parentFolder + "/", max_results: 300 });
        if (r4?.resources?.length) {
          resources = r4.resources.filter((r: any) => {
            const pid: string = r.public_id || "";
            const af: string = r.asset_folder || "";
            return pid.includes(subname) || af.includes(subname) || af === folder;
          });
        }
      } catch {}
    }
    const videos = resources.map((r: any) => ({
      url: r.secure_url || r.url, public_id: r.public_id, format: r.format || "mp4", duration: r.duration,
    }));
    res.json({ videos });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Video list failed" });
  }
});

// ── POST /api/cloudinary/track ────────────────────────────────────────────
// Saves upload metadata to Cloudinary meta (survives Render redeploy + reinstall)
router.post("/cloudinary/track", async (req, res) => {
  try {
    const { folder, public_id, url, created_at } = req.body as {
      folder: string; public_id: string; url: string; created_at?: string;
    };
    if (!folder || !public_id || !url) {
      res.status(400).json({ error: "folder, public_id, url required" });
      return;
    }
    const cl = cfg();
    const entry: TrackEntry = { url, public_id, created_at: created_at || new Date().toISOString() };
    const existing = await getTracked(folder, cl);
    if (!existing.find(e => e.public_id === public_id)) {
      const updated = [entry, ...existing];
      trackCache.set(folder, updated); // immediate in-memory update
      invalidateListCache(folder);
      saveTracked(folder, updated, cl).catch(() => {}); // async save to Cloudinary meta
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message });
  }
});

// ── GET /api/cloudinary/meta ───────────────────────────────────────────────
// Fix 2a: Retrieve custom folder metadata stored in Cloudinary as a raw JSON file
router.get("/cloudinary/meta", async (req, res) => {
  const key = (req.query["key"] as string) || "custom_chars";
  try {
    const cl = cfg();
    const resp = await fetchRawMetaUrl(key, cl);
    if (!resp.ok) { res.json({ data: null }); return; }
    const data = await resp.json();
    res.json({ data });
  } catch {
    res.json({ data: null });
  }
});

// ── POST /api/cloudinary/meta ──────────────────────────────────────────────
// Fix 2b: Save custom folder metadata to Cloudinary as a raw JSON file
router.post("/cloudinary/meta", async (req, res) => {
  const { key, data } = req.body as { key: string; data: unknown };
  if (!key) { res.status(400).json({ error: "key required" }); return; }
  try {
    const cl = cfg();
    const json = JSON.stringify(data);
    const b64 = Buffer.from(json).toString("base64");
    await cl.uploader.upload(`data:application/json;base64,${b64}`, {
      public_id: `my-girls/meta/${key}`,
      resource_type: "raw",
      overwrite: true,
      invalidate: true,
    } as any);
    res.json({ ok: true });
  } catch (err: any) {
    req.log.error({ err }, "Cloudinary meta save failed");
    res.status(500).json({ error: err?.message || "Save failed" });
  }
});

// ── POST /api/cloudinary/create-folder ────────────────────────────────────
// Creates a Cloudinary folder using Admin API (requires api_key + api_secret)
// PLACEHOLDER_PNG: 1x1 transparent PNG (base64)
const PLACEHOLDER_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

router.post("/cloudinary/create-folder", async (req, res) => {
  const { folderPath } = req.body as { folderPath: string };
  if (!folderPath || folderPath.endsWith('/')) {
    return res.status(400).json({ error: "folderPath required" });
  }
  const cl = cfg();

  // IMPORTANT: Cloudinary Admin API create_folder() creates an invisible system
  // entry that does NOT appear in the Media Library console. The ONLY reliable way
  // to make a folder visible in the Cloudinary console is to upload an actual file.
  // We use a signed upload (api_key + api_secret) of a 1×1 transparent placeholder
  // PNG so the folder appears immediately in the console after creation.
  try {
    await cl.uploader.upload(
      `data:image/png;base64,${PLACEHOLDER_B64}`,
      {
        public_id: `${folderPath}/placeholder`,
        resource_type: 'image',
        overwrite: true,
        invalidate: true,
      }
    );
    return res.json({ ok: true, folder: folderPath, method: 'signed_upload' });
  } catch (err: any) {
    const msg: string = err?.message || err?.error?.message || JSON.stringify(err).slice(0, 300);
    req.log.error({ err: msg, folderPath }, 'Signed placeholder upload failed');
    return res.status(500).json({ error: msg, folderPath });
  }
});

// ── GET /api/cloudinary/characters ─────────────────────────────────────────
// Lists all character IDs (direct sub-folder names under my-girls/)
router.get("/cloudinary/characters", async (_req, res) => {
  const cl = cfg();
  try {
    const result = await (cl.api as any).sub_folders('my-girls');
    const ids: string[] = (result?.folders ?? []).map((f: any) => f.name as string);
    return res.json({ ok: true, characters: ids });
  } catch {
    try {
      const r = await cl.api.resources({
        type: 'upload', resource_type: 'image',
        prefix: 'my-girls/', max_results: 500,
      });
      const ids = [...new Set(
        (r?.resources ?? [])
          .map((x: any) => (x.public_id as string).split('/')[1])
          .filter(Boolean),
      )] as string[];
      return res.json({ ok: true, characters: ids, method: 'prefix-scan' });
    } catch (err2: any) {
      return res.status(500).json({ error: String(err2?.message ?? err2) });
    }
  }
});

// ── DELETE /api/cloudinary/delete-style-folder ─────────────────────────────
// Permanently deletes a photo-style folder from every female character and,
// when present, the global reference folder. Assets are removed by prefix so
// placeholder files are deleted too.
router.delete("/cloudinary/delete-style-folder", async (req, res) => {
  const { styleId } = req.body as { styleId?: string };
  if (!styleId || typeof styleId !== 'string') {
    return res.status(400).json({ error: 'styleId required' });
  }
  const cl = cfg();

  // Collect character IDs from my-girls/*.
  let charIds: string[] = [];
  try {
    const result = await (cl.api as any).sub_folders('my-girls');
    charIds = (result?.folders ?? [])
      .map((f: any) => f.name as string)
      .filter((id: string) => id && id !== 'global_styles' && id !== 'meta');
  } catch {
    try {
      const r = await cl.api.resources({
        type: 'upload', resource_type: 'image',
        prefix: 'my-girls/', max_results: 500,
      });
      charIds = [...new Set(
        (r?.resources ?? [])
          .map((x: any) => (x.public_id as string).split('/')[1])
          .filter((id: string) => id && id !== 'global_styles' && id !== 'meta'),
      )] as string[];
    } catch {}
  }

  const folders = [
    ...charIds.map(id => `my-girls/${id}/${styleId}`),
    `my-girls/global_styles/${styleId}`,
  ];

  const results: { folder: string; assetsDeleted: number; folderDeleted: boolean; error?: string }[] = [];

  for (const folder of folders) {
    let assetsDeleted = 0;
    let folderDeleted = false;
    try {
      // Prefix deletion removes all images/videos, including placeholders.
      try {
        const r = await (cl.api as any).delete_resources_by_prefix(`${folder}/`, {
          invalidate: true,
        });
        assetsDeleted = Object.keys(r?.deleted ?? {}).length;
      } catch {
        // Fallback for accounts/API versions that do not accept the options arg.
        const r = await (cl.api as any).delete_resources_by_prefix(`${folder}/`);
        assetsDeleted = Object.keys(r?.deleted ?? {}).length;
      }
      // Clear the raw track store as well, otherwise deleted assets can
      // reappear through /cloudinary/list even after the Cloudinary delete.
      try { await saveTracked(folder, [], cl); } catch {}
      trackCache.delete(folder);
      invalidateListCache(folder);
      syncedFolders.delete(folder);
      try {
        await (cl.api as any).delete_folder(folder);
        folderDeleted = true;
      } catch (folderErr: any) {
        // A folder may already be absent after prefix deletion; report the
        // failure only when assets were present and the folder still remains.
        if (assetsDeleted > 0) {
          results.push({ folder, assetsDeleted, folderDeleted, error: String(folderErr?.message ?? folderErr) });
          continue;
        }
      }
    } catch (err: any) {
      results.push({ folder, assetsDeleted, folderDeleted, error: String(err?.message ?? err) });
      continue;
    }
    results.push({ folder, assetsDeleted, folderDeleted });
  }

  const failed = results.filter(r => r.error);
  if (failed.length > 0) {
    return res.status(500).json({ ok: false, styleId, charCount: charIds.length, results });
  }
  return res.json({ ok: true, styleId, charCount: charIds.length, results });
});

// ── DELETE /api/cloudinary/delete-folder ───────────────────────────────────
// Backward-compatible alias for custom-style deletion.
router.delete("/cloudinary/delete-folder", async (req, res) => {
  req.body = { ...(req.body ?? {}), styleId: req.body?.styleId };
  const styleId = req.body?.styleId;
  if (!styleId || typeof styleId !== 'string') {
    return res.status(400).json({ error: 'styleId required' });
  }
  const cl = cfg();
  // Keep this endpoint compatible with older app builds by deleting the
  // custom global folder and all character folders through the same prefix API.
  let charIds: string[] = [];
  try {
    const result = await (cl.api as any).sub_folders('my-girls');
    charIds = (result?.folders ?? []).map((f: any) => f.name as string)
      .filter((id: string) => id && id !== 'global_styles' && id !== 'meta');
  } catch {}
  const folders = [...charIds.map(id => `my-girls/${id}/${styleId}`), `my-girls/global_styles/${styleId}`];
  for (const folder of folders) {
    try { await (cl.api as any).delete_resources_by_prefix(`${folder}/`); } catch {}
    trackCache.delete(folder);
    try { await (cl.api as any).delete_folder(folder); } catch {}
  }

  return res.json({ ok: true, styleId });
});

export default router;
