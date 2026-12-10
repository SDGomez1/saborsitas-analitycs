import {convexTest} from 'convex-test';
import {registerCore} from '@convex-dev/auth/test';
import {registerPassword} from '@convex-dev/auth/components/password/test';
import {registerUsername} from '@convex-dev/auth/components/username/test';
import {getAuthUserId} from '@convex-dev/auth/server';
import schema from '../convex/schema';

export {sessionIdentity} from '@convex-dev/auth/test';
const modules=import.meta.glob('../convex/**/*.{ts,js}');
export function createAuthBackend(){
  const t=convexTest(schema,modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  return t;
}

export async function seedBusiness(owner: Pick<ReturnType<typeof createAuthBackend>, 'run'>, name: string) {
  return owner.run(async (ctx) => {
    const ownerId = await getAuthUserId(ctx);
    if (!ownerId) throw new Error('Business fixture requires an authenticated owner');
    return ctx.db.insert('businesses', { name, timezone: 'America/Bogota', ownerId, revision: 0 });
  });
}
