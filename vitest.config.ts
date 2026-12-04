import {readFile} from 'node:fs/promises';
import {defineConfig} from 'vitest/config';

export default defineConfig({
  plugins:[{name:'convex-auth-wasm',enforce:'pre',async load(id){
    if(!id.endsWith('.wasm'))return null;
    const bytes=await readFile(id);
    return `export default new WebAssembly.Module(Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}),c=>c.charCodeAt(0)));`;
  }}],
  test:{include:['tests/*.test.ts'],server:{deps:{inline:['password-hash-wasm']}}}
});
