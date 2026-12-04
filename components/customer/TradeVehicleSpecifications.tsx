const labels: Record<string, string> = {
  year: 'Year', compliancePlate: 'Compliance plate', make: 'Make', model: 'Model', subModel: 'Sub-model',
  series: 'Series', colour: 'Colour', bodyType: 'Body type', vehicleType: 'Vehicle type', engineNumber: 'Engine number',
  engineConfiguration: 'Engine configuration', ccRating: 'Engine capacity (cc)', numberOfCylinders: 'Cylinders',
  fuelType: 'Fuel type', transmissionType: 'Transmission', driveType: 'Drive type',
};

export function TradeVehicleSpecifications({ values }: { values?: Record<string, string | number> }) {
  if (!values || !Object.keys(values).length) return null;
  return <details className="rounded-lg border border-slate-200 p-3 text-sm">
    <summary className="cursor-pointer font-semibold">InfoAgent vehicle specifications</summary>
    <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
      {Object.entries(values).map(([key, value]) => <div key={key} className="min-w-0">
        <dt className="text-slate-600">{labels[key] || key}</dt><dd className="break-words font-semibold">{value}</dd>
      </div>)}
    </dl>
  </details>;
}
