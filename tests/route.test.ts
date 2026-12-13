import { expect, it } from "vitest";
import { POST } from "../src/app/api/workspace/route";

it("accepts the browser's loopback host when Next normalizes its internal URL", async () => {
  const response = await POST(
    new Request("http://localhost:3000/api/workspace", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:3000", host: "127.0.0.1:3000" },
      body: "{}",
    }),
  );
  // An empty command reaches input validation without changing workspace state.
  expect(response.status).toBe(400);
});

it("rejects a command from another browser origin", async () => {
  const response = await POST(
    new Request("http://localhost:3000/api/workspace", {
      method: "POST",
      headers: { origin: "http://localhost:4000", host: "localhost:3000" },
      body: "{}",
    }),
  );
  expect(response.status).toBe(403);
});
