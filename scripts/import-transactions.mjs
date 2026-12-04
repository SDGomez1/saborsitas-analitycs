import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {importTransactions} from '../lib/transactions-model.js';
const source=JSON.parse(fs.readFileSync(new URL('../data/transactions-source.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const data=importTransactions(source);
const destination=new URL('../data/transactions.json',import.meta.url);
const temporary=new URL(`../data/transactions.${randomUUID()}.tmp`,import.meta.url);
try {
  fs.writeFileSync(temporary,JSON.stringify(data),{flag:'wx'});
  fs.renameSync(temporary,destination);
} finally {
  fs.rmSync(temporary,{force:true});
}
console.log(`Imported ${data.rows.length} lines from ${data.from} to ${data.to}`);
