import type { APIRoute } from "astro";

import { buildAokiProjectFileJsonSchema } from "@aoki/shared/aokiProjectFile";

export const GET: APIRoute = () =>
  new Response(`${JSON.stringify(buildAokiProjectFileJsonSchema(), null, 2)}\n`, {
    headers: { "Content-Type": "application/json" },
  });
