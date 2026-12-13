import { createServer } from "vite";
import { writeFileSync, readFileSync } from "node:fs";
const vite = await createServer({
  configFile: false,
  appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { placesByIds } = await vite.ssrLoadModule("/src/server/geography.ts");
  const { visitGuides } = await vite.ssrLoadModule(
    "/src/server/visit-guides.ts",
  );
  const result = JSON.parse(readFileSync("data/visit-guides.json", "utf8"));
  const ids = Object.keys(
    JSON.parse(readFileSync("data/landmark-index.json", "utf8")),
  ).map(Number);
  const fresh = await visitGuides(placesByIds(ids));
  for (const [id, guide] of Object.entries(fresh)) {
    if (guide.source !== "Wikivoyage" || !guide.entries.length) continue;
    result[id] = { ...guide, source: "Wikivoyage snapshot" };
    console.log(
      guide.title,
      guide.entries.length,
      guide.entries.filter((e) => e.hours && e.price).length,
    );
  }
  writeFileSync(
    "data/visit-guides.json",
    JSON.stringify(result, null, 2) + "\n",
  );
} finally {
  await vite.close();
}
