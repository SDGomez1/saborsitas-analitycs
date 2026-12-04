import {NextResponse} from 'next/server';
import {nextAuth} from './lib/auth-nextjs.js';

const authenticatedProxy=nextAuth?.convexAuthNextjsProxy(async(request,auth)=>{
  const signedIn=await auth.isAuthenticated();
  if(request.nextUrl.pathname==='/signin') {
    if(signedIn) return nextAuth.nextjsProxyRedirect(request,'/');
  } else if(!signedIn) return nextAuth.nextjsProxyRedirect(request,'/signin');
});

export default function proxy(request,event) {
  if(!process.env.NEXT_PUBLIC_CONVEX_URL) {
    if(request.nextUrl.pathname!=='/signin') return NextResponse.redirect(new URL('/signin',request.url));
    return NextResponse.next();
  }
  return authenticatedProxy(request,event);
}

export const config={matcher:['/','/local/:path*','/signin']};
