"use node";

import {createHash} from "node:crypto";
import {CopyObjectCommand,GetObjectCommand,PutObjectCommand,S3Client} from "@aws-sdk/client-s3";
import {getSignedUrl} from "@aws-sdk/cloudfront-signer";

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

export function signedObjectUrl(key:string):string {
  assertObjectKey(key);
  const domain=process.env.CLOUDFRONT_DOMAIN,keyPairId=process.env.CLOUDFRONT_KEY_PAIR_ID,privateKey=process.env.CLOUDFRONT_PRIVATE_KEY;
  if(!domain||!keyPairId||!privateKey) throw new Error("Configura CloudFront para descargar los archivos privados.");
  if(!/^[a-zA-Z0-9.-]+$/.test(domain)) throw new Error("Dominio CloudFront inválido.");
  const url=`https://${domain}/${key.split('/').map(encodeURIComponent).join('/')}`;
  return getSignedUrl({url,keyPairId,privateKey:privateKey.replace(/\\n/g,"\n"),dateLessThan:new Date(Date.now()+5*60*1000).toISOString()});
}

function cloudFrontConfigured():boolean {
  return !!(process.env.CLOUDFRONT_DOMAIN&&process.env.CLOUDFRONT_KEY_PAIR_ID&&process.env.CLOUDFRONT_PRIVATE_KEY);
}

export function snapshotDeliveryKey(key:string,versionId:string):string {
  assertObjectKey(key);
  if(!key.startsWith(objectPrefix('snapshots'))||!versionId||versionId==='null') throw new Error("La revisión histórica no está disponible.");
  const parts=key.slice(objectPrefix('snapshots').length).split('/');
  if(parts.length!==2||!parts[1].endsWith('.json')) throw new Error("La revisión histórica no está disponible.");
  const hash=createHash('sha256').update(JSON.stringify([key,versionId])).digest('hex');
  const deliveryKey=`${objectPrefix('raw')}${parts[0]}/${parts[1].slice(0,-5)}/snapshot-${hash}.json`;
  assertObjectKey(deliveryKey);
  return deliveryKey;
}

export async function copySnapshotForDelivery(key:string,versionId:string):Promise<void> {
  const deliveryKey=snapshotDeliveryKey(key,versionId);
  if(!cloudFrontConfigured())return;
  await getS3().send(new CopyObjectCommand({Bucket:bucket(),Key:deliveryKey,CopySource:`${bucket()}/${key.split('/').map(encodeURIComponent).join('/')}?versionId=${encodeURIComponent(versionId)}`,MetadataDirective:'REPLACE',Metadata:{'snapshot-version':versionId},ContentType:'application/json',CacheControl:'max-age=31536000, immutable',ServerSideEncryption:'AES256'}));
}

export async function readSnapshot(key:string,versionId:string,maxBytes=100*1024*1024):Promise<Buffer> {
  const deliveryKey=snapshotDeliveryKey(key,versionId);
  if(!cloudFrontConfigured())return readObject(key,versionId,maxBytes);
  const url=signedObjectUrl(deliveryKey);
  let response:Response;
  try{
    response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(60000)});
  }catch{
    return readObject(key,versionId,maxBytes);
  }
  if(response.status===403||response.status===404||response.status===429||response.status>=500){
    await response.body?.cancel().catch(()=>{});
    return readObject(key,versionId,maxBytes);
  }
  const length=response.headers.get('content-length');
  if(response.status!==200||!response.body||response.headers.get('x-amz-meta-snapshot-version')!==versionId||(length!==null&&(!/^\d+$/.test(length)||Number(length)<1||Number(length)>maxBytes))){
    await response.body?.cancel().catch(()=>{});
    throw new Error("CloudFront no devolvió la revisión solicitada o el archivo supera el tamaño admitido.");
  }
  const reader=response.body.getReader();
  const chunks:Uint8Array[]=[];
  let size=0;
  let interrupted=false;
  try{
    while(true){
      let chunk:ReadableStreamReadResult<Uint8Array>;
      try{chunk=await reader.read();}catch{interrupted=true;throw new Error();}
      const {done,value}=chunk;
      if(done)break;
      size+=value.byteLength;
      if(size>maxBytes)throw new Error();
      chunks.push(value);
    }
    if(!size)throw new Error();
    console.info('Snapshot served through CloudFront',response.headers.get('x-cache'));
    return Buffer.concat(chunks,size);
  }catch{
    await reader.cancel().catch(()=>{});
    if(interrupted)return readObject(key,versionId,maxBytes);
    throw new Error("No se pudo leer el reporte completo desde CloudFront dentro del tamaño admitido.");
  }finally{
    reader.releaseLock();
  }
}

export async function putObject(key:string,body:Uint8Array|string,type="application/json"):Promise<{versionId?:string}> {
  assertObjectKey(key);
  const result=await getS3().send(new PutObjectCommand({Bucket:bucket(),Key:key,Body:body,ContentType:type,ServerSideEncryption:"AES256"}));
  if(!result.VersionId) throw new Error("Activa el versionado del bucket S3 para conservar las revisiones.");
  return {versionId:result.VersionId};
}
