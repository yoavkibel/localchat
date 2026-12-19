import type { Artifact } from '../../../shared/artifacts';

const CSP =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; worker-src blob:; child-src blob:";

/** Runs first inside the frame: reports errors to the parent and shims storage the sandbox forbids. */
const BOOT = `<script>(function(){
function post(m){try{parent.postMessage({__lc:1,message:String(m).slice(0,500)},'*')}catch(e){}}
window.addEventListener('error',function(e){post(e.message+(e.lineno?' (line '+e.lineno+')':''))});
window.addEventListener('unhandledrejection',function(e){post('Unhandled promise rejection: '+(e.reason&&e.reason.message||e.reason))});
var ce=console.error;console.error=function(){post([].slice.call(arguments).join(' '));ce.apply(console,arguments)};
['localStorage','sessionStorage'].forEach(function(k){try{window[k].getItem('x')}catch(e){
var d={};Object.defineProperty(window,k,{value:{getItem:function(a){return a in d?d[a]:null},setItem:function(a,b){d[a]=String(b)},removeItem:function(a){delete d[a]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}})}});
})()</script>`;

/** Build the srcdoc for the sandboxed iframe. */
export function buildSrcDoc(a: Pick<Artifact, 'kind' | 'code'>, allowNetwork: boolean): string {
  const inject = (allowNetwork ? '' : `<meta http-equiv="Content-Security-Policy" content="${CSP}">`) + BOOT;
  let doc = a.code;
  if (a.kind === 'svg') {
    doc = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{height:100%;margin:0;display:flex;align-items:center;justify-content:center}svg{max-width:100%;max-height:100%}</style></head><body>${a.code}</body></html>`;
  }
  const at = (re: RegExp): string | null => {
    const m = re.exec(doc);
    if (!m) return null;
    const i = m.index + m[0].length;
    return doc.slice(0, i) + inject + doc.slice(i);
  };
  return at(/<head[^>]*>/i) ?? at(/<html[^>]*>/i) ?? at(/<!doctype[^>]*>/i) ?? inject + doc;
}

export function downloadName(a: Pick<Artifact, 'kind' | 'title'>): string {
  const base = a.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'artifact';
  return `${base}.${a.kind}`;
}
