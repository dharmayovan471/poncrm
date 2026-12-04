'use client';

import { useEffect, useState } from 'react';

interface Slide {
  icon: React.ReactNode;
  title: string;
  description: string;
}

/** The public company site — the logo, the copyright line and the promo CTA all point here. */
const COMPANY_URL = 'https://saarccases.com/';
/** The product's own site: the SkyThinks name and logo link here. */
const BRAND_URL = 'https://skythinks.com/';

export const CRM_SLIDES: Slide[] = [
  {
    icon: <ContactsIcon />,
    title: 'Manage every lead',
    description: 'Track leads from first contact to conversion with a complete activity timeline.',
  },
  {
    icon: <ClockIcon />,
    title: 'Never miss a follow-up',
    description: 'Automated reminders make sure no opportunity slips through the cracks.',
  },
  {
    icon: <ChartIcon />,
    title: 'Real-time insights',
    description: 'Dashboards and reports that update the moment your team logs an activity.',
  },
  {
    icon: <PaletteIcon />,
    title: 'Built for your brand',
    description: 'Professional themes and full customization, tailored to your business.',
  },
];

export const PLATFORM_SLIDES: Slide[] = [
  {
    icon: <BuildingIcon />,
    title: 'Oversee every tenant',
    description: 'Create, suspend, and manage subscriptions across your entire customer base.',
  },
  {
    icon: <ShieldIcon />,
    title: 'Enterprise-grade security',
    description: 'Full audit trails, tenant isolation, and role-based access on every action.',
  },
  {
    icon: <ChartIcon />,
    title: 'Platform-wide visibility',
    description: 'Monitor tenant growth, activity, and subscription revenue at a glance.',
  },
];

const AUTO_ADVANCE_MS = 5000;

export function AuthShowcase({ slides = CRM_SLIDES }: { slides?: Slide[] }) {
  const [active, setActive] = useState(0);
  const SLIDES = slides;

  useEffect(() => {
    setActive(0);
    const id = setInterval(() => setActive((i) => (i + 1) % slides.length), AUTO_ADVANCE_MS);
    return () => clearInterval(id);
  }, [slides]);

  return (
    <div className="relative hidden overflow-hidden bg-primary text-primary-foreground lg:flex lg:w-[46%] lg:flex-col lg:justify-between lg:p-12">
      {/* Decorative animated blobs, purely visual, colored from theme tokens */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="animate-blob absolute -left-24 -top-24 h-72 w-72 rounded-full bg-accent/25 blur-3xl" />
        <div className="animate-blob absolute -bottom-32 -right-16 h-96 w-96 rounded-full bg-white/10 blur-3xl [animation-delay:4s]" />
      </div>

      <a
        href={BRAND_URL}
        target="_blank"
        rel="noreferrer"
        className="group relative z-10 flex w-fit items-center gap-3.5 text-2xl font-semibold tracking-tight transition-transform duration-300 hover:scale-[1.03]"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/skythinks-ai-mark.png"
          alt=""
          width={52}
          height={52}
          className="h-13 w-13 drop-shadow-lg transition-transform duration-500 group-hover:rotate-[360deg]"
          style={{ height: '3.25rem', width: '3.25rem' }}
        />
        <span>
          Sky<span className="font-normal opacity-90">Thinks</span>
        </span>
      </a>

      <div className="relative z-10 flex flex-col gap-8">
        <div key={active} className="animate-fade-up flex flex-col gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-theme bg-white/10 text-accent">{SLIDES[active]!.icon}</div>
          <h2 className="text-3xl font-semibold leading-tight">{SLIDES[active]!.title}</h2>
          <p className="max-w-sm text-white/70">{SLIDES[active]!.description}</p>
        </div>

        <div className="flex gap-2">
          {SLIDES.map((slide, i) => (
            <button
              key={slide.title}
              type="button"
              aria-label={`Show slide ${i + 1}`}
              onClick={() => setActive(i)}
              className={`h-1.5 rounded-full transition-all duration-300 ${i === active ? 'w-8 bg-accent' : 'w-1.5 bg-white/30 hover:bg-white/50'}`}
            />
          ))}
        </div>

        <a
          href={COMPANY_URL}
          target="_blank"
          rel="noreferrer"
          className="group relative flex w-fit items-center gap-2 overflow-hidden rounded-theme border border-white/25 bg-white/10 px-5 py-3 text-sm font-medium backdrop-blur-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-white/40 hover:bg-white/20 hover:shadow-lg hover:shadow-black/20"
        >
          {/* Sheen sweeps across on hover — the "boom" moment, once, not a loop. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full"
          />
          <span className="relative">Explore our services at saarccases.com</span>
          <span aria-hidden="true" className="relative transition-transform duration-300 group-hover:translate-x-1">
            &rarr;
          </span>
        </a>
      </div>

      <p className="relative z-10 text-xs text-white/50">
        ©&nbsp;{new Date().getFullYear()}{' '}
        <a href={BRAND_URL} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-white/80 hover:underline">
          SkyThinks
        </a>
        . CRM &amp; ERP platform.
      </p>
    </div>
  );
}

function ContactsIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-6 w-6">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-6 w-6">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  );
}

function ChartIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-6 w-6">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z" />
    </svg>
  );
}

function BuildingIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-6 w-6">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-6 w-6">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" />
    </svg>
  );
}

function PaletteIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-6 w-6">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.53 16.122a3 3 0 0 0-5.78 1.128 2.25 2.25 0 0 1-2.4 2.245 4.5 4.5 0 0 0 8.4-2.245c0-.399-.078-.78-.22-1.128Zm0 0a15.998 15.998 0 0 0 3.388-1.62m-5.043-.025a15.994 15.994 0 0 1 1.622-3.395m3.42 3.42a15.995 15.995 0 0 0 4.764-4.648l3.876-5.814a1.151 1.151 0 0 0-1.597-1.597L14.146 6.32a15.996 15.996 0 0 0-4.649 4.763m3.42 3.42a6.776 6.776 0 0 0-3.42-3.42" />
    </svg>
  );
}
