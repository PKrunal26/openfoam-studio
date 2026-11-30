/** Audit-only controlled prerequisites. No host command, Docker API, install or AI call is executed. */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { runHealthChecks, repairHealthChecks } from '../../../../core/health.js'
import { DEFAULT_MODEL, MODEL_OPTIONS, PROVIDER_LABELS } from '../../../../core/setup/appConfig.js'
import type { LLMProvider } from '../../../../core/setup/appConfig.js'
import type Docker from 'dockerode'
const root = process.cwd()
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-dependency-audit-'))
fs.writeFileSync(path.join('/private/tmp', 'ofs-dependency-audit-path.json'), JSON.stringify({data}))
const control = path.join(data, 'scenario.json')
const evidence = path.join(data, 'events.jsonl')
fs.writeFileSync(control, JSON.stringify({scenario:'docker-missing'}))
let current = '', dockerReady = false, imageReady = false
let provider: LLMProvider = 'codex-cli'
let attempts = 0
function record(event: Record<string,unknown>) { fs.appendFileSync(evidence, JSON.stringify({at:new Date().toISOString(),scenario:current,...event})+'\n') }
function scenario() {
  const next = JSON.parse(fs.readFileSync(control,'utf8')).scenario as string
  if(next !== current) {
    current=next;dockerReady=!next.startsWith('docker-');imageReady=next.startsWith('cli-')||next==='all-ready';attempts=0
    provider=next==='cli-claude-missing'?'claude-cli':'codex-cli'
    record({type:'scenario'})
  }
  return current
}
const fakeDocker = {ping:async()=>{if(!dockerReady)throw Error('Controlled unavailable daemon');return 'OK'},listImages:async()=>imageReady?[{Id:'controlled-audit-image'}]:[]} as unknown as Docker
async function health(){const s=scenario();return runHealthChecks(fakeDocker,{config:{llmProvider:provider},hasCodexCli:()=>!s.endsWith('missing')||!s.startsWith('cli-'),hasClaudeCli:()=>s!=='cli-claude-missing',hasAuth:()=>s==='all-ready'||(s.startsWith('image-'))})}
function pause(ms:number,signal?:AbortSignal){return new Promise<void>((resolve,reject)=>{signal?.throwIfAborted();const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve()},ms);const abort=()=>{clearTimeout(timer);reject(Error('Controlled setup cancelled'))};signal?.addEventListener('abort',abort,{once:true})})}
function json(res:http.ServerResponse,value:unknown){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value))}
const server=http.createServer(async(req,res)=>{
  try {
    const url=new URL(req.url??'/', 'http://127.0.0.1:63841')
    if(url.pathname==='/health'){json(res,await health());return}
    if(url.pathname==='/api/session'){json(res,{token:'controlled-onboarding-audit-only'});return}
    if(url.pathname==='/api/projects'){json(res,[]);return}
    if(url.pathname==='/settings'&&req.method==='GET'){
      scenario();json(res,{provider,model:DEFAULT_MODEL[provider],customBaseURL:'',hasAuth:false,hasKeys:{},providers:Object.keys(PROVIDER_LABELS).map(id=>({id,label:PROVIDER_LABELS[id as LLMProvider],defaultModel:DEFAULT_MODEL[id as LLMProvider],models:MODEL_OPTIONS[id as LLMProvider]??[]}))});return
    }
    if(url.pathname==='/settings'&&req.method==='POST'){
      let body='';for await(const chunk of req)body+=chunk;const parsed=JSON.parse(body);if(parsed.provider in PROVIDER_LABELS)provider=parsed.provider;record({type:'settings',provider});json(res,{ok:true,hasAuth:false});return
    }
    if(url.pathname==='/health/fix/stream'&&req.method==='POST'){
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'})
      res.flushHeaders()
      const controller=new AbortController()
      const disconnected=()=>{if(!res.writableEnded){controller.abort();record({type:'client-cancel'})}}
      res.on('close',disconnected)
      const send=(value:unknown)=>{if(!res.destroyed)res.write('data: '+JSON.stringify(value)+'\n\n')}
      try {
        attempts++
        const result=await repairHealthChecks(fakeDocker,{
          platform:'darwin',signal:controller.signal,checkHealth:health,waitForDocker:async()=>current!=='docker-timeout',
          runCommand:async(id,onLine,options)=>{
            record({type:'planned-command',id,attempt:attempts})
            const line=(value:string)=>{send({type:'line',commandId:id,line:value});onLine?.(value)}
            if(id==='start_docker_desktop_darwin'){
              if(current==='docker-missing'){line('The application named Docker could not be found.');return {exitCode:1,stdout:'',stderr:'The application named Docker could not be found.'}}
              line('Opening Docker Desktop…')
              await pause(500,options?.signal)
              if(current!=='docker-timeout')dockerReady=true
              return {exitCode:0,stdout:'',stderr:''}
            }
            if(id==='pull_openfoam_source_image'){
              if(current==='image-spawn-error')throw Error('spawn docker ENOENT')
              line('13: Pulling from microfluidica/openfoam')
              const rounds=current==='image-cancel'||current==='docker-starts'?100:3
              for(let i=0;i<rounds;i++){line('layer-'+(i+1)+': Downloading [====>     ]');await pause(250,options?.signal)}
              if(current==='image-failure'||current==='image-retry'&&attempts===1){line('Error response from daemon: no space left on device');return {exitCode:1,stdout:'',stderr:'no space left on device'}}
              imageReady=true;line('Status: Downloaded newer image for microfluidica/openfoam:13');return {exitCode:0,stdout:'',stderr:''}
            }
            throw Error('Unexpected audit command')
          }
        })
        record({type:'repair-result',result});send({type:'done',result})
      }catch(error){record({type:'repair-error',message:String(error)})}finally{res.off('close',disconnected);res.end()}
      return
    }
    if(req.method!=='GET'){res.writeHead(405);res.end('Audit-only surface');return}
    const base=path.join(root,'renderer','dist')
    const file=url.pathname==='/'?path.join(base,'index.html'):path.resolve(base,'.'+url.pathname)
    if(!file.startsWith(base+path.sep)){res.writeHead(403);res.end();return}
    const content=fs.readFileSync(file)
    const mime:Record<string,string>={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'}
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]??'application/octet-stream','Cache-Control':'no-store'});res.end(content)
  }catch(error){if(!res.headersSent){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:String(error)}))}else res.end()}
})
server.listen(63841,'127.0.0.1',()=>console.log(JSON.stringify({url:'http://127.0.0.1:63841/',data,control,evidence,mode:'controlled fixtures; actual health/repair core and unmodified renderer'})))
process.once('SIGTERM',()=>server.close(()=>process.exit(0)))
process.once('SIGINT',()=>server.close(()=>process.exit(0)))
