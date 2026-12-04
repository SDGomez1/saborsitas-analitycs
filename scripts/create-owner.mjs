import {createInterface} from 'node:readline/promises';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

function hiddenInput(label){
  if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Ejecuta este comando en una terminal interactiva');
  process.stdout.write(label);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');
  return new Promise((resolve,reject)=>{
    let input='';
    const finish=(error)=>{
      process.stdin.off('data',onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      if(error)reject(error);else resolve(input);
    };
    const onData=(chunk)=>{
      for(const character of chunk){
        if(character==='\u0003'){finish(Error('Cancelado'));return;}
        if(character==='\r'||character==='\n'){finish();return;}
        if(character==='\u007f'||character==='\b')input=Array.from(input).slice(0,-1).join('');
        else if(character>=' '&&!/[\u0080-\u009f]/.test(character))input+=character;
      }
    };
    process.stdin.on('data',onData);
  });
}

export async function administerAccount(operation){
  if(!process.stdin.isTTY)throw Error('Ejecuta este comando en una terminal interactiva');
  const terminal=createInterface({input:process.stdin,output:process.stdout});
  const email=(await terminal.question('Correo de la cuenta: ')).trim().toLowerCase();
  terminal.close();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>100)throw Error('Correo inválido');
  const password=await hiddenInput('Contraseña nueva (no se muestra): ');
  const confirmation=await hiddenInput('Repetir contraseña: ');
  if(password!==confirmation)throw Error('Las contraseñas no coinciden');
  if(password.length<10)throw Error('La contraseña debe tener al menos 10 caracteres');
  const require=createRequire(import.meta.url);
  const cli=path.join(path.dirname(require.resolve('convex/package.json')),'bin','main.js');
  const args=JSON.stringify({email,password});
  const bootstrap=`process.argv=[process.execPath,${JSON.stringify(cli)},'run',${JSON.stringify(`users:${operation}`)},${JSON.stringify(args)}];await import(${JSON.stringify(pathToFileURL(cli).href)});`;
  const exitCode=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['--input-type=module'],{cwd:path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),stdio:['pipe','pipe','pipe'],windowsHide:true});
    child.stdout.resume();
    child.stderr.resume();
    child.on('error',reject);
    child.on('close',resolve);
    child.stdin.on('error',()=>{});
    child.stdin.end(bootstrap);
  });
  if(exitCode!==0)throw Error('No se pudo actualizar la cuenta. Verifica la sesión de Convex, el despliegue y AUTH_ALLOWED_EMAILS; la contraseña debe cumplir las reglas de Convex Auth.');
  process.stdout.write(operation==='provisionOwner'?'Cuenta creada.\n':'Contraseña restablecida y sesiones revocadas.\n');
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  administerAccount('provisionOwner').catch(error=>{process.stderr.write(error.message+'\n');process.exitCode=1;});
}
