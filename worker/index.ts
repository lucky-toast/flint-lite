type Env = {
  ASSETS: Fetcher;
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/status" && request.method === "GET") {
      return Response.json({ live: false });
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
