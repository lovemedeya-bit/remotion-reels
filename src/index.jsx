import React from "react";
import {registerRoot,Composition} from "remotion";
import {Reel} from "./Reel.jsx";
const Root=()=> <Composition
  id="Reel"
  component={Reel}
  durationInFrames={900}
  fps={30}
  width={1080}
  height={1920}
  defaultProps={{clips:[],title:""}}
  calculateMetadata={({props})=>({
    durationInFrames:Math.max(1,props.clips.reduce((total,clip)=>total+Math.max(1,Math.round((clip.durationInSeconds||4)*30)),0))
  })}
/>;
registerRoot(Root);