import {authRoutes} from '../../../lib/auth-nextjs.js';

export async function POST(request) {
  return authRoutes ? authRoutes.convexProxyHandler(request) : new Response('Authentication is not configured',{status:503});
}
