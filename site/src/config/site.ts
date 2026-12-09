const TURNSTILE_SITE_KEY = ''; // Everett: paste the haki.tools widget's site key here (starts with 0x).
const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA'; // Cloudflare's published always-pass key

// Non-secret site settings. Copy lives in src/content; motion settings in particles.ts.
export const site = {
  name: 'Haki Tools',
  // Registered entity (Maryland SDAT W27813740, formed 2026-11-13).
  legalName: 'Haki Tools LLC',
  url: 'https://haki.tools',
  tagline: 'Technology to better your business.',
  description:
    'Haki Tools helps small businesses across the US launch websites, upgrade their online presence, and automate workflows with AI where it genuinely helps. Based in Maryland.',
  location: 'Maryland',
  locationLine: 'Based in Maryland, working with small businesses across the US.',
  // Shown only if the form fails to send, so a visitor can still reach you.
  fallbackEmail: 'robbie.robinson@akoben.ai',
  formEndpoint: import.meta.env.PUBLIC_FORM_ENDPOINT || '/api/contact',
  // Cloudflare Turnstile (the form's CAPTCHA). The site key is public by design.
  // Paste the real one from the Cloudflare dashboard into TURNSTILE_SITE_KEY below.
  // `npm run dev` uses Cloudflare's always-pass test key, so localhost works with no account.
  // PUBLIC_TURNSTILE_SITEKEY overrides both (tests use it). Empty = no widget.
  turnstileSiteKey:
    import.meta.env.PUBLIC_TURNSTILE_SITEKEY ??
    (import.meta.env.DEV ? TURNSTILE_TEST_SITE_KEY : TURNSTILE_SITE_KEY),
  nav: [
    { label: 'Services', href: '/services' },
    { label: 'Process', href: '/#process' },
    { label: 'FAQ', href: '/#faq' },
  ],
  cta: { label: "Tell me what you're building", href: '/#contact' },
};
