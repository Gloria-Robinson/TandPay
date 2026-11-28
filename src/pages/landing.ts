export const landingHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="theme-color" content="#f5f5f5" />
  <meta name="description" content="TandPay is a Tanzania-focused money management demo for moving from TZS collection to a transparent USD wallet view." />
  <title>TandPay · Your shillings, in dollar view</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Crect width='256' height='256' fill='%230b0d0c'/%3E%3Cpath transform='translate(40 40) scale(.6875)' d='M128.005 191.173C128.448 156.208 156.93 128 192 128V64h-64c0 35.346-28.654 64-64 64v64h64zM192 256H64c-35.346 0-64-28.654-64-64V64h64V0h128c35.346 0 64 28.654 64 64v128h-64z' fill='%23b9b1e6'/%3E%3C/svg%3E" />
  <style>
    :root{color-scheme:light;--paper:#f5f5f5;--ink:#101211;--muted:#686d69;--lavender:#b9b1e6;--violet:#2b2644;--line:rgba(16,18,17,.12)}
    *{box-sizing:border-box}
    html{scroll-behavior:smooth}
    body{margin:0;background:var(--paper);color:var(--ink);font-family:"Avenir Next","Helvetica Neue",Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
    a{color:inherit}
    button,a{-webkit-tap-highlight-color:transparent}
    .shell{width:min(100% - 40px,1408px);margin-inline:auto}
    .top{min-height:100svh;display:flex;flex-direction:column;position:relative;overflow:hidden}
    .nav{position:absolute;inset:0 0 auto;z-index:20;padding:22px 0}
    .nav-row{display:flex;align-items:center;justify-content:space-between;gap:24px}
    .brand{display:inline-flex;align-items:center;gap:10px;text-decoration:none;font-size:23px;font-weight:600;letter-spacing:-.04em}
    .brand-mark{width:31px;height:31px;color:var(--ink)}
    .nav-links{display:flex;align-items:center;gap:32px}
    .nav-links a{font-size:14px;font-weight:600;color:rgba(16,18,17,.64);text-decoration:none;transition-property:color;transition-duration:150ms}
    .nav-links a:hover,.nav-links a:focus-visible{color:var(--ink)}
    .nav-actions{display:flex;align-items:center;gap:10px}
    .sign-in{padding:11px 14px;text-decoration:none;font-size:14px;font-weight:600}
    .pill{display:inline-flex;min-height:48px;align-items:center;justify-content:center;gap:14px;border:0;border-radius:999px;background:#0d0f0e;color:#fff;padding:8px 9px 8px 25px;text-decoration:none;font-size:15px;font-weight:600;transition-property:background-color,transform;transition-duration:150ms;cursor:pointer}
    .pill:hover{background:#303330}.pill:active{transform:scale(.96)}
    .pill:focus-visible,.circle-link:focus-visible,.nav a:focus-visible{outline:3px solid rgba(16,18,17,.24);outline-offset:3px}
    .pill .circle{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#fff;color:#111}
    .pill svg,.circle-link svg{width:17px;height:17px;stroke-width:1.8}
    .hero{flex:1;display:flex;align-items:flex-end;padding:84px 0 20px}
    .hero-card{width:100%;min-height:calc(100svh - 104px);position:relative;overflow:hidden;border-radius:24px;background:#cbc8df;box-shadow:0 0 0 1px rgba(0,0,0,.08)}
    .hero-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:saturate(.7) contrast(.92) brightness(1.12)}
    .hero-card:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(241,240,247,.86) 0%,rgba(241,240,247,.48) 45%,rgba(241,240,247,.03) 78%),linear-gradient(0deg,rgba(31,27,55,.12),transparent 40%)}
    .hero-content{position:relative;z-index:2;min-height:calc(100svh - 104px);padding:clamp(120px,17vh,180px) clamp(28px,5vw,72px) 38px;display:flex;flex-direction:column;align-items:flex-start}
    .eyebrow{display:inline-flex;align-items:center;gap:9px;margin-bottom:22px;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase}
    .eyebrow:before{content:"";width:8px;height:8px;border-radius:50%;background:var(--violet);box-shadow:0 0 0 5px rgba(43,38,68,.12)}
    h1{max-width:760px;margin:0 0 18px;font-size:clamp(53px,7.3vw,104px);font-weight:600;line-height:.88;letter-spacing:-.065em}
    .hero-copy{max-width:520px;margin:0 0 30px;color:rgba(16,18,17,.67);font-size:clamp(16px,1.5vw,20px);line-height:1.55}
    .hero-note{margin:18px 0 0;font-size:11px;color:rgba(16,18,17,.58)}
    .rail{width:min(580px,100%);margin-top:auto;padding-top:46px;overflow:hidden;mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent)}
    .rail-label{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.12em;color:rgba(16,18,17,.46);margin:0 0 16px 24px}
    .track{display:flex;width:max-content;animation:marquee 22s linear infinite}
    .track span{margin-inline:25px;flex:none;white-space:nowrap;color:rgba(16,18,17,.58);font-size:14px;font-weight:600}
    @keyframes marquee{to{transform:translateX(-50%)}}
    .section{padding:112px 0}
    .intro-grid{display:grid;grid-template-columns:.8fr 1.2fr;gap:70px;align-items:start;margin-bottom:66px}
    .section h2{font-size:clamp(42px,5vw,70px);font-weight:600;line-height:.98;letter-spacing:-.055em;margin:0 0 30px}
    .lead{margin:0;color:rgba(16,18,17,.67);font-size:clamp(25px,3vw,42px);line-height:1.24;letter-spacing:-.025em}
    .cards{display:grid;grid-template-columns:2fr 1fr 1fr;gap:16px}
    .card{min-height:360px;border-radius:22px;padding:30px;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;position:relative;box-shadow:0 0 0 1px rgba(0,0,0,.06)}
    .card h3{position:relative;z-index:2;margin:0;white-space:pre-line;font-size:27px;line-height:1.04;letter-spacing:-.035em;font-weight:600}
    .card p{position:relative;z-index:2;margin:0;max-width:340px;font-size:15px;line-height:1.55}
    .card-image{background:url('https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260423_164207_f243351d-ed59-48ec-83a0-a5e996bdbe3c.png&w=1280&q=85') center/cover}
    .card-image:after{content:"";position:absolute;inset:0;background:linear-gradient(135deg,rgba(240,238,249,.68),transparent 70%)}
    .card-image p{color:rgba(16,18,17,.66)}
    .card-dark{background:var(--violet);color:white}.card-dark p{color:rgba(255,255,255,.62)}
    .card-lime{background:var(--lavender);color:#161812}.card-lime p{color:rgba(16,18,17,.63)}
    .stack{padding:10px 0 90px}
    .stack-grid{display:grid;grid-template-columns:1fr 3fr;gap:40px;align-items:center}
    .stack-copy{margin:0;color:rgba(16,18,17,.58);font-size:14px;line-height:1.55;max-width:220px}
    .stack-rail{overflow:hidden;mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent)}
    .stack-track{display:flex;width:max-content;animation:marquee 30s linear infinite}
    .stack-item{margin-inline:36px;display:inline-flex;align-items:center;gap:10px;white-space:nowrap;color:rgba(16,18,17,.52);font-size:16px;font-weight:600}
    .stack-item i{width:9px;height:9px;border-radius:3px;background:currentColor;transform:rotate(45deg)}
    .flow{display:grid;grid-template-columns:minmax(280px,.72fr) minmax(0,1.28fr);gap:50px;align-items:start}
    .sticky{position:sticky;top:40px;padding-top:8px}
    .kicker{margin:0 0 12px;color:rgba(16,18,17,.5);font-size:13px}
    .flow-copy{max-width:420px;color:rgba(16,18,17,.59);font-size:16px;line-height:1.65}
    .journey{min-height:720px;border-radius:30px;overflow:hidden;position:relative;background:#d4d0e6;box-shadow:0 0 0 1px rgba(0,0,0,.08)}
    .journey video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:saturate(.65) brightness(1.08)}
    .journey:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(245,244,249,.8),rgba(245,244,249,.18) 55%,rgba(28,24,48,.4))}
    .journey-content{position:relative;z-index:2;padding:clamp(30px,5vw,64px);min-height:720px;display:flex;flex-direction:column}
    .journey h3{font-size:clamp(42px,5vw,70px);line-height:.98;letter-spacing:-.055em;margin:0 0 20px;font-weight:600}
    .journey-intro{max-width:510px;margin:0;color:rgba(16,18,17,.65);font-size:16px;line-height:1.6}
    .steps{margin-top:auto;display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
    .step{padding:18px;border-radius:17px;background:rgba(255,255,255,.78);backdrop-filter:blur(14px);box-shadow:0 0 0 1px rgba(255,255,255,.38)}
    .step span{display:block;font-size:11px;color:rgba(16,18,17,.48);margin-bottom:18px}.step strong{font-size:15px;line-height:1.3}
    .disclosure{margin-top:18px;padding:16px 18px;border-radius:16px;background:#171918;color:rgba(255,255,255,.7);font-size:12px;line-height:1.55}
    .disclosure strong{color:#fff}
    .cta{padding:40px 0 80px}
    .cta-card{border-radius:28px;background:#101211;color:#fff;padding:clamp(36px,7vw,90px);display:flex;align-items:flex-end;justify-content:space-between;gap:40px}
    .cta-card h2{max-width:760px;margin:0;font-size:clamp(45px,6.5vw,86px);letter-spacing:-.06em;line-height:.94}
    .cta-card .pill{background:var(--lavender);color:#111;flex:none}.cta-card .pill:hover{background:#cbc4f2}
    footer{padding:20px 0 38px;color:rgba(16,18,17,.5);font-size:12px}
    .footer-row{display:flex;justify-content:space-between;gap:24px;align-items:center}.footer-row div:last-child{text-align:right}
    @media(max-width:900px){.nav-links{display:none}.cards{grid-template-columns:1fr 1fr}.card-image{grid-column:1/-1}.flow{grid-template-columns:1fr}.sticky{position:static}.stack-grid{grid-template-columns:1fr}.stack-copy{max-width:none}.intro-grid{grid-template-columns:1fr;gap:34px}.section{padding:86px 0}.journey{min-height:660px}.journey-content{min-height:660px}.cta-card{align-items:flex-start;flex-direction:column}}
    @media(max-width:620px){.shell{width:min(100% - 24px,1408px)}.nav{padding:16px 0}.brand{font-size:20px}.brand-mark{width:28px;height:28px}.nav-actions{gap:2px}.sign-in{padding:10px;font-size:13px}.pill{min-height:46px}.hero{padding-top:72px}.hero-card{border-radius:19px;min-height:calc(100svh - 84px)}.hero-content{min-height:calc(100svh - 84px);padding:118px 22px 26px}.hero-card:after{background:linear-gradient(90deg,rgba(241,240,247,.9),rgba(241,240,247,.36)),linear-gradient(0deg,rgba(31,27,55,.12),transparent 40%)}h1{font-size:55px}.rail{padding-top:30px}.cards{grid-template-columns:1fr}.card-image{grid-column:auto}.card{min-height:320px;padding:24px}.steps{grid-template-columns:1fr}.step{display:flex;align-items:center;justify-content:space-between;gap:20px}.step span{margin:0}.journey,.journey-content{min-height:760px}.cta-card{border-radius:22px}.footer-row{align-items:flex-start;flex-direction:column}.footer-row div:last-child{text-align:left}.nav-actions .pill{padding:8px 16px;min-height:42px;font-size:13px}.nav-actions .pill .circle{display:none}}
    @media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}.track,.stack-track{animation:none}.track span:nth-child(n+6),.stack-item:nth-child(n+6){display:none}.hero-video,.journey video{display:none}}
  </style>
</head>
<body>
  <div class="top">
    <nav class="nav" aria-label="Main navigation"><div class="shell nav-row">
      <a class="brand" href="/" aria-label="TandPay home"><svg class="brand-mark" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M128.005 191.173C128.448 156.208 156.93 128 192 128V64h-64c0 35.346-28.654 64-64 64v64h64zM192 256H64c-35.346 0-64-28.654-64-64V64h64V0h128c35.346 0 64 28.654 64 64v128h-64z"/></svg><span>TandPay</span></a>
      <div class="nav-links"><a href="#how">How it works</a><a href="#wallet">Dollar wallet</a><a href="#rails">Demo rails</a><a href="#safety">Safety</a></div>
      <div class="nav-actions"><a class="sign-in" href="/login">Sign in</a><a class="pill" href="/signup">Open wallet <span class="circle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></a></div>
    </div></nav>
    <main class="hero"><div class="shell hero-card">
      <video class="hero-video" autoplay muted loop playsinline aria-hidden="true"><source src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260423_161253_c72b1869-400f-45ed-ac0c-52f68c2ed5bd.mp4" type="video/mp4"></video>
      <div class="hero-content"><div class="eyebrow">Tanzania-focused money management</div><h1>Your shillings.<br>In dollar view.</h1><p class="hero-copy">Request a TZS deposit, see the rate and fees before you confirm, then follow the journey into a simple USD wallet balance.</p><a class="pill" href="/signup">Create an account <span class="circle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></a><p class="hero-note">Hackathon prototype · Demo balances are not bank deposits.</p>
        <div class="rail" aria-label="TandPay product capabilities"><p class="rail-label">One clear journey</p><div class="track"><span>Mobile money collection</span><span>Transparent pricing</span><span>USD wallet view</span><span>WhatsApp updates</span><span>Stellar testnet settlement</span><span>Mobile money collection</span><span>Transparent pricing</span><span>USD wallet view</span><span>WhatsApp updates</span><span>Stellar testnet settlement</span></div></div>
      </div>
    </div></main>
  </div>

  <section class="section" id="wallet"><div class="shell"><div class="intro-grid"><div><h2>Meet the TandPay wallet.</h2><a class="pill" href="/signup">Explore it <span class="circle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></a></div><p class="lead">A clearer way to understand what your Tanzanian shillings are worth in dollars—before and after every demo deposit.</p></div>
    <div class="cards"><article class="card card-image"><h3>Clarity that compounds</h3><p>See the collection amount, applied exchange rate, TandPay fee and expected dollar credit in one place.</p></article><article class="card card-dark"><h3>Dollar view,\nlocal start.</h3><p>Begin in TZS while your TandPay wallet keeps the resulting account value easy to understand in USD.</p></article><article class="card card-lime"><h3>Every step,\naccounted for.</h3><p>Track collection, conversion and Stellar testnet settlement as separate, visible stages.</p></article></div>
  </div></section>

  <section class="stack" id="rails"><div class="shell stack-grid"><p class="stack-copy">Demo rails and integrations TandPay uses or is actively evaluating.</p><div class="stack-rail"><div class="stack-track"><span class="stack-item"><i></i>Tembo Plus candidate</span><span class="stack-item"><i></i>Stellar testnet</span><span class="stack-item"><i></i>TANDUSD demo asset</span><span class="stack-item"><i></i>WhatsApp</span><span class="stack-item"><i></i>PostgreSQL ledger</span><span class="stack-item"><i></i>Tembo Plus candidate</span><span class="stack-item"><i></i>Stellar testnet</span><span class="stack-item"><i></i>TANDUSD demo asset</span><span class="stack-item"><i></i>WhatsApp</span><span class="stack-item"><i></i>PostgreSQL ledger</span></div></div></div></section>

  <section class="section" id="how"><div class="shell flow"><div class="sticky"><p class="kicker">TandPay in practice</p><h2>One deposit.<br>One clear trail.</h2><p class="flow-copy">The collection provider, TandPay ledger and Stellar settlement engine each do one job. That separation keeps the demo understandable and reconciliation-ready.</p></div><div><article class="journey"><video autoplay muted loop playsinline aria-hidden="true"><source src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260423_183428_ab5e672a-f608-4dcb-b319-f3e040f02e2d.mp4" type="video/mp4"></video><div class="journey-content"><h3>From TZS to a dollar balance.</h3><p class="journey-intro">You approve the quote. A provider confirms the TZS collection. TandPay records the rate and fees, then its independent settlement engine sends demo TANDUSD on Stellar testnet.</p><div class="steps"><div class="step"><span>01</span><strong>Review rate<br>and fees</strong></div><div class="step"><span>02</span><strong>Confirm TZS<br>collection</strong></div><div class="step"><span>03</span><strong>See USD<br>balance</strong></div></div></div></article><div class="disclosure" id="safety"><strong>Demo disclosure:</strong> The wallet displays USD for clarity. Its on-chain demo asset is TANDUSD on Stellar testnet, which has no real monetary value. Stablecoin conversion is only marked complete after network confirmation.</div></div></div></section>

  <section class="cta"><div class="shell cta-card"><h2>See your money with more clarity.</h2><a class="pill" href="/signup">Open TandPay <span class="circle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></a></div></section>
  <footer><div class="shell footer-row"><div>© 2026 TandPay · Tanzania</div><div>Hackathon prototype · Testnet only · No real monetary value</div></div></footer>
</body>
</html>`;
