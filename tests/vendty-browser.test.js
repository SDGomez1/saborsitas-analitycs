import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_REPORT_BYTES,parseReportRedirect,permittedBrowserRequest,permittedDownloadUrl,permittedPosRequest,readBoundedReport,safeFailureCode,validateRange} from '../lib/vendty-browser.mjs';

const uuid='83cec5d2-7e41-49a6-8843-8a0075275496';

test('Vendty worker permits only login and transaction export operations',()=>{
  assert.equal(permittedPosRequest('POST','/index.php/informes/transacionesinforme_data'),true);
  assert.equal(permittedPosRequest('POST','/index.php/informes/check_job_status_ajax'),true);
  for(const path of ['/index.php/caja/cerrar','/index.php/informes/delete_job_ajax','/index.php/ventas/anular','/index.php/informes/transacionesinformeproveedor','https://attacker.test/index.php/auth/login'])assert.equal(permittedPosRequest('POST',path),false);
  assert.equal(permittedPosRequest('DELETE','/index.php/informes/transacionesinforme_data'),false);
  assert.equal(permittedBrowserRequest('POST','https://apipos.vendty.com/api/v1/login','xhr'),true);
  assert.equal(permittedBrowserRequest('POST','https://apipos.vendty.com/api/v1/sales','xhr'),false);
  assert.equal(permittedBrowserRequest('POST','https://attacker.test/collect','xhr'),false);
  assert.equal(permittedBrowserRequest('GET','https://pos.vendty.com/public/js/actions.js','script'),true);
  assert.equal(permittedBrowserRequest('GET','https://pos.vendty.com/index.php/auth/logout','document'),false);
});

test('job redirects must identify one report and stay on the observed reports page',()=>{
  assert.equal(parseReportRedirect(`/index.php/informes/mis_reportes?highlight=${uuid}`),uuid);
  assert.throws(()=>parseReportRedirect(`https://attacker.test/index.php/informes/mis_reportes?highlight=${uuid}`));
  assert.throws(()=>parseReportRedirect('/index.php/informes/mis_reportes'));
  assert.throws(()=>parseReportRedirect('/index.php/auth/login'));
  assert.equal(permittedDownloadUrl(`https://pos.vendty.com/index.php/informes/download_job_result/${uuid}`,uuid),true);
  assert.equal(permittedDownloadUrl('https://localhost/private.xlsx',uuid),false);
  assert.equal(permittedDownloadUrl('https://vendty-reports.s3.us-east-1.amazonaws.com/private.xlsx',uuid),true);
  assert.equal(permittedDownloadUrl('https://vendty-reports.s3.us-east-1.amazonaws.com.attacker.test/private.xlsx',uuid),false);
});

test('export range rejects invalid dates, reversed dates, and oversized backfills',()=>{
  validateRange('2026-11-01','2026-11-30');
  validateRange('2026-12-03','2026-12-03');
  for(const dates of [['2026-02-30','2026-03-01'],['2026-12-04','2026-12-03'],['2026-01-01','2026-02-01'],['2026-1-1','2026-01-01']])assert.throws(()=>validateRange(...dates));
});

test('report downloads reject HTML and cap undeclared streaming bodies',async()=>{
  assert.deepEqual(await readBoundedReport(new Response(new Uint8Array([80,75,3,4,1]))),Buffer.from([80,75,3,4,1]));
  await assert.rejects(()=>readBoundedReport(new Response('<html>Login</html>')));
  await assert.rejects(()=>readBoundedReport(new Response('x',{headers:{'content-length':String(MAX_REPORT_BYTES+1)}})));
  let cancelled=false;
  const body=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(MAX_REPORT_BYTES));controller.enqueue(new Uint8Array(1));},cancel(){cancelled=true;}});
  await assert.rejects(()=>readBoundedReport(new Response(body)));
  assert.equal(cancelled,true);
  assert.equal(safeFailureCode(new Error('password=secret-token')),'worker');
});
