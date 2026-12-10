import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import {
  createAuthBackend,
  seedBusiness,
  sessionIdentity,
} from "./auth-helpers";

const email = "owner@example.test";
const otherEmail = "other@example.test";
const password = "A protected business test password 483!";

beforeEach(() => {
  vi.stubEnv("AUTH_ALLOWED_EMAILS", `${email},${otherEmail}`);
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});

afterEach(() => vi.unstubAllEnvs());

async function signIn(
  t: ReturnType<typeof createAuthBackend>,
  username: string,
) {
  const userId = await t.mutation(internal.users.provisionOwner, {
    email: username,
    password,
  });
  const login = await t.mutation(api.auth.signInWithUsernamePassword, {
    username,
    password,
  });
  if (login.status !== "complete") throw new Error("Sign-in failed");
  return { userId, owner: t.withIdentity(sessionIdentity(login.tokens)) };
}

test("current returns the existing business without modifying its data or import references", async () => {
  const t = createAuthBackend();
  const { owner, userId } = await signIn(t, email);
  const businessId = await seedBusiness(owner, "Existing business");
  const existing = await t.run(async (ctx) => {
    const importId = await ctx.db.insert("imports", {
      businessId,
      filename: "existing.xlsx",
      size: 1,
      objectKey: "existing-report",
      source: "upload",
      status: "published",
      createdAt: 1,
    });
    await ctx.db.patch(businessId, {
      revision: 17,
      activeImportId: importId,
      latestImportId: importId,
      from: "2026-01-01",
      to: "2026-12-01",
      snapshotKey: "existing-snapshot",
      snapshotVersion: "existing-version",
      gmailEpoch: 3,
      vendtyEpoch: 5,
      vendtyTenantId: "existing-tenant",
    });
    return ctx.db.get(businessId);
  });

  expect(await owner.query(api.businesses.current, {})).toEqual(existing);
  expect(
    await owner.query(internal.businesses.authorize, { businessId }),
  ).toEqual(existing);
  expect(
    await t.query(internal.businesses.authorizeUser, { businessId, userId }),
  ).toEqual(existing);
  expect(await t.run((ctx) => ctx.db.query("businesses").collect())).toEqual([
    existing,
  ]);
});

test("business access still rejects unauthenticated, other-owner and removed accounts", async () => {
  const t = createAuthBackend();
  const { owner } = await signIn(t, email);
  const businessId = await seedBusiness(owner, "Existing business");
  const other = await signIn(t, otherEmail);

  await expect(t.query(api.businesses.current, {})).rejects.toThrow(
    "Acceso no autorizado",
  );
  expect(await other.owner.query(api.businesses.current, {})).toBeNull();
  await expect(
    other.owner.query(internal.businesses.authorize, { businessId }),
  ).rejects.toThrow("Negocio no autorizado");
  await expect(
    t.query(internal.businesses.authorizeUser, {
      businessId,
      userId: other.userId,
    }),
  ).rejects.toThrow("Negocio no autorizado");

  vi.stubEnv("AUTH_ALLOWED_EMAILS", otherEmail);
  await expect(owner.query(api.businesses.current, {})).rejects.toThrow(
    "Acceso no autorizado",
  );
  await expect(
    owner.query(internal.businesses.authorize, { businessId }),
  ).rejects.toThrow("Acceso no autorizado");
  expect(
    await t.run((ctx) => ctx.db.query("businesses").collect()),
  ).toHaveLength(1);
});

test("an account without an existing business cannot create one through a public export", async () => {
  const t = createAuthBackend();
  const { owner } = await signIn(t, email);
  const businessModule = await import("../convex/businesses");

  expect(businessModule).not.toHaveProperty("create");
  expect(
    Object.values(businessModule).filter((value) => "isMutation" in value),
  ).toHaveLength(0);
  expect(await owner.query(api.businesses.current, {})).toBeNull();
  expect(await t.run((ctx) => ctx.db.query("businesses").collect())).toEqual(
    [],
  );
});
