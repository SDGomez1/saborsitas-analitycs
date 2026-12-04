import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {parseWorkbook} from '../lib/pipeline.mjs';

test('rejects forged ZIP inflation sizes before the workbook parser runs',async()=>{
  const bytes=Buffer.from(await fs.readFile(new URL('../data/transacciones-source.xlsx',import.meta.url)));
  let end=bytes.length-22;
  while(bytes.readUInt32LE(end)!==0x06054b50)end--;
  const central=bytes.readUInt32LE(end+16);
  bytes.writeUInt32LE(1,central+24);
  await assert.rejects(()=>parseWorkbook(bytes,'forged.xlsx'),/descomprimido/);
});
