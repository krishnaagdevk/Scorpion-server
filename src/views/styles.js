export const STYLES = `
:root{--bg:#f6f7fb;--card:#fff;--text:#0f172a;--muted:#64748b;--line:#e2e8f0;--brand:#6d5efc;--brand-dark:#5646e8;--ok:#16a34a;--warn:#d97706;--bad:#dc2626}
@media(prefers-color-scheme:dark){:root{--bg:#0b1020;--card:#131a2e;--text:#e5e9f5;--muted:#8d97b5;--line:#232d4a;--brand:#8b7dff;--brand-dark:#a094ff}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;overflow-x:hidden}
.wrap{max-width:560px;margin:0 auto;padding:36px 16px}
.wrap.wide{max-width:1020px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:19px;margin-bottom:24px;letter-spacing:-.01em}
.brand .tag{margin-left:auto;font-size:12px;font-weight:600;color:var(--muted);padding:3px 10px;border:1px solid var(--line);border-radius:999px;background:var(--card)}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}
.card h1,.card h2,.card h3{margin:0 0 10px}
.card h1{font-size:24px}.card h2{font-size:20px}.card h3{font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;font-weight:700}
p{margin:0 0 12px}.muted{color:var(--muted)}.small{font-size:13px}
.center{text-align:center}.icon{font-size:40px;line-height:1;margin-bottom:10px}
.pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:99px;font-size:12px;font-weight:600;background:rgba(22,163,74,.14);color:var(--ok)}
.pill::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.pill.warn{background:rgba(217,119,6,.14);color:var(--warn)}
.steps{margin:0;padding-left:20px}.steps li{margin:6px 0}
button,.btn{font:inherit;font-weight:600;padding:9px 16px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--text);cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:border-color .15s ease,background .15s ease}
button:hover,.btn:hover{border-color:var(--brand)}
button.primary,.btn.primary{background:var(--brand);border-color:var(--brand);color:#fff}
button.primary:hover,.btn.primary:hover{background:var(--brand-dark);border-color:var(--brand-dark)}
button.danger{color:var(--bad);border-color:rgba(220,38,38,.4)}
button.danger:hover{background:rgba(220,38,38,.1);border-color:var(--bad)}
.plan{display:flex;justify-content:space-between;width:100%;margin:8px 0}
button.small{padding:5px 11px;font-size:12px;border-radius:8px}
input[type=text],input[type=number],input[type=search],select{font:inherit;padding:8px 11px;border-radius:9px;border:1px solid var(--line);background:var(--bg);color:var(--text);max-width:100%}
input:focus,select:focus,textarea:focus{outline:2px solid var(--brand);outline-offset:1px}
textarea{width:100%;height:110px;resize:vertical;font:12px/1.45 ui-monospace,Consolas,monospace;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--text)}
td textarea{height:38px;min-height:38px;resize:none;padding:8px 10px;margin-top:6px;font-size:13px;font-weight:600;letter-spacing:.05em}
label{display:block;margin:10px 0}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:16px}
.tile{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px}
.tile b{display:block;font-size:26px;line-height:1.15;margin-bottom:4px}.tile span{color:var(--muted);font-size:13px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}
table{border-collapse:collapse;width:100%;font-size:13px;margin-top:10px}
td,th{border-bottom:1px solid var(--line);padding:10px 6px;text-align:left;vertical-align:top}th{color:var(--muted);font-weight:600}
td.mono{font-family:ui-monospace,Consolas,monospace;word-break:break-all}
form.inline{display:inline;margin:0}
.footer{margin-top:24px;text-align:center;color:var(--muted);font-size:12px}
@media(max-width:760px){
  .wrap{padding:20px 12px}
  .card{padding:16px;border-radius:14px}
  .cols{grid-template-columns:1fr}
  .tiles{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .tile{padding:13px}
  .tile b{font-size:22px}
  input[type=text],input[type=search],select{width:100%;margin-bottom:6px}
  table,tbody,tr,td{display:block;width:100%}
  tr{padding:10px 0;border-bottom:1px solid var(--line)}
  td{border-bottom:none;padding:3px 0}
}
`;
