import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, gzip } from "node:zlib";
import type { Plugin } from "vite";

const list = async (dir: string) =>
  (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

/** Adds the service worker, with the list of files that this build consists of. */
async function addWorker(dir: string) {
  const paths = (await list(dir)).map((path) => path.slice(dir.length).replaceAll("\\", "/"));
  const files = paths.map((path) => (path === "/index.html" ? "/" : path)).sort();
  // The page names its scripts and styles, and those are named after their content. So it stands for the whole build.
  const version = createHash("sha256").update(await readFile(join(dir, "index.html"))).digest("hex").slice(0, 12);
  const worker = await readFile("src/worker/sw.js", "utf8");
  await writeFile(join(dir, "sw.js"), `const BUILD = ${JSON.stringify({ version, files })};\n${worker}`);
}

/** Compresses once, as well as possible, what the server would otherwise have to compress for every visitor. */
async function compress(dir: string) {
  const text = (await list(dir)).filter((path) => /\.(js|css|html)$/.test(path));
  await Promise.all(
    text.map(async (path) => {
      const content = await readFile(path);
      await writeFile(`${path}.br`, await promisify(brotliCompress)(content));
      await writeFile(`${path}.gz`, await promisify(gzip)(content));
    }),
  );
}

/** One plugin for both, because the hooks of two plugins may run at the same time. */
export function finishBuild(): Plugin {
  return {
    name: "finish-build",
    apply: "build",
    async writeBundle({ dir }) {
      await addWorker(dir!);
      await compress(dir!);
    },
  };
}
