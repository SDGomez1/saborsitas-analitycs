"use node";

import { randomUUID, createHash } from "node:crypto";
import { v, ConvexError } from "convex/values";
import { HeadObjectCommand, CopyObjectCommand } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  tokenKey,
  encryptTokens,
  decryptTokens,
} from "../lib/gmail-security.mjs";
import { bucket, getS3, objectPrefix, MAX_FILE_BYTES, XLSX_TYPE } from "./aws";

export const connect = action({
  args: {
    businessId: v.id("businesses"),
    email: v.string(),
    password: v.string(),
  },
  handler: async (ctx, { businessId, email, password }): Promise<void> => {
    await ctx.runQuery(internal.businesses.authorize, { businessId });
    const normalized = email.trim().toLowerCase();
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ||
      normalized.length > 254 ||
      password.length < 1 ||
      password.length > 1024
    )
      throw new ConvexError("Correo o contraseña inválidos.");
    const key = tokenKey(process.env.TOKEN_ENCRYPTION_KEY);
    const epoch = await ctx.runMutation(internal.vendty.beginConnect, {
      businessId,
    });
    let response;
    try {
      response = await fetch("https://apipos.vendty.com/api/v1/login", {
        method: "POST",
        body: new URLSearchParams({ email: normalized, password, app: "POS" }),
        signal: AbortSignal.timeout(30000),
        redirect: "error",
      });
    } catch {
      throw new ConvexError("No fue posible contactar Vendty.");
    }
    if (!response.ok)
      throw new ConvexError(
        "No se pudo entrar a Vendty. Comprueba tu correo y contraseña.",
      );
    let data;
    try {
      data = await response.json();
    } catch {
      throw new ConvexError("Vendty devolvió una respuesta inválida.");
    }
    if (!data.token || data.user?.email?.toLowerCase() !== normalized)
      throw new ConvexError("No fue posible validar la cuenta Vendty.");
    const tenantId = String(data.user?.db_config_id ?? "");
    await ctx.runMutation(internal.vendty.saveConnection, {
      businessId,
      email: normalized,
      encryptedCredentials: encryptTokens(
        { email: normalized, password, tenantId },
        key,
      ),
      epoch,
      tenantId,
    });
  },
});

export const claim = internalAction({
  args: {
    runId: v.optional(v.id("vendtyRuns")),
    launchToken: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<any> => {
    const run = await ctx.runMutation(internal.vendty.claim, {
      lease: randomUUID(),
      ...args,
    });
    if (!run) return null;
    try {
      const credentials = decryptTokens(
        run.encryptedCredentials,
        tokenKey(process.env.TOKEN_ENCRYPTION_KEY),
      );
      return {
        runId: run._id,
        lease: run.lease,
        from: run.from,
        to: run.to,
        jobUuid: run.jobUuid,
        phase: run.phase,
        credentials,
      };
    } catch {
      await ctx.runMutation(internal.vendty.fail, {
        runId: run._id,
        lease: run.lease,
        code: "worker",
      });
      throw new ConvexError("No fue posible abrir las credenciales de Vendty.");
    }
  },
});

export const upload = internalAction({
  args: { runId: v.id("vendtyRuns"), lease: v.string(), size: v.number() },
  handler: async (ctx, { runId, lease, size }): Promise<any> => {
    const run = await ctx.runQuery(internal.vendty.currentRun, {
      runId,
      lease,
    });
    if (
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > MAX_FILE_BYTES ||
      !run.jobUuid
    )
      throw new ConvexError("Archivo inválido.");
    const importId = await ctx.runMutation(internal.imports.reserve, {
      businessId: run.businessId,
      filename: `transacciones_${run.jobUuid}.xlsx`,
      size,
      objectKey: `${objectPrefix("incoming")}${run.businessId}/vendty-${runId}.xlsx`,
      source: "vendty",
      vendtyRunId: runId,
      lease,
    });
    const record = await ctx.runQuery(internal.imports.get, { importId });
    if (!record || record.status !== "uploading" || record.size !== size)
      throw new ConvexError("La carga no coincide con la ejecución.");
    const signed = await createPresignedPost(getS3(), {
      Bucket: bucket(),
      Key: record.objectKey,
      Expires: 120,
      Fields: {
        "Content-Type": XLSX_TYPE,
        "x-amz-server-side-encryption": "AES256",
      },
      Conditions: [
        ["content-length-range", size, size],
        ["eq", "$Content-Type", XLSX_TYPE],
        ["eq", "$x-amz-server-side-encryption", "AES256"],
      ],
    });
    return { importId, ...signed };
  },
});

export const complete = internalAction({
  args: { runId: v.id("vendtyRuns"), lease: v.string() },
  handler: async (ctx, { runId, lease }): Promise<{ ok: boolean }> => {
    const run = await ctx.runQuery(internal.vendty.currentRun, {
      runId,
      lease,
    });
    if (!run.importId) throw new ConvexError("Falta el archivo.");
    const record = await ctx.runQuery(internal.imports.get, {
      importId: run.importId,
    });
    if (
      !record ||
      record.source !== "vendty" ||
      record.objectKey !==
        `${objectPrefix("incoming")}${run.businessId}/vendty-${runId}.xlsx`
    )
      throw new ConvexError("Archivo no autorizado.");
    const client = getS3();
    const head = await client.send(
      new HeadObjectCommand({ Bucket: bucket(), Key: record.objectKey }),
    );
    if (
      head.ContentLength !== record.size ||
      (head.ContentLength ?? 0) > MAX_FILE_BYTES ||
      head.ContentType !== XLSX_TYPE ||
      !head.VersionId
    )
      throw new ConvexError("La carga no coincide con el archivo declarado.");
    const suffix = createHash("sha256").update(head.VersionId).digest("hex");
    const objectKey = `${objectPrefix("raw")}${record.businessId}/${record._id}/${suffix}.xlsx`;
    const copied = await client.send(
      new CopyObjectCommand({
        Bucket: bucket(),
        Key: objectKey,
        CopySource: `${bucket()}/${record.objectKey.split("/").map(encodeURIComponent).join("/")}?versionId=${encodeURIComponent(head.VersionId)}`,
        MetadataDirective: "REPLACE",
        ContentType: XLSX_TYPE,
        ServerSideEncryption: "AES256",
      }),
    );
    if (!copied.VersionId) throw new ConvexError("S3 no devolvió la versión.");
    await ctx.runMutation(internal.imports.received, {
      importId: record._id,
      objectKey,
      versionId: copied.VersionId,
      vendtyRunId: runId,
      lease,
    });
    return { ok: true };
  },
});
