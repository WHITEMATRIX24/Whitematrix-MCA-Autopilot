import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: "pdf-image-codecs",
    buildStart() {
      if (this.meta.watchMode) return;
      for (const asset of ["jbig2.wasm","openjpeg.wasm","qcms_bg.wasm","jbig2_nowasm_fallback.js","openjpeg_nowasm_fallback.js","LICENSE_JBIG2","LICENSE_OPENJPEG","LICENSE_QCMS","LICENSE_PDFJS_JBIG2","LICENSE_PDFJS_OPENJPEG","LICENSE_PDFJS_QCMS"]) {
        this.emitFile({type:"asset",fileName:"pdf-codecs/"+asset,
          source:readFileSync(createRequire(import.meta.url).resolve("pdfjs-dist/wasm/"+asset))});
      }
    },
    configureServer(server) {
      server.middlewares.use("/pdf-codecs",(req,res,next)=>{
        if(!/^\/(jbig2|openjpeg|qcms_bg)(\.wasm|_nowasm_fallback\.js)$/.test(req.url??""))return next();
        res.setHeader("Content-Type",req.url!.endsWith(".js")?"text/javascript":"application/wasm");
        res.end(readFileSync(createRequire(import.meta.url).resolve("pdfjs-dist/wasm"+req.url)));
      });
    },
  }],
  server: {
    port: 5173,
    fs:{deny:[".env",".env.*","*.{crt,pem,key}","**/.git/**","**/.mca-pilot/**","**/.mca-data/**","**/backups/**","**/storage/**"]},
  },
  test: {
    environment: "jsdom",
    // Newer Node versions have their own localStorage, which hides the one jsdom provides.
    poolOptions: { forks: { execArgv: ["--no-experimental-webstorage"] } },
  },
});
