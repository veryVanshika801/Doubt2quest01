import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const output = path.join(root, "dist");

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

// Copy only browser-facing files. Backend code, tests, secrets, databases,
// package files, and the ZIP backup are intentionally excluded.
for (const file of ["index.html", "login.html", "signup.html"]) {
  const source = path.join(root, file);
  if (fs.existsSync(source)) {
    fs.copyFileSync(source, path.join(output, file));
  }
}

for (const dir of ["assets", "css", "js", "pages"]) {
  const source = path.join(root, dir);
  if (fs.existsSync(source)) {
    fs.cpSync(source, path.join(output, dir), { recursive: true });
  }
}

console.log("Vercel frontend build complete: dist/");
