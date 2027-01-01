import { resolve } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, "");
  const apiBase = env.VITE_API_BASE || "http://localhost:4000/api/v1";
  const apiUrl = new URL(apiBase);
  const local = apiUrl.protocol === "http:" && ["localhost", "127.0.0.1"].includes(apiUrl.hostname) && apiUrl.port === "4000";
  if (!local && (apiUrl.protocol !== "https:" || apiUrl.username || apiUrl.password)) throw new Error("Office API must use HTTPS and cannot contain credentials.");
  if (mode === "office" && local) throw new Error("Set VITE_API_BASE to your office HTTPS API before building the office extension.");
  if (apiUrl.pathname.replace(/\/$/,"") !== "/api/v1" || apiUrl.search || apiUrl.hash) throw new Error("API must end in /api/v1.");
  // Kept out of dist/, so the test version is never loaded or shipped as the real one.
  const portalTest = mode === "portal-test";
  const outDir = portalTest ? "portal-test/dist" : "dist";
  return {
    define: { "import.meta.env.VITE_API_BASE": JSON.stringify(apiBase) },
    plugins: [react(), {
      name: "configure-extension-manifest",
      closeBundle() {
        const manifest = JSON.parse(readFileSync(resolve(__dirname, "public/manifest.json"), "utf8"));
        manifest.host_permissions = local ? ["http://localhost/*", "http://127.0.0.1/*", "https://*.mca.gov.in/*"] : [apiUrl.protocol + "//" + apiUrl.hostname + "/*", "https://*.mca.gov.in/*"];
        if (!local) manifest.content_scripts[0].matches = ["https://*.mca.gov.in/*"];
        if (portalTest) manifest.name = "MCA portal test (not for filings)";
        writeFileSync(resolve(__dirname, outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
      }
    }],
    build: {
      outDir, emptyOutDir: true,
      rollupOptions: {
        input: {
          popup: resolve(__dirname, "popup.html"),
          content: resolve(__dirname, "src/content/index.ts"),
          background: resolve(__dirname, "src/background/index.ts"),
        },
        output: { entryFileNames: "[name].js", chunkFileNames: "chunks/[name]-[hash].js", assetFileNames: "assets/[name]-[hash][extname]" }
      }
    }
  };
});
