"use node";

import { randomUUID } from "node:crypto";
import {
  ECSClient,
  RunTaskCommand,
  DescribeTasksCommand,
  StopTaskCommand,
} from "@aws-sdk/client-ecs";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";

function configuration() {
  const cluster = process.env.VENDTY_ECS_CLUSTER,
    taskDefinition = process.env.VENDTY_ECS_TASK_DEFINITION,
    subnets = process.env.VENDTY_ECS_SUBNETS?.split(","),
    securityGroup = process.env.VENDTY_ECS_SECURITY_GROUP,
    accessKeyId = process.env.VENDTY_ECS_ACCESS_KEY_ID,
    secretAccessKey = process.env.VENDTY_ECS_SECRET_ACCESS_KEY;
  if (
    !cluster ||
    !taskDefinition ||
    !subnets?.length ||
    !securityGroup ||
    !accessKeyId ||
    !secretAccessKey
  )
    return null;
  return {
    cluster,
    taskDefinition,
    subnets,
    securityGroup,
    client: new ECSClient({
      region: process.env.AWS_REGION ?? "us-east-1",
      credentials: { accessKeyId, secretAccessKey },
      maxAttempts: 2,
    }),
  };
}

export const tick = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const config = configuration();
    if (!config) return;
    const work = await ctx.runQuery(internal.vendtyCloudData.pending, {});
    for (const item of work) {
      let launch = item.launch;
      const run = item.run;
      try {
        if (
          launch &&
          ["launching", "started", "claimed", "stopping"].includes(
            launch.status,
          )
        ) {
          if (!launch.taskArn) {
            if ((launch.nextAttemptAt ?? 0) > Date.now()) continue;
            const result = await config.client.send(
              new RunTaskCommand(launch.request),
            );
            const task = result.tasks?.[0];
            if (!task?.taskArn) {
              await ctx.runMutation(internal.vendtyCloudData.stopped, {
                runId: run._id,
                token: launch.token,
                timeout: false,
              });
              continue;
            }
            const accepted = await ctx.runMutation(
              internal.vendtyCloudData.started,
              {
                runId: run._id,
                token: launch.token,
                taskArn: task.taskArn,
              },
            );
            if (!accepted) {
              await config.client.send(
                new StopTaskCommand({
                  cluster: launch.request.cluster,
                  task: task.taskArn,
                  reason: "Superseded Vendty worker launch",
                }),
              );
              continue;
            }
            launch = { ...launch, taskArn: task.taskArn };
          }
          const response = await config.client.send(
            new DescribeTasksCommand({
              cluster: launch.request.cluster,
              tasks: [launch.taskArn],
            }),
          );
          const task = response.tasks?.[0];
          const timeout =
            Date.now() - launch.createdAt > 40 * 60000 ||
            (launch.status !== "claimed" && Date.now() > launch.deadline);
          if (task?.lastStatus === "STOPPED") {
            await ctx.runMutation(internal.vendtyCloudData.stopped, {
              runId: run._id,
              token: launch.token,
              timeout,
            });
          } else if (
            !task &&
            response.failures?.some((f) => f.reason === "MISSING") &&
            Date.now() - launch.createdAt > 10 * 60000
          ) {
            await ctx.runMutation(internal.vendtyCloudData.stopped, {
              runId: run._id,
              token: launch.token,
              timeout: true,
            });
          } else if (
            task &&
            (await ctx.runMutation(internal.vendtyCloudData.requestStop, {
              runId: run._id,
              token: launch.token,
            }))
          ) {
            await config.client.send(
              new StopTaskCommand({
                cluster: launch.request.cluster,
                task: launch.taskArn,
                reason:
                  "Vendty import finished, cancelled or exceeded its runtime",
              }),
            );
          }
          continue;
        }
        if (run.status !== "queued" || (run.nextAttemptAt ?? 0) > Date.now())
          continue;
        const token = randomUUID();
        const request = {
          cluster: config.cluster,
          taskDefinition: config.taskDefinition,
          launchType: "FARGATE",
          count: 1,
          clientToken: token,
          platformVersion: "1.4.0",
          networkConfiguration: {
            awsvpcConfiguration: {
              subnets: config.subnets,
              securityGroups: [config.securityGroup],
              assignPublicIp: "ENABLED",
            },
          },
          overrides: {
            containerOverrides: [
              {
                name: "worker",
                environment: [
                  { name: "VENDTY_RUN_ID", value: run._id },
                  { name: "VENDTY_LAUNCH_TOKEN", value: token },
                ],
              },
            ],
          },
        };
        launch = await ctx.runMutation(internal.vendtyCloudData.reserve, {
          runId: run._id,
          token,
          request,
        });
        if (!launch) continue;
        const result = await config.client.send(
          new RunTaskCommand(request as any),
        );
        const taskArn = result.tasks?.[0]?.taskArn;
        if (!taskArn) {
          await ctx.runMutation(internal.vendtyCloudData.stopped, {
            runId: run._id,
            token,
            timeout: false,
          });
          continue;
        }
        const accepted = await ctx.runMutation(
          internal.vendtyCloudData.started,
          {
            runId: run._id,
            token,
            taskArn,
          },
        );
        if (!accepted)
          await config.client.send(
            new StopTaskCommand({
              cluster: config.cluster,
              task: taskArn,
              reason: "Superseded Vendty worker launch",
            }),
          );
      } catch {
        if (launch)
          await ctx.runMutation(internal.vendtyCloudData.launchError, {
            runId: run._id,
            token: launch.token,
          });
      }
    }
  },
});
