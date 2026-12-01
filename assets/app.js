/* Progressive enhancement; no third-party runtime, tracking or client-side secrets. */
(() => {
  'use strict';
  let lifecycle;
  let observer;
  const storageFallback = new Map();
  const safeStorage = {
    get(key, session = false) {
      const id = `${session ? 'session' : 'local'}:${key}`;
      try { return (session ? sessionStorage : localStorage).getItem(key) ?? storageFallback.get(id) ?? null; }
      catch { return storageFallback.get(id) ?? null; }
    },
    set(key, value, session = false) {
      storageFallback.set(`${session ? 'session' : 'local'}:${key}`, value);
      try { (session ? sessionStorage : localStorage).setItem(key, value); } catch { /* The portable preview can use page memory when storage is blocked. */ }
    },
    remove(key, session = false) {
      storageFallback.delete(`${session ? 'session' : 'local'}:${key}`);
      try { (session ? sessionStorage : localStorage).removeItem(key); } catch { /* No persistent storage is available. */ }
    }
  };
  const navigate = href => window.__KS_NAVIGATE ? window.__KS_NAVIGATE(href) : location.assign(href);
  function currentUrl() { return new URL(window.__KS_URL || location.href, location.origin === 'null' ? 'https://preview.invalid' : location.origin); }
  function init() {
    lifecycle?.abort();
    observer?.disconnect();
    lifecycle = new AbortController();
    const { signal } = lifecycle;
    const configNode = document.getElementById('site-data');
    if (!configNode) return;
    let config;
    try { config = JSON.parse(configNode.textContent); } catch { return; }
    const { locale, t, products } = config;
    const basePath = window.__KS_PORTABLE ? '' : (config.basePath || '');
    // Links are page-relative (see build.mjs). The portable preview and the 404 page (unknown depth) use root-absolute paths.
    const up = (window.__KS_PORTABLE || config.pageDepth < 0) ? `${basePath}/` : '../'.repeat(config.pageDepth);
    const isFile = location.protocol === 'file:' && !window.__KS_PORTABLE;
    const dirLink = href => isFile ? href.replace(/^([^?#]*\/)([?#].*)?$/, (m, dir, rest = '') => `${dir}index.html${rest}`) : href;
    const storageKey = key => `${key}:${basePath || '/'}`;
    const preferred = safeStorage.get(storageKey('ks-language'));
    if (!window.__KS_PORTABLE && config.pageDepth === 0 && preferred !== locale && ['en','ar','fa','tr'].includes(preferred)) {
      location.replace(dirLink(`${preferred}/`));
      return;
    }
    const $ = selector => document.querySelector(selector);
    const $$ = selector => [...document.querySelectorAll(selector)];
    const on = (node, event, fn, options = {}) => node?.addEventListener(event, fn, { ...options, signal });
    // Opened straight from disk: browsers cannot resolve a folder link to its index.html, so point at the file.
    if (isFile) $$('a[href]').forEach(a => { const href = a.getAttribute('href'); if (/^(?!(?:[a-z]+:|#|\/))/i.test(href)) a.setAttribute('href', dirLink(href)); });
    const route = path => dirLink(`${up}${locale}/${path}`);
    const normalise = text => String(text).toLocaleLowerCase(locale).normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '').replace(/\u200c/g,' ').trim();

    const productById = id => products.find(p => p.id === id);
    const variantName = (product, id) => { const v = product?.variants?.find(x => x.id === id); return v ? (v.color && !v.label.includes(v.color) ? `${v.label} · ${v.color}` : v.label) : ''; };
    // Fill a form's size/option select from the chosen product; the field hides for products with no options.
    function syncVariantSelect(form, variantId = '') {
      const select = form?.querySelector('[data-variant-select]');
      if (!select) return;
      const product = productById(form.elements.namedItem('product')?.value);
      select.replaceChildren(new Option(t.variant.any, ''));
      (product?.variants || []).forEach(v => select.add(new Option(variantName(product, v.id), v.id)));
      const wrap = select.closest('.variant-field');
      if (wrap) wrap.hidden = !product?.variants?.length;
      if (variantId && product?.variants?.some(v => v.id === variantId)) select.value = variantId;
    }
    // Product page option picker: native radios; JS only mirrors the choice into the quote and WhatsApp links.
    const picker = $('[data-variant-picker]');
    if (picker) {
      const radios = [...picker.querySelectorAll('input[name="variant"]')];
      const requested = currentUrl().searchParams.get('variant');
      const preset = radios.find(r => r.value === requested);
      if (preset) preset.checked = true;
      const quote = $('[data-variant-quote]');
      const wa = $('[data-variant-whatsapp]');
      const update = () => {
        const r = radios.find(x => x.checked) || radios[0];
        if (!r) return;
        picker.querySelector('[data-variant-name]').textContent = r.dataset.label;
        picker.querySelector('[data-variant-detail]').textContent = [r.dataset.colour, r.dataset.spec, r.dataset.note].filter(Boolean).join(' · ');
        if (quote) { quote.dataset.variant = r.value; quote.setAttribute('href', quote.getAttribute('href').replace(/([?&]variant=)[^&#]*/, `$1${encodeURIComponent(r.value)}`)); }
        if (wa) wa.setAttribute('href', `${wa.getAttribute('href').split('?')[0]}?text=${encodeURIComponent(`${wa.dataset.base} · ${r.dataset.label}`)}`);
        $$('.variant-table tbody tr').forEach(tr => tr.classList.toggle('is-selected', tr.id === `option-${r.value}`));
      };
      radios.forEach(r => on(r, 'change', update));
      update();
    }

    function saveFormDraft() {
      const form = $('#contact-form');
      if (!form) return;
      const values = Object.fromEntries(new FormData(form));
      delete values.website;
      delete values['cf-turnstile-response'];
      safeStorage.set(storageKey('ks-language-draft'), JSON.stringify({ ...values, consent: $('#consent')?.checked === true, savedAt: Date.now() }), true);
    }
    function switchLanguage(code) {
      if (!['en', 'ar', 'fa', 'tr'].includes(code)) return;
      saveFormDraft();
      safeStorage.set(storageKey('ks-language'), code);
      const current = currentUrl();
      navigate(`${dirLink(`${up}${code}/${config.path}`)}${current.search}`);
    }
    on($('[data-language-selector]'), 'change', event => switchLanguage(event.target.value));
    $$('[data-locale-link]').forEach(a => on(a, 'click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      switchLanguage(a.dataset.localeLink);
    }));

    const menuButton = $('.menu-toggle');
    const mobileMenu = $('#mobile-menu');
    function closeMenu(restoreFocus = false) {
      if (!mobileMenu || mobileMenu.hidden) return;
      mobileMenu.hidden = true;
      menuButton.setAttribute('aria-expanded', 'false');
      menuButton.setAttribute('aria-label', t.nav.menu);
      if (restoreFocus) menuButton.focus();
    }
    on(menuButton, 'click', () => {
      const open = menuButton.getAttribute('aria-expanded') !== 'true';
      menuButton.setAttribute('aria-expanded', String(open));
      menuButton.setAttribute('aria-label', open ? t.nav.close : t.nav.menu);
      mobileMenu.hidden = !open;
    });
    on(document, 'click', event => { if (!event.target.closest('.site-header')) closeMenu(); });
    on(window, 'resize', () => { if (window.innerWidth > 1080) closeMenu(); });

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    // Back-to-top button: appears after one viewport of scrolling.
    const topButton = $('[data-back-to-top]');
    if (topButton) {
      const toggleTop = () => { topButton.hidden = window.scrollY < window.innerHeight * 0.8; };
      toggleTop(); on(window, 'scroll', toggleTop, { passive: true });
      on(topButton, 'click', () => window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth' }));
    }
    // Count-up stats: numbers are rendered server-side; the animation only replays them.
    const counters = $$('[data-count]');
    if (counters.length && 'IntersectionObserver' in window && !reducedMotion.matches) {
      const fmt = new Intl.NumberFormat(locale);
      const run = el => {
        const target = Number(el.dataset.count); const start = performance.now(); const duration = 900;
        const step = now => { const k = Math.min(1, (now - start) / duration); const eased = 1 - Math.pow(1 - k, 3); el.textContent = fmt.format(Math.round(target * eased)); if (k < 1) requestAnimationFrame(step); };
        requestAnimationFrame(step);
      };
      const countObserver = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { run(entry.target); countObserver.unobserve(entry.target); } }), { threshold: 0.5 });
      counters.forEach(el => { el.textContent = fmt.format(0); countObserver.observe(el); });
      signal.addEventListener('abort', () => countObserver.disconnect(), { once: true });
    }
    if ('IntersectionObserver' in window && !reducedMotion.matches) {
      observer = new IntersectionObserver(entries => entries.forEach(entry => {
        if (entry.isIntersecting) { entry.target.classList.add('is-visible'); observer.unobserve(entry.target); }
      }), { threshold: 0.07, rootMargin: '0px 0px 25px 0px' });
      $$('.reveal').forEach(el => { el.classList.add('will-reveal'); observer.observe(el); });
      on(reducedMotion, 'change', event => { if (event.matches) $$('.reveal').forEach(el => el.classList.add('is-visible')); });
    }

    // Pointer-based CSS perspective: desktop only, no animation loop while idle.
    // No WebGL dependency, touch interception, device sensor or unverified 3D product model.
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    $$('[data-depth]').forEach(surface => {
      let frame = 0;
      const reset = () => {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        surface.style.setProperty('--tilt-x', '0deg');
        surface.style.setProperty('--tilt-y', '0deg');
      };
      on(surface, 'pointermove', event => {
        if (reducedMotion.matches || !finePointer.matches || event.pointerType === 'touch') return;
        const bounds = surface.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        const x = Math.max(-.5, Math.min(.5, (event.clientX - bounds.left) / bounds.width - .5));
        const y = Math.max(-.5, Math.min(.5, (event.clientY - bounds.top) / bounds.height - .5));
        const angle = surface.dataset.depth === 'hero' ? 7 : 5;
        if (frame) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (signal.aborted || reducedMotion.matches) return;
          surface.style.setProperty('--tilt-x', `${(-y * angle).toFixed(2)}deg`);
          surface.style.setProperty('--tilt-y', `${(x * angle).toFixed(2)}deg`);
        });
      }, { passive: true });
      on(surface, 'pointerleave', reset);
      on(surface, 'pointercancel', reset);
      on(reducedMotion, 'change', reset);
      on(finePointer, 'change', reset);
      signal.addEventListener('abort', reset, { once: true });
    });

    // Native modal has focus management and Escape support, including RTL layouts.
    const photoDialog = $('.photo-dialog');
    const zoomButton = $('[data-photo-zoom]');
    on(zoomButton, 'click', () => {
      if (photoDialog && !photoDialog.open) photoDialog.showModal();
    });
    on($('[data-photo-close]'), 'click', () => photoDialog?.close());
    on(photoDialog, 'click', event => {
      const rect = photoDialog.getBoundingClientRect();
      if (event.target === photoDialog &&
          (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) photoDialog.close();
    });
    on(photoDialog, 'close', () => zoomButton?.isConnected && zoomButton.focus({ preventScroll: true }));

    const search = $('#product-search');
    let activeFilter = currentUrl().searchParams.get('category') || 'all';
    const validFilters = $$('[data-filter]').map(button => button.dataset.filter);
    if (!validFilters.includes(activeFilter)) activeFilter='all';
    function applyFilters(updateUrl = true) {
      if (!search) return;
      const query = normalise(search.value);
      let count = 0;
      $$('[data-product]').forEach(card => {
        const show = (activeFilter === 'all' || card.dataset.category === activeFilter) && normalise(card.dataset.search).includes(query);
        card.hidden = !show;
        if (show) { count++; card.classList.add('is-visible'); }
      });
      // Category sections collapse when none of their products match.
      $$('[data-category-section]').forEach(section => {
        const visible = section.querySelectorAll('[data-product]:not([hidden])').length;
        section.hidden = visible === 0;
        const counter = section.querySelector('[data-category-count]');
        if (counter) counter.textContent = visible===1 && t.variant?.oneProduct ? t.variant.oneProduct : `${new Intl.NumberFormat(locale).format(visible)} ${t.catalog.count}`;
        section.classList.add('is-visible');
      });
      $$('[data-filter]').forEach(button => {
        const selected = button.dataset.filter === activeFilter;
        button.classList.toggle('is-active', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      $('#product-count').textContent = `${new Intl.NumberFormat(locale).format(count)} ${t.catalog.count}`;
      $('.empty-state').hidden = count !== 0;
      if (updateUrl && !window.__KS_PORTABLE) {
        const next = currentUrl();
        if (activeFilter === 'all') next.searchParams.delete('category'); else next.searchParams.set('category',activeFilter);
        if (search.value.trim()) next.searchParams.set('q',search.value.trim()); else next.searchParams.delete('q');
        history.replaceState(null,'',next);
      }
    }
    if (search) {
      search.value = currentUrl().searchParams.get('q') || '';
      applyFilters(false);
      on(search,'input',()=>applyFilters());
      $$('[data-filter]').forEach(button => on(button,'click',()=>{ activeFilter=button.dataset.filter; applyFilters(); }));
      on($('[data-clear-filters]'),'click',()=>{ activeFilter='all'; search.value=''; applyFilters(); search.focus(); });
    }

    let turnstileId;
    let turnstileToken = '';
    // One validated send path for both the contact page form and the quick-quote dialog.
    function bindEnquiryForm(form, { main = false, prefix = '' } = {}) {
      if (!form) return;
      const field = key => form.elements.namedItem(key);
      const requestedProduct = currentUrl().searchParams.get('product');
      if (main && products.some(p => p.id === requestedProduct)) field('product').value = requestedProduct;
      syncVariantSelect(form, main ? currentUrl().searchParams.get('variant') || '' : '');
      on(field('product'), 'change', () => syncVariantSelect(form));
      if (main) try {
        const draft = JSON.parse(safeStorage.get(storageKey('ks-language-draft'), true) || 'null');
        if (draft && Date.now() - draft.savedAt < 30 * 60 * 1000) {
          ['name','email','organisation','phone','country','product','quantity','message'].forEach(key => {
            const field = form.elements.namedItem(key);
            if (field && typeof draft[key] === 'string') field.value = draft[key];
          });
          syncVariantSelect(form, typeof draft.variant === 'string' ? draft.variant : '');
          field('consent').checked = draft.consent === true;
        }
      } catch { /* Ignore an invalid or expired draft. */ }
      if (main) safeStorage.remove(storageKey('ks-language-draft'), true);
      const result = form.querySelector('.form-result');
      const submit = form.querySelector('.form-submit');
      submit.disabled = false; // Enabled only after JS attaches safe validation/submission handling.
      function showResult(text, success = false) {
        result.textContent = text;
        result.hidden = false;
        result.classList.toggle('success', success);
        result.focus({ preventScroll: true });
        result.scrollIntoView({ block: 'nearest', behavior: reducedMotion.matches ? 'instant' : 'smooth' });
      }
      function fieldError(key, text) {
        const field = form.elements.namedItem(key);
        field?.setAttribute('aria-invalid', text ? 'true' : 'false');
        const target = document.getElementById(`${prefix}${key}-error`);
        if (target) target.textContent = text || '';
      }
      ['name','email','country','message','consent'].forEach(key => on(form.elements.namedItem(key),'input',()=>fieldError(key,'')));
      if (main && config.contactEnabled && config.turnstileSiteKey && !window.__KS_PORTABLE) {
        const mount = () => {
          if (signal.aborted || !window.turnstile || !$('#turnstile-widget')) return;
          turnstileId = window.turnstile.render('#turnstile-widget', {
            sitekey: config.turnstileSiteKey, action:'contact',theme:'light',
            language:['en','ar','tr'].includes(locale)?locale:'auto',
            callback:token=>{turnstileToken=token;},
            'expired-callback':()=>{turnstileToken='';},
            'error-callback':()=>{turnstileToken='';}
          });
        };
        if (window.turnstile) mount(); else {
          let script = document.getElementById('turnstile-script');
          if (!script) {
            script = document.createElement('script');
            script.id='turnstile-script';
            script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
            script.async=true;
            script.addEventListener('load',mount,{once:true,signal});
            document.head.append(script);
          } else script.addEventListener('load',mount,{once:true,signal});
        }
        signal.addEventListener('abort',()=>{ if(turnstileId!==undefined) window.turnstile?.remove(turnstileId); },{once:true});
      }
      on(form,'submit',async event=>{
        event.preventDefault();
        if (submit.disabled) return;
        const values = Object.fromEntries(new FormData(form));
        const data = {
          name:String(values.name||'').trim(),email:String(values.email||'').trim(),
          organisation:String(values.organisation||'').trim(),phone:String(values.phone||'').trim(),
          country:String(values.country||''),product:String(values.product||'general'),variant:String(values.variant||''),
          quantity:String(values.quantity||'').trim(),message:String(values.message||'').trim(),
          consent:field('consent').checked,website:String(values.website||''),locale,turnstileToken
        };
        const errors = {};
        if (data.name.length < 2 || data.name.length > 100) errors.name=t.contact.nameError;
        if (data.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.email=t.contact.emailError;
        const digits=data.phone.replace(/\D/g,'');
        if (digits.length < 7 || digits.length > 15 || !/^[+\d\s().\-\/]+$/.test(data.phone)) errors.phone=t.contact.phoneError;
        const countryOption=[...field('country').options].find(o=>o.value&&o.value===data.country);
        if (!countryOption) errors.country=t.contact.countryError;
        if (data.message.length < 10 || data.message.length > 4000) errors.message=t.contact.messageError;
        if (!data.consent) errors.consent=t.contact.consentError;
        ['name','email','phone','country','message','consent'].forEach(key=>fieldError(key,errors[key]||''));
        if (Object.keys(errors).length) {
          result.hidden=false;result.textContent=t.contact.invalid;result.classList.remove('success');
          form.elements.namedItem(Object.keys(errors)[0]).focus();
          return;
        }
        const formsubmit = config.contactProvider==='formsubmit';
        const web3forms = config.contactProvider==='web3forms';
        const relay = formsubmit || web3forms;
        const product = productById(data.product);
        const productName = product?.name || t.common.general;
        const optionName = variantName(product, data.variant);
        const countryOpt = [...field('country').options].find(o=>o.value===data.country);
        const countryName = countryOpt ? (countryOpt.dataset.en && countryOpt.dataset.en!==countryOpt.text ? `${countryOpt.text} (${countryOpt.dataset.en})` : countryOpt.text) : data.country;
        // Plain-text copy of the enquiry, used for the WhatsApp / email fallback when online delivery is not possible.
        const summary = [`${t.common.enquire}: ${productName}${optionName?` (${optionName})`:''}`, data.quantity?`${t.contact.quantity}: ${data.quantity}`:'', `${t.contact.country}: ${countryName}`, '', data.message, '', `${data.name} · ${data.email}${data.phone?` · ${data.phone}`:''}${data.organisation?` · ${data.organisation}`:''}`].filter((x,i,a)=>x!==''||a[i-1]!=='').join('\n');
        const fallback = text => {
          showResult(text);
          const box = document.createElement('div'); box.className = 'form-fallback';
          const intro = document.createElement('p'); intro.textContent = t.contact.fallbackTitle; box.append(intro);
          const row = document.createElement('div'); row.className = 'button-row';
          if (config.contactWhatsapp) { const a = document.createElement('a'); a.className='button button-whatsapp button-small'; a.target='_blank'; a.rel='noopener'; a.href=`https://wa.me/${config.contactWhatsapp}?text=${encodeURIComponent(summary)}`; a.textContent=t.contact.fallbackWhatsapp; row.append(a); }
          if (config.contactEmail) { const a = document.createElement('a'); a.className='button button-secondary button-small'; a.href=`mailto:${config.contactEmail}?subject=${encodeURIComponent(`Khyber Surgical enquiry: ${productName}${optionName?` (${optionName})`:''}`)}&body=${encodeURIComponent(summary)}`; a.textContent=t.contact.fallbackEmail; row.append(a); }
          box.append(row); result.append(box);
        };
        // A page opened from disk has no web origin, which the relay rejects; the hosted site sends normally.
        if (!config.contactEnabled || location.protocol==='file:' || (!relay && window.__KS_PORTABLE)) { fallback(t.contact.previewResult); return; }
        if (!formsubmit && !turnstileToken) { showResult(t.contact.securityError); return; }
        if (data.website) { showResult(t.contact.success,true); form.reset(); return; } // Honeypot filled: pretend success, send nothing.
        submit.disabled=true;
        submit.querySelector('span').textContent=t.contact.sending;
        form.setAttribute('aria-busy','true');
        result.hidden=true;
        // Free email relays can be slow; reassure the visitor instead of looking stuck.
        const slowNote=setTimeout(()=>{ if(t.contact.stillSending) submit.querySelector('span').textContent=t.contact.stillSending; },6000);
        try {
          let body;
          const fields = {
            name:data.name, email:data.email, Organisation:data.organisation||'-', Phone:data.phone||'-',
            'Destination country':countryName, Product:productName, 'Size / option':optionName||'-', 'Product ID':data.product+(data.variant?`/${data.variant}`:''),
            'Approximate quantity':data.quantity||'-', Enquiry:data.message, Language:locale,
            'Submitted from':window.__KS_PORTABLE?'standalone preview':location.href
          };
          const subject = `Khyber Surgical enquiry: ${productName}${optionName?` (${optionName})`:''} — ${data.name}`;
          if (formsubmit) {
            // formsubmit.co AJAX endpoint: the inbox is fixed at build time; the visitor cannot change the recipient.
            body = { _subject:subject, _template:'table', _captcha:'false', _replyto:data.email, ...fields };
          } else if (web3forms) {
            // Web3Forms public access key (not a secret): it only lets this form send to the inbox it was created for.
            body = { access_key:config.contactKey, subject, from_name:'Khyber Surgical website', replyto:data.email, ...fields };
          } else body = data;
          const response = await fetch(config.contactEndpoint || '/api/contact',{
            method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body),
            signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])
          });
          const payload = await response.json().catch(()=>({}));
          const accepted = relay ? (response.ok && (payload.success===true||payload.success==='true')) : (response.ok && payload.ok===true && Boolean(payload.id));
          if (!accepted) {
            // Surface the provider's own explanation (e.g. FormSubmit's activation notice) so the problem is visible, not hidden.
            console.warn('Enquiry delivery failed', response.status, payload);
            // FormSubmit answers "This form needs Activation" until the inbox owner clicks its one-time email.
            const inactive = relay && /activat/i.test(String(payload.message||''));
            const message = inactive?t.contact.inboxPending:response.status===429?t.contact.rateError:
              payload.code==='security_check'?t.contact.securityError:
              payload.code==='not_configured'?t.contact.previewResult:t.contact.error;
            throw new Error(message);
          }
          showResult(t.contact.success,true);
          form.reset();
          if (main) safeStorage.remove(storageKey('ks-language-draft'),true);
        } catch(error) {
          if (!signal.aborted) { console.warn('Enquiry delivery error', error); fallback(error instanceof Error && [t.contact.error,t.contact.inboxPending,t.contact.rateError,t.contact.securityError,t.contact.previewResult].includes(error.message)?error.message:t.contact.error); }
        } finally {
          clearTimeout(slowNote);
          if (!signal.aborted) {
            submit.disabled=false;submit.querySelector('span').textContent=t.contact.send;
            form.removeAttribute('aria-busy');turnstileToken='';
            if(turnstileId!==undefined) window.turnstile?.reset(turnstileId);
          }
        }
      });
    }
    bindEnquiryForm($('#contact-form'), { main: true });
    bindEnquiryForm($('#quote-form'), { prefix: 'q-' });

    // Quick-quote dialog: opened from any "Request a quote" button that carries a product id.
    const quoteDialog = $('#quote-dialog');
    if (quoteDialog && typeof quoteDialog.showModal === 'function') {
      let quoteOpener = null;
      const openQuote = (productId, opener) => {
        quoteOpener = opener;
        const select = $('#q-product');
        if (select && products.some(p => p.id === productId)) select.value = productId;
        const variantId = opener?.dataset.variant || '';
        syncVariantSelect($('#quote-form'), variantId);
        const wa = quoteDialog.querySelector('[data-quote-whatsapp]');
        if (wa) { const base = wa.getAttribute('href').split('?')[0]; const product = productById(productId); const option = variantName(product, variantId); wa.setAttribute('href', product ? `${base}?text=${encodeURIComponent(`${t.common.enquire}: ${product.name}${option?` · ${option}`:''}`)}` : base); }
        quoteDialog.showModal();
        $('#q-name')?.focus({ preventScroll: true });
      };
      $$('[data-quick-quote]').forEach(button => on(button, 'click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); openQuote(button.dataset.quickQuote, button);
      }));
      on(quoteDialog.querySelector('[data-quote-close]'), 'click', () => quoteDialog.close());
      on(quoteDialog, 'click', event => { if (event.target === quoteDialog) quoteDialog.close(); });
      on(quoteDialog, 'close', () => quoteOpener?.isConnected && quoteOpener.focus({ preventScroll: true }));
    }
    // Certificate placeholders open a viewer dialog; real documents will replace the placeholder body.
    const certDialog = $('.cert-dialog');
    if (certDialog && typeof certDialog.showModal === 'function') {
      $$('[data-cert]').forEach(card => on(card, 'click', () => {
        $('#cert-dialog-title').textContent = card.querySelector('.cert-title')?.textContent || '';
        certDialog.showModal();
      }));
      on(certDialog.querySelector('[data-cert-close]'), 'click', () => certDialog.close());
      on(certDialog, 'click', event => { if (event.target === certDialog) certDialog.close(); });
    }

    const panel = $('#chat-panel');
    const launcher = $('.chat-launcher');
    const chatInput = $('#chat-input');
    const messages = $('.chat-messages');
    let lastOpener = launcher;
    let chatStarted = false;
    function addMessage(text, user = false, link) {
      const bubble = document.createElement('div');
      bubble.className=`chat-message${user?' user':''}`;
      bubble.setAttribute('dir','auto');
      bubble.textContent=text;
      if (link) {
        const a=document.createElement('a');a.href=window.__KS_PORTABLE?'#'+link.href:link.href;a.textContent=link.text;
        bubble.append(a);
      }
      messages.append(bubble);
      // Bound in-memory conversation growth. Nothing is persisted or sent to a remote AI service.
      while (messages.children.length>50) messages.firstElementChild.remove();
      messages.scrollTop=messages.scrollHeight;
    }
    function openChat(opener=launcher) {
      lastOpener=opener;panel.hidden=false;launcher.setAttribute('aria-expanded','true');
      if (!chatStarted) { addMessage(t.chat.intro);chatStarted=true; }
      chatInput.focus({preventScroll:true});
    }
    function closeChat() {
      if (panel.hidden) return;
      panel.hidden=true;launcher.setAttribute('aria-expanded','false');
      if (lastOpener?.isConnected) lastOpener.focus({preventScroll:true});
    }
    on(launcher,'click',()=>panel.hidden?openChat():closeChat());
    on($('.chat-close'),'click',closeChat);
    $$('[data-open-chat]').forEach(button=>on(button,'click',()=>openChat(button)));
    on(document,'keydown',event=>{
      if(event.key==='Escape') { if (!panel.hidden) closeChat(); else closeMenu(true); }
    });
    function reply(topic, product) {
      const link = {href:route(topic==='products'?'products/':'contact/'),text:topic==='products'?t.chat.viewProducts:t.chat.contactCta};
      if (product) {
        addMessage(`${product.short} ${t.detail?.specDesc || t.chat.answers.documents}`,false,{href:route(`products/${product.id}/`),text:t.chat.productCta});
        return;
      }
      const content = t.chat.answers[topic]||t.chat.answers.fallback;
      addMessage(content,false,topic==='medical'?undefined:link);
      if(topic==='contact' && (!config.contactEnabled||window.__KS_PORTABLE)) addMessage(t.chat.answers.preview);
    }
    const synonyms = {
      'iv-infusion-sets':['infusion','iv set','iv sets','تسريب وريدي','تسریب','تزریق وریدی','infuzyon'],
      'iv-cannulas':['cannula','قنية','قنيات','آنژیوکت','انژیوکت','kanul'],
      'syringes':['syringe','محاقن','محقنة','سرنگ','enjektor'],
      'blood-transfusion-sets':['transfusion','blood set','نقل الدم','انتقال خون','transfuzyon'],
      'measured-volume-sets':['measured','burette','volume set','محددة الحجم','حجم سنج','حجم‌سنج','hacim'],
      'three-way-connectors':['3 way','3-way','three way','stopcock','connector','ثلاثي','سه راهی','سه‌راهی','üçlü','uclu','musluk'],
      'foley-catheters':['foley','catheter','urinary','قسطرة','فولي','سوند فولی','فولی','sonda','kateter'],
      'ryles-tubes':['ryle','ryles','nasogastric','ng tube','feeding tube','أنبوب','معدي','رايل','لوله معده','رایل','nazogastrik','mide tüpü'],
      'sterile-gauze':['gauze','swab','شاش','گاز استریل','گاز','gazlı','gazli','spanç'],
      'absorbent-cotton':['cotton','wool','قطن','پنبه','pamuk'],
      'povidone-iodine':['iodine','betadine','povidone','antiseptic','بيتادين','يود','مطهر','بتادین','ید','ضدعفونی','betadin','iyot','antiseptik'],
      'nitrile-gloves':['nitrile','نتريل','نیتریل','nitril'],
      'latex-gloves':['latex glove','latex','لاتكس','لاتکس','lateks'],
      'surgical-gloves':['surgical glove','surgical','sterile glove','جراحي','جراحية','جراحی','cerrahi'],
      'hand-sanitizer':['sanitizer','sanitiser','hand rub','alcohol','معقم','ضدعفونی کننده دست','الکل','dezenfektan'],
      'handwash':['handwash','hand wash','soap','غسول','صابون','مایع دستشویی','صابون','el sabunu','sabun'],
      'phenyl':['phenyl','phenol','floor','disinfectant','فينيل','منظف أرضيات','فنیل','کف','fenol','fenil','zemin'],
      'dusting-cloths':['cloth','duster','dusting','microfibre','microfiber','قماش','منفضة','دستمال','پارچه','toz bezi','bez']
    };
    synonyms['nitrile-gloves'].push('glove','gloves','قفاز','قفازات','دستکش','eldiven');
    const keywords = {
      medical:['how to inject','how to use','insert','dosage','dose','diagnos','symptom','treat my','bleeding','pain','جرعة','كيف أستخدم','كيفية استخدام','نزيف','ألم','دوز','نحوه استفاده','درمان بیماری','نحوه تزریق','doz','nasil kullan','tedavi','agri'],
      shipping:['ship','deliver','export','iran','iraq','india','turkey','uae','بلد','شحن','توصيل','إيران','العراق','تحویل','ارسال کالا','صادرات','teslim','ihrac','kargo'],
      bulk:['bulk','price','cost','minimum','moq','order','quote','جملة','سعر','أسعار','عمده','قیمت','خرید','toplu','fiyat','siparis'],
      documents:['spec','certif','document','size','material','مواصفات','وثائق','شهادة','مدارک','مشخصات','گواهی','اندازه','ozellik','belge','sertifika','boyut'],
      contact:['contact','team','human','support','تواصل','فريق','دعم','تماس','پشتیبان','insan','iletisim','destek'],
      products:['product','catalog','range','منتج','منتجات','محصول','کاتالوگ','urun','katalog']
    };
    $$('[data-chat-topic]').forEach(button=>on(button,'click',()=>{
      addMessage(button.textContent,true);reply(button.dataset.chatTopic);chatInput.focus({preventScroll:true});
    }));
    on($('.chat-form'),'submit',event=>{
      event.preventDefault();
      const text=chatInput.value.trim();if(!text)return;
      addMessage(text,true);chatInput.value='';
      const query=normalise(text);
      const matches=terms=>terms.some(term=>query.includes(normalise(term)));
      if(matches(keywords.medical)){reply('medical');return;}
      const intent=['shipping','bulk','documents','contact'].find(key=>matches(keywords[key]));
      if(intent){reply(intent);return;}
      // Prefer the most specific match ("surgical gloves" beats the generic "gloves" synonym).
      const scored=products.map(p=>{
        const terms=[p.name,...(synonyms[p.id]||[])].map(normalise).filter(term=>term&&query.includes(term));
        return {p,score:terms.reduce((max,term)=>Math.max(max,term.length),0)};
      }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
      if(scored.length){reply('products',scored[0].p);return;}
      reply(matches(keywords.products)?'products':'fallback');
    });
  }
  document.addEventListener('ks:navigate',init);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
