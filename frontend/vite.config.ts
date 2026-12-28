import { defineConfig, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import path from "path"
import { existsSync } from "node:fs"
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"

function sidecarDevApi(): Plugin {
  const projectRoot = path.resolve(__dirname, "..")
  const bin = path.join(projectRoot, "src-tauri", "target", "debug", process.platform === "win32" ? "rot.exe" : "rot")
  let child: ChildProcessWithoutNullStreams | null = null
  let buffer = ""
  const waiting: Array<(line: string) => void> = []

  const engine = () => {
    if (child && !child.killed) return child
    child = spawn(bin, [], { cwd: projectRoot })
    buffer = ""
    child.stdout.on("data", (data) => {
      buffer += data.toString()
      let cut = buffer.indexOf("\n")
      while (cut >= 0) {
        const line = buffer.slice(0, cut).trim()
        buffer = buffer.slice(cut + 1)
        const resolve = waiting.shift()
        if (line && resolve) resolve(line)
        cut = buffer.indexOf("\n")
      }
    })
    child.on("exit", () => { child = null })
    return child
  }

  return {
    name: "sidecar-dev-api",
    configureServer(server) {
      server.middlewares.use("/__sidecar", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405
          res.end(JSON.stringify({ error: "POST required" }))
          return
        }
        const chunks: Buffer[] = []
        req.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
        req.on("end", () => {
          if (!existsSync(bin)) {
            res.statusCode = 500
            res.setHeader("Content-Type", "application/json")
            res.end(JSON.stringify({ error: "The Rust engine is not built yet. From src-tauri, run cargo build --bin rot." }))
            return
          }
          let body: { cmd?: string; payload?: unknown } = {}
          try {
            body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")
          } catch {
            res.statusCode = 400
            res.setHeader("Content-Type", "application/json")
            res.end(JSON.stringify({ error: "Invalid JSON" }))
            return
          }
          const proc = engine()
          const done = new Promise<string>((resolve) => waiting.push(resolve))
          proc.stdin.write(JSON.stringify({ cmd: body.cmd || "", payload: body.payload ?? {} }) + "\n")
          void done.then((line) => {
            res.setHeader("Content-Type", "application/json")
            res.end(line || "{}")
          })
        })
      })
    },
  }
}

export default defineConfig({
  base: "./",
  plugins: [react(), sidecarDevApi()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        entryFileNames: "assets/index.js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith(".css")) {
            return "assets/index.css"
          }
          return "assets/[name].[ext]"
        },
      },
    },
  },
})
