import React, { Suspense } from "react";
import { connection } from "next/server";
import { VocalStudioClient } from "@/components/VocalStudioClient";
import { createDemoSong } from "@/lib/demoSong";

async function VocalStudioServer() {
  // Opt into per-request Server-Side Rendering (SSR) on Vercel
  await connection();

  const initialDemo = createDemoSong();
  const defaultBackendUrl =
    process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8000";

  return (
    <VocalStudioClient
      initialDemo={initialDemo}
      defaultBackendUrl={defaultBackendUrl}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">
          Vocal Studio 로딩 중...
        </div>
      }
    >
      <VocalStudioServer />
    </Suspense>
  );
}
