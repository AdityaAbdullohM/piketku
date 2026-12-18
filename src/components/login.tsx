"use client";

import { googleSignIn } from "@/app/auth-actions";
import { BrandMark } from "@/components/brand";
import { useAnimeEntrance } from "@/components/use-anime-entrance";

export function Login({ inviteCode, googleConfigured }: { inviteCode?: string; googleConfigured: boolean }) {
  const entranceRef = useAnimeEntrance<HTMLElement>(".login-card, .login-quote");

  return <main className="login-page" ref={entranceRef}>
    <div className="login-orb orb-one" /><div className="login-orb orb-two" />
    <section className="login-card">
      <BrandMark large />
      <span className="eyebrow">RITME RUMAH YANG LEBIH RAPI</span>
      <h1>Piket beres,<br /><em>hari lebih lega.</em></h1>
      <p>Atur tugas bareng, bagi dengan adil, lalu centang saat sudah selesai. Semudah itu.</p>
      {googleConfigured ? <form action={googleSignIn.bind(null, inviteCode)}><button className="google-button" type="submit"><GoogleIcon /> Masuk dengan Google</button></form> : <div className="auth-config-note"><strong>Login Google belum dikonfigurasi</strong><span>Isi <code>AUTH_GOOGLE_ID</code> dan <code>AUTH_GOOGLE_SECRET</code> di <code>.env.local</code>, lalu restart server.</span></div>}
      <div className="login-foot"><span>Gratis untuk semua anggota</span><span>·</span><span>Dibuat untuk rutinitasmu</span></div>
    </section>
    <div className="login-quote"><span className="quote-spark">✳</span> “Sedikit bantu, banyak berarti.”</div>
  </main>;
}

function GoogleIcon() { return <svg width="19" height="19" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15Z"/><path fill="#4CAF50" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/><path fill="#1976D2" d="M12.6 27.7a12 12 0 0 1 0-7.5v-5.3H5.8a20 20 0 0 0 0 18.1l6.8-5.3Z"/><path fill="#E53935" d="M24 11.8c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 5.8 29.5 4 24 4A20 20 0 0 0 5.8 14.9l6.8 5.3c1.6-4.8 6.1-8.4 11.4-8.4Z"/></svg>; }
