import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Settings2 } from "lucide-react";
import clsx from "clsx";
import { supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useRegions } from "../lib/data";
import { Button, Modal, Spinner } from "./ui";
import { HolidaysTable } from "../pages/Settings";

type Holiday = { id: string; holiday_date: string; name: string; region_id: string | null; is_optional: boolean };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");

/** Full-year holiday calendar: 12 month grids, Sundays in red, holidays circled, list below. */
export function HolidayCalendar() {
  const { isHr } = useAuth();
  const regions = useRegions();
  const [year, setYear] = useState(new Date().getFullYear());
  const [region, setRegion] = useState("");
  const [manage, setManage] = useState(false);

  const q = useQuery({
    queryKey: ["holidays", "year", year],
    queryFn: async () => unwrap(await supabase.from("holidays").select("id, holiday_date, name, region_id, is_optional")
      .gte("holiday_date", `${year}-01-01`).lte("holiday_date", `${year}-12-31`).order("holiday_date")) as Holiday[],
  });

  const list = (q.data ?? []).filter((h) => !region || !h.region_id || h.region_id === region);
  const byDate = new Map<string, Holiday[]>();
  for (const h of list) byDate.set(h.holiday_date, [...(byDate.get(h.holiday_date) ?? []), h]);
  const regionName = (id: string | null) => (id ? regions.data?.find((r) => r.id === id)?.name : null);
  const label = (h: Holiday) => `${h.name}${!region && h.region_id ? ` (${regionName(h.region_id) ?? ""})` : ""}${h.is_optional ? " – optional" : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button aria-label="Previous year" onClick={() => setYear(year - 1)} className="flex h-10 w-10 items-center justify-center rounded-lg border border-line-strong hover:bg-surface"><ChevronLeft className="h-4 w-4" /></button>
          <button aria-label="Next year" onClick={() => setYear(year + 1)} className="flex h-10 w-10 items-center justify-center rounded-lg border border-line-strong hover:bg-surface"><ChevronRight className="h-4 w-4" /></button>
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)} className="h-10 rounded-lg border border-line-strong bg-white px-3 text-sm">
            <option value="">All regions</option>
            {(regions.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          {isHr && <Button variant="secondary" onClick={() => setManage(true)}><Settings2 className="h-4 w-4" aria-hidden /> Manage holidays</Button>}
        </div>
      </div>

      <h2 className="text-center text-4xl font-black tracking-tight text-ink md:text-5xl">Calendar {year}</h2>

      {q.isLoading ? <Spinner /> : (
        <>
          <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {MONTHS.map((m, mi) => {
              const first = new Date(year, mi, 1).getDay();
              const days = new Date(year, mi + 1, 0).getDate();
              const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
              return (
                <section key={m} aria-label={`${m} ${year}`}>
                  <h3 className="mb-3 text-center text-2xl font-extrabold text-[#c2410c]">{m}</h3>
                  <div className="grid grid-cols-7 gap-y-1 text-center">
                    {DAYS.map((d, i) => <div key={d} className={clsx("pb-1 text-xs font-semibold", i === 0 ? "text-red-600" : "text-muted")}>{d}</div>)}
                    {cells.map((d, i) => {
                      if (d === null) return <div key={`e${i}`} />;
                      const hs = byDate.get(`${year}-${pad(mi + 1)}-${pad(d)}`);
                      const sun = i % 7 === 0;
                      return (
                        <div key={d} className="flex h-9 items-center justify-center">
                          <span title={hs?.map(label).join(", ")}
                            className={clsx("flex h-8 w-8 items-center justify-center rounded-full text-[15px] tabular-nums",
                              hs ? "bg-[#fde2c4] font-bold text-red-600" : sun ? "text-red-600" : "text-ink",
                              hs?.every((h) => h.is_optional) && "bg-transparent ring-2 ring-[#fbc98e]")}>
                            {d}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          <div>
            <h3 className="mb-3 text-xl font-extrabold text-[#c2410c]">Holidays {year}</h3>
            {list.length ? (
              <ul className="gap-x-10 text-[15px] text-ink sm:columns-2 lg:columns-3">
                {list.map((h) => {
                  const [, mm, dd] = h.holiday_date.split("-");
                  return <li key={h.id} className="truncate py-0.5" title={label(h)}>{Number(dd)} {SHORT[Number(mm) - 1]} — {label(h)}</li>;
                })}
              </ul>
            ) : <p className="text-sm text-muted">No holidays added for {year} yet.{isHr && " Use Manage holidays to add them."}</p>}
          </div>
        </>
      )}

      {manage && (
        <Modal open title={`Manage holidays`} onClose={() => { setManage(false); q.refetch(); }} wide>
          <HolidaysTable />
        </Modal>
      )}
    </div>
  );
}
