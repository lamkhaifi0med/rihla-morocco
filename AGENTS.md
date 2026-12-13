# Rihla

Build a local Morocco travel workspace for the Agent Harness Engineering Hackathon. Deadline 09:00 Casablanca time on December 13, 2026. Harness architecture is the primary judging criterion.

Use React, Next.js App Router, TypeScript, OpenAI Agents SDK, Zod and local SQLite. Support Marrakech, Casablanca, Rabat and Tangier. Human approval establishes the initial trip and commits each subsequent change. Use one agent. Keep secrets server-side. Use integer centimes and Africa/Casablanca local time. Ground item IDs and prices in tool records. Label simulated inventory, estimated expenses, curated places and live provider data distinctly. Persist proposals separately and revalidate on commit. Display real execution events. Preserve the approved state through errors, restarts and rejected proposals.

Run npm ci, npm run dev, npm test, npm run typecheck and npm run build. Prioritize a complete cancellation, replan and approval before adding destinations or integrations.


<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
