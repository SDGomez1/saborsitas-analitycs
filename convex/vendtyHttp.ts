import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

export const worker = httpAction(async (ctx, request) => {
  const expected = process.env.VENDTY_WORKER_TOKEN;
  const supplied = request.headers
    .get("Authorization")
    ?.replace(/^Bearer /, "");
  const headers = {
    "Cache-Control": "no-store",
    "Content-Type": "application/json",
  };
  if (!expected || expected.length < 40 || !supplied || supplied.length > 512)
    return new Response('{"error":"unauthorized"}', { status: 401, headers });
  const digest = async (value: string) =>
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    );
  const [left, right] = await Promise.all([digest(expected), digest(supplied)]);
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left[i] ^ right[i];
  if (mismatch)
    return new Response('{"error":"unauthorized"}', { status: 401, headers });
  try {
    const path = new URL(request.url).pathname;
    const maxBytes = path === "/vendty/closures" ? 128 * 1024 : 4096;
    const reader = request.body?.getReader();
    let text = "",
      length = 0;
    const decoder = new TextDecoder();
    if (reader)
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.byteLength;
        if (length > maxBytes) {
          await reader.cancel();
          return new Response('{"error":"invalid"}', { status: 400, headers });
        }
        text += decoder.decode(part.value, { stream: true });
      }
    text += decoder.decode();
    const args = JSON.parse(text || "{}");
    let result;
    if (path === "/vendty/claim")
      result = await ctx.runAction(internal.vendtyActions.claim, args);
    else if (path === "/vendty/upload")
      result = await ctx.runAction(internal.vendtyActions.upload, args);
    else if (path === "/vendty/closures")
      result = await ctx.runMutation(internal.cashClosures.receive, args);
    else if (path === "/vendty/complete")
      result = await ctx.runAction(internal.vendtyActions.complete, args);
    else if (path === "/vendty/checkpoint" || path === "/vendty/heartbeat")
      result = await ctx.runMutation(internal.vendty.checkpoint, args);
    else if (path === "/vendty/fail")
      result = await ctx.runMutation(internal.vendty.fail, args);
    else return new Response('{"error":"not_found"}', { status: 404, headers });
    return new Response(JSON.stringify(result), { headers });
  } catch {
    return new Response('{"error":"execution_rejected"}', {
      status: 409,
      headers,
    });
  }
});
