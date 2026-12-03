import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getMakerPageData } from '@/lib/feed/data';
import MakerView from '@/components/MakerView';

export const dynamic = 'force-dynamic';

export async function generateMetadata(context: {
  params: Promise<{ handle: string }>;
}): Promise<Metadata> {
  const { handle } = await context.params;
  const data = getMakerPageData(handle);
  if (!data) return { title: 'Maker not found — Visualize' };
  return {
    title: `${data.creator.name} (@${data.creator.handle}) — Visualize`,
    description: data.creator.bio || `Visual archive by ${data.creator.name} on Visualize.`
  };
}

export default async function MakerPage(context: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await context.params;
  const data = getMakerPageData(handle);
  if (!data) notFound();

  return <MakerView creator={data.creator} topics={data.topics} initialItems={data.items} />;
}
