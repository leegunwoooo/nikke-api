interface Env {
  RATE_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/limit")
      return new Response(null, { status: 404 });
    const key = await request.text();
    if (!key || key.length > 100) return new Response(null, { status: 400 });
    const { success } = await env.RATE_LIMITER.limit({ key });
    return new Response(null, { status: success ? 204 : 429 });
  },
};
