import {setupConvexAuthNextjs} from '@convex-dev/auth/ssr/nextjs';
import {setupConvexAuthServer} from '@convex-dev/auth/ssr';
import {api} from '../convex/_generated/api';

const convexUrl=process.env.NEXT_PUBLIC_CONVEX_URL;
const cookieOptions={secure:process.env.NODE_ENV==='production'};

export const nextAuth=convexUrl ? setupConvexAuthNextjs({
  convexUrl,
  refreshSession:api.auth.refreshSession,
  isAuthenticated:api.auth.isAuthenticated,
  cookieOptions,
}) : null;

export const authRoutes=convexUrl ? setupConvexAuthServer({
  convexUrl,
  refreshSession:api.auth.refreshSession,
  signOut:api.auth.signOut,
  signIn:[api.auth.signInWithUsernamePassword],
  cookieOptions,
}) : null;
