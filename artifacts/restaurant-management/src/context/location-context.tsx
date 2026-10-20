import { createContext, useContext, useState } from "react";

export const LOCATION_NAMES = [
  'Hoora', 'Muharraq', 'Juffair', 'Isa Town',
  'Zallaq', 'Riffa', 'Nuwaidrat', 'Mohammed Noor Bukhari Restaurant',
] as const;

export type LocationName = (typeof LOCATION_NAMES)[number];
export type LocationFilter = 'all' | LocationName;

export const LOCATION_COLORS: Record<LocationName, string> = {
  'Hoora':   'bg-indigo-500',
  'Muharraq':   'bg-violet-500',
  'Juffair':        'bg-sky-500',
  'Isa Town':  'bg-emerald-500',
  'Zallaq':  'bg-amber-500',
  'Riffa':    'bg-pink-500',
  'Nuwaidrat':   'bg-teal-500',
  'Mohammed Noor Bukhari Restaurant': 'bg-rose-500',
};

interface LocationContextValue {
  selectedLocation: LocationFilter;
  setSelectedLocation: (loc: LocationFilter) => void;
  revenueBonus: Record<string, number>;
  addRevenue: (location: LocationFilter, amount: number) => void;
}

const LocationContext = createContext<LocationContextValue>({
  selectedLocation: 'all',
  setSelectedLocation: () => {},
  revenueBonus: {},
  addRevenue: () => {},
});

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [selectedLocation, setSelectedLocation] = useState<LocationFilter>('all');
  const [revenueBonus, setRevenueBonus] = useState<Record<string, number>>({});

  const addRevenue = (location: LocationFilter, amount: number) => {
    setRevenueBonus(prev => ({
      ...prev,
      [location]: (prev[location] ?? 0) + amount,
      all: (prev['all'] ?? 0) + amount,
    }));
  };

  return (
    <LocationContext.Provider value={{ selectedLocation, setSelectedLocation, revenueBonus, addRevenue }}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocationContext() {
  return useContext(LocationContext);
}
