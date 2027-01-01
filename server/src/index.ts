import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";

const config = loadConfig();
const app = createApp();

const {prisma}=await import("./db/prisma.js");
const [role]=await prisma.$queryRaw<{unsafe:boolean}[]>`SELECT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb
 OR has_table_privilege(current_user,'audit_logs','UPDATE,DELETE,TRUNCATE')
 OR has_table_privilege(current_user,'companies','TRUNCATE')) AS unsafe FROM pg_roles WHERE rolname=current_user`;
if(!role || role.unsafe) throw new Error("Configure a restricted runtime role before starting the server.");
const {resumeInterruptedJobs}=await import("./services/jobWorker.js");
await resumeInterruptedJobs();
app.listen(config.port, process.env.HOST ?? "127.0.0.1", () => {
  console.log(`MCA Autopilot server listening on http://localhost:${config.port}${config.apiV1Prefix}`);
});
