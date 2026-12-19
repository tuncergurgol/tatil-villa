"use client";

import { useMemo, useState } from "react";
import CloseCustomerReminderButton from "@/components/admin/customers/CloseCustomerReminderButton";

export type CustomerReminderTableRow = {
  id: string;
  guestName: string;
  guestPhone: string;
  kindLabel: string;
  stateLabel: string;
  note: string;
  sentLabel: string;
  regionLabel: string;
  stayLabel: string;
  lastMessageLabel: string;
  nextRunLabel: string;
  closed: boolean;
};

const inputClass =
  "mt-1 w-full min-w-[7rem] rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium normal-case tracking-normal text-gray-700 outline-none focus:border-teal-300 focus:ring-1 focus:ring-teal-100";

function includes(value: string, query: string) {
  const needle = query.trim().toLocaleLowerCase("tr-TR");
  if (!needle) return true;
  return value.toLocaleLowerCase("tr-TR").includes(needle);
}

function uniqueOptions(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter((value) => value && value !== "—"))].sort(
    (a, b) => a.localeCompare(b, "tr")
  );
}

export default function CustomerReminderTable({
  rows,
}: {
  rows: CustomerReminderTableRow[];
}) {
  const [guest, setGuest] = useState("");
  const [kind, setKind] = useState("");
  const [state, setState] = useState("");
  const [region, setRegion] = useState("");
  const [stay, setStay] = useState("");
  const [lastMessage, setLastMessage] = useState("");
  const [nextRun, setNextRun] = useState("");

  const kindOptions = useMemo(() => uniqueOptions(rows.map((row) => row.kindLabel)), [rows]);
  const stateOptions = useMemo(() => uniqueOptions(rows.map((row) => row.stateLabel)), [rows]);
  const regionOptions = useMemo(
    () => uniqueOptions(rows.map((row) => row.regionLabel)),
    [rows]
  );

  const filtered = useMemo(
    () =>
      rows.filter(
        (row) =>
          includes(`${row.guestName} ${row.guestPhone}`, guest) &&
          (!kind || row.kindLabel === kind) &&
          (!state || row.stateLabel === state) &&
          (!region || row.regionLabel === region) &&
          includes(row.stayLabel, stay) &&
          includes(row.lastMessageLabel, lastMessage) &&
          includes(row.nextRunLabel, nextRun)
      ),
    [guest, kind, lastMessage, nextRun, region, rows, state, stay]
  );

  const filtering = Boolean(guest || kind || state || region || stay || lastMessage || nextRun);

  function clearFilters() {
    setGuest("");
    setKind("");
    setState("");
    setRegion("");
    setStay("");
    setLastMessage("");
    setNextRun("");
  }

  return (
    <table className="min-w-full text-left text-sm">
      <thead className="sticky top-0 z-10 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
        <tr>
          <th className="px-4 py-3 font-medium">
            Misafir
            <input
              value={guest}
              onChange={(event) => setGuest(event.target.value)}
              placeholder="Ad veya telefon"
              className={inputClass}
            />
          </th>
          <th className="px-4 py-3 font-medium">
            Tür
            <FilterSelect
              value={kind}
              onChange={setKind}
              options={kindOptions}
              emptyLabel="Tüm türler"
            />
          </th>
          <th className="px-4 py-3 font-medium">
            Durum
            <FilterSelect
              value={state}
              onChange={setState}
              options={stateOptions}
              emptyLabel="Tüm durumlar"
            />
          </th>
          <th className="px-4 py-3 font-medium">
            Bölge
            <FilterSelect
              value={region}
              onChange={setRegion}
              options={regionOptions}
              emptyLabel="Tüm bölgeler"
            />
          </th>
          <th className="px-4 py-3 font-medium">
            Tarih
            <input
              value={stay}
              onChange={(event) => setStay(event.target.value)}
              placeholder="Tarih ara"
              className={inputClass}
            />
          </th>
          <th className="px-4 py-3 font-medium">
            Son yazışma
            <input
              value={lastMessage}
              onChange={(event) => setLastMessage(event.target.value)}
              placeholder="Tarih ara"
              className={inputClass}
            />
          </th>
          <th className="px-4 py-3 font-medium">
            Sonraki
            <input
              value={nextRun}
              onChange={(event) => setNextRun(event.target.value)}
              placeholder="Tarih ara"
              className={inputClass}
            />
          </th>
          <th className="px-4 py-3 align-bottom font-medium normal-case">
            {filtering ? (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-lg px-2 py-1 text-[11px] font-semibold tracking-normal text-teal-700 hover:bg-teal-50"
              >
                Temizle
              </button>
            ) : null}
          </th>
        </tr>
      </thead>
      <tbody>
        {filtered.length === 0 ? (
          <tr>
            <td colSpan={8} className="px-5 py-10 text-sm normal-case text-gray-500">
              Bu başlık filtresine uyan kayıt yok.
            </td>
          </tr>
        ) : (
          filtered.map((row) => (
            <tr key={row.id} className="border-t border-gray-100 align-top">
              <td className="px-4 py-3">
                <div className="font-medium text-gray-900">{row.guestName}</div>
                <div className="text-gray-500">{row.guestPhone}</div>
              </td>
              <td className="px-4 py-3 text-gray-800">{row.kindLabel}</td>
              <td className="px-4 py-3">
                <div className="text-gray-900">{row.stateLabel}</div>
                {row.note ? (
                  <div className="mt-1 text-xs text-rose-600">{row.note}</div>
                ) : null}
                {row.sentLabel ? (
                  <div className="mt-1 text-xs text-gray-500">{row.sentLabel}</div>
                ) : null}
              </td>
              <td className="px-4 py-3 text-gray-800">{row.regionLabel}</td>
              <td className="whitespace-nowrap px-4 py-3 text-gray-800">{row.stayLabel}</td>
              <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                {row.lastMessageLabel}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-gray-800">{row.nextRunLabel}</td>
              <td className="px-4 py-3">
                {row.closed ? null : <CloseCustomerReminderButton id={row.id} />}
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

function FilterSelect({
  value,
  onChange,
  options,
  emptyLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  emptyLabel: string;
}) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}>
      <option value="">{emptyLabel}</option>
      {options.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}
