import { NextResponse } from "next/server";
import { nextAuth } from "./lib/auth-nextjs.js";
import { safeReturnTo, signInHref } from "./lib/auth-return.mjs";

const authenticatedProxy = nextAuth?.convexAuthNextjsProxy(
  async (request, auth) => {
    const signedIn = await auth.isAuthenticated();
    if (request.nextUrl.pathname === "/signin") {
      if (signedIn)
        return nextAuth.nextjsProxyRedirect(
          request,
          safeReturnTo(request.nextUrl.searchParams.get("returnTo")),
        );
    } else if (!signedIn)
      return nextAuth.nextjsProxyRedirect(
        request,
        signInHref(`${request.nextUrl.pathname}${request.nextUrl.search}`),
      );
  },
);

export default function proxy(request, event) {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) {
    if (request.nextUrl.pathname !== "/signin")
      return NextResponse.redirect(
        new URL(
          signInHref(`${request.nextUrl.pathname}${request.nextUrl.search}`),
          request.url,
        ),
      );
    return NextResponse.next();
  }
  return authenticatedProxy(request, event);
}

export const config = {
  matcher: [
    "/",
    "/products/:path*",
    "/baskets/:path*",
    "/invoices/:path*",
    "/inventory/:path*",
    "/imports/:path*",
    "/connections/:path*",
    "/local/:path*",
    "/signin",
  ],
};
