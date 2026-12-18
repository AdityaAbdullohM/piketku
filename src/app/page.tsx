import { Suspense } from "react";
import { io } from "next/cache";
import { auth } from "@/auth";
import { BrandMark } from "@/components/brand";
import { Dashboard } from "@/components/dashboard";
import { Login } from "@/components/login";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function Home({ searchParams }: { searchParams: SearchParams }) {
  return <Suspense fallback={<main className="loading-screen"><BrandMark /><div className="loading-line" />Menyiapkan PiketKu…</main>}>
    <HomeContent searchParams={searchParams} />
  </Suspense>;
}

async function HomeContent({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const inviteCode = Array.isArray(params.gabung) ? params.gabung[0] : params.gabung;
  await io();
  const session = await auth();
  const googleConfigured = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  if (!session?.user) return <Login inviteCode={inviteCode} googleConfigured={googleConfigured} />;
  return <Dashboard user={{
    id: session.user.id ?? "", name: session.user.name ?? "Anggota", email: session.user.email ?? "", image: session.user.image ?? "",
  }} inviteCode={inviteCode} />;
}
