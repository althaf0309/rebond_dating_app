'use client';
import Link from 'next/link';
import type { AuditEntry } from '@app/shared';
import { useLoad } from '../lib';
import { History } from '../people/history';

export default function Audit() {
  const { data, error } = useLoad<AuditEntry[]>('audit');
  return <><h1>Audit log</h1><p className="soft">The latest 100 actions. <Link href="/people">Find a person</Link> to see their full history.</p>{error && <p role="alert" className="error">{error}</p>}{data && <History rows={data} linked />}</>;
}
