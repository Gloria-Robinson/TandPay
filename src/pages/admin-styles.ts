export const tandpayAdminMark = `<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M128.005 191.173C128.448 156.208 156.93 128 192 128V64h-64c0 35.346-28.654 64-64 64v64h64zM192 256H64c-35.346 0-64-28.654-64-64V64h64V0h128c35.346 0 64 28.654 64 64v128h-64z"/></svg>`;

export const adminLoginStyles = `<style>
:root{--paper:#f5f5f5;--ink:#101211;--muted:#686d69;--lavender:#b9b1e6;--violet:#2b2644;--line:rgba(16,18,17,.13)}
*{box-sizing:border-box}
body{position:relative;isolation:isolate;margin:0;min-height:100svh;display:grid;place-items:center;overflow-x:hidden;background:var(--paper);color:var(--ink);font-family:"Avenir Next","Helvetica Neue",Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;padding:28px}
body:before{content:"";position:fixed;z-index:-2;inset:0;background:radial-gradient(circle at 14% 12%,rgba(185,177,230,.66),transparent 34%),radial-gradient(circle at 88% 88%,rgba(43,38,68,.12),transparent 30%)}
body:after{content:"";position:fixed;z-index:-1;width:460px;height:460px;left:-170px;bottom:-240px;border:1px solid rgba(16,18,17,.1);border-radius:50%;box-shadow:0 0 0 70px rgba(16,18,17,.025),0 0 0 140px rgba(16,18,17,.018)}
.card{position:relative;width:min(100%,1040px);min-height:590px;display:grid;grid-template-columns:minmax(0,1fr);align-content:center;overflow:hidden;background:#fff;border:0;border-radius:26px;padding:64px 58px 64px calc(52% + 58px);box-shadow:0 24px 80px rgba(22,18,42,.13),0 0 0 1px rgba(0,0,0,.07)}
.card:before{content:"Operations\\A console";white-space:pre;position:absolute;inset:0 52% 0 0;display:flex;align-items:flex-end;padding:58px;background:linear-gradient(145deg,rgba(185,177,230,.96),rgba(203,200,223,.94)),radial-gradient(circle at 78% 18%,#fff,transparent 27%);color:var(--ink);font-size:clamp(44px,5vw,68px);font-weight:600;line-height:.9;letter-spacing:-.065em}
.card:after{content:"Secure access for TandPay operators";position:absolute;left:58px;top:58px;width:210px;color:rgba(16,18,17,.58);font-size:13px;line-height:1.5;letter-spacing:.02em}
.brand,.card>h1,.card>.sub,.card>form{grid-column:1}
.brand{display:flex;align-items:center;gap:11px;margin-bottom:58px;color:var(--ink);font-size:20px;font-weight:650;letter-spacing:-.035em}
.brand svg{width:30px;height:30px;flex:none}
.badge{margin-left:auto;padding:6px 9px;border-radius:999px;background:var(--violet);color:#fff;font-size:9px;font-weight:650;letter-spacing:.08em}
h1{margin:0;font-size:34px;line-height:1.05;letter-spacing:-.05em;font-weight:600}
.sub{margin:11px 0 26px;color:var(--muted);font-size:14px}
label{display:block;margin:16px 0 7px;font-size:12px;font-weight:650}
input{width:100%;height:50px;padding:0 15px;border:1px solid var(--line);border-radius:12px;background:#fafafa;color:var(--ink);font:inherit;outline:none;transition-property:border-color,box-shadow,background-color;transition-duration:150ms}
input:hover{background:#fff;border-color:rgba(16,18,17,.26)}
input:focus{background:#fff;border-color:var(--violet);box-shadow:0 0 0 4px rgba(185,177,230,.38)}
button{width:100%;height:50px;margin-top:22px;border:0;border-radius:999px;background:var(--ink);color:#fff;font:inherit;font-size:14px;font-weight:650;cursor:pointer;transition-property:background-color,transform,opacity;transition-duration:150ms}
button:hover{background:#303330}button:active{transform:scale(.96)}button:disabled{cursor:wait;opacity:.62}
button:focus-visible{outline:3px solid rgba(43,38,68,.28);outline-offset:3px}
.error{min-height:22px;margin-top:10px;color:#a33b45;font-size:12px}
@media(max-width:760px){body{padding:16px}.card{min-height:auto;display:block;padding:34px 28px;border-radius:21px}.card:before,.card:after{display:none}.brand{margin-bottom:46px}.badge{margin-left:auto}h1{font-size:34px}}
@media(prefers-reduced-motion:reduce){button,input{transition-duration:0ms}}
</style>`;

export const adminDashboardStyles = `<style>
:root{--ink:#101211;--muted:#686d69;--line:rgba(16,18,17,.12);--green:#2b2644;--bg:#f5f5f5;--lavender:#b9b1e6;--violet:#2b2644;--amber:#8b5b18;--red:#a33b45}
body{background:var(--bg);color:var(--ink);font-family:"Avenir Next","Helvetica Neue",Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
.admin-shell{grid-template-columns:264px minmax(0,1fr);transition:grid-template-columns .24s cubic-bezier(.2,0,0,1)}
.admin-sidebar{padding:26px 17px;background:#101211;border-right:0;color:#fff}
.admin-brand{gap:11px;padding:0 10px 38px;color:#fff;font-size:20px;font-weight:600;letter-spacing:-.04em}
.admin-mark{width:34px;height:34px;background:var(--lavender);color:#101211;border-radius:10px;box-shadow:none}
.admin-mark svg{width:19px;height:19px}
.admin-nav-label{padding:0 12px;color:rgba(255,255,255,.4);letter-spacing:.12em}
.admin-nav{gap:5px}
.admin-nav a{min-height:52px;padding:9px 10px;border-radius:13px;color:rgba(255,255,255,.62);transition-property:background-color,color,padding,gap;transition-duration:150ms}
.admin-nav a:hover{background:rgba(255,255,255,.07);color:#fff}
.admin-nav a.active{background:var(--lavender);color:#101211;font-weight:650}
.admin-nav-icon{background:rgba(255,255,255,.07);color:currentColor;border-radius:10px;transition-property:background-color,color;transition-duration:150ms}
.admin-nav a:hover .admin-nav-icon{background:rgba(255,255,255,.1);color:#fff}
.admin-nav a.active .admin-nav-icon{background:rgba(255,255,255,.4);color:#101211}
.admin-side-foot{border-top-color:rgba(255,255,255,.12);color:rgba(255,255,255,.38);letter-spacing:.04em}
.admin-shell .wrap{align-self:start;max-width:1620px;margin:0 auto;padding:32px clamp(22px,3.2vw,52px)}
.admin-shell .head{padding:0 0 18px;border-bottom:1px solid var(--line);margin-bottom:34px}
.admin-shell .head .brand{color:var(--ink);font-weight:600;letter-spacing:-.035em}
.admin-shell .badge{background:var(--lavender);color:var(--violet);letter-spacing:.08em}
.console-kicker{color:#756da5;letter-spacing:.14em}
.admin-shell .title{color:var(--ink);font-size:38px;line-height:1;letter-spacing:-.055em;font-weight:600}
.admin-shell .intro{color:var(--muted)}
.admin-shell .metrics{gap:14px;margin:23px 0}
.admin-shell .metric,.admin-shell .panel{background:#fff;border:1px solid var(--line);border-radius:18px;box-shadow:0 10px 34px rgba(25,21,45,.04)}
.admin-shell .metric{min-height:126px;padding:18px}
.admin-shell .metric span{color:var(--muted)}
.admin-shell .metric strong{margin-top:18px;color:var(--ink);font-size:23px;font-variant-numeric:tabular-nums}
.admin-shell .metric .metric-icon{width:34px;height:34px;flex-basis:34px;border-radius:11px;background:rgba(185,177,230,.38);color:var(--violet)}
.admin-shell .panel{padding:22px;margin:16px 0}
.admin-shell .panel h2{color:var(--ink);font-size:18px;letter-spacing:-.025em}
.finance-head{padding:24px 26px 18px}.finance-head h2{font-size:18px!important}.finance-head p{color:var(--muted)}
.finance-tag{background:rgba(185,177,230,.32);color:var(--violet)}
.finance-tag.failed{background:#fff0ed;color:var(--red)}.finance-tag.pending{background:#fff5e8;color:var(--amber)}
.finance-primary{margin:0 26px 18px;padding:20px;border-color:rgba(43,38,68,.11);border-radius:14px;background:linear-gradient(120deg,rgba(185,177,230,.25),#fff)}
.finance-primary-icon{background:var(--violet);color:#fff;border-radius:12px}
.finance-breakdown{padding:0 26px 19px}.finance-stat{border-color:var(--line);border-radius:12px}.finance-note{margin-inline:26px;border-top-color:var(--line)}
.treasury-layout{padding-inline:26px}.treasury-amount{background:linear-gradient(145deg,rgba(185,177,230,.26),#fff);border-color:rgba(43,38,68,.11);border-radius:14px}.treasury-detail{background:#fafafa;border-color:var(--line);border-radius:11px}.treasury-foot{margin-inline:26px;border-top-color:var(--line)}
.admin-shell table{border-collapse:separate;border-spacing:0}.admin-shell table th{background:#f6f5f9;color:#5f5a70;border-color:rgba(16,18,17,.08)}.admin-shell table td{border-color:rgba(16,18,17,.08)}
.admin-shell .btn,.admin-shell .admin-toggle{min-height:40px;border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:999px;transition-property:background-color,color,transform,border-color;transition-duration:150ms}
.admin-shell .btn:hover,.admin-shell .admin-toggle:hover{background:var(--lavender);border-color:var(--lavender);color:var(--ink)}
.admin-shell .btn:active,.admin-shell .admin-toggle:active{transform:scale(.96)}
.admin-shell .admin-nav a:focus-visible,.admin-shell button:focus-visible{outline:3px solid rgba(43,38,68,.25);outline-offset:3px}
@media(max-width:850px){.admin-shell{grid-template-columns:218px minmax(0,1fr)}.admin-shell .title{font-size:34px}}
@media(max-width:650px){.admin-sidebar{width:274px}.admin-shell .head{align-items:flex-start;gap:14px}.admin-shell .head>div:last-child{display:flex;flex-wrap:wrap;justify-content:flex-end}.admin-shell .metrics{grid-template-columns:1fr}.admin-shell .metric{min-height:112px}.admin-shell .title{font-size:31px}}
@media(prefers-reduced-motion:reduce){.admin-shell,.admin-sidebar,.admin-nav a,.admin-nav-icon,.admin-shell .btn,.admin-shell .admin-toggle{transition-duration:0ms}}
</style>`;
