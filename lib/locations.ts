import type { AuthUser } from './auth';

export const allLocations = 'All Locations';
export const southMorangCluster = 'South Morang Cluster';
export const southMorangSites = ['BYD South Morang', 'South Morang Hyundai'];
const southMorangChery = 'Chery South Morang';
const southMorangDealerships = [...southMorangSites, 'South Morang Kia', southMorangChery];

const siteKey = (site: string) => site.trim().toLowerCase();
const southMorangKeys = new Set(southMorangDealerships.map(siteKey));
const groups = new Set(['', '*', 'all', siteKey(allLocations), 'south morang', siteKey(southMorangCluster)]);

export function isSpecificDealership(site: string): boolean {
  return !groups.has(siteKey(site));
}

export function specificDealerships(locations: string[]): string[] {
  return locations.filter(isSpecificDealership);
}

export function dealershipLabel(site: string) {
  return siteKey(site) === siteKey(southMorangChery) ? 'South Morang Chery / Lepas' : site;
}

export function dealershipSelection(locations: string[], user: Pick<AuthUser, 'site' | 'role' | 'allowedSites'> | null) {
  const grants = user?.allowedSites ?? (user?.site ? [user.site] : []);
  const granted = new Set(grants.map(siteKey));
  const admin = user?.role === 'super_admin';
  const legacySouthMorang = granted.has('south morang');
  const groupGrant = legacySouthMorang || granted.has(siteKey(southMorangCluster));
  const directory = admin || legacySouthMorang ? locations : locations.filter(site => granted.has(siteKey(site)));
  const known = new Map(specificDealerships([...directory, ...grants, ...(groupGrant ? southMorangSites : [])])
    .map(site => [siteKey(site), site.trim()]));
  const cluster = southMorangSites.every(site => known.has(siteKey(site)));
  const otherSites = [...known].filter(([key]) => !southMorangKeys.has(key)).map(([, site]) => site);
  const sites = [...southMorangDealerships.filter(site => known.has(siteKey(site))), ...otherSites];
  const southMorangOnly = !admin && !legacySouthMorang && sites.length > 0 && !otherSites.length;
  const options = cluster ? [southMorangCluster, ...sites] : sites;
  const homeKey = siteKey(user?.site || '');
  const southMorangHome = southMorangKeys.has(homeKey) || homeKey === 'south morang' || homeKey === siteKey(southMorangCluster);
  const defaultScope = southMorangOnly ? options[0] : southMorangHome && cluster && !admin ? southMorangCluster : allLocations;
  const scopes = southMorangOnly ? options : cluster ? [...options, allLocations] : [allLocations, ...options];
  return { sites, scopes, defaultScope };
}
