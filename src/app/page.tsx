import Workspace from "../components/Workspace";
import { store } from "../server/store";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; day?: string }>;
}) {
  return (
    <Workspace
      initial={store().view()}
      initialView={(await searchParams).view}
      initialDay={(await searchParams).day}
    />
  );
}
