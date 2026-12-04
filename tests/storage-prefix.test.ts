import {afterEach,expect,test,vi} from 'vitest';
import {assertObjectKey,objectPrefix} from '../convex/aws';

afterEach(()=>vi.unstubAllEnvs());

test('all storage areas use the selected environment and reject other environments',()=>{
  vi.stubEnv('S3_PREFIX','dev');
  for(const area of ['incoming','raw','snapshots'] as const){
    expect(objectPrefix(area)).toBe(`dev/${area}/`);
    expect(()=>assertObjectKey(`dev/${area}/business/report.xlsx`)).not.toThrow();
    expect(()=>assertObjectKey(`${area}/business/report.xlsx`)).toThrow();
    expect(()=>assertObjectKey(`prod/${area}/business/report.xlsx`)).toThrow();
    expect(()=>assertObjectKey(`development/${area}/business/report.xlsx`)).toThrow();
  }
  for(const key of ['dev/raw/../prod/report.xlsx','dev/raw//report.xlsx','dev/raw/%2e%2e/report.xlsx','dev/raw/report\\escape.xlsx','dev/raw/','dev/unknown/report.xlsx'])expect(()=>assertObjectKey(key)).toThrow();
});

test('existing deployments without a prefix preserve their object paths',()=>{
  vi.stubEnv('S3_PREFIX',undefined);
  expect(objectPrefix('raw')).toBe('raw/');
  expect(()=>assertObjectKey('raw/business/report.xlsx')).not.toThrow();
});

test('invalid environment prefixes fail closed',()=>{
  for(const prefix of ['../prod','/dev','dev/','dev//nested','dev*','dev%2Fprod']){
    vi.stubEnv('S3_PREFIX',prefix);
    expect(()=>objectPrefix('raw')).toThrow();
  }
});
