import { cp, mkdir, rm } from "node:fs/promises";

const outputDirectory = new URL("../dist/", import.meta.url);
const files = ["index.html", "app.js", "styles.css"];

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
await Promise.all(files.map((file) => cp(new URL(`../${file}`, import.meta.url), new URL(file, outputDirectory))));
console.log(`Static site built in ${outputDirectory.pathname}`);
