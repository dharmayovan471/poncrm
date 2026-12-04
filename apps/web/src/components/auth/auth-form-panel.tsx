/**
 * Right half of the sign-in pages: logo, heading, the form in a card and a
 * short trust line. Soft brand-coloured light in the corners echoes the promo
 * panel without competing with the form.
 */
export function AuthFormPanel({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6 py-12">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="stk-aurora absolute -right-24 -top-24 h-72 w-72 rounded-full bg-cyan-300/20 blur-3xl" />
        <div className="stk-aurora absolute -bottom-28 -left-20 h-80 w-80 rounded-full bg-violet-400/20 blur-3xl [animation-delay:-9s]" />
      </div>

      <div className="relative flex w-full max-w-md flex-col gap-6">
        <div className="stk-in flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/skythinks-ai-logo.png" alt="SkyThinks Tech AI" width={260} height={82} className="h-auto w-64" />
        </div>

        <div className="stk-form-card stk-in flex flex-col gap-6 p-7 sm:p-8 [animation-delay:120ms]">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">{title}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
          </div>
          {children}
        </div>

        <div className="stk-in flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-500 [animation-delay:240ms] dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-4 w-4 text-emerald-600" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" />
            </svg>
            Secure sign-in
          </span>
          <span className="flex items-center gap-1.5">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-4 w-4 text-blue-600" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
            GST-ready
          </span>
          <span className="flex items-center gap-1.5">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-4 w-4 text-violet-600" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9.004 9.004 0 0 0 8.716-6.747M12 21a9.004 9.004 0 0 1-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 0 1 7.843 4.582M12 3a8.997 8.997 0 0 0-7.843 4.582m15.686 0A11.953 11.953 0 0 1 12 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0 1 21 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0 1 12 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 0 1 3 12c0-1.605.42-3.113 1.157-4.418" />
            </svg>
            Made in India
          </span>
        </div>
        <p className="text-center text-xs text-slate-400 lg:hidden">Dream · Innovate · Automate · Grow</p>
      </div>
    </div>
  );
}
