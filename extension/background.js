const ALLOWED_HOSTS = new Set([
  "old.reddit.com",
  "reddit.com",
  "www.reddit.com",
  "new.reddit.com",
  "sh.reddit.com",
]);

browser.runtime.onMessage.addListener((message) => {
  if (!message || message.type !== "fetch-thread-html") {
    return undefined;
  }

  return fetchThreadHtml(message.url)
    .catch((error) => {
      return {
        ok: false,
        status: 0,
        error: error?.message || "Could not fetch Reddit HTML",
      };
    });
});

async function fetchThreadHtml(rawUrl) {
  const url = new URL(rawUrl);

  if (!ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error("Unsupported Reddit host");
  }

  if (!/^\/r\/[^/]+\/comments\/[^/]+/i.test(url.pathname)) {
    throw new Error("Only Reddit comment threads can be scraped");
  }

  url.hostname = "old.reddit.com";
  url.searchParams.set("sort", "new");
  url.searchParams.set("limit", "500");

  const response = await fetch(url.toString(), {
    credentials: "include",
    headers: {
      Accept: "text/html",
    },
    cache: "no-store",
  });

  const text = await response.text();

  return {
    ok: response.ok,
    status: response.status,
    url: url.toString(),
    html: response.ok ? text : "",
    error: response.ok ? "" : `Reddit returned ${response.status}`,
  };
}
