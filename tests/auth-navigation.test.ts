import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import proxy, { config } from "../proxy.js";

const session = vi.hoisted(() => ({
  authenticated: false,
  token: null as string | null,
  verified: vi.fn(),
  readToken: vi.fn(),
}));

vi.mock("../lib/auth-nextjs.js", () => ({
  nextAuth: {
    convexAuthNextjsProxy:
      (
        handler: (
          request: NextRequest,
          auth: unknown,
        ) => Promise<NextResponse | undefined>,
      ) =>
      async (request: NextRequest) =>
        (await handler(request, {
          isAuthenticated: async () => {
            session.verified();
            return session.authenticated;
          },
          getToken: async () => {
            session.readToken();
            return session.token;
          },
        })) ?? NextResponse.next(),
    nextjsProxyRedirect: (request: NextRequest, path: string) =>
      NextResponse.redirect(new URL(path, request.url)),
  },
}));

beforeEach(() => {
  session.authenticated = false;
  session.token = null;
  session.verified.mockClear();
  session.readToken.mockClear();
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://test.convex.cloud");
});

afterEach(() => vi.unstubAllEnvs());

test("all workspace routes are protected while auth handlers and assets are excluded", () => {
  for (const url of [
    "/",
    "/products?product=001",
    "/baskets",
    "/invoices?invoice=test-id",
    "/inventory",
    "/inventory/baselines",
    "/inventory/comparison",
    "/inventory/cash",
    "/inventory/forecast",
    "/inventory/orders",
    "/inventory/metrics",
    "/imports",
    "/connections",
    "/local",
    "/local/invoices",
    "/signin",
  ])
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(
      true,
    );

  for (const url of [
    "/auth/signin",
    "/auth/signout",
    "/auth/refresh",
    "/_next/static/chunk.js",
    "/favicon.ico",
  ])
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(
      false,
    );
});

test("unauthenticated deep links retain their route and query through sign-in", async () => {
  const destination = "/products?product=AREPA%2F001&from=2026-12-01";
  const response = await proxy(
    new NextRequest(`https://example.test${destination}`),
    undefined,
  );
  const login = new URL(response.headers.get("location")!);
  expect(login.origin).toBe("https://example.test");
  expect(login.pathname).toBe("/signin");
  expect(login.searchParams.get("returnTo")).toBe(destination);
  expect(session.readToken).toHaveBeenCalledOnce();
  expect(session.verified).not.toHaveBeenCalled();

  session.authenticated = true;
  session.token = "current-access-token";
  const signedIn = await proxy(new NextRequest(login), undefined);
  expect(signedIn.headers.get("location")).toBe(
    `https://example.test${destination}`,
  );
  expect(session.verified).toHaveBeenCalledOnce();
});

test("authenticated sign-in ignores external return destinations", async () => {
  session.authenticated = true;
  const response = await proxy(
    new NextRequest(
      "https://example.test/signin?returnTo=https%3A%2F%2Fevil.test",
    ),
    undefined,
  );
  expect(response.headers.get("location")).toBe("https://example.test/");
});

test("workspace requests use the refreshed token without a backend authentication query", async () => {
  session.token = "current-access-token";
  for (const path of [
    "/",
    "/products",
    "/inventory/forecast",
    "/local/invoices",
  ]) {
    const response = await proxy(
      new NextRequest(`https://example.test${path}`),
      undefined,
    );
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  }
  expect(session.readToken).toHaveBeenCalledTimes(4);
  expect(session.verified).not.toHaveBeenCalled();
});

test("an invalid or revoked token cannot redirect sign-in back to the workspace", async () => {
  session.token = "revoked-access-token";
  const response = await proxy(
    new NextRequest("https://example.test/signin?returnTo=%2Fproducts"),
    undefined,
  );
  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("x-middleware-next")).toBe("1");
  expect(session.verified).toHaveBeenCalledOnce();
  expect(session.readToken).not.toHaveBeenCalled();
});

test("unconfigured environments still expose sign-in and preserve deep links", async () => {
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "");
  const response = await proxy(
    new NextRequest("https://example.test/inventory/orders"),
    undefined,
  );
  const login = new URL(response.headers.get("location")!);
  expect(login.pathname).toBe("/signin");
  expect(login.searchParams.get("returnTo")).toBe("/inventory/orders");
  const signIn = await proxy(new NextRequest(login), undefined);
  expect(signIn.headers.get("x-middleware-next")).toBe("1");
});
