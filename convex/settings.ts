import {query} from './_generated/server';
import {getAuthUserId} from '@convex-dev/auth/server';

export const status=query({args:{},handler:async(ctx)=>({
  passwordAuthReady:!!await ctx.db.query('users').first(),
  storageReady:!!(process.env.S3_BUCKET&&process.env.AWS_REGION&&process.env.AWS_ACCESS_KEY_ID&&process.env.AWS_SECRET_ACCESS_KEY),
  cloudfrontReady:!!(process.env.CLOUDFRONT_DOMAIN&&process.env.CLOUDFRONT_KEY_PAIR_ID&&process.env.CLOUDFRONT_PRIVATE_KEY),
  gmailReady:!!(process.env.GMAIL_CLIENT_ID&&process.env.GMAIL_CLIENT_SECRET&&process.env.TOKEN_ENCRYPTION_KEY&&process.env.S3_BUCKET)
})});
export const localReportAccess=query({args:{},handler:async(ctx)=>{
  const id=await getAuthUserId(ctx);
  const user=id?await ctx.db.get(id):null;
  return !!user&&!!process.env.LOCAL_REPORT_OWNER_EMAIL&&user.email.toLowerCase()===process.env.LOCAL_REPORT_OWNER_EMAIL.toLowerCase();
}});
