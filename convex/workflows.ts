import {WorkflowManager,vWorkflowId,vResultValidator,cleanup} from '@convex-dev/workflow';
import {v} from 'convex/values';
import {components,internal} from './_generated/api';
import {internalMutation} from './_generated/server';

export const workflow=new WorkflowManager(components.workflow);
export const process=workflow.define({args:{importId:v.id('imports')}}).handler(async(step,args):Promise<void>=>{
  try{
    await step.runAction(internal.processor.prepare,args,{retry:{maxAttempts:3,initialBackoffMs:2000,base:2}});
    await step.runAction(internal.processor.stage,args,{retry:{maxAttempts:3,initialBackoffMs:2000,base:2}});
    await step.runMutation(internal.imports.publish,args);
  }catch(error){await step.runMutation(internal.imports.fail,{...args,message:error instanceof Error?error.message:'No se pudo procesar el archivo'});}
});
export const completed=internalMutation({args:{workflowId:vWorkflowId,result:vResultValidator,context:v.object({importId:v.id('imports')})},handler:async(ctx,args):Promise<void>=>{
  const record=await ctx.db.get(args.context.importId);
  if(record?.workflowId===args.workflowId&&args.result.kind!=='success')await ctx.runMutation(internal.imports.fail,{importId:record._id,message:'El procesamiento se interrumpió. Puedes reintentar la importación.'});
  await cleanup(ctx,components.workflow,args.workflowId);
}});
