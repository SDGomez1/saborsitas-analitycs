const workspacePath =
  /^\/(?:products|baskets|invoices|imports|connections|inventory(?:\/(?:baselines|comparison|cash|forecast|orders|metrics))?|local(?:\/[a-z-]+)*)?\/?$/;

export function safeReturnTo(value) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\u0000-\u0020\u007f]/.test(value)
  )
    return "/";
  const url = new URL(value, "https://workspace.invalid");
  if (!workspacePath.test(url.pathname)) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}

export function signInHref(returnTo) {
  const destination = safeReturnTo(returnTo);
  return destination === "/"
    ? "/signin"
    : `/signin?${new URLSearchParams({ returnTo: destination })}`;
}
