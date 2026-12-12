import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {bundle} from "@remotion/bundler";
import {selectComposition,renderMedia} from "@remotion/renderer";

const dir=path.dirname(fileURLToPath(import.meta.url));
const out=process.env.OUTPUT_DIR||"/tmp/renders";
await fs.mkdir(out,{recursive:true});
console.log("Remotion render worker ready; output directory:",out);
process.send?.({type:"ready"});
let serveUrl;
const queue=[];
let running=false;

process.on("message",message=>{
  if(!message||typeof message.jobId!=="string"||!message.props)return;
  queue.push(message);
  void processQueue();
});

async function processQueue(){
  if(running)return;
  running=true;
  while(queue.length){
    const job=queue.shift();
    const {jobId,props,cleanupFile}=job;
    try{
      process.send?.({jobId,status:"rendering"});
      serveUrl??=await bundle({entryPoint:path.join(dir,"index.jsx")});
      const composition=await selectComposition({serveUrl,id:"Reel",inputProps:props});
      await renderMedia({
        composition,
        serveUrl,
        codec:"h264",
        outputLocation:path.join(out,jobId+".mp4"),
        inputProps:props,
        concurrency:1,
        // Keep peak memory within Render Free's 512 MB container limit.
        // Avoid overlapping Chromium frame rendering and FFmpeg encoding.
        disallowParallelEncoding:true,
        // OffthreadVideo otherwise defaults to a cache based on half of system RAM.
        offthreadVideoCacheSizeInBytes:32*1024*1024,
        offthreadVideoThreads:1,
        // Bound Remotion's media cache rather than sizing it from host RAM.
        mediaCacheSizeInBytes:32*1024*1024
      });
      process.send?.({jobId,status:"completed"});
    }catch(error){
      console.error("Render failed",jobId,error);
      process.send?.({jobId,status:"failed",error:String(error?.message||error).slice(0,500)});
    }finally{
      if(cleanupFile)await fs.unlink(cleanupFile).catch(()=>{});
    }
  }
  running=false;
}

