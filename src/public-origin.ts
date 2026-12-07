export const DEFAULT_PUBLIC_ORIGIN = "https://nikke-api.pages.dev";

export function publicOrigin(configured?: string): string {
  if (!configured) return DEFAULT_PUBLIC_ORIGIN;
  const url = new URL(configured);
  if (url.protocol !== "https:" || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash) {
    throw new Error("PUBLIC_ORIGIN must be an HTTPS origin");
  }
  return url.origin;
}
