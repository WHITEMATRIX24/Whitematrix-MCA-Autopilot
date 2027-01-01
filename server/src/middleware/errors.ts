import type { ErrorRequestHandler, Response } from "express";
import { MulterError } from "multer";

/** Logs the cause here and gives the browser only the plain message. */
export function serverError(res: Response, err: unknown, message: string) {
  console.error(message, err);
  res.status(500).json({ error: message });
}

/** Our own rules throw plain Errors worded for the user. Anything else (database, disk, code) may quote internals. */
export function refused(res: Response, err: unknown, fallback: string) {
  if (err instanceof Error && err.constructor === Error && !("code" in err)) res.status(400).json({ error: err.message });
  else serverError(res, err, fallback);
}

/** Last stop for anything a route did not answer itself. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof MulterError)
    return void (err.code === "LIMIT_FILE_SIZE"
      ? res.status(413).json({ error: `This file is too large. The limit is ${process.env.MAX_UPLOAD_SIZE_MB ?? 25} MB.` })
      : res.status(400).json({ error: "The upload could not be read." }));
  if (err?.message === "CORS origin not allowed") return void res.status(403).json({ error: "This website may not use this server." });
  if (err?.status >= 400 && err.status < 500) return void res.status(err.status).json({ error: "The request could not be read." });
  serverError(res, err, "Something went wrong on the server.");
};
