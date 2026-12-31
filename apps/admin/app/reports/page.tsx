'use client';
import type { ReportSummary } from '@app/shared';
import { useLoad } from '../lib';
import { ReportTable } from '../parts';

export default function Reports() {
  const { data, error } = useLoad<ReportSummary[]>('reports');
  return <><h1>Reports</h1>{error && <p role="alert" className="error">{error}</p>}{data && (data.length ? <ReportTable rows={data} /> : <p className="soft">No open reports.</p>)}</>;
}
