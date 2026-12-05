import express from "express";
import helmet from "helmet";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import multer from "multer";
import {z} from "zod";
import {bundle} from "@remotion/bundler";
import {selectComposition,renderMedia} from "@remotion/renderer";

const dir=path.dirname(fileURLToPath(import.meta.url));
const app=express();
const key=process.env.API_KEY;
const port=process.env.PORT||3000;
const out=process.env.OUTPUT_DIR||"/tmp/renders";
const uploads=path.join(out,"uploads");
await fs.mkdir(out,{recursive:true});
await fs.mkdir(uploads,{recursive:true});
const upload=multer({
  storage:multer.diskStorage({
    destination:(_,__,cb)=>cb(null,uploads),
    filename:(_,file,cb)=>cb(null,crypto.randomUUID()+path.extname(file.originalname||".mp4").slice(0,8))
  }),
  limits:{fileSize:250*1024*1024,files:1},
  fileFilter:(_,file,cb)=>cb(null,/^video\/(mp4|quicktime|webm|x-matroska)$/.test(file.mimetype))
});
app.use(helmet());
app.use(express.json({limit:"2mb"}));
app.get("/health",(_,r)=>r.json({ok:true}));
app.get("/",(_,r)=>r.json({service:"ChatGPT Remotion Reels API",ok:true}));
// Media files use unguessable UUID filenames and must be fetchable by Remotion's renderer.
app.use("/uploads",express.static(uploads,{dotfiles:"deny",index:false,fallthrough:false}));
app.use("/renders",express.static(out,{dotfiles:"deny",index:false,fallthrough:false}));
app.use((q,r,n)=>q.header("authorization")===`Bearer ${key}`&&key?n():r.status(401).json({error:"Unauthorized"}));

const jobs=new Map();
let serve;
async function startRender(id,props,cleanupFile){
  jobs.set(id,{status:"rendering"});
  try{
    serve??=await bundle({entryPoint:path.join(dir,"index.jsx")});
    const comp=await selectComposition({serveUrl:serve,id:"Reel",inputProps:props});
    const file=path.join(out,id+".mp4");
    await renderMedia({composition:comp,serveUrl:serve,codec:"h264",outputLocation:file,inputProps:props,concurrency:1});
    jobs.set(id,{status:"completed",outputUrl:`/renders/${id}.mp4`});
  }catch(e){
    jobs.set(id,{status:"failed",error:String(e.message||e).slice(0,500)});
  }finally{
    if(cleanupFile) await fs.unlink(cleanupFile).catch(()=>{});
  }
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
  r.status(202).json({jobId:id,status:"queued",statusUrl:`/v1/jobs/${id}`});
  void startRender(id,p.data);
});
app.post("/v1/reels/upload",(q,r)=>{
  upload.single("video")(q,r,err=>{
    if(err)return r.status(400).json({error:err.code==="LIMIT_FILE_SIZE"?"Video exceeds 250 MB":err.message||"Invalid video upload"});
    if(!q.file)return r.status(400).json({error:"Attach one video file in the 'video' field (MP4, MOV, WebM or MKV)"});
    const duration=Number(q.body.durationInSeconds||30);
    const start=Number(q.body.startSeconds||0);
    if(!Number.isFinite(duration)||duration<1||duration>60||!Number.isFinite(start)||start<0){
      void fs.unlink(q.file.path).catch(()=>{});
      return r.status(400).json({error:"Invalid trim values"});
    }
    const id=crypto.randomUUID();
    const base=process.env.RENDER_EXTERNAL_URL||`http://127.0.0.1:${port}`;
    const src=`${base}/uploads/${path.basename(q.file.path)}`;
    const props={title:String(q.body.title||"").slice(0,120),clips:[{
      src,startSeconds:start,durationInSeconds:duration,caption:String(q.body.caption||"").slice(0,100)
    }]};
    jobs.set(id,{status:"queued"});
    r.status(202).json({jobId:id,status:"queued",statusUrl:`/v1/jobs/${id}`});
    void startRender(id,props,q.file.path);
  });
});
app.get("/v1/jobs/:id",(q,r)=>jobs.has(q.params.id)?r.json({jobId:q.params.id,...jobs.get(q.params.id)}):r.status(404).json({error:"Not found"}));
app.use((err,_,r,__)=>(r.status(500).json({error:"Internal server error"})));
app.listen(port,"0.0.0.0",()=>console.log("Remotion API on "+port));