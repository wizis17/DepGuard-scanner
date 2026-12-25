type Answer = (url: string, init: RequestInit | undefined) => Response;

/**
 * A fake `fetch` that treats redirects as the real one does: it follows them by itself unless the
 * caller says `redirect: "manual"` or `"error"`. `asked` holds every address a request went to.
 */
export function likeFetch(answer: Answer) {
  const asked: { url: string; authorization: string | null; body: unknown }[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    let url = String(input);
    for (;;) {
      asked.push({ url, authorization: new Headers(init?.headers).get("authorization"), body: init?.body ?? null });
      const response = answer(url, init);
      const location = response.headers.get("location");
      if (response.status < 300 || response.status > 399 || !location || init?.redirect === "manual") return response;
      if (init?.redirect === "error" || asked.length > 20) throw new TypeError("fetch failed");
      url = new URL(location, url).href;
    }
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

export const redirectTo = (location: string, status = 301) => new Response(null, { status, headers: { Location: location } });
