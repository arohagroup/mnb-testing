import { useState } from "react";
import { CalendarDays, MapPin } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LOCATION_NAMES, useLocationContext, type LocationFilter, type LocationName } from "@/context/location-context";
import { useStaffAuth } from "@/context/auth-context";
import { bahrainToday, periodRange, type DashboardDateRange, type DashboardPreset } from "@/lib/dashboard-date-ranges";

const PRESETS: { value: DashboardPreset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "wtd", label: "This week" },
  { value: "mtd", label: "This month" },
  { value: "ytd", label: "This year" },
  { value: "custom", label: "Date range" },
];

export interface AnalyticsReportFilterState {
  location: LocationFilter;
  preset: DashboardPreset;
  range: DashboardDateRange;
  queryString: string;
  setLocation: (location: LocationFilter) => void;
  setPreset: (preset: DashboardPreset) => void;
  setFrom: (date: string) => void;
  setTo: (date: string) => void;
}

export async function fetchAnalyticsReport(endpoint: string, queryString: string): Promise<any> {
  const response = await fetch(`${endpoint}?${queryString}`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof payload?.error === "string" ? payload.error : "The report could not be loaded.");
  }
  return payload;
}

export function AnalyticsReportError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : "The report could not be loaded.";
  return (
    <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
      {message}
    </div>
  );
}

export function useAnalyticsReportFilters(): AnalyticsReportFilterState {
  const { selectedLocation, setSelectedLocation } = useLocationContext();
  const [preset, setPresetValue] = useState<DashboardPreset>("ytd");
  const [range, setRange] = useState<DashboardDateRange>(() => periodRange("ytd"));

  const setPreset = (next: DashboardPreset) => {
    setPresetValue(next);
    if (next !== "custom") setRange(periodRange(next));
  };

  const setFrom = (from: string) => {
    setPresetValue("custom");
    setRange(current => ({ from, to: from > current.to ? from : current.to }));
  };

  const setTo = (to: string) => {
    setPresetValue("custom");
    setRange(current => ({ from: to < current.from ? to : current.from, to }));
  };

  const queryString = new URLSearchParams({
    location: selectedLocation,
    from: range.from,
    to: range.to,
  }).toString();

  return {
    location: selectedLocation,
    preset,
    range,
    queryString,
    setLocation: setSelectedLocation,
    setPreset,
    setFrom,
    setTo,
  };
}

export function AnalyticsReportFilters({ filters }: { filters: AnalyticsReportFilterState }) {
  const { staff } = useStaffAuth();
  const today = bahrainToday();
  const canSeeAllLocations = !staff
    || staff.role === "Super Admin"
    || staff.branch === "All Branches"
    || staff.outlets.length === LOCATION_NAMES.length;
  const availableLocations: LocationName[] = canSeeAllLocations
    ? [...LOCATION_NAMES]
    : (staff?.outlets ?? []).filter((outlet): outlet is LocationName =>
        (LOCATION_NAMES as readonly string[]).includes(outlet),
      );

  return (
    <div className="rounded-xl border bg-card p-3 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={filters.location}
          onValueChange={value => filters.setLocation(value as LocationFilter)}
        >
          <SelectTrigger aria-label="Filter analytics by location" className="h-9 w-full sm:w-[190px]">
            <MapPin className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
            <SelectValue placeholder="Select location" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{canSeeAllLocations ? "All locations" : "All assigned locations"}</SelectItem>
            {availableLocations.map(location => (
              <SelectItem key={location} value={location}>{location}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {PRESETS.map(option => (
            <button
              key={option.value}
              type="button"
              aria-pressed={filters.preset === option.value}
              onClick={() => filters.setPreset(option.value)}
              className={`h-9 rounded-lg px-3 text-xs font-medium transition-colors ${
                filters.preset === option.value
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-background text-muted-foreground hover:bg-muted"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <CalendarDays className="h-4 w-4" />
          Date range
        </span>
        <input
          aria-label="Analytics start date"
          type="date"
          value={filters.range.from}
          max={today}
          onChange={event => filters.setFrom(event.target.value)}
          className="h-9 min-w-[145px] rounded-lg border border-border bg-background px-2.5 text-xs"
        />
        <span className="text-xs text-muted-foreground">to</span>
        <input
          aria-label="Analytics end date"
          type="date"
          value={filters.range.to}
          min={filters.range.from}
          max={today}
          onChange={event => filters.setTo(event.target.value)}
          className="h-9 min-w-[145px] rounded-lg border border-border bg-background px-2.5 text-xs"
        />
        <span className="text-xs text-muted-foreground">Location is shared with the sidebar.</span>
      </div>
    </div>
  );
}
