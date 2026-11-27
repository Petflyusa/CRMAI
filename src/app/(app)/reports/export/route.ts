import { listMembers, listSubscriptions } from "@/lib/data";
import { buildReport, reportCsv, resolvePeriod } from "@/lib/report";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const period = resolvePeriod({
    preset: q.get("preset") ?? undefined,
    from: q.get("from") ?? undefined,
    to: q.get("to") ?? undefined,
  });
  const [subs, members] = await Promise.all([listSubscriptions(), listMembers()]);
  const csv = reportCsv(buildReport(subs, members, period), period);
  const name = `crmai-report-${period.from}_${period.to}.csv`;
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
}
