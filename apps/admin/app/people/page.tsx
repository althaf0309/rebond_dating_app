'use client';
import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../lib';

export default function Find() {
  const router = useRouter(), [error, setError] = useState('');
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setError('');
    try { router.push(`/people/${(await api<{ userId: string }>('POST', 'people/find', Object.fromEntries(new FormData(e.currentTarget)))).userId}`); }
    catch (x) { setError((x as Error).message); }
  };
  return (
    <><h1>Find a person</h1><form className="card" style={{ maxWidth: 420 }} onSubmit={submit}>
      <label>Mobile number<input name="phone" type="tel" placeholder="98765 43210" required /></label>
      <p className="soft">For appeals and support requests. Each search is recorded.</p>
      {error && <p role="alert" className="error">{error}</p>}<button className="primary">Find</button>
    </form></>
  );
}
