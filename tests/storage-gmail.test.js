import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
import {decryptTokens,encryptTokens,excelAttachments,tokenKey} from '../lib/gmail-security.mjs';

test('mailbox tokens use authenticated encryption and reject tampering or another key',()=>{
  const key=tokenKey(randomBytes(32).toString('base64'));
  const tokens={accessToken:'test-access',refreshToken:'test-refresh',expiresAt:1234};
  const encrypted=encryptTokens(tokens,key);
  assert.deepEqual(decryptTokens(encrypted,key),tokens);
  assert.equal(encrypted.includes('test-access'),false);
  assert.notEqual(encryptTokens(tokens,key),encrypted);
  assert.throws(()=>decryptTokens(encrypted,randomBytes(32)));
  const pieces=encrypted.split('.');
  const bytes=Buffer.from(pieces[2],'base64url');bytes[0]^=1;pieces[2]=bytes.toString('base64url');
  assert.throws(()=>decryptTokens(pieces.join('.'),key));
  assert.throws(()=>tokenKey('short'));
});

test('finds nested Excel attachments without importing unrelated email contents',()=>{
  const found=excelAttachments({parts:[{mimeType:'text/plain',body:{data:'private body'}},{parts:[{filename:'../../ventas.XLSX',body:{attachmentId:'a1',size:10}},{filename:'invoice.pdf',body:{attachmentId:'a2',size:20}}]},{filename:'inline.xlsx',body:{data:'YWJj',size:3}}]});
  assert.equal(found.length,2);
  assert.equal(found[0].filename,'.._.._ventas.XLSX');
  assert.equal(found[0].attachmentId,'a1');
  assert.equal(found[1].data,'YWJj');
});

test('AWS template retains versioned private reports and requires signed CloudFront delivery',()=>{
  const template=JSON.parse(fs.readFileSync(new URL('../infra/storage.cfn.json',import.meta.url),'utf8'));
  const resources=template.Resources;
  const bucket=resources.ReportsBucket;
  assert.equal(bucket.DeletionPolicy,'Retain');
  assert.equal(bucket.UpdateReplacePolicy,'Retain');
  assert.equal(bucket.Properties.VersioningConfiguration.Status,'Enabled');
  assert.ok(Object.values(bucket.Properties.PublicAccessBlockConfiguration).every(Boolean));
  assert.deepEqual(bucket.Properties.CorsConfiguration.CorsRules[0].ExposedHeaders,['ETag','x-amz-version-id']);
  assert.equal(template.Parameters.StoragePrefix.Default,'dev/');
  assert.deepEqual(bucket.Properties.LifecycleConfiguration.Rules.map(rule=>rule.Prefix),[{'Fn::Sub':'${StoragePrefix}incoming/'},'prod/incoming/']);
  assert.equal(resources.ReportOriginAccess.Properties.OriginAccessControlConfig.SigningBehavior,'always');
  const delivery=resources.ReportsDistribution.Properties.DistributionConfig.DefaultCacheBehavior;
  assert.equal(delivery.ViewerProtocolPolicy,'https-only');
  assert.deepEqual(delivery.TrustedKeyGroups,[{Ref:'DownloadKeys'}]);
  assert.equal(delivery.CachePolicyId,'658327ea-f89d-4fab-a63d-7e88639e58f6');
  assert.equal(resources.ReportsDistribution.Properties.DistributionConfig.PriceClass,'PriceClass_All');
  assert.equal(delivery.ResponseHeadersPolicyId,'67f7725c-6f97-4210-82d7-5512b31e9d03');
  assert.equal(resources.ReportCachePolicy,undefined);
  assert.equal(resources.ReportsDistribution.Properties.DistributionConfig.Logging,undefined);
  assert.deepEqual(resources.ReportsDistribution.Properties.DistributionConfig.WebACLId,{'Fn::GetAtt':['ReportsWebACL','Arn']});
  assert.equal(resources.ReportsWebACL.Properties.Scope,'CLOUDFRONT');
  assert.equal(resources.ReportsWebACL.Properties.VisibilityConfig.CloudWatchMetricsEnabled,false);
  const policy=resources.BackendStoragePolicy.Properties.PolicyDocument.Statement;
  assert.ok(policy.every(statement=>!statement.Action.some(action=>action==='s3:*'||action.includes('Delete'))));
  assert.deepEqual(policy[0].Resource,['incoming','raw','snapshots'].map(area=>({'Fn::Sub':'${ReportsBucket.Arn}/${StoragePrefix}'+area+'/*'})));
  assert.deepEqual(resources.BackendStorageUser.Properties.ManagedPolicyArns,[{Ref:'BackendStoragePolicy'}]);
  assert.equal(resources.BackendStorageUser.Properties.LoginProfile,undefined);
  assert.deepEqual(resources.ProductionStoragePolicy.Properties.PolicyDocument.Statement[0].Resource,['incoming','raw','snapshots'].map(area=>({'Fn::Sub':'${ReportsBucket.Arn}/prod/'+area+'/*'})));
  assert.deepEqual(resources.ProductionStorageUser.Properties.ManagedPolicyArns,[{Ref:'ProductionStoragePolicy'}]);
  assert.deepEqual(resources.ReportsBucketPolicy.Properties.PolicyDocument.Statement.find(statement=>statement.Sid==='CloudFrontReadProductionReports').Resource,{'Fn::Sub':'${ReportsBucket.Arn}/prod/raw/*'});
  assert.deepEqual(resources.ReportsBucketPolicy.Properties.PolicyDocument.Statement.find(statement=>statement.Sid==='CloudFrontReadReports').Resource,{'Fn::Sub':'${ReportsBucket.Arn}/${StoragePrefix}raw/*'});
  assert.ok(!Object.values(resources).some(resource=>resource.Type==='AWS::IAM::AccessKey'));
});
