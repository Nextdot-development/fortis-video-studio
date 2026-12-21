"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { useDoctors } from "@/hooks/use-doctors";
import { doctorsByName, doctorsByRegNo } from "@/lib/brand/doctor-fill";
import type { Doctor } from "@/lib/brand/doctor-match";
import { hospitalShortName } from "@/lib/brand/hospitals";
import { cn } from "@/lib/utils";
import { useHospitals } from "@/hooks/use-hospitals";

/**
 * The doctor's name or registration number (`by`): typed or pasted as any text box, with the doctors from the Brand
 * page offered as it is typed (arrow keys and Enter, or a click); with a hospital chosen, that hospital's doctors.
 */
export function DoctorInput({
  id,
  by,
  value,
  hospital,
  placeholder,
  onChange,
  onPick,
}: {
  id: string;
  by: "name" | "regNo";
  value: string;
  hospital: string | null;
  placeholder?: string;
  onChange: (v: string) => void;
  onPick: (d: Doctor) => void;
}) {
  useHospitals();
  const { doctors } = useDoctors();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = useId();
  const box = useRef<HTMLUListElement>(null);

  const matches = useMemo(() => (by === "name" ? doctorsByName : doctorsByRegNo)(doctors ?? [], value, hospital), [by, doctors, value, hospital]);
  const said = (d: Doctor) => (by === "name" ? d.name : (d.regNo ?? "")).toLowerCase() === value.trim().toLowerCase();

  const show = open && matches.length > 0 && !(matches.length === 1 && said(matches[0]));
  const pick = (d: Doctor) => {
    onPick(d);
    setOpen(false);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={show ? `${list}-${active}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(0);
          box.current?.scrollTo({ top: 0 });
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (!show) {
            if (e.key === "ArrowDown") setOpen(true);
            return;
          }
          if (e.key === "Escape") return setOpen(false);
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
          e.preventDefault();
          if (e.key === "Enter") return pick(matches[active]);
          const to = e.key === "ArrowDown" ? Math.min(matches.length - 1, active + 1) : Math.max(0, active - 1);
          setActive(to);
          box.current?.children[to]?.scrollIntoView({ block: "nearest" });
        }}
      />
      {show && (
        // The scroll bar can be dragged without the box losing focus.
        <ul ref={box} id={list} role="listbox" onMouseDown={(e) => e.preventDefault()} className="absolute top-full right-0 left-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-sm border bg-card p-1 shadow-md">
          {matches.map((d, i) => (
            <li
              key={d.id}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn("cursor-pointer rounded-xs px-2 py-1.5 text-sm", i === active && "bg-muted")}
              onMouseEnter={() => setActive(i)}
              // Before the box loses focus, so the click lands.
              onMouseDown={(e) => (e.preventDefault(), pick(d))}
            >
              <span className="font-medium">{d.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {[by === "regNo" ? d.regNo : null, d.designation, d.organisation ?? (d.hospital ? hospitalShortName(d.hospital) : null)].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
