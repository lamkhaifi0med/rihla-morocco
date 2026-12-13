// Run with node scripts/import-landmarks.mjs [GeoNames IDs ...].
// Retrieve only real Wikidata entities through the same validator used by the planner.
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { createServer } from "vite";
const vite = await createServer({
  configFile: false,
  appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { placesByIds } = await vite.ssrLoadModule("/src/server/geography.ts");
  const { attractions } = await vite.ssrLoadModule(
    "/src/server/attractions.ts",
  );
  const ids = process.argv.slice(2).map(Number);
  const index = JSON.parse(readFileSync("data/landmark-index.json", "utf8"));
  const places = JSON.parse(readFileSync("data/landmarks.json", "utf8"));
  for (const id of ids.length
    ? ids
    : [
        2549263, 2530335, 2553604, 2542997, 2538475, 2548885, 2557055, 2561668,
        2542715, 2528910, 2550078, 2537881, 2553455, 2540850, 2560358,
      ]) {
    const [city] = placesByIds([id]);
    const result = await attractions(city, async (url, init) => {
      const res = await fetch(url, init);
      if (!res.ok) console.warn(new URL(url).hostname, res.status);
      return res;
    });
    console.log(
      id,
      city.name,
      result.source,
      result.places.map((p) => p.name).join(" | "),
    );
    if (
      result.source === "Wikidata" &&
      result.places.length >= (index[id]?.ids.length ?? 1)
    ) {
      index[id] = {
        retrievedAt: result.retrievedAt,
        ids: result.places.map((p) => p.id),
      };
      for (const p of result.places) places[p.id] = p;
    }
    await pause(12000);
  }
  writeFileSync("data/landmarks.json", JSON.stringify(places, null, 2) + "\n");
  writeFileSync(
    "data/landmark-index.json",
    JSON.stringify(index, null, 2) + "\n",
  );
} finally {
  await vite.close();
}
