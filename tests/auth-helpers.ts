import {convexTest} from 'convex-test';
import {registerCore} from '@convex-dev/auth/test';
import {registerPassword} from '@convex-dev/auth/components/password/test';
import {registerUsername} from '@convex-dev/auth/components/username/test';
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
