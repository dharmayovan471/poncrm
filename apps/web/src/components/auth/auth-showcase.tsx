'use client';

import { useEffect, useState } from 'react';

interface Slide {
  icon: React.ReactNode;
  title: string;
  description: string;
}

interface FloatCard {
  icon: React.ReactNode;
  label: string;
  value: string;
  note: string;
  tone: 'cyan' | 'violet' | 'emerald' | 'amber';
}

/** The public company site: the promo button points here. */
const COMPANY_URL = 'https://saarccases.com/';
/** The product's own site: the SkyThinks name and logo link here. */
const BRAND_URL = 'https://skythinks.com/';

/** Tenant sign-in: what the product does for a business. */
export const CRM_SLIDES: Slide[] = [
  {
    icon: <UsersIcon />,
    title: 'Leads to loyal customers',
    description: 'Capture leads, follow up on time and move deals through your pipeline to a confirmed order.',
  },
  {
    icon: <MegaphoneIcon />,
    title: 'Campaigns that convert',
    description: 'Segment your contacts, run campaigns on every channel and see which ones bring business.',
  },
  {
    icon: <CartIcon />,
    title: 'Purchase to payment, in one flow',
    description: 'Requisition, PO, material inward, supplier bill and payment, with approvals and print-ready documents.',
  },
  {
    icon: <BoxIcon />,
    title: 'Stock you can trust',
    description: 'Live stock in every warehouse, with units, transfers, counts and low-stock alerts.',
  },
  {
    icon: <TruckIcon />,
    title: 'Sales with a delivery plan',
    description: 'Quotation, order, lot-wise delivery plan, dispatch and invoice: know what goes out, when and where.',
  },
  {
    icon: <LedgerIcon />,
    title: 'Accounts that post themselves',
    description: 'Tally-style books filled automatically from purchase, sales and payroll. GST, TDS, P&L and balance sheet ready.',
  },
];

/** Super admin sign-in: what the platform does for the operator. */
export const PLATFORM_SLIDES: Slide[] = [
  {
    icon: <BuildingIcon />,
    title: 'Oversee every tenant',
    description: 'Create, suspend and manage subscriptions and modules across your entire customer base.',
  },
  {
    icon: <ShieldIcon />,
    title: 'Enterprise-grade security',
    description: 'Full audit trails, tenant isolation and role-based access on every action.',
  },
  {
    icon: <ChartIcon />,
    title: 'Platform-wide visibility',
    description: 'Monitor tenant growth, activity and subscription revenue at a glance.',
  },
];

const TENANT_CARDS: FloatCard[] = [
  { icon: <UsersIcon />, label: 'New leads', value: '24', note: 'This week, 6 hot', tone: 'cyan' },
  { icon: <MegaphoneIcon />, label: 'Campaign reach', value: '8.2 K', note: '▲ 32% open rate', tone: 'violet' },
  { icon: <ChartIcon />, label: 'Sales this month', value: '₹12.4 L', note: '▲ 18% vs last month', tone: 'emerald' },
  { icon: <LedgerIcon />, label: 'GST summary', value: 'Ready', note: 'Output vs input, auto-built', tone: 'amber' },
];

const PLATFORM_CARDS: FloatCard[] = [
  { icon: <BuildingIcon />, label: 'Active tenants', value: 'Live', note: 'Modules per company', tone: 'cyan' },
  { icon: <ShieldIcon />, label: 'Audit trail', value: '100%', note: 'Every action recorded', tone: 'emerald' },
  { icon: <ChartIcon />, label: 'Subscriptions', value: 'Healthy', note: 'Renewals at a glance', tone: 'violet' },
  { icon: <ClockIcon />, label: 'Uptime', value: '24 × 7', note: 'Cloud hosted', tone: 'amber' },
];

const WORDS = ['leads', 'campaigns', 'purchase', 'stock', 'sales', 'payroll', 'accounts'];
const MODULES = ['CRM', 'Marketing', 'Purchase', 'Sales', 'Stock', 'HRMS', 'Accounts', 'Reports'];
const AUTO_ADVANCE_MS = 5500;
const WORD_MS = 2200;

const TONE: Record<FloatCard['tone'], string> = {
  cyan: 'from-cyan-400/30 to-sky-500/10 text-cyan-200',
  violet: 'from-violet-400/30 to-fuchsia-500/10 text-violet-200',
  emerald: 'from-emerald-400/30 to-teal-500/10 text-emerald-200',
  amber: 'from-amber-300/30 to-orange-500/10 text-amber-200',
};

/**
 * Left half of the sign-in pages: the brand's promo panel. Deep blue-violet
 * backdrop with drifting aurora light and slow orbits (the logo's motif), a
 * headline with a rotating word, floating product cards and feature slides.
 * All motion is decorative and switches off under prefers-reduced-motion.
 */
export function AuthShowcase({ slides = CRM_SLIDES }: { slides?: Slide[] }) {
  const [active, setActive] = useState(0);
  const [word, setWord] = useState(0);
  const platform = slides === PLATFORM_SLIDES;
  const cards = platform ? PLATFORM_CARDS : TENANT_CARDS;

  useEffect(() => {
    setActive(0);
    const id = setInterval(() => setActive((i) => (i + 1) % slides.length), AUTO_ADVANCE_MS);
    return () => clearInterval(id);
  }, [slides]);

  useEffect(() => {
    const id = setInterval(() => setWord((i) => (i + 1) % WORDS.length), WORD_MS);
    return () => clearInterval(id);
  }, []);

  const slide = slides[active]!;

  return (
    <div className="stk-showcase relative hidden overflow-hidden text-white lg:flex lg:w-[52%] lg:flex-col lg:justify-between lg:gap-6 lg:p-12 xl:p-14 [@media(max-height:820px)]:lg:py-8">
      {/* ---------- backdrop: aurora, dot grid, orbits ---------- */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="stk-aurora absolute -left-32 -top-40 h-[34rem] w-[34rem] rounded-full bg-cyan-400/20 blur-3xl" />
        <div className="stk-aurora absolute -right-40 top-1/4 h-[30rem] w-[30rem] rounded-full bg-fuchsia-500/15 blur-3xl [animation-delay:-6s]" />
        <div className="stk-aurora absolute -bottom-48 left-1/4 h-[36rem] w-[36rem] rounded-full bg-indigo-600/20 blur-3xl [animation-delay:-11s]" />
        <div className="stk-aurora absolute right-10 top-8 h-56 w-56 rounded-full bg-amber-300/10 blur-3xl [animation-delay:-3s]" />
        <div className="stk-dots absolute inset-0 opacity-[0.18]" />
        <div className="stk-orbit absolute left-1/2 top-1/2 h-[46rem] w-[46rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10">
          <span className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-cyan-300 shadow-[0_0_18px_6px_rgba(103,232,249,0.55)]" />
        </div>
        <div className="stk-orbit-rev absolute left-1/2 top-1/2 h-[30rem] w-[30rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-white/10">
          <span className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-fuchsia-300 shadow-[0_0_14px_5px_rgba(240,171,252,0.5)]" />
        </div>
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/30 to-transparent" />
      </div>

      {/* ---------- brand ---------- */}
      <a
        href={BRAND_URL}
        target="_blank"
        rel="noreferrer"
        className="stk-in group relative z-10 flex w-fit items-center gap-3 text-2xl font-semibold tracking-tight"
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white shadow-lg shadow-black/25 transition-transform duration-500 group-hover:rotate-6 group-hover:scale-105">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/skythinks-ai-mark.png" alt="" width={40} height={40} className="h-10 w-10 object-contain" />
        </span>
        <span>
          Sky<span className="font-normal opacity-90">Thinks</span>
        </span>
        <span className="rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-widest text-cyan-100 backdrop-blur">
          Tech AI
        </span>
      </a>

      {/* ---------- hero ---------- */}
      <div className="relative z-10 flex flex-col gap-7 [@media(max-height:820px)]:gap-5">
        <div className="stk-in flex flex-col gap-3 [animation-delay:120ms]">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-cyan-200/90">
            Dream · Innovate · Automate · Grow
          </p>
          {platform ? (
            <h1 className="text-4xl font-bold leading-[1.15] xl:text-[2.75rem] [@media(max-height:820px)]:text-[2rem]">
              Run the whole platform <span className="stk-gradient-text">from one console.</span>
            </h1>
          ) : (
            <h1 className="text-4xl font-bold leading-[1.15] xl:text-[2.75rem] [@media(max-height:820px)]:text-[2rem]">
              Automate your{' '}
              <span className="relative inline-block min-w-[9ch] align-baseline">
                <span key={WORDS[word]} className="stk-word stk-gradient-text inline-block">
                  {WORDS[word]}
                </span>
              </span>
              <br />
              in one connected ERP.
            </h1>
          )}
          <p className="max-w-md text-[15px] leading-relaxed text-white/75">
            {platform
              ? 'Tenants, modules, subscriptions and security: everything the operator needs, in one place.'
              : 'CRM, marketing, purchase, stock, sales, HRMS and accounts that talk to each other. GST-ready, built for growing Indian businesses.'}
          </p>
        </div>

        {/* floating product cards */}
        <div className="stk-in grid max-w-lg grid-cols-2 gap-3 [animation-delay:240ms]">
          {cards.map((c, i) => (
            <div
              key={c.label}
              className="stk-float rounded-2xl border border-white/15 bg-white/[0.07] p-3.5 [@media(max-height:820px)]:p-3 shadow-xl shadow-black/20 backdrop-blur-md"
              style={{ animationDelay: `${i * -1.4}s` }}
            >
              <div className="flex items-center gap-2.5">
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br ${TONE[c.tone]}`}>{c.icon}</span>
                <span className="text-xs font-medium text-white/70">{c.label}</span>
              </div>
              <div className="mt-2 text-xl font-bold tracking-tight">{c.value}</div>
              <div className="text-[11px] text-white/60">{c.note}</div>
            </div>
          ))}
        </div>

        {/* feature slide */}
        <div className="stk-in flex max-w-lg flex-col gap-3 [animation-delay:360ms]">
          <div key={active} className="animate-fade-up flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-cyan-200 ring-1 ring-white/15">{slide.icon}</div>
            <div>
              <h2 className="text-lg font-semibold leading-snug">{slide.title}</h2>
              <p className="text-sm leading-relaxed text-white/70">{slide.description}</p>
            </div>
          </div>
          <div className="flex gap-2 pl-[3.6rem]">
            {slides.map((s, i) => (
              <button
                key={s.title}
                type="button"
                aria-label={`Show slide ${i + 1}`}
                onClick={() => setActive(i)}
                className={`h-1.5 rounded-full transition-all duration-300 ${i === active ? 'w-8 bg-gradient-to-r from-cyan-300 to-fuchsia-300' : 'w-1.5 bg-white/30 hover:bg-white/50'}`}
              />
            ))}
          </div>
        </div>

        {!platform && (
          <div className="stk-in flex flex-wrap gap-2 [animation-delay:480ms] [@media(max-height:820px)]:hidden">
            {MODULES.map((m) => (
              <span key={m} className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-medium text-white/80 backdrop-blur transition-colors hover:border-cyan-200/50 hover:text-white">
                {m}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* ---------- footer ---------- */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
        <a
          href={COMPANY_URL}
          target="_blank"
          rel="noreferrer"
          className="group relative flex w-fit items-center gap-2 overflow-hidden rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-medium backdrop-blur-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-white/40 hover:bg-white/20 hover:shadow-lg hover:shadow-black/20"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full"
          />
          <span className="relative">Explore our services at saarccases.com</span>
          <span aria-hidden="true" className="relative transition-transform duration-300 group-hover:translate-x-1">
            &rarr;
          </span>
        </a>
        <p className="text-xs text-white/55">
          ©&nbsp;{new Date().getFullYear()}{' '}
          <a href={BRAND_URL} target="_blank" rel="noreferrer" className="font-medium underline-offset-2 hover:text-white hover:underline">
            SkyThinks
          </a>
          . CRM &amp; ERP platform.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ icons */

const iconProps = { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, className: 'h-5 w-5' } as const;

function UsersIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
    </svg>
  );
}

function MegaphoneIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 1 1 0-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 0 1-1.44-4.282m3.102.069a18.03 18.03 0 0 1-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 0 1 8.835 2.535M10.34 6.66a23.847 23.847 0 0 0 8.835-2.535m0 0A23.74 23.74 0 0 0 18.795 3m.38 1.125a23.91 23.91 0 0 1 1.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 0 0 1.014-5.395m0-3.46c.495.413.811 1.035.811 1.73 0 .695-.316 1.317-.811 1.73m0-3.46a24.347 24.347 0 0 1 0 3.46" />
    </svg>
  );
}

function CartIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 3h1.386c.51 0 .955.343 1.087.835l.383 1.437M7.5 14.25a3 3 0 0 0-3 3h15.75m-12.75-3h11.218c1.121-2.3 2.1-4.684 2.924-7.138a60.114 60.114 0 0 0-16.536-1.84M7.5 14.25 5.106 5.272M6 20.25a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Zm12.75 0a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Z" />
    </svg>
  );
}

function BoxIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" />
    </svg>
  );
}

function TruckIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 0 0-10.026 0 1.106 1.106 0 0 0-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" />
    </svg>
  );
}

function LedgerIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  );
}

function ChartIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18 9 11.25l4.306 4.306a11.95 11.95 0 0 1 5.814-5.518l2.74-1.22m0 0-5.94-2.281m5.94 2.28-2.28 5.941" />
    </svg>
  );
}

function BuildingIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg {...iconProps}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" />
    </svg>
  );
}
