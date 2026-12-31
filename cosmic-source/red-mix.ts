import {RED_ENTRY, RED_HOLE, RED_SECONDS, RED_TRAVEL, HOME_START, redProgressAt} from './red-ride';

const redUrl = new URL('./red-squares.mp3', import.meta.url).href;

// Decode just the short bridge. Both long tracks stream on the same authorized
// media element. The bridge overlaps each of them on the same audio clock.
export function createRedMix(context: AudioContext, output: AudioNode) {
  const load = new AbortController();
  let clip: AudioBuffer | undefined;
  let active: {source: AudioBufferSourceNode; gain: GainNode} | undefined;
  let playing = false, at = 0, origin = 0, disposed = false, exiting = false;
  const time = () => playing ? Math.min(RED_SECONDS, at + context.currentTime - origin) : at;

  function stopSource() {
    if (!active) return;
    const {source,gain} = active;
    active = undefined;
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0,now,.012);
    source.stop(now+.09);
  }

  function startSource() {
    if (!playing || !clip || active || disposed) return;
    const offset = time();
    if (offset >= clip.duration) return;
    const source = context.createBufferSource();
    source.buffer = clip;
    const gain = context.createGain();
    source.connect(gain).connect(output);
    const now = context.currentTime;
    const level = (second:number) => {
      const intro = Math.min(1,second/RED_ENTRY);
      const outro = Math.max(0,Math.min(1,(second-HOME_START)/(RED_SECONDS-HOME_START)));
      return Math.sin(intro*Math.PI/2) * Math.cos(outro*Math.PI/2);
    };
    gain.gain.setValueAtTime(0,now);
    // Two short equal-power curves. A mid-ride resume has its own soft edge.
    gain.gain.linearRampToValueAtTime(level(offset+.045),now+.045);
    for(const [begin,end] of [[0,RED_ENTRY],[HOME_START,RED_SECONDS]]){
      for(let step=0;step<=48;step++){
        const t=begin+(end-begin)*step/48;
        if(t>offset+.045) gain.gain.linearRampToValueAtTime(level(t),now+t-offset);
      }
    }
    active = {source,gain};
    source.onended=()=>{
      source.disconnect();
      gain.disconnect();
      if(active?.source===source) {
        active=undefined;
        if(exiting) clip=undefined;
      }
    };
    source.start(now,offset);
  }

  void fetch(redUrl,{signal:load.signal}).then(response=>{
    if(!response.ok) throw Error('Red realm audio unavailable');
    return response.arrayBuffer();
  }).then(bytes=>context.decodeAudioData(bytes)).then(decoded=>{
    if(disposed)return;
    clip=decoded;
    startSource();
  }).catch(()=>{ /* The visual ride can still run without audio. */ });

  function play(offset=0) {
    if(playing && Math.abs(time()-offset)<.12)return;
    stopSource();
    at=offset;
    origin=context.currentTime;
    playing=true;
    startSource();
  }
  function hold(){
    at=time();
    playing=false;
    stopSource();
  }
  return {
    time, play, hold,
    resume(progress:number){
      // Maintain the uninterrupted first pass through the portal.
      if(playing && progress===0 && time()<=RED_ENTRY+.3)return;
      play(RED_ENTRY + progress*RED_TRAVEL);
    },
    progress:()=>redProgressAt(time()),
    exit(){
      exiting=true;
      if (!playing || time()<RED_HOLE-.1) play(RED_HOLE);
    },
    dispose(){
      disposed=true;
      load.abort();
      hold();
      clip=undefined;
    },
  };
}
