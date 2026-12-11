const privateDirectory=new Set(['.git','.svn','.hg','.ssh','.aws','actuator']);
const privateFile=new Set(['.npmrc','.pypirc','.netrc','.htpasswd','.dev.vars','.git-credentials','wrangler.toml','wrangler.json','wrangler.jsonc','auth.json','postman.json','package.json','appsettings.json','env','config.js','health','health.json']);
const probeApiPrefix=/^\/api\/(?:org|alert-notifications|datasources|contents|2\.0\/mlflow)(?:\/|$)/;

export function isSensitiveFileProbe(request){
  let path=new URL(request.url).pathname;
  // Match encoded filenames as well, without inspecting query values or request bodies.
  for(let i=0;i<2;i++){
    try{const decoded=decodeURIComponent(path);if(decoded===path)break;path=decoded;}catch{break;}
  }
  const normalized=path.replaceAll('\\','/').toLowerCase();
  return probeApiPrefix.test(normalized)||normalized.split('/').some(part=>
    privateDirectory.has(part)||privateFile.has(part)||/^\.env(?:[.~]|$)/.test(part)||/^\.dev\.vars\./.test(part));
}

export function sensitiveFileNotFound(request){
  return new Response(request.method==='HEAD'?null:JSON.stringify({error:'Not found.'}),{status:404,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
