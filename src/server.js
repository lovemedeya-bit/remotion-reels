import express from "express";
import helmet from "helmet";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {Readable,Transform} from "node:stream";
import {pipeline} from "node:stream/promises";
import {createWriteStream} from "node:fs";
import {fork} from "node:child_process";
import multer from "multer";
import {z} from "zod";

const dir=path.dirname(fileURLToPath(import.meta.url));
const app=express();
const key=process.env.API_KEY;
const port=process.env.PORT||3000;
const base=process.env.RENDER_EXTERNAL_URL||`http://127.0.0.1:${port}`;
const out=process.env.OUTPUT_DIR||"/tmp/renders";
const uploads=path.join(path.dirname(out),"reel-uploads");
const MAX_VIDEO_BYTES=250*1024*1024;
await fs.mkdir(out,{recursive:true});
await fs.mkdir(uploads,{recursive:true});
const upload=multer({
  storage:multer.diskStorage({
    destination:(_,__,cb)=>cb(null,uploads),
    filename:(_,file,cb)=>cb(null,crypto.randomUUID()+path.extname(file.originalname||".mp4").slice(0,8))
  }),
  limits:{fileSize:MAX_VIDEO_BYTES,files:1},
  fileFilter:(_,file,cb)=>cb(null,/^video\/(mp4|quicktime|webm|x-matroska)$/.test(file.mimetype))
});
app.use(helmet({crossOriginResourcePolicy:{policy:"cross-origin"}}));
app.use(express.json({limit:"2mb"}));
app.get("/health",(_,r)=>r.json({ok:true,workerConnected}));
app.get("/",(_,r)=>r.json({service:"ChatGPT Remotion Reels API",ok:true}));
// Uploaded source clips are private: Remotion receives a short-lived signed URL.
function signUpload(name,expires){
  return crypto.createHmac("sha256",key).update(`${name}:${expires}`).digest("hex");
}
function uploadUrl(filePath){
  const name=path.basename(filePath);
  const expires=Math.floor(Date.now()/1000)+3600;
  return `${base}/uploads/${encodeURIComponent(name)}?expires=${expires}&sig=${signUpload(name,expires)}`;
}
app.get("/uploads/:name",(q,r)=>{
  const name=q.params.name;
  const expires=Number(q.query.expires);
  const sig=String(q.query.sig||"");
  if(!/^[0-9a-f-]{36}\.(mp4|mov|webm|mkv)$/i.test(name)||!Number.isInteger(expires)||expires<Math.floor(Date.now()/1000)||expires>Math.floor(Date.now()/1000)+3600||!/^[a-f0-9]{64}$/i.test(sig)){
    return r.sendStatus(404);
  }
  const expected=signUpload(name,expires);
  if(!crypto.timingSafeEqual(Buffer.from(sig,"hex"),Buffer.from(expected,"hex")))return r.sendStatus(404);
  r.sendFile(path.join(uploads,name),{dotfiles:"deny"},err=>{if(err&&!r.headersSent)r.sendStatus(404);});
});
app.use("/renders",express.static(out,{dotfiles:"deny",index:false,fallthrough:false}));
// server.js is in src/, while the static tools directory is at the repository root.
app.use("/tools",express.static(path.join(dir,"..","public"),{dotfiles:"deny",index:false,fallthrough:false}));
app.use((q,r,n)=>q.header("authorization")===`Bearer ${key}`&&key?n():r.status(401).json({error:"Unauthorized"}));

const jobs=new Map();
// The Free instance has a 512 MB memory ceiling. Give the bundler a little more V8 heap than the default while keeping the API process isolated.
const worker=fork(path.join(dir,"render-worker.js"),[],{stdio:["ignore","inherit","inherit","ipc"],execArgv:["--max-old-space-size=320"]});
let workerConnected=false;
worker.on("spawn",()=>{console.log("Render worker process spawned; waiting for ready signal");});
worker.on("error",error=>{workerConnected=false;console.error("Render worker process error",error);});
worker.on("disconnect",()=>{workerConnected=false;console.error("Render worker IPC disconnected");});
const activeJobs=new Set();
worker.on("message",message=>{
  if(message?.type==="ready"){workerConnected=true;console.log("Render worker readiness confirmed over IPC");return;}
  if(!message||typeof message.jobId!=="string")return;
  if(message.status==="rendering")jobs.set(message.jobId,{status:"rendering"});
  else if(message.status==="completed")jobs.set(message.jobId,{status:"completed",outputUrl:`${base}/renders/${message.jobId}.mp4`});
  else if(message.status==="failed")jobs.set(message.jobId,{status:"failed",error:String(message.error||"Render failed").slice(0,500)});
  if(message.status==="completed"||message.status==="failed")activeJobs.delete(message.jobId);
});
worker.on("exit",(code,signal)=>{
  workerConnected=false;
  for(const id of activeJobs)jobs.set(id,{status:"failed",error:`Render worker stopped (code=${code}, signal=${signal})`});
  activeJobs.clear();
  console.error("Render worker exited",code,signal);
});
function startRender(id,props,cleanupFile){
  jobs.set(id,{status:"queued"});
  activeJobs.add(id);
  if(!workerConnected){
    jobs.set(id,{status:"failed",error:"Render worker is not available"});
    activeJobs.delete(id);
    if(cleanupFile)void fs.unlink(cleanupFile).catch(()=>{});
    return;
  }
  worker.send({jobId:id,props,cleanupFile},error=>{
    if(error){jobs.set(id,{status:"failed",error:"Could not send job to render worker"});activeJobs.delete(id);}
  });
}
function queueUploadedVideo(filePath,fields,r){
  const duration=Number(fields.durationInSeconds||30);
  const start=Number(fields.startSeconds||0);
  if(!Number.isFinite(duration)||duration<1||duration>60||!Number.isFinite(start)||start<0){
    void fs.unlink(filePath).catch(()=>{});
    r.status(400).json({error:"Invalid trim values"});
    return;
  }
  const id=crypto.randomUUID();
  const src=uploadUrl(filePath);
  const props={title:String(fields.title||"").slice(0,120),clips:[{
    src,startSeconds:start,durationInSeconds:duration,caption:String(fields.caption||"").slice(0,100)
  }]};
  jobs.set(id,{status:"queued"});
  r.status(202).json({jobId:id,status:"queued",statusUrl:`${base}/v1/jobs/${id}`});
  void startRender(id,props,filePath);
}
const reelSchema=z.object({
  title:z.string().max(120).optional().default(""),
  clips:z.array(z.object({
    src:z.string().url(),
    startSeconds:z.number().min(0).optional().default(0),
    durationInSeconds:z.number().min(1).max(60).optional().default(4),
    caption:z.string().max(100).optional()
  })).min(1).max(20)
});
app.post("/v1/reels",(q,r)=>{
  const p=reelSchema.safeParse(q.body);
  if(!p.success)return r.status(400).json({error:p.error.flatten()});
  const id=crypto.randomUUID();
  jobs.set(id,{status:"queued"});
  r.status(202).json({jobId:id,status:"queued",statusUrl:`${base}/v1/jobs/${id}`});
  void startRender(id,p.data);
});
app.post("/v1/reels/upload",(q,r)=>{
  upload.single("video")(q,r,err=>{
    if(err)return r.status(400).json({error:err.code==="LIMIT_FILE_SIZE"?"Video exceeds 250 MB":err.message||"Invalid video upload"});
    if(!q.file)return r.status(400).json({error:"Attach one video file in the 'video' field (MP4, MOV, WebM or MKV)"});
    queueUploadedVideo(q.file.path,q.body,r);
  });
});

// GPT Actions pass conversation attachments as temporary OpenAI file references,
// not as multipart file bytes. Download the signed file URL before it expires.
app.post("/v1/reels/from-chatgpt-files",async(q,r)=>{
  const refs=q.body?.openaiFileIdRefs;
  if(!Array.isArray(refs)||refs.length!==1||!refs[0]||typeof refs[0]!=="object"){
    return r.status(400).json({error:"Attach exactly one video file to the message"});
  }
  const ref=refs[0];
  if(typeof ref.download_link!=="string"||typeof ref.mime_type!=="string"){
    return r.status(400).json({error:"The attached file reference is incomplete"});
  }
  const mime=ref.mime_type.toLowerCase();
  const extByMime={"video/mp4":".mp4","video/quicktime":".mov","video/webm":".webm","video/x-matroska":".mkv"};
  const ext=extByMime[mime];
  if(!ext)return r.status(400).json({error:"Unsupported video type. Use MP4, MOV, WebM or MKV"});
  let fileUrl;
  try{fileUrl=new URL(ref.download_link);}catch{return r.status(400).json({error:"Invalid temporary file URL"});}
  if(fileUrl.protocol!=="https:"||fileUrl.hostname!=="files.oaiusercontent.com"){
    return r.status(400).json({error:"Only official ChatGPT file links are accepted"});
  }
  const filePath=path.join(uploads,crypto.randomUUID()+ext);
  try{
    const response=await fetch(fileUrl,{signal:AbortSignal.timeout(180000)});
    if(!response.ok||!response.body)throw new Error(`Could not retrieve attached video (HTTP ${response.status})`);
    const finalUrl=new URL(response.url);
    if(finalUrl.protocol!=="https:"||finalUrl.hostname!=="files.oaiusercontent.com")throw new Error("Unexpected file download destination");
    const declaredSize=Number(response.headers.get("content-length")||0);
    if(declaredSize>MAX_VIDEO_BYTES)throw new Error("Video exceeds 250 MB");
    let received=0;
    const limiter=new Transform({transform(chunk,encoding,callback){
      received+=chunk.length;
      if(received>MAX_VIDEO_BYTES)return callback(new Error("Video exceeds 250 MB"));
      callback(null,chunk);
    }});
    await pipeline(Readable.fromWeb(response.body),limiter,createWriteStream(filePath,{flags:"wx"}));
    if(received===0)throw new Error("The attached video is empty");
    queueUploadedVideo(filePath,q.body,r);
  }catch(e){
    await fs.unlink(filePath).catch(()=>{});
    if(!r.headersSent)r.status(400).json({error:String(e.message||e).slice(0,300)});
  }
});
app.get("/v1/jobs/:id",(q,r)=>jobs.has(q.params.id)?r.json({jobId:q.params.id,...jobs.get(q.params.id)}):r.status(404).json({error:"Not found"}));
app.use((err,_,r,__)=>(r.status(500).json({error:"Internal server error"})));
app.listen(port,"0.0.0.0",()=>console.log("Remotion API on "+port));
