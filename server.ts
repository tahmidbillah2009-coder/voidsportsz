import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { Readable } from "stream";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Stream proxy endpoint to solve browser mixed-content (HTTP inside HTTPS page) and CORS issues
  app.get("/api/stream-proxy", async (req, res) => {
    const targetUrl = req.query.url as string;
    if (!targetUrl) {
      res.status(400).send("Missing target stream url parameter.");
      return;
    }

    try {
      // Validate that it is a URL
      const parsedUrl = new URL(targetUrl);
      
      // Perform server-side fetch with a fast 5-second timeout safeguard
      const response = await fetch(targetUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
        signal: AbortSignal.timeout(5000)
      });

      if (!response.ok) {
        res.status(response.status).send(`Failed to fetch downstream resource: ${response.statusText}`);
        return;
      }

      const contentType = response.headers.get("content-type") || "";
      const isM3U8 = targetUrl.toLowerCase().includes(".m3u8") || 
                     contentType.includes("mpegurl") || 
                     contentType.includes("mpegURL") || 
                     contentType.includes("application/x-mpegurl");

      if (isM3U8) {
        // It's a playlist - parse it and rewrite relative and absolute HTTP links to use our proxy recursively
        const originalText = await response.text();
        const baseStreamUrl = targetUrl;

        // Split text into lines
        const lines = originalText.split(/\r?\n/);
        const rewrittenLines = lines.map(line => {
          const trimmed = line.trim();
          if (!trimmed) return line;

          // If it starts with #, check if it's metadata with relative URI paths (like encryption keys or sub-manifests)
          if (trimmed.startsWith("#")) {
            // Regex match absolute/relative URI="sub-stream.m3u8"
            return trimmed.replace(/URI="([^"]+)"/g, (match, p1) => {
              try {
                const resolvedUri = new URL(p1, baseStreamUrl).toString();
                return `URI="/api/stream-proxy?url=${encodeURIComponent(resolvedUri)}"`;
              } catch {
                return match;
              }
            });
          }

          // Not a comment line - this is active media segment (.ts) or playlist url (.m3u8)
          try {
            const resolvedUrl = new URL(trimmed, baseStreamUrl).toString();
            return `/api/stream-proxy?url=${encodeURIComponent(resolvedUrl)}`;
          } catch {
            return line;
          }
        });

        // Set response headers for HLS streaming formats
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.send(rewrittenLines.join("\n"));
      } else {
        // It's a binary file (e.g. .ts segment/chunk file) - pipe the stream downstream directly
        res.setHeader("Content-Type", response.headers.get("content-type") || "video/MP2T");
        res.setHeader("Cache-Control", "public, max-age=86400");
        res.setHeader("Access-Control-Allow-Origin", "*");
        
        if (response.headers.get("content-length")) {
          res.setHeader("Content-Length", response.headers.get("content-length")!);
        }

        if (response.body) {
          const nodeStream = Readable.fromWeb(response.body as any);
          nodeStream.pipe(res);
        } else {
          res.status(500).send("No readable media body stream found.");
        }
      }
    } catch (error: any) {
      console.error("Error proxying live sports stream segment:", error);
      res.status(500).send(`Stream Proxy Internal Error: ${error.message}`);
    }
  });

  // Serve static assets in production, hook Vite up in dev
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`VOID SPORTS streaming engine running on http://localhost:${PORT}`);
  });
}

startServer();
