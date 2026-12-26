import "dotenv/config";
import express from "express";
import cors from "cors";
import { v2 as cloudinary } from "cloudinary";
import { Pool } from "pg";

const app = express();

app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || "doh7wc75d",
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

const leaderboardPool = process.env.SUPABASE_DATABASE_URL
  ? new Pool({
      connectionString: process.env.SUPABASE_DATABASE_URL,
      // TLS remains encrypted; certificate identity verification is intentionally disabled.
      ssl: { rejectUnauthorized: false },
      max: 1,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
    })
  : null;

let leaderboardSchemaPromise: Promise<void> | null = null;

function getLeaderboardErrorMessage(
  error: unknown,
  operation: "load" | "save" = "load",
) {
  const code =
    error && typeof error === "object" && "code" in error &&
    typeof error.code === "string"
      ? error.code
      : "";

  if (
    error instanceof Error &&
    /invalid.*(url|connection)|connection string/i.test(error.message)
  ) {
    return "The database connection string is invalid. Check for an un-replaced password placeholder and URL-encode special characters.";
  }
  if (code === "28P01" || code === "28000") {
    return "Supabase rejected the database credentials. Verify the password and URL-encode special characters.";
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return "The database host could not be resolved from this server. If using Supabase's direct db.<project-ref>.supabase.co host, switch to its Transaction Pooler URL for Vercel.";
  }
  if (
    ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH"].includes(code)
  ) {
    return "Could not reach the database. For Vercel, use the Supabase pooler connection string and verify its port.";
  }
  if (
    code.includes("CERT") ||
    code.includes("SSL") ||
    code.includes("TLS") ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE"
  ) {
    return "TLS verification failed for the database connection. Check the Supabase connection string.";
  }
  return operation === "load"
    ? "Unable to load the global leaderboard."
    : "Unable to save the score to the global leaderboard.";
}

async function ensureLeaderboardTable() {
  if (!leaderboardPool) {
    throw new Error("Supabase database is not configured.");
  }

  if (!leaderboardSchemaPromise) {
    leaderboardSchemaPromise = leaderboardPool
      .query(`
        CREATE TABLE IF NOT EXISTS pcbfixer_leaderboard (
          username_key text PRIMARY KEY,
          username varchar(24) NOT NULL,
          score integer NOT NULL CHECK (score >= 0),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `)
      .then(() => undefined)
      .catch((error: unknown) => {
        leaderboardSchemaPromise = null;
        throw error;
      });
  }

  await leaderboardSchemaPromise;
}

async function getResourcesPage(
  resourceType: "image" | "video",
  nextCursor?: string,
) {
  const result = await cloudinary.api.resources({
    type: "upload",
    resource_type: resourceType,
    max_results: 100,
    tags: true,
    context: true,
    ...(nextCursor ? { next_cursor: nextCursor } : {}),
  });
  return {
    resources: result.resources || [],
    nextCursor: result.next_cursor || null,
  };
}

app.get("/api/game/leaderboard", async (_req, res) => {
  if (!leaderboardPool) {
    return res.status(503).json({
      success: false,
      error: "Global leaderboard database is not configured.",
    });
  }

  try {
    await ensureLeaderboardTable();
    const result = await leaderboardPool.query(
      `SELECT username, score
       FROM pcbfixer_leaderboard
       ORDER BY score DESC, updated_at ASC
       LIMIT 10`,
    );
    return res.json({
      success: true,
      data: result.rows.map((row) => ({
        username: row.username,
        score: Number(row.score),
      })),
    });
  } catch (error) {
    console.error("Failed to load PCB-Fixer leaderboard:", error);
    return res.status(500).json({
      success: false,
      error: getLeaderboardErrorMessage(error),
    });
  }
});

app.post("/api/game/leaderboard", async (req, res) => {
  if (!leaderboardPool) {
    return res.status(503).json({
      success: false,
      error: "Global leaderboard database is not configured.",
    });
  }

  const body = req.body as {
    username?: unknown;
    score?: unknown;
  } | undefined;
  const { username, score } = body || {};
  const normalizedUsername =
    typeof username === "string" ? username.trim() : "";

  if (
    !normalizedUsername ||
    normalizedUsername.length > 24 ||
    typeof score !== "number" ||
    !Number.isSafeInteger(score) ||
    score < 0 ||
    score > 2147483647
  ) {
    return res.status(400).json({
      success: false,
      error: "A username (1-24 characters) and a valid non-negative score are required.",
    });
  }

  try {
    await ensureLeaderboardTable();
    const result = await leaderboardPool.query(
      `INSERT INTO pcbfixer_leaderboard (username_key, username, score)
       VALUES ($1, $2, $3)
       ON CONFLICT (username_key) DO UPDATE
       SET username = CASE
             WHEN EXCLUDED.score > pcbfixer_leaderboard.score THEN EXCLUDED.username
             ELSE pcbfixer_leaderboard.username
           END,
           score = GREATEST(pcbfixer_leaderboard.score, EXCLUDED.score),
           updated_at = CASE
             WHEN EXCLUDED.score > pcbfixer_leaderboard.score THEN now()
             ELSE pcbfixer_leaderboard.updated_at
           END
       RETURNING username, score`,
      [normalizedUsername.toLowerCase(), normalizedUsername, score],
    );

    return res.json({
      success: true,
      data: {
        username: result.rows[0].username,
        score: Number(result.rows[0].score),
      },
    });
  } catch (error) {
    console.error("Failed to save PCB-Fixer score:", error);
    return res.status(500).json({
      success: false,
      error: getLeaderboardErrorMessage(error, "save"),
    });
  }
});

// ─── GET A PAGE OF MEDIA (Images + Videos) ─────────────────────────
app.get("/api/media", async (req, res) => {
  try {
    const includeImages = req.query.include_images !== "false";
    const includeVideos = req.query.include_videos !== "false";
    const imageCursor =
      typeof req.query.image_cursor === "string"
        ? req.query.image_cursor
        : undefined;
    const videoCursor =
      typeof req.query.video_cursor === "string"
        ? req.query.video_cursor
        : undefined;

    const [imageResult, videoResult] = await Promise.all([
      includeImages
        ? getResourcesPage("image", imageCursor)
        : Promise.resolve({ resources: [], nextCursor: null }),
      includeVideos
        ? getResourcesPage("video", videoCursor)
        : Promise.resolve({ resources: [], nextCursor: null }),
    ]);

    const images = imageResult.resources.map((res: any) => ({
      id: `img-${res.public_id}-${res.version}`,
      publicId: res.public_id,
      type: "image" as const,
      title:
        res.context?.custom?.title ||
        res.public_id.split("/").pop() ||
        "Untitled",
      date: res.created_at
        ? new Date(res.created_at).toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : "",
      createdAt: res.created_at || "",
      uploader: res.context?.custom?.uploader || "Cloudinary Upload",
      imageData: res.secure_url,
      fileType: "image" as const,
      source: "cloudinary" as const,
      tags: res.tags || [],
    }));

    const videos = videoResult.resources.map((res: any) => ({
      id: `vid-${res.public_id}-${res.version}`,
      publicId: res.public_id,
      type: "video" as const,
      title:
        res.context?.custom?.title ||
        res.public_id.split("/").pop() ||
        "Untitled",
      date: res.created_at
        ? new Date(res.created_at).toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : "",
      createdAt: res.created_at || "",
      uploader: res.context?.custom?.uploader || "Cloudinary Upload",
      imageData: res.secure_url,
      fileType: "video" as const,
      source: "cloudinary" as const,
      tags: res.tags || [],
    }));

    const all = [...images, ...videos].sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return dateB - dateA;
    });

    res.json({
      success: true,
      count: all.length,
      images: images.length,
      videos: videos.length,
      nextCursors: {
        image: imageResult.nextCursor,
        video: videoResult.nextCursor,
      },
      data: all,
    });
  } catch (error) {
    console.error("Error fetching media:", error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.delete("/api/media", async (req, res) => {
  const items = req.body?.items;
  if (
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > 50 ||
    items.some(
      (item: any) =>
        !item ||
        typeof item.publicId !== "string" ||
        !item.publicId.trim() ||
        !["image", "video"].includes(item.resourceType),
    )
  ) {
    return res.status(400).json({
      success: false,
      error: "Provide between 1 and 50 media items with a publicId and resourceType.",
    });
  }

  const results = await Promise.all(
    items.map(async (item: { publicId: string; resourceType: "image" | "video" }) => {
      try {
        const result = await cloudinary.uploader.destroy(item.publicId, {
          resource_type: item.resourceType,
        });
        return {
          publicId: item.publicId,
          success: result.result === "ok",
          error:
            result.result === "ok"
              ? undefined
              : `Cloudinary returned ${result.result}.`,
        };
      } catch (error) {
        console.error(`Failed to delete Cloudinary media ${item.publicId}:`, error);
        return {
          publicId: item.publicId,
          success: false,
          error: error instanceof Error ? error.message : "Cloudinary delete failed.",
        };
      }
    }),
  );

  return res.json({
    success: results.every((result) => result.success),
    results,
  });
});

// ─── DELETE MEDIA FROM CLOUDINARY ──────────────────────────────────
// Express wildcard pattern ":publicId(*)" handles nested folder paths with slashes gracefully
app.delete("/api/media/:publicId(*)", async (req, res) => {
  try {
    const publicId = decodeURIComponent(req.params.publicId);
    console.log(`🗑️ Request received to delete: ${publicId}`);

    if (!publicId) {
      return res.status(400).json({
        success: false,
        error: "Missing required publicId parameter.",
      });
    }

    // Attempt deleting as an image resource type first
    let cloudResponse = await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
    });

    // If it wasn't found as an image, try dropping it as a video resource type
    if (cloudResponse.result !== "ok") {
      cloudResponse = await cloudinary.uploader.destroy(publicId, {
        resource_type: "video",
      });
    }

    if (cloudResponse.result === "ok") {
      console.log(`✅ Asset successfully deleted from Cloudinary: ${publicId}`);
      return res.json({
        success: true,
        message: "Asset successfully deleted from Cloudinary",
      });
    } else {
      console.warn(
        `⚠️ Cloudinary responded with: ${JSON.stringify(cloudResponse)}`,
      );
      return res.status(404).json({
        success: false,
        error: `Asset not found or already deleted on Cloudinary. Result: ${cloudResponse.result}`,
      });
    }
  } catch (error) {
    console.error("Error executing destroy action:", error);
    res.status(500).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Unknown internal server crash during delete operation",
    });
  }
});

// ─── HEALTH CHECK ──────────────────────────────────────────────
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || "oh7wc75d",
    message: "Backend is ready for home network access",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/*", (_req, res) => {
  res.status(404).json({ success: false, error: "API Route Not Found" });
});

export default app;
