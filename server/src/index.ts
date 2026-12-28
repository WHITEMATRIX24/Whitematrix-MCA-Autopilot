import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";

const config = loadConfig();
const app = createApp();

app.listen(config.port, process.env.HOST ?? "127.0.0.1", () => {
  console.log(`MCA Autopilot server listening on http://localhost:${config.port}${config.apiV1Prefix}`);
});
