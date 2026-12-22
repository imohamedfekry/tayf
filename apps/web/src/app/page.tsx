import { connection } from 'next/server';
import { HomeExperience } from './home-experience';

export const dynamic = 'force-dynamic';

export default async function Home() {
  await connection();

  return <HomeExperience />;
}
