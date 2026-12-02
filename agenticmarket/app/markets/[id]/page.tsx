import { redirect } from "next/navigation";
import { Suspense } from "react";

async function RedirectInner({ paramsPromise }: { paramsPromise: Promise<{ id: string }> }) {
  const { id } = await paramsPromise;
  redirect(`/market/${id}`);
  return null;
}

export default function LegacyMarketDetailRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <RedirectInner paramsPromise={params} />
    </Suspense>
  );
}
