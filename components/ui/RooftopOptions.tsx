'use client';
import { southMorangCluster, southMorangSites, specificDealerships } from '@/lib/locations';
import { useAuth } from '@/lib/auth';

export function RooftopOptions({ allValue = 'all', allowAll = true }: { allValue?: string; allowAll?: boolean }) {
  const { locations, user, locationsError } = useAuth();
  const cluster = allowAll && southMorangSites.every(site => locations.includes(site));
  const options = cluster ? [...southMorangSites, ...locations.filter(site => !southMorangSites.includes(site) && site !== southMorangCluster)]
    : allowAll ? locations.filter(site => site !== southMorangCluster) : specificDealerships(locations);
  const all = <option value={allValue}>{user?.role === 'super_admin' ? 'All dealerships' : `All ${user?.site || 'authorised'} dealerships`}</option>;
  return <>
    {cluster && <option value={southMorangCluster}>{southMorangCluster}</option>}
    {allowAll && !cluster && all}
    {!allowAll && !options.length && <option value="" disabled>{locationsError ? 'Dealership directory unavailable' : 'Loading dealerships...'}</option>}
    {options.map((name) => <option key={name} value={name}>{name}</option>)}
    {cluster && all}
  </>;
}
