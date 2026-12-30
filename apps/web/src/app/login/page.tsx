"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { AWButton, AWFormField, AWInput, AWNotice } from "@/components/aw-ui";
import { BrandLogo } from "@/components/brand-logo";
import { ApiError, apiRequest, type LoginResult, type SessionPayload } from "@/lib/api";

type Step = "credentials" | "change";

export default function LoginPage() {
  const router = useRouter();
  const { status, completeLogin } = useAuth();
  const [step, setStep] = useState<Step>("credentials");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [challenge, setChallenge] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  useEffect(() => {
    if (status === "authenticated") router.replace("/app/leads");
  }, [router, status]);

  async function finish(payload: SessionPayload) {
    await completeLogin(payload);
    router.replace("/app/leads");
  }

  async function submitCredentials(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await apiRequest<LoginResult>("/auth/login", {
        method: "POST", body: { loginId, password },
      });
      if (result.next === "SIGNED_IN") {
        setPassword("");
        await finish(result);
      } else {
        setChallenge(result.challengeToken);
        setStep("change");
      }
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Unable to connect to the authentication service.");
    } finally { setBusy(false); }
  }

  async function submitChange(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      await apiRequest("/auth/change-password", { method: "POST", body: {
        challengeToken: challenge, oldPassword: password, newPassword,
      } });
      setPassword(""); setNewPassword(""); setChallenge("");
      setStep("credentials");
      setNotice("Password changed. Sign in using your new password.");
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Password update failed.");
    } finally { setBusy(false); }
  }

  if (status === "loading" || status === "authenticated") {
    return <main className="aw-theme flex min-h-screen items-center justify-center bg-[#09070E]">
      <div role="status" className="flex items-center gap-3 text-sm text-[#CFBFDF]">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#49345D] border-t-[#CA6BFF]" aria-hidden="true" />
        Checking your session…
      </div>
    </main>;
  }

  const stepTitle = step === "credentials" ? "Welcome back" : "Set your new password";
  const stepDescription = step === "credentials"
    ? "Sign in to your DigiSoftware workspace."
    : "Change your temporary password to keep your account secure.";

  return <main className="aw-theme aw-auth-compact aw-auth-redesign">
    <a href="#auth-form-heading" className="aw-skip-link">Skip to sign in</a>
    <aside className="aw-auth-side aw-reference-visual" aria-label="AmplifyWorld DigiSoftware">
      <Link href="/" aria-label="Back to AmplifyWorld homepage" className="aw-auth-redesign-brand">
        <BrandLogo workspace/><span>DigiSoftware</span>
      </Link>
      <div className="aw-auth-redesign-copy">
        <h1>Your business,<br/><span>in sync.</span></h1>
        <p>Manage leads, meetings, clients and operations in one workspace.</p>
      </div>
      <WorkspaceIllustration/>
    </aside>
    <section className="aw-auth-compact-section">
      <div className="aw-auth-form-wrap">
        <div className="aw-auth-form-panel">
          <div className="aw-auth-secure-label"><ShieldCheck size={30} aria-hidden="true"/> <span>SECURE WORKSPACE</span></div>
          <h2 id="auth-form-heading" className="aw-auth-heading" tabIndex={-1}>{stepTitle}</h2>
          <p className="aw-auth-message mt-2">{stepDescription}</p>

          <div className="mt-3 space-y-2" aria-live="polite">
            {error && <AWNotice tone="error">{error}</AWNotice>}
            {notice && <AWNotice tone="success">{notice}</AWNotice>}
          </div>

          {step === "credentials" && <form onSubmit={submitCredentials} className="mt-4 space-y-3">
            <AWFormField id="login-id" label="Login ID">
              <AWInput id="login-id" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                required minLength={3} maxLength={80} value={loginId} onChange={(event) => setLoginId(event.target.value)} placeholder="Enter login ID" />
            </AWFormField>
            <AWFormField id="password" label="Password">
              <div className="relative">
                <AWInput id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required
                  className="pr-12" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter password"/>
                <button type="button" className="absolute inset-y-1 right-1 grid w-10 place-items-center rounded-lg text-[#BCACCD] hover:bg-[#312040]"
                  aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}>
                  {showPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}
                </button>
              </div>
            </AWFormField>
            <AWButton type="submit" className="w-full aw-auth-submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}<ArrowRight size={17} aria-hidden="true"/></AWButton>
          </form>}

          {step === "change" && <form onSubmit={submitChange} className="mt-4 space-y-3">
            <AWNotice tone="info">You&apos;re using a temporary password. Choose a new one to continue.</AWNotice>
            <AWFormField id="new-password" label="New password" help="At least 12 characters. Use a password you do not use elsewhere.">
              <div className="relative">
                <AWInput id="new-password" type={showNewPassword ? "text" : "password"} autoComplete="new-password" required
                  className="pr-12" minLength={12} maxLength={128} value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)} />
                <button type="button" className="absolute inset-y-1 right-1 grid w-10 place-items-center rounded-lg text-[#BCACCD] hover:bg-[#312040]"
                  aria-label={showNewPassword ? "Conceal replacement credential" : "Reveal replacement credential"} aria-pressed={showNewPassword}
                  onClick={() => setShowNewPassword((value) => !value)}>
                  {showNewPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}
                </button>
              </div>
            </AWFormField>
            <AWButton type="submit" className="w-full" disabled={busy}>{busy ? "Updating…" : "Change password"}<ArrowRight size={17} aria-hidden="true"/></AWButton>
          </form>}

          {step !== "credentials" && <button type="button"
            onClick={() => { setStep("credentials"); setChallenge(""); setError(""); }}
            className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#CE9DEF] hover:text-white">
            <ArrowLeft size={16} aria-hidden="true"/> Start over
          </button>}
          <p className="aw-auth-registration-note">No public registration. Contact your administrator for access.</p>
        </div>
      </div>
    </section>
  </main>;
}

/** Decorative original SVG dashboard illustration, no live or fabricated customer data. */
function WorkspaceIllustration(){
 const tiles=Array.from({length:20},(_,i)=>({x:300+(i%5)*29,y:261+Math.floor(i/5)*28}));
 return <svg className="aw-auth-illustration" viewBox="0 0 760 450" aria-hidden="true">
  <defs>
   <linearGradient id="crm-platform" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#6968a2"/><stop offset=".52" stopColor="#36304f"/><stop offset="1" stopColor="#9d78f7"/></linearGradient>
   <linearGradient id="crm-panel" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#454662"/><stop offset=".32" stopColor="#22243a"/><stop offset=".8" stopColor="#191d30"/><stop offset="1" stopColor="#65518b"/></linearGradient>
   <linearGradient id="crm-edge" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#d0c7ff"/><stop offset=".52" stopColor="#626687"/><stop offset="1" stopColor="#b38aff"/></linearGradient>
   <linearGradient id="crm-chart" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#b083ff" stopOpacity=".65"/><stop offset="1" stopColor="#8053d7" stopOpacity=".04"/></linearGradient>
   <radialGradient id="crm-glow"><stop stopColor="#8b59f0" stopOpacity=".45"/><stop offset="1" stopColor="#7044d8" stopOpacity="0"/></radialGradient>
   <filter id="crm-shadow" x="-35%" y="-35%" width="170%" height="190%"><feDropShadow dx="0" dy="17" stdDeviation="12" floodColor="#000" floodOpacity=".52"/></filter>
   <filter id="crm-orb" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="5"/></filter>
  </defs>
  <ellipse cx="371" cy="382" rx="340" ry="67" fill="url(#crm-glow)"/>
  <ellipse cx="380" cy="233" rx="340" ry="138" fill="none" stroke="#aa87ef" strokeOpacity=".57" strokeWidth="1.5" transform="rotate(-18 380 233)"/>
  <g fill="#a982ff"><circle cx="555" cy="44" r="12" filter="url(#crm-orb)"/><circle cx="42" cy="340" r="12" filter="url(#crm-orb)"/></g>
  <g fill="#d8c7ff"><circle cx="555" cy="44" r="5.5"/><circle cx="42" cy="340" r="5.5"/></g>
  <g filter="url(#crm-shadow)">
   <path d="M120 354 335 290 Q351 285 370 290 L680 345 Q695 349 694 364 L694 378 Q692 386 675 392 L485 442 Q469 446 449 442 L125 387 Q108 383 108 371 L108 364 Q108 357 120 354Z" fill="#25243c" stroke="#565075" strokeWidth="2"/>
   <path d="M120 352 335 288 Q351 283 371 288 L680 343 Q700 347 680 356 L486 416 Q466 423 446 418 L125 375 Q97 370 120 352Z" fill="url(#crm-platform)" stroke="url(#crm-edge)" strokeWidth="2.5"/>
   <path d="M205 387 425 320 604 349 390 408Z" fill="#a276ff" opacity=".3"/>
  </g>
  <g filter="url(#crm-shadow)" transform="translate(57 66) rotate(-4 118 113)">
   <rect x="3" y="4" width="235" height="219" rx="23" fill="#7770a0" opacity=".55"/>
   <rect width="235" height="219" rx="23" fill="url(#crm-panel)" stroke="url(#crm-edge)" strokeWidth="2.4"/>
   <rect x="25" y="24" width="40" height="40" rx="10" fill="#4f4978" stroke="#8b7bb4" strokeOpacity=".7"/>
   <g fill="#d9c4ff" transform="translate(35 33)"><circle cx="7" cy="6" r="5"/><circle cx="20" cy="7" r="4"/><path d="M0 22v-3q0-8 7-8t7 8v3z M16 22v-3q0-6 5-6t6 6v3z"/></g>
   <text x="78" y="51" fill="#fff" fontSize="25" fontWeight="700">Leads</text>
   <path d="M29 142 Q47 144 65 122 T101 124 T137 120 T172 98 T207 105 L207 159 29 159Z" fill="url(#crm-chart)"/>
   <path d="M29 142 Q47 144 65 122 T101 124 T137 120 T172 98 T207 105" fill="none" stroke="#ad8bff" strokeWidth="3" strokeLinecap="round"/>
   <g fill="#bca0ff"><circle cx="29" cy="142" r="4"/><circle cx="65" cy="122" r="4"/><circle cx="137" cy="120" r="4"/><circle cx="172" cy="98" r="4"/></g>
   <g fill="#7d78a5" opacity=".8"><rect x="28" y="176" width="117" height="7" rx="3.5"/><rect x="28" y="193" width="74" height="7" rx="3.5"/></g>
  </g>
  <g filter="url(#crm-shadow)" transform="translate(485 82) rotate(4 115 115)">
   <rect x="3" y="4" width="230" height="228" rx="23" fill="#766b9b" opacity=".55"/>
   <rect width="230" height="228" rx="23" fill="url(#crm-panel)" stroke="url(#crm-edge)" strokeWidth="2.4"/>
   <rect x="22" y="24" width="40" height="40" rx="10" fill="#4f4978" stroke="#8b7bb4" strokeOpacity=".7"/>
   <g fill="#d9c4ff" transform="translate(31 33)"><circle cx="7" cy="6" r="5"/><circle cx="20" cy="7" r="4"/><path d="M0 22v-3q0-8 7-8t7 8v3z M16 22v-3q0-6 5-6t6 6v3z"/></g>
   <text x="76" y="51" fill="#fff" fontSize="24" fontWeight="700">Clients</text>
   {[91,135,179].map(y=><g key={y}><circle cx="41" cy={y+6} r="14" fill="#827ab1"/><rect x="69" y={y} width="120" height="7" rx="3.5" fill="#747199"/><rect x="69" y={y+13} width="81" height="6" rx="3" fill="#585677"/></g>)}
  </g>
  <g filter="url(#crm-shadow)">
   <rect x="264" y="153" width="249" height="241" rx="24" transform="rotate(4 388 273)" fill="#7771ae" opacity=".7"/>
   <g transform="rotate(4 388 273)">
    <rect x="260" y="149" width="249" height="241" rx="24" fill="url(#crm-panel)" stroke="url(#crm-edge)" strokeWidth="2.5"/>
    <rect x="285" y="176" width="44" height="44" rx="11" fill="#514979" stroke="#8f7bb3" strokeOpacity=".8"/>
    <g stroke="#dfcbff" strokeWidth="2.4" fill="none" transform="translate(296 186)"><rect width="22" height="22" rx="3"/><path d="M0 7h22 M6 -2v5 M16 -2v5 M6 13h3 M13 13h3 M6 17h3 M13 17h3"/></g>
    <text x="341" y="205" fill="#fff" fontSize="24" fontWeight="700">Meetings</text>
    {tiles.map((tile,i)=><rect key={i} x={tile.x} y={tile.y-23} width="18" height="18" rx="4" fill={i===13?"#ae8aff":"#555778"} opacity={i===13?1:.69}/>)}
   </g>
  </g>
 </svg>;
}
