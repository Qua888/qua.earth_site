import {RED_ENTRY, RED_TRAVEL, RED_HOLE, HOME_START, RED_SECONDS} from './red-ride';
import {createRedMix} from './red-mix';
const homeUrl = '/original/assets/infinity-focused-in-a-body.m4a';
// Stream the uploaded mix to avoid keeping a full stereo decode on phones.
export const TRACK_BPM = 116;
const INTRO = 3.33;
const TOGGLE = 1.11;
// The iPhone mix has the same 3.33s envelope baked in. During a native
// scroll Safari can play media while its Web Audio graph is still suspended.
const nativeIntro = /iPhone|iPod/.test(navigator.userAgent);
const trackUrl = nativeIntro
  ? new URL('./cosmic-breath-faded.m4a', import.meta.url).href
  : new URL('./cosmic-breath.mp3', import.meta.url).href;

export function createSoundtrack(context: AudioContext) {
  const audio = new Audio(trackUrl);
  audio.preload = 'auto';
  audio.loop = true;
  let source: MediaElementAudioSourceNode | undefined;
  const envelope = context.createGain();
  const volume = context.createGain();
  const spectrum = context.createAnalyser();
  spectrum.fftSize = 2048;
  spectrum.smoothingTimeConstant = 0.65;
  const bins = new Float32Array(spectrum.frequencyBinCount);
  const binWidth = context.sampleRate / spectrum.fftSize;
  envelope.connect(volume).connect(spectrum).connect(context.destination);
  volume.gain.value = 0;
  function connectGraph() {
    if (source) return;
    source = context.createMediaElementSource(audio);
    source.connect(prepared ? homeAnalysis : envelope);
  }

  let pauseTimer: number | undefined;
  let wanted = false;
  let request = 0;
  let previousTime = 0;
  let cycles = 0;
  const bridge = createRedMix(context,volume);
  let red=false, moving=false, returning=false, prepared=false;
  let position=0, homeStarted=false;
  let prepareTimer:number|undefined;
  const homeGain=context.createGain();
  const homeAnalysis=context.createAnalyser();
  homeGain.gain.value=0;
  homeAnalysis.connect(homeGain).connect(context.destination);
  if (!nativeIntro) connectGraph();

  function prepareHome() {
    if(prepared)return;
    prepared=true;
    audio.pause();
    audio.onplaying=audio.onseeked=audio.ondurationchange=null;
    source?.disconnect();
    audio.src=homeUrl;
    audio.loop=true;
    audio.preload='auto';
    audio.load();
    if(source)source.connect(homeAnalysis);
  }

  function beginHome(){
    if(homeStarted || !wanted || !source || context.state!=='running')return;
    prepareHome();
    homeStarted=true;
    void audio.play().then(()=>{
      if(!wanted)return;
      const now=context.currentTime;
      const seconds=Math.max(.5,RED_SECONDS-bridge.time());
      homeGain.gain.cancelScheduledValues(now);
      homeGain.gain.setValueAtTime(0,now);
      for(let i=1;i<=48;i++){
        homeGain.gain.linearRampToValueAtTime(.25*Math.sin(Math.PI*i/96),now+seconds*i/48);
      }
    }).catch(()=>{homeStarted=false;});
  }

  function enterRed(){
    if(red)return;
    red=true;
    request++;
    window.clearTimeout(pauseTimer);
    if(!source && context.state==='running'){
      volume.gain.value=wanted?1:0;
      connectGraph();
    }
    if(!wanted)volume.gain.value=0;
    // Never rewind the black-hole player. Fade from its actual loop level.
    const now=context.currentTime;
    const gain=envelope.gain;
    const level=gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(level,now);
    for(let i=1;i<=48;i++){
      gain.linearRampToValueAtTime(level*Math.cos(Math.PI*i/96),now+RED_ENTRY*i/48);
    }
    bridge.play();
    prepareTimer=window.setTimeout(prepareHome,(RED_ENTRY+.12)*1000);
  }

  function holdRed(){
    if(!red||returning)return;
    moving=false;
    bridge.hold();
  }

  // A half-cosine eases both ends. Short ramps can be interrupted at any
  // time without an abrupt jump if the listener toggles mid-fade.
  function fade(gain: AudioParam, to: number, seconds: number, at = context.currentTime, from = gain.value) {
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(from, at);
    for (let step = 1; step <= 32; step++) {
      const t = step / 32;
      gain.linearRampToValueAtTime(from + (to - from) * (1 - Math.cos(t * Math.PI)) / 2, at + t * seconds);
    }
  }

  // The loop envelope and listener volume are independent. Re-anchor the
  // loop to media time on a seek, a native loop or a buffering interruption.
  function scheduleLoop() {
    if (red || nativeIntro || !Number.isFinite(audio.duration)) return;
    const now = context.currentTime;
    const time = audio.currentTime;
    const remaining = Math.max(0, audio.duration - time);
    const gain = envelope.gain;
    const looped = cycles > 0 || time + 1 < previousTime;
    gain.cancelScheduledValues(now);
    if (looped && time < INTRO) {
      fade(gain, 1, INTRO - time, now, (1 - Math.cos(time / INTRO * Math.PI)) / 2);
    } else if (remaining >= INTRO) {
      gain.setValueAtTime(1, now);
    }
    fade(gain, 0, Math.min(remaining, INTRO), now + Math.max(0, remaining - INTRO),
      remaining >= INTRO ? 1 : (1 - Math.cos(remaining / INTRO * Math.PI)) / 2);
    fade(gain, 1, INTRO, now + remaining, 0);
  }
  audio.onplaying = audio.onseeked = audio.ondurationchange = scheduleLoop;

  function band(low: number, high: number, floor: number, range: number) {
    let peak = floor;
    for (let i = Math.ceil(low / binWidth); i <= Math.floor(high / binWidth); i++) {
      peak = Math.max(peak, bins[i]);
    }
    return Math.min(1, (peak - floor) / range);
  }

  function enableAnalysis() {
    if (source || !wanted) return;
    // Switch the same playing element to the analyser without restarting.
    void context.resume().then(() => {
      if (source || !wanted || context.state !== 'running') return;
      volume.gain.value = 1;
      connectGraph();
    }).catch(() => { /* The native player can continue on its own. */ });
  }

  return {
    enableAnalysis,
    enterRed,
    entryTime(){
      return context.state==='running' ? bridge.time() : undefined;
    },
    resumeRed(at:number){
      position=at;
      moving=true;
      bridge.resume(at);
    },
    holdRed,
    redProgress(dt:number) {
      if(!moving)return position;
      if(context.state==='running'){
        if(bridge.progress()+.01<position) bridge.resume(position);
        position=Math.max(position,bridge.progress());
      }else position=Math.min(1,position+dt/RED_TRAVEL);
      return position;
    },
    finishRed(){
      returning=true;
      moving=false;
      bridge.exit();
    },
    exitTime(elapsed:number){
      const t=context.state==='running'?Math.max(0,bridge.time()-RED_HOLE):elapsed;
      if(t>=HOME_START-RED_HOLE && !homeStarted) beginHome();
      return t;
    },
    async start(mode: 'auto' | 'gesture' | 'button' | 'touch') {
      const id = ++request;
      wanted = true;
      window.clearTimeout(pauseTimer);
      if (red) {
        connectGraph();
        void context.resume().catch(()=>{});
        fade(volume.gain,1,TOGGLE);
        if (returning && homeStarted) fade(homeGain.gain,.25,TOGGLE);
        return true;
      }
      let timeout: number | undefined;
      try {
        if (audio.error) audio.load();
        if (!source && mode !== 'button') {
          if (mode === 'gesture') enableAnalysis();
          await audio.play();
          return id === request;
        }
        connectGraph();
        // Keep both calls synchronous with the gesture. On some phones
        // resume() stays pending instead of rejecting blocked autoplay.
        const play = Promise.all([context.resume(), audio.play()]);
        if (mode === 'auto') {
          await Promise.race([play, new Promise<void>((_, reject) => {
            timeout = window.setTimeout(() => {
              if (context.state !== 'running') reject(new Error('Waiting for a gesture'));
            }, 700);
          })]);
        } else await play;
        if (id !== request) return false;
        scheduleLoop();
        fade(volume.gain, 1, mode === 'button' ? TOGGLE : nativeIntro ? 0 : INTRO);
        return true;
      } catch {
        if (id === request) {
          wanted = false;
          audio.pause();
        }
        return false;
      } finally {
        window.clearTimeout(timeout);
      }
    },
    pause() {
      if (!wanted) return;
      wanted = false;
      request++;
      if (red) {
        // Keep the camera clock running while the listener fades out.
        fade(volume.gain, 0, TOGGLE);
        if(homeStarted)fade(homeGain.gain,0,TOGGLE);
        return;
      }
      if (!source) {
        // The sound button itself can authorize the graph for a soft stop.
        volume.gain.value = 1;
        connectGraph();
        void context.resume().catch(() => audio.pause());
      } else if (audio.readyState < 2 || context.state !== 'running') audio.pause();
      fade(volume.gain, 0, TOGGLE);
      pauseTimer = window.setTimeout(() => {
        audio.pause();
        void context.suspend();
      }, TOGGLE * 1000 + 30);
    },
    sample() {
      if (red || audio.paused || audio.readyState < 2 || !Number.isFinite(audio.duration) || (source && context.state !== 'running')) return null;
      const time = audio.currentTime;
      if (time + 1 < previousTime) cycles++;
      previousTime = time;
      if (source) spectrum.getFloatFrequencyData(bins);
      return {
        beat: (cycles * audio.duration + time) * TRACK_BPM / 60,
        // The final seconds of the mix are a silent tail, even though the
        // media element continues to play until the loop boundary.
        cruising: time < audio.duration - INTRO && (!source || volume.gain.value > 0.001),
        bass: source ? band(25, 145, -48, 34) : 0,
        air: source ? band(4200, 11500, -71, 33) : 0,
      };
    },
    detach() {
      request++;
      window.clearTimeout(pauseTimer);
      window.clearTimeout(prepareTimer);
      prepareHome();
      // Leave both gain curves running across the DOM replacement. The
      // home page adopts this live graph without replaying its first note.
      return {audio,context,source,gain:homeGain,analyser:homeAnalysis,
        crossfading:homeStarted,stopTail:()=>bridge.dispose()};
    },
    dispose() {
      bridge.dispose();
      window.clearTimeout(prepareTimer);
      request++;
      window.clearTimeout(pauseTimer);
      audio.onplaying = audio.onseeked = audio.ondurationchange = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      source?.disconnect();
      void context.close();
    },
  };
}
