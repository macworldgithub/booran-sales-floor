export function specificDealerships(locations: string[]): string[] {
  return locations.filter((name) => !['all', 'all locations', 'south morang', 'south morang cluster'].includes(name.trim().toLowerCase()));
}

export const southMorangCluster = 'South Morang Cluster';
export const southMorangSites = ['BYD South Morang', 'South Morang Hyundai'];
