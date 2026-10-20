import { Building2 } from "lucide-react";
import { useLocationContext, LOCATION_NAMES, LOCATION_COLORS } from "@/context/location-context";

const LOCATION_DESC: Record<typeof LOCATION_NAMES[number], string> = {
  'Hoora':   'Fine Dining · 12 Tables',
  'Muharraq':   'Casual · 10 Tables',
  'Juffair':        'Family · 10 Tables',
  'Isa Town':  'Traditional · 8 Tables',
  'Zallaq':  'BBQ & Grill · 8 Tables',
  'Riffa':    'Rooftop · 8 Tables',
  'Nuwaidrat':   'Fast Casual · 6 Tables',
  'Mohammed Noor Bukhari Restaurant': 'Heritage · 6 Tables',
};

interface Props {
  module: "POS" | "Table Management";
}

export function LocationGuard({ module }: Props) {
  const { setSelectedLocation } = useLocationContext();

  return (
    <div className="min-h-full flex flex-col items-center justify-center p-10 animate-in fade-in duration-300">
      <div className="text-center mb-10">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 text-primary mb-4">
          <Building2 className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">Select a Location</h2>
        <p className="text-muted-foreground mt-2 text-sm max-w-sm">
          {module} works for a single branch. Choose a location from below to continue.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 w-full max-w-3xl">
        {LOCATION_NAMES.map((name) => (
          <button
            key={name}
            onClick={() => setSelectedLocation(name)}
            className="group relative flex flex-col items-start p-5 rounded-2xl border border-border/60 bg-card hover:border-primary/50 hover:shadow-md hover:shadow-primary/5 active:scale-[0.97] transition-all text-left"
          >
            <div className={`w-3 h-3 rounded-full mb-3 ${LOCATION_COLORS[name]}`} />
            <span className="font-semibold text-sm text-foreground leading-tight">{name}</span>
            <span className="text-xs text-muted-foreground mt-1">{LOCATION_DESC[name]}</span>
            <div className="absolute inset-0 rounded-2xl ring-2 ring-primary ring-offset-2 opacity-0 group-hover:opacity-0 group-focus-visible:opacity-100 pointer-events-none transition-opacity" />
          </button>
        ))}
      </div>
    </div>
  );
}
