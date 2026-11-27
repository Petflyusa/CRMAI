import { CURRENCIES, type Currency } from "./currency";
import { addDays, today } from "./dates";
import { emailUser, storeAbbr } from "./display";
import type { MemberOverview } from "./types";
import type { SubscriptionRow } from "./data";

/* ───────────── 报告期间 ───────────── */

export const PRESETS = [
  { key: "month", label: "本月" },
  { key: "last-month", label: "上月" },
  { key: "30d", label: "近 30 天" },
  { key: "quarter", label: "本季度" },
  { key: "year", label: "今年" },
  { key: "all", label: "全部" },
] as const;

export type Period = { from: string; to: string; preset: string; label: string };

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

function monthStart(y: number, m: number) {
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}
function monthEnd(y: number, m: number) {
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
}

export function resolvePeriod(sp: { preset?: string; from?: string; to?: string }, d = today()): Period {
  const [y, m] = d.split("-").map(Number);
  const mi = m - 1;
  if (isDate(sp.from) && isDate(sp.to) && !sp.preset) {
    const [from, to] = sp.from <= sp.to ? [sp.from, sp.to] : [sp.to, sp.from];
    return { from, to, preset: "custom", label: `${from} 至 ${to}` };
  }
  switch (sp.preset) {
    case "last-month":
      return { from: monthStart(y, mi - 1), to: monthEnd(y, mi - 1), preset: "last-month", label: "上月" };
    case "30d":
      return { from: addDays(d, -29), to: d, preset: "30d", label: "近 30 天" };
    case "quarter": {
      const q = Math.floor(mi / 3) * 3;
      return { from: monthStart(y, q), to: monthEnd(y, q + 2), preset: "quarter", label: `${y} 年第 ${q / 3 + 1} 季度` };
    }
    case "year":
      return { from: `${y}-01-01`, to: `${y}-12-31`, preset: "year", label: `${y} 年` };
    case "all":
      return { from: "2000-01-01", to: "2099-12-31", preset: "all", label: "全部时间" };
    default:
      return { from: monthStart(y, mi), to: monthEnd(y, mi), preset: "month", label: `${y} 年 ${m} 月` };
  }
}

/* ───────────── 汇总 ───────────── */

export type Bucket = { key: string; label: string; count: number; members: number; revenue: number; cost: number; profit: number };

export type ReportRow = SubscriptionRow & { email: string; im: string | null };

function group(rows: ReportRow[], keyOf: (r: ReportRow) => [string, string]): Bucket[] {
  const map = new Map<string, Bucket & { ids: Set<string> }>();
  for (const r of rows) {
    const [key, label] = keyOf(r);
    const b = map.get(key) ?? { key, label, count: 0, members: 0, revenue: 0, cost: 0, profit: 0, ids: new Set<string>() };
    b.count += 1;
    b.revenue += r.paid_usd;
    b.cost += r.cost_usd;
    b.profit += r.profit_usd;
    b.ids.add(r.member_id);
    map.set(key, b);
  }
  return [...map.values()]
    .map(({ ids, ...b }) => ({ ...b, members: ids.size }))
    .sort((a, b) => b.revenue - a.revenue || b.count - a.count);
}

export function buildReport(subs: SubscriptionRow[], members: MemberOverview[], period: Period, d = today()) {
  const byId = new Map(members.map((m) => [m.id, m]));
  const rows: ReportRow[] = subs
    .filter((s) => s.paid_at >= period.from && s.paid_at <= period.to)
    .map((s) => ({ ...s, email: byId.get(s.member_id)?.email ?? "（已删除会员）", im: byId.get(s.member_id)?.im ?? null }))
    .sort((a, b) => (a.paid_at < b.paid_at ? 1 : a.paid_at > b.paid_at ? -1 : 0));

  const sum = (f: (r: ReportRow) => number, list = rows) => list.reduce((a, r) => a + f(r), 0);
  const revenue = sum((r) => r.paid_usd);
  const cost = sum((r) => r.cost_usd);
  const profit = sum((r) => r.profit_usd);
  const fresh = rows.filter((r) => r.kind === "new");
  const renewals = rows.filter((r) => r.kind === "renewal");

  const currencies = CURRENCIES.map((c: Currency) => {
    const list = rows.filter((r) => r.paid_currency === c);
    return { currency: c, count: list.length, raw: sum((r) => r.paid_amount, list), usd: sum((r) => r.paid_usd, list) };
  }).filter((c) => c.count > 0);

  // 期内到期且尚未续费：会员当前到期日落在报告期间内
  const due = members
    .filter((m) => m.end_date && m.end_date >= period.from && m.end_date <= period.to)
    .sort((a, b) => (a.end_date! < b.end_date! ? -1 : 1));

  return {
    rows,
    summary: {
      revenue,
      cost,
      profit,
      margin: revenue > 0 ? profit / revenue : null,
      count: rows.length,
      newCount: fresh.length,
      newRevenue: sum((r) => r.paid_usd, fresh),
      renewalCount: renewals.length,
      renewalRevenue: sum((r) => r.paid_usd, renewals),
      members: new Set(rows.map((r) => r.member_id)).size,
      avg: rows.length ? revenue / rows.length : 0,
    },
    byService: group(rows, (r) => [r.service_id ?? "", r.service_name ?? "未指定服务"]),
    byStore: group(rows, (r) => [r.store_id ?? "", storeAbbr(r.store_name) ?? "未指定门店"]),
    byContact: group(rows, (r) => [r.im?.trim().toLowerCase() ?? "", r.im?.trim() || "未填联系方式"]),
    currencies,
    due,
    asOf: d,
  };
}

export type Report = ReturnType<typeof buildReport>;

/* ───────────── CSV ───────────── */

function cell(v: string | number | null | undefined) {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function reportCsv(report: Report, period: Period) {
  const lines: (string | number | null)[][] = [
    ["CRMAI 报告", period.label, `${period.from} 至 ${period.to}`],
    [],
    ["汇总（USD）"],
    ["收入", report.summary.revenue.toFixed(2)],
    ["成本", report.summary.cost.toFixed(2)],
    ["利润", report.summary.profit.toFixed(2)],
    ["利润率", report.summary.margin == null ? "" : `${(report.summary.margin * 100).toFixed(1)}%`],
    ["付款笔数", report.summary.count],
    ["新开", report.summary.newCount],
    ["续费", report.summary.renewalCount],
    ["付款会员数", report.summary.members],
    [],
    ["付款明细"],
    ["支付日期", "会员邮箱", "联系方式", "类型", "服务", "门店", "开始日期", "到期日期", "实付金额", "币种", "折合USD", "成本USD", "利润USD", "备注"],
    ...report.rows.map((r) => [
      r.paid_at,
      r.email,
      r.im,
      r.kind === "new" ? "新开" : "续费",
      r.service_name,
      r.store_name,
      r.start_date,
      r.end_date,
      r.paid_amount,
      r.paid_currency,
      r.paid_usd.toFixed(2),
      r.cost_usd.toFixed(2),
      r.profit_usd.toFixed(2),
      r.notes,
    ]),
  ];
  for (const [title, list] of [
    ["按服务", report.byService],
    ["按门店", report.byStore],
    ["按联系方式", report.byContact],
  ] as const) {
    lines.push([], [title], ["名称", "笔数", "会员数", "收入USD", "成本USD", "利润USD"]);
    for (const b of list) lines.push([b.label, b.count, b.members, b.revenue.toFixed(2), b.cost.toFixed(2), b.profit.toFixed(2)]);
  }
  lines.push([], ["期内到期（尚未续费）"], ["会员", "联系方式", "服务", "到期日期"]);
  for (const m of report.due) lines.push([emailUser(m.email), m.im, m.service_name, m.end_date]);

  // 带 BOM，Excel 打开中文不乱码
  return "﻿" + lines.map((l) => l.map(cell).join(",")).join("\r\n");
}
