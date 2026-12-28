import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    fs:{deny:[".env",".env.*","*.{crt,pem,key}","**/.git/**","**/.mca-pilot/**","**/backups/**","**/storage/**"]},
  },
  test: {
    environment: "jsdom",
  },
});
