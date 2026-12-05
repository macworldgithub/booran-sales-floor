'use client';
import { allLocations, dealershipLabel, dealershipSelection } from '@/lib/locations';
import { useAuth } from '@/lib/auth';

export function RooftopOptions({ allValue = 'all', allowAll = true }: { allValue?: string; allowAll?: boolean }) {
  const { locations, user, locationsError } = useAuth();
  const { sites, scopes } = dealershipSelection(locations, user);
  const options = allowAll ? scopes : sites;
  return <>
    {!allowAll && !options.length && <option value="" disabled>{locationsError ? 'Dealership directory unavailable' : 'Loading dealerships...'}</option>}
    {options.map(name => name === allLocations
      ? <option key={name} value={allValue}>{user?.role === 'super_admin' ? 'All dealerships' : `All ${user?.site || 'authorised'} dealerships`}</option>
      : <option key={name} value={name}>{dealershipLabel(name)}</option>)}
  </>;
}
