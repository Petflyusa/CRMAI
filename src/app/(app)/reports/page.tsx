import Link from "next/link";
import { PrintButton } from "@/components/print-button";
import { DaysLeft, Empty, Money, PageHeader, Profit } from "@/components/ui";
import { CURRENCY_META, convert, formatMoney } from "@/lib/currency";
import { listMembers, listSubscriptions } from "@/lib/data";
import { formatDate, today } from "@/lib/dates";
import { emailUser, storeAbbr } from "@/lib/display";
import { getRates } from "@/lib/fx";
import { getDisplayCurrency } from "@/lib/prefs";
import { buildReport, PRESETS, resolvePeriod, type Bucket } from "@/lib/report";

export const metadata = { title: "报告" };

type SP = Promise<{ preset?: string; from?: string; to?: string }>;

export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const [subs, members, fx, display] = await Promise.all([
    listSubscriptions(),
    listMembers(),
    getRates(),
    getDisplayCurrency(),
  ]);
  const show = (usd: number) => convert(usd, "USD", display, fx.rates);
  const r = buildReport(subs, members, period);
  const s = r.summary;

  const query = period.preset === "custom" ? `from=${period.from}&to=${period.to}` : `preset=${period.preset}`;
  const rangeText = period.preset === "all" ? "全部付款记录" : `${formatDate(period.from)} – ${formatDate(period.to)}`;

  return (
    <>
      <PageHeader
        title="报告"
        description={
          <>
            {period.label} · {rangeText} · 金额以 {CURRENCY_META[display].label}（{display}）展示，生成于 {today()}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <a href={`/reports/export?${query}`} className="btn btn-secondary">
              导出 CSV
            </a>
            <PrintButton />
          </div>
        }
      />

      {/* 期间选择 */}
      <div className="panel mb-5 flex flex-wrap items-end gap-x-4 gap-y-3 px-4 py-3.5 print:hidden">
        <div className="flex flex-wrap gap-1">
          {PRESETS.map((p) => (
            <Link
              key={p.key}
              href={`/reports?preset=${p.key}`}
              className={`btn btn-sm ${period.preset === p.key ? "btn-primary" : "btn-ghost"}`}
            >
              {p.label}
            </Link>
          ))}
        </div>
        <form action="/reports" className="flex flex-wrap items-end gap-2 sm:ml-auto">
          <div>
            <label className="field-label" htmlFor="from">
              开始
            </label>
            <input id="from" name="from" type="date" className="input num h-8 w-[150px]" defaultValue={period.preset === "all" ? "" : period.from} required />
          </div>
          <div>
            <label className="field-label" htmlFor="to">
              结束
            </label>
            <input id="to" name="to" type="date" className="input num h-8 w-[150px]" defaultValue={period.preset === "all" ? "" : period.to} required />
          </div>
          <button className="btn btn-secondary h-8">生成报告</button>
        </form>
      </div>

      {/* 汇总 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="收入" foot={`${s.count} 笔付款 · 平均 ${formatMoney(show(s.avg), display)}`}>
          {formatMoney(show(s.revenue), display)}
        </Kpi>
        <Kpi label="成本" foot={`${s.members} 位会员付款`}>
          {formatMoney(show(s.cost), display)}
        </Kpi>
        <Kpi label="利润" foot={`利润率 ${s.margin == null ? "—" : `${(s.margin * 100).toFixed(1)}%`}`}>
          <span className={s.profit < 0 ? "text-loss" : ""}>{formatMoney(show(s.profit), display)}</span>
        </Kpi>
        <Kpi label="新开 / 续费" foot={`${formatMoney(show(s.newRevenue), display)} / ${formatMoney(show(s.renewalRevenue), display)}`}>
          {s.newCount} / {s.renewalCount}
        </Kpi>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2 print:grid-cols-1 [&>*]:min-w-0">
        <BucketTable title="按服务" rows={r.byService} show={show} display={display} />
        <BucketTable title="按门店" rows={r.byStore} show={show} display={display} />
        <BucketTable title="按联系方式" rows={r.byContact} show={show} display={display} />

        <section className="panel break-inside-avoid">
          <h2 className="px-5 pt-5 pb-3 text-[15px] font-semibold">收款币种</h2>
          {r.currencies.length === 0 ? (
            <Empty title="期间内没有付款" />
          ) : (
            <div className="overflow-x-auto">
            <table className="data-table min-w-[400px]">
              <thead>
                <tr>
                  <th>币种</th>
                  <th className="text-right">笔数</th>
                  <th className="text-right">原币金额</th>
                  <th className="text-right">折合</th>
                </tr>
              </thead>
              <tbody>
                {r.currencies.map((c) => (
                  <tr key={c.currency}>
                    <td className="text-[13px]">{CURRENCY_META[c.currency].label}</td>
                    <td className="num text-right text-[13px]">{c.count}</td>
                    <td className="text-right text-[13px]">
                      <Money value={c.raw} currency={c.currency} />
                    </td>
                    <td className="text-right text-[13px]">
                      <Money value={show(c.usd)} currency={display} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </section>
      </div>

      {period.preset !== "all" && (
        <section className="panel mt-5 break-inside-avoid">
          <div className="flex items-baseline justify-between px-5 pt-5 pb-3">
            <h2 className="text-[15px] font-semibold">期内到期（尚未续费）</h2>
            <span className="text-[12px] text-ink-3">{r.due.length} 位</span>
          </div>
          {r.due.length === 0 ? (
            <Empty title="这段时间内没有到期的会员" />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table min-w-[560px]">
                <thead>
                  <tr>
                    <th>会员</th>
                    <th>联系方式</th>
                    <th>服务</th>
                    <th>门店</th>
                    <th>到期日期</th>
                    <th className="text-right">剩余天数</th>
                  </tr>
                </thead>
                <tbody>
                  {r.due.map((m) => (
                    <tr key={m.id}>
                      <td className="text-[13px] font-medium">
                        <Link href={`/members/${m.id}`} className="hover:underline">
                          {emailUser(m.email)}
                        </Link>
                      </td>
                      <td className="text-[13px] text-ink-2">{m.im ?? "—"}</td>
                      <td className="text-[13px]">{m.service_name ?? "—"}</td>
                      <td className="text-[13px]">{storeAbbr(m.store_name) ?? "—"}</td>
                      <td className="num text-[13px]">{formatDate(m.end_date)}</td>
                      <td className="text-right text-[13px]">
                        <DaysLeft endDate={m.end_date} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="panel mt-5">
        <div className="flex items-baseline justify-between px-5 pt-5 pb-3">
          <h2 className="text-[15px] font-semibold">付款明细</h2>
          <span className="text-[12px] text-ink-3">{r.rows.length} 笔</span>
        </div>
        {r.rows.length === 0 ? (
          <Empty title="期间内没有付款" hint="换一个时间段试试" />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table min-w-[860px]">
              <thead>
                <tr>
                  <th>支付日期</th>
                  <th>会员</th>
                  <th>类型</th>
                  <th>服务</th>
                  <th>门店</th>
                  <th className="text-right">实付</th>
                  <th className="text-right">折合</th>
                  <th className="text-right">成本</th>
                  <th className="text-right">利润</th>
                </tr>
              </thead>
              <tbody>
                {r.rows.map((x) => (
                  <tr key={x.id}>
                    <td className="num text-[13px]">{formatDate(x.paid_at)}</td>
                    <td className="text-[13px]">
                      <Link href={`/members/${x.member_id}`} className="font-medium hover:underline">
                        {emailUser(x.email)}
                      </Link>
                      {x.im && <div className="text-[12px] text-ink-3">{x.im}</div>}
                    </td>
                    <td className="text-[13px]">{x.kind === "new" ? "新开" : "续费"}</td>
                    <td className="text-[13px]">{x.service_name ?? "—"}</td>
                    <td className="text-[13px]">{storeAbbr(x.store_name) ?? "—"}</td>
                    <td className="text-right text-[13px]">
                      <Money value={x.paid_amount} currency={x.paid_currency} />
                    </td>
                    <td className="text-right text-[13px]">
                      <Money value={show(x.paid_usd)} currency={display} />
                    </td>
                    <td className="text-right text-[13px] text-ink-2">
                      <Money value={show(x.cost_usd)} currency={display} />
                    </td>
                    <td className="text-right text-[13px]">
                      <Profit value={show(x.profit_usd)} currency={display} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td colSpan={6} className="px-4 py-3 text-[13px]">
                    合计
                  </td>
                  <td className="px-4 py-3 text-right text-[13px]">
                    <Money value={show(s.revenue)} currency={display} />
                  </td>
                  <td className="px-4 py-3 text-right text-[13px]">
                    <Money value={show(s.cost)} currency={display} />
                  </td>
                  <td className="px-4 py-3 text-right text-[13px]">
                    <Profit value={show(s.profit)} currency={display} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Kpi({ label, children, foot }: { label: string; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <div className="panel px-5 py-4">
      <p className="text-[12px] text-ink-3">{label}</p>
      <div className="num mt-2 text-[24px] leading-none font-semibold tracking-tight">{children}</div>
      {foot && <p className="num mt-2.5 text-[12px] text-ink-3">{foot}</p>}
    </div>
  );
}

function BucketTable({
  title,
  rows,
  show,
  display,
}: {
  title: string;
  rows: Bucket[];
  show: (usd: number) => number;
  display: Parameters<typeof formatMoney>[1];
}) {
  const max = Math.max(1, ...rows.map((r) => r.revenue));
  return (
    <section className="panel break-inside-avoid">
      <h2 className="px-5 pt-5 pb-3 text-[15px] font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <Empty title="期间内没有付款" />
      ) : (
        <div className="overflow-x-auto">
        <table className="data-table min-w-[440px]">
          <thead>
            <tr>
              <th>名称</th>
              <th className="text-right">笔数</th>
              <th className="text-right">会员</th>
              <th className="text-right">收入</th>
              <th className="text-right">利润</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.key || "none"}>
                <td className="w-2/5">
                  <div className="text-[13px] break-all">{b.label}</div>
                  <div className="mt-1.5 h-1 rounded-full bg-sunken">
                    <div className="h-1 rounded-full bg-accent" style={{ width: `${(b.revenue / max) * 100}%` }} />
                  </div>
                </td>
                <td className="num text-right text-[13px]">{b.count}</td>
                <td className="num text-right text-[13px]">{b.members}</td>
                <td className="text-right text-[13px]">
                  <Money value={show(b.revenue)} currency={display} />
                </td>
                <td className="text-right text-[13px]">
                  <Profit value={show(b.profit)} currency={display} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}
