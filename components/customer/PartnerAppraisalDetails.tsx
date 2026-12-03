import type { PartnerAppraisal } from '@/lib/appraisals';
import { displayCustomerPhone } from '@/lib/phone-display';

const formatTime = (value: string) => new Intl.DateTimeFormat('en-AU', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Australia/Melbourne',
}).format(new Date(value));

export function PartnerAppraisalDetails({ submission, appraisalId }: { submission: PartnerAppraisal; appraisalId: string }) {
  const { customer, vehicle, verification, consent, photos } = submission;
  const details = [
    ['Seller', customer.name], ['Mobile', displayCustomerPhone(customer.phone)], ['Email', customer.email], ['Postcode', customer.postcode],
    ['Vehicle category', vehicle.category], ['Condition', vehicle.condition], ['Year', vehicle.year], ['Registration', vehicle.registration],
    ['Odometer', vehicle.odometer === undefined ? undefined : `${vehicle.odometer.toLocaleString('en-AU')} ${vehicle.odometerUnit}`],
    ['Seller price expectation', vehicle.askingPrice === undefined ? undefined : `${vehicle.currency} ${vehicle.askingPrice.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 20 })}`],
    ['Variant', vehicle.variant], ['Colour', vehicle.colour], ['Transmission', vehicle.transmission], ['Fuel', vehicle.fuel],
  ];
  return <section aria-label="South Morang Buyers submission" className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <div>
      <h3 className="font-bold text-slate-900">South Morang Buyers submission</h3>
      <p className="break-words text-sm text-slate-600">{submission.submissionId} · Completed and mobile verified</p>
    </div>
    <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
      {details.filter(([, value]) => value !== undefined).map(([label, value]) => <div key={label} className="min-w-0">
        <dt className="text-slate-600">{label}</dt><dd className="break-words font-semibold text-slate-900">{value}</dd>
      </div>)}
    </dl>
    {vehicle.description && <div><h4 className="text-sm font-semibold">Seller description</h4>
      <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{vehicle.description}</p></div>}
    <div><h4 className="mb-2 text-sm font-semibold">Seller photos · {photos.length}</h4>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{photos.map(photo => {
        const href = `/api/appraisals/${encodeURIComponent(appraisalId)}/partner-photos/${encodeURIComponent(photo.id)}`;
        return <li key={photo.id} className="min-w-0 rounded-lg border bg-white p-2">
          <a className="block rounded focus-visible:outline-blue-700" href={href} target="_blank" rel="noreferrer" aria-label={`Open ${photo.filename}`}>
            <img src={href} alt={photo.filename} loading="lazy" className="aspect-[4/3] w-full rounded object-cover" />
          </a>
          <p className="mt-1 break-words text-xs font-semibold">{photo.filename}</p>
          <p className="text-xs text-slate-600">{photo.contentType} · {photo.byteSize.toLocaleString('en-AU')} bytes</p>
          <time className="text-xs text-slate-600" dateTime={photo.createdAt}>{formatTime(photo.createdAt)}</time>
        </li>;
      })}</ul>
    </div>
    <details className="text-sm text-slate-700">
      <summary className="cursor-pointer font-semibold">Submission, mobile verification and consent</summary>
      <dl className="mt-2 space-y-2">
        <div><dt className="font-semibold">Form version {submission.schemaVersion}</dt><dd>Created {formatTime(submission.createdAt)} · Completed {formatTime(submission.completedAt)}</dd></div>
        <div><dt className="font-semibold">Mobile access confirmed by SMS link</dt><dd>SMS sent {formatTime(verification.smsSentAt)} · Confirmed {formatTime(verification.verifiedAt)}</dd></div>
        {(['enquiry', 'completion'] as const).map(kind => <div key={kind}><dt className="font-semibold capitalize">{kind} consent</dt>
          <dd>Accepted {formatTime(consent[kind].timestamp)} · {consent[kind].version}</dd></div>)}
      </dl>
    </details>
  </section>;
}
