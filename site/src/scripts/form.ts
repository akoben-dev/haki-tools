// Contact form, progressive enhancement.
// Without JS: a normal POST to PUBLIC_FORM_ENDPOINT; the backend (infra/lambda/contact) answers with a
// 303 redirect to /contact/thanks/ or /contact/error/.
// With JS: validate inline, POST JSON, and show the success state in place.
const form = document.querySelector<HTMLFormElement>('[data-contact-form]');

if (form) {
  const started = form.querySelector<HTMLInputElement>('input[name="started_at"]');
  if (started) started.value = String(Date.now());

  // Anti-bot: a signed timestamp from the backend, fetched once the visitor starts
  // typing. The backend drops messages sent within seconds of it. If the fetch
  // fails the form still sends; the token is a filter, not a gate.
  const tokenInput = form.querySelector<HTMLInputElement>('input[name="token"]');
  const tokenUrl = form.action.replace(/\/?$/, '/token');
  let tokenRequested = false;
  form.addEventListener('focusin', () => {
    if (tokenRequested || !tokenInput) return;
    tokenRequested = true;
    fetch(tokenUrl, { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.token) tokenInput.value = j.token;
      })
      .catch(() => {});
  });
  // CAPTCHA: Cloudflare Turnstile. Its script loads only once the form is about to
  // scroll into view (or gets focus), so it never competes with the hero. It runs
  // "interaction-only": invisible for most people, a one-click check for a few.
  const ts = setupTurnstile(form);

  const status = form.querySelector<HTMLElement>('[data-form-status]')!;
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const success = document.querySelector<HTMLElement>('[data-form-success]');

  const fieldError = (name: string, message: string) => {
    const input = form.elements.namedItem(name) as HTMLInputElement | null;
    const err = form.querySelector<HTMLElement>(`[data-error-for="${name}"]`);
    if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (err) err.textContent = message;
  };

  const validate = () => {
    const data = new FormData(form);
    const errors: Record<string, string> = {};
    const val = (k: string) => String(data.get(k) ?? '').trim();
    if (!val('name')) errors.name = 'Please enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val('email'))) errors.email = 'Please enter a valid email address.';
    if (!val('business_name')) errors.business_name = 'Please enter your business name.';
    if (val('description').length < 10) errors.description = 'A sentence or two about the project helps.';
    for (const k of ['name', 'email', 'business_name', 'description']) fieldError(k, errors[k] ?? '');
    return errors;
  };

  form.setAttribute('novalidate', '');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errors = validate();
    const first = Object.keys(errors)[0];
    if (first) {
      (form.elements.namedItem(first) as HTMLElement | null)?.focus();
      status.textContent = 'Please fix the highlighted fields.';
      return;
    }
    button.disabled = true;
    button.dataset.loading = 'true';
    status.textContent = 'Sending…';
    try {
      if (ts && !(await ts.ready())) {
        fieldError('turnstile', 'Please complete the verification check above the button.');
        status.textContent = '';
        return;
      }
      fieldError('turnstile', '');
      const body = Object.fromEntries(new FormData(form).entries());
      const res = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        if (json.errors) for (const [k, m] of Object.entries(json.errors)) fieldError(k, String(m));
        throw new Error('send failed');
      }
      form.hidden = true;
      if (success) {
        success.hidden = false;
        success.focus();
      }
    } catch {
      status.innerHTML = '';
      status.append(
        'Something went wrong sending your message. Please try again, or email ',
        Object.assign(document.createElement('a'), {
          href: 'mailto:' + form.dataset.fallbackEmail,
          textContent: form.dataset.fallbackEmail,
        }),
        '.',
      );
    } finally {
      // A Turnstile token works once; get a fresh one in case they send again.
      ts?.reset();
      button.disabled = false;
      delete button.dataset.loading;
    }
  });
}

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  getResponse: (id?: string) => string | undefined;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function setupTurnstile(form: HTMLFormElement) {
  const box = form.querySelector<HTMLElement>('[data-turnstile]');
  if (!box?.dataset.sitekey) return null;
  let widgetId: string | undefined;
  let token = '';
  let waiters: Array<(ok: boolean) => void> = [];
  const settle = (ok: boolean) => {
    waiters.forEach((w) => w(ok));
    waiters = [];
  };

  // Match the widget to the page: dark theme unless the page background is light.
  const theme = () => {
    const [r, g, b] = getComputedStyle(document.documentElement).getPropertyValue('--bg-rgb').trim().split(/\s+/).map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140 ? 'light' : 'dark';
  };

  let loading: Promise<void> | null = null;
  const load = () =>
    (loading ??= new Promise<void>((resolve, reject) => {
      const s = Object.assign(document.createElement('script'), { src: TURNSTILE_SRC, async: true, defer: true });
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('turnstile script failed'));
      document.head.append(s);
    }).then(() => {
      widgetId = window.turnstile!.render(box, {
        sitekey: box.dataset.sitekey,
        action: 'contact',
        theme: theme(),
        appearance: 'interaction-only',
        'response-field-name': 'cf-turnstile-response',
        callback: (t: string) => {
          token = t;
          settle(true);
        },
        'expired-callback': () => (token = ''),
        'error-callback': () => {
          token = '';
          settle(false);
        },
      });
    }));

  const start = () => load().catch(() => settle(false));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          start();
        }
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(form);
  }
  form.addEventListener('focusin', start, { once: true });

  return {
    /** Resolves true once a token is in the form (waits up to 15 s for the check to finish). */
    ready: (): Promise<boolean> => {
      if (token) return Promise.resolve(true);
      start();
      return new Promise((resolve) => {
        waiters.push(resolve);
        setTimeout(() => resolve(!!token), 15000);
      });
    },
    reset: () => {
      token = '';
      if (widgetId !== undefined) window.turnstile?.reset(widgetId);
    },
  };
}
export {};
