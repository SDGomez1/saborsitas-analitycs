"use node";

import {randomUUID,createHash} from "node:crypto";
import {CopyObjectCommand,HeadObjectCommand} from "@aws-sdk/client-s3";
import {createPresignedPost} from "@aws-sdk/s3-presigned-post";
import {getSignedUrl} from "@aws-sdk/cloudfront-signer";
import {v} from "convex/values";
import {action} from "./_generated/server";
import {internal} from "./_generated/api";
import {bucket,getS3,objectPrefix,assertObjectKey,MAX_FILE_BYTES,XLSX_TYPE} from "./aws";

export const createUpload=action({
  args:{businessId:v.id("businesses"),filename:v.string(),size:v.number()},
  handler:async(ctx,args):Promise<any>=>{
    await ctx.runQuery(internal.businesses.authorize,{businessId:args.businessId});
    if(!/\.xlsx$/i.test(args.filename)||args.filename.length>200||/[\\/\u0000-\u001f]/.test(args.filename)) throw new Error("Selecciona un archivo .xlsx con un nombre válido.");
    if(!Number.isSafeInteger(args.size)||args.size<1||args.size>MAX_FILE_BYTES) throw new Error("El archivo debe tener entre 1 byte y 20 MB.");
    const objectKey=`${objectPrefix('incoming')}${args.businessId}/${randomUUID()}.xlsx`;
    const signed=await createPresignedPost(getS3(),{Bucket:bucket(),Key:objectKey,Expires:300,Fields:{"Content-Type":XLSX_TYPE,"x-amz-server-side-encryption":"AES256"},Conditions:[["content-length-range",args.size,args.size],["eq","$Content-Type",XLSX_TYPE],["eq","$x-amz-server-side-encryption","AES256"]]});
    const importId=await ctx.runMutation(internal.imports.reserve,{...args,objectKey,source:"upload"});
    return {importId,...signed};
  }
});

export const completeUpload=action({
  args:{importId:v.id("imports")},
  handler:async(ctx,{importId}):Promise<void>=>{
    const record=await ctx.runQuery(internal.imports.authorize,{importId});
    if(record.status!=="uploading") return;
    assertObjectKey(record.objectKey);
    if(!record.objectKey.startsWith(`${objectPrefix('incoming')}${record.businessId}/`)) throw new Error("La carga no pertenece a este negocio.");
    const client=getS3();
    const head=await client.send(new HeadObjectCommand({Bucket:bucket(),Key:record.objectKey}));
    if(head.ContentLength!==record.size||(head.ContentLength??0)>MAX_FILE_BYTES||head.ContentType!==XLSX_TYPE||!head.VersionId) throw new Error("La carga no coincide con el archivo declarado o S3 no tiene versionado.");
    const suffix=createHash("sha256").update(head.VersionId).digest("hex");
    const objectKey=`${objectPrefix('raw')}${record.businessId}/${importId}/${suffix}.xlsx`;
    const copied=await client.send(new CopyObjectCommand({Bucket:bucket(),Key:objectKey,CopySource:`${bucket()}/${record.objectKey.split("/").map(encodeURIComponent).join("/")}?versionId=${encodeURIComponent(head.VersionId)}`,MetadataDirective:"REPLACE",ContentType:XLSX_TYPE,ServerSideEncryption:"AES256"}));
    if(!copied.VersionId) throw new Error("S3 no devolvió una versión del archivo archivado.");
    await ctx.runMutation(internal.imports.received,{importId,objectKey,versionId:copied.VersionId});
  }
});

export const download=action({
  args:{importId:v.id("imports")},
  handler:async(ctx,{importId}):Promise<string>=>{
    const record=await ctx.runQuery(internal.imports.authorize,{importId});
    assertObjectKey(record.objectKey);
    if(!record.objectKey.startsWith(`${objectPrefix('raw')}${record.businessId}/${importId}/`)||!record.versionId) throw new Error("El archivo todavía no está archivado.");
    const domain=process.env.CLOUDFRONT_DOMAIN,keyPairId=process.env.CLOUDFRONT_KEY_PAIR_ID,privateKey=process.env.CLOUDFRONT_PRIVATE_KEY;
    if(!domain||!keyPairId||!privateKey) throw new Error("Configura CloudFront para descargar los archivos privados.");
    if(!/^[a-zA-Z0-9.-]+$/.test(domain)) throw new Error("Dominio CloudFront inválido.");
    return getSignedUrl({url:`https://${domain}/${record.objectKey.split("/").map(encodeURIComponent).join("/")}`,keyPairId,privateKey:privateKey.replace(/\\n/g,"\n"),dateLessThan:new Date(Date.now()+5*60*1000).toISOString()});
  }
});
