import { notFound } from "next/navigation";
import { WorkspaceContent } from "../../../components/CloudApp.jsx";
import {
  inventoryRoutes,
  workspaceRoute,
  workspaceRoutes,
} from "../../../lib/workspace-navigation.mjs";

export const dynamicParams = false;

export function generateStaticParams() {
  return [
    ...new Set([
      ...Object.values(workspaceRoutes),
      ...Object.values(inventoryRoutes),
    ]),
  ].map((pathname) => ({ section: pathname.split("/").filter(Boolean) }));
}

export default async function WorkspacePage({ params }) {
  const { section = [] } = await params;
  if (!workspaceRoute(`/${section.join("/")}`)) notFound();
  return <WorkspaceContent />;
}
