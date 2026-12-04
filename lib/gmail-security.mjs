import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';

export function tokenKey(value){
  const key=Buffer.from(value??'','base64');
  if(key.length!==32)throw new Error('TOKEN_ENCRYPTION_KEY debe contener 32 bytes en base64.');
  return key;
}

export function encryptTokens(tokens,key){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(tokens),'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),data].map(part=>part.toString('base64url')).join('.');
}

export function decryptTokens(value,key){
  const parts=value.split('.');
  if(parts.length!==3)throw new Error('Token cifrado inválido.');
  const [iv,tag,data]=parts.map(part=>Buffer.from(part,'base64url'));
  const decipher=createDecipheriv('aes-256-gcm',key,iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8'));
}

export function excelAttachments(payload){
  const result=[];
  function visit(part){
    if(typeof part.filename==='string'&&/\.xlsx$/i.test(part.filename)&&part.body){
      result.push({filename:part.filename.replace(/[\\/\u0000-\u001f]/g,'_').slice(-200),attachmentId:part.body.attachmentId,data:part.body.data,size:part.body.size});
    }
    for(const child of part.parts??[])visit(child);
  }
  if(payload)visit(payload);
  return result;
}
