import { PingButton } from './ping-button';
import { connection } from 'next/server';

export default async function Home() {
  await connection();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-4xl font-semibold">Tayf</h1>
      <p className="text-lg">A small beginning.</p>
      <PingButton />
    </main>
  );
}
