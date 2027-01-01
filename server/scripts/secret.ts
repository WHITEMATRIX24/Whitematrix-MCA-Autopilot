import { stdin, stdout } from "node:process";

/** Reads a password from the terminal without showing it or leaving it in the shell history. */
export async function secret(): Promise<string> {
  if (!stdin.isTTY) throw new Error("Run in a private interactive terminal.");
  return new Promise<string>((resolve, reject) => {
    let value = "";
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    // Ask only once typing is hidden, so a quick paste never shows.
    stdout.write("Password (min 12 characters): ");
    const finish = (err?: Error) => {
      stdin.removeListener("data", onData); stdin.setRawMode(false); stdin.pause(); stdout.write("\n");
      if (err) reject(err); else resolve(value);
    };
    function onData(chunk: string) {
      for (const character of chunk) {
        if (character === "\u0003") { finish(new Error("Cancelled")); return; }
        if (character === "\r" || character === "\n") { finish(); return; }
        if (character === "\u007f" || character === "\b") value = value.slice(0,-1);
        else if (character >= " ") value += character;
      }
    }
    stdin.on("data", onData);
  });
}
