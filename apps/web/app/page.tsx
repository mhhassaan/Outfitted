import { APP_NAME } from '@outfitted/shared';

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl p-10">
      <h1 className="text-3xl font-semibold">{APP_NAME}</h1>
      <p className="mt-2 text-slate-600">Office inventory management. Skeleton ready, features arrive phase by phase.</p>
    </main>
  );
}
