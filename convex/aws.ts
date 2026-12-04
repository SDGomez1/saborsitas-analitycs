"use node";

import {GetObjectCommand,PutObjectCommand,S3Client} from "@aws-sdk/client-s3";

export const MAX_FILE_BYTES=20*1024*1024;
export const XLSX_TYPE="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function objectPrefix(area:'incoming'|'raw'|'snapshots'):string {
  const prefix=process.env.S3_PREFIX??'';
  if(prefix&&!/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(prefix)) throw new Error('El prefijo S3 no es válido.');
  return `${prefix?`${prefix}/`:''}${area}/`;
}

export function assertObjectKey(key:string):void {
  const areas=['incoming','raw','snapshots'] as const;
  if(!areas.some(area=>key.startsWith(objectPrefix(area)))||key.split('/').some(part=>!part||part==='.'||part==='..')||/[\\%\u0000-\u001f]/.test(key)) throw new Error('El archivo no pertenece al entorno de almacenamiento actual.');
}

export function bucket():string {
  const value=process.env.S3_BUCKET;
  if(!value) throw new Error("Configura el almacenamiento S3 antes de importar archivos.");
  return value;
}

export function getS3():S3Client {
  if(!process.env.AWS_REGION||!process.env.AWS_ACCESS_KEY_ID||!process.env.AWS_SECRET_ACCESS_KEY) throw new Error("Falta configurar el acceso del backend a S3.");
  return new S3Client({region:process.env.AWS_REGION,credentials:{accessKeyId:process.env.AWS_ACCESS_KEY_ID,secretAccessKey:process.env.AWS_SECRET_ACCESS_KEY,sessionToken:process.env.AWS_SESSION_TOKEN}});
}

export async function readObject(key:string,versionId?:string,maxBytes=MAX_FILE_BYTES):Promise<Buffer> {
  assertObjectKey(key);
  const result=await getS3().send(new GetObjectCommand({Bucket:bucket(),Key:key,VersionId:versionId}));
  if(!result.Body||!result.ContentLength||result.ContentLength>maxBytes) throw new Error("El archivo almacenado está vacío o supera el tamaño admitido.");
  const body=Buffer.from(await result.Body.transformToByteArray());
  if(body.byteLength>maxBytes) throw new Error("El archivo supera el tamaño admitido.");
  return body;
}

export async function putObject(key:string,body:Uint8Array|string,type="application/json"):Promise<{versionId?:string}> {
  assertObjectKey(key);
  const result=await getS3().send(new PutObjectCommand({Bucket:bucket(),Key:key,Body:body,ContentType:type,ServerSideEncryption:"AES256"}));
  if(!result.VersionId) throw new Error("Activa el versionado del bucket S3 para conservar las revisiones.");
  return {versionId:result.VersionId};
}
