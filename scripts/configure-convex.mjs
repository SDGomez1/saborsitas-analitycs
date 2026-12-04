import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(import.meta.url);
const cli=join(dirname(require.resolve('convex/package.json')),'bin','main.js');
const names=['SITE_URL','AUTH_ALLOWED_EMAILS','LOCAL_REPORT_OWNER_EMAIL','AWS_REGION','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN','S3_BUCKET','S3_PREFIX','CLOUDFRONT_DOMAIN','CLOUDFRONT_KEY_PAIR_ID','CLOUDFRONT_PRIVATE_KEY','GMAIL_CLIENT_ID','GMAIL_CLIENT_SECRET','TOKEN_ENCRYPTION_KEY','VENDTY_WORKER_TOKEN','VENDTY_ECS_CLUSTER','VENDTY_ECS_TASK_DEFINITION','VENDTY_ECS_SUBNETS','VENDTY_ECS_SECURITY_GROUP','VENDTY_ECS_ACCESS_KEY_ID','VENDTY_ECS_SECRET_ACCESS_KEY'];
const values=parseEnv(await readFile(join(root,'.env.local'),'utf8'));
for(const name of names){
  if(!values[name]?.trim())continue;
  const result=spawnSync(process.execPath,[cli,'env','set',name],{cwd:root,input:values[name],encoding:'utf8',stdio:['pipe','pipe','pipe'],windowsHide:true});
  if(result.status!==0){process.stderr.write(`No se pudo configurar ${name}. Comprueba tu sesión de Convex.\n`);process.exit(1);}
  process.stdout.write(`${name}: configurado\n`);
}
process.stdout.write('Los valores vacíos no se enviaron ni reemplazaron configuraciones existentes.\n');
