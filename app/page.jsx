import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {connection} from 'next/server';
import Dashboard from '../components/Dashboard.jsx';

export default async function Page() {
  await connection();
  let contents;
  try {
    contents=await readFile(path.join(process.cwd(),'data','transactions.json'),'utf8');
  } catch(error) {
    if(error.code!=='ENOENT') throw error;
    return <main><header><h1>No hay un reporte cargado</h1><p>Importa el reporte de transacciones local y vuelve a cargar esta página.</p></header></main>;
  }
  return <Dashboard data={JSON.parse(contents)}/>;
}
