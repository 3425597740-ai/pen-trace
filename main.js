(() => {
  'use strict';
  const $ = sel => document.querySelector(sel);
  const nodes = sel => Array.from(document.querySelectorAll(sel));
  const {strokes, poses, wave} = window.TRACE;
  const video = $('#video'), poster = $('#poster'), surface = $('#tracking');
  const read = $('#position'), lens = $('#lens'), view = $('#player');
  const ctx = surface.getContext('2d');
  const words = nodes('.word'), names = ['乔','迁','快','乐'];
  const clips = strokes.map(lines => [lines[0][0][0] - .13, lines.at(-1).at(-1)[0] + .13]);
  const example = new Audio();
  example.preload = 'metadata';
  // Share a seekable copy, including on servers that ignore byte-range requests.
  const source=video.dataset.src;
  let queuedAction=null;
  function attachMedia(src) {
    video.src=src;
    example.src=src;
    if(queuedAction){const action=queuedAction;queuedAction=null;action()}
  }
  if(source.startsWith('data:')||location.protocol==='file:')attachMedia(source);
  else fetch(source).then(response=>{
    if(!response.ok)throw Error('media');
    return response.blob();
  }).then(blob=>attachMedia(URL.createObjectURL(blob)),()=>attachMedia(source));
  function whenReady(action){
    if(video.hasAttribute('src'))action();
    else{
      queuedAction=action;
      $('#all span').textContent='加载视频中';
    }
  }
  const sampleRange = $('#listenSeek'), sampleBtn = $('#listen');
  const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
  const px = n => n.toFixed(2);
  const clock = t => '0:' + String(Math.floor(t)).padStart(2,'0');
  const icon = (button,id) => button.querySelector('use').setAttribute('href','#'+id);
  let selected=-1, started=false, lensOn=true, currentFrame=0, sampleFrame=0;
  let duration=12.48, muted=false, chosenRate=1;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function jumpTo(element) {
    element.scrollIntoView({behavior:reduced.matches?'instant':'smooth',block:'start'});
  }

  // A single transform per character keeps the proportions of its recorded strokes.
  function createPaper(box,lines,index) {
    const points=lines.flat();
    const xs=points.map(pt=>pt[1]), ys=points.map(pt=>pt[2]*1.08);
    const x0=Math.min(...xs), y0=Math.min(...ys);
    const w=Math.max(...xs)-x0,h=Math.max(...ys)-y0;
    const scale=95/Math.max(w,h);
    function pos([time,x,y]) {return [time,64+(x-x0-w/2)*scale,64+(y*1.08-y0-h/2)*scale]}
    const sets=lines.map(line=>line.map(pos));
    const pathOf=pts=>pts.length ? 'M'+pts.map(pt=>px(pt[1])+' '+px(pt[2])).join(' L') : '';
    const mark=sets.map((line,i)=>{
      const alpha=index===1&&i===0?'.48':'1';
      return '<g opacity="'+alpha+'"><path d="'+pathOf(line)+'" stroke="#ced9ed"/><path class="actual" stroke="currentColor"/></g>';
    }).join('');
    box.innerHTML='<svg viewBox="0 0 128 128" fill="none" aria-hidden="true"><g stroke="#bac9df" stroke-width=".9" stroke-dasharray="3.2 3.5"><path d="M0 64H128M64 0V128"/><path opacity=".65" d="M0 0L128 128M0 128L128 0"/></g><g stroke-width="3.9" stroke-linecap="round" stroke-linejoin="round">'+mark+'</g><circle r="4.7" fill="#cf5238" stroke="#fff" stroke-width="1.5" opacity="0"/></svg>';
    const paths=Array.from(box.querySelectorAll('.actual')), tip=box.querySelector('circle');
    let previous=null;
    return function at(time) {
      const x=time<sets[0][0][0] ? -1 : time>=sets.at(-1).at(-1)[0] ? Infinity : time;
      if (previous===x) return;
      previous=x;
      let dot;
      sets.forEach((line,j)=>{
        const part=line.filter(pt=>pt[0]<=x);
        if(part.length && part.length<line.length) {
          const a=part.at(-1), b=line[part.length], k=(x-a[0])/(b[0]-a[0]);
          dot=[x,a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k]; part.push(dot);
        }
        paths[j].setAttribute('d',pathOf(part));
      });
      if(dot){tip.setAttribute('cx',dot[1]);tip.setAttribute('cy',dot[2])}
      tip.setAttribute('opacity',dot?1:0);
    };
  }
  const papers=words.map((word,j)=>createPaper(word.querySelector('.paper'),strokes[j],j));
  const inset=$('#live');
  let insetIndex=-1, drawInset;
  function liveTrace(t){
    const i=selected!==-1?selected:clips.findLastIndex(([a,b])=>t>=a&&t<b+.72);
    if(!started||i===-1){inset.hidden=true;return}
    if(i!==insetIndex){
      insetIndex=i;
      drawInset=createPaper(inset.querySelector('.paper'),strokes[i],i);
      inset.querySelector('.live-caption').textContent=names[i]+' · 估算';
    }
    inset.hidden=false;
    drawInset(t);
  }
  const drawSample=createPaper($('#sample'),strokes[1],1);
  drawSample(Infinity);

  // Positions from the 4K recording in cropped video coordinates, interpolated by time.
  function ringPoint(t) {
    if (t<poses[0][0] || t>poses.at(-1)[0]) return;
    let lo=0,hi=poses.length-1;
    while(hi-lo>1){const m=(lo+hi)>>1;if(poses[m][0]<=t)lo=m;else hi=m}
    const a=poses[lo], b=poses[hi], k=(t-a[0])/(b[0]-a[0]);
    return [a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k];
  }
  function magnify(t) {
    ctx.clearRect(0,0,1120,630);
    if(!lensOn)return;
    const point=ringPoint(t), media=started?video:poster;
    if(!point || (started?video.readyState<2:!poster.complete||!poster.naturalWidth))return;
    const [x,y]=point;
    const cx=950,cy=154,r=109;
    const theta=Math.atan2(cy-y,cx-x);
    ctx.save();
    ctx.strokeStyle='rgba(255,255,255,.97)';ctx.lineWidth=3.2;
    ctx.shadowBlur=9;ctx.shadowColor='rgba(8,19,43,.55)';
    ctx.beginPath();ctx.arc(x,y,42,0,Math.PI*2);ctx.stroke();
    ctx.beginPath();ctx.moveTo(x+42*Math.cos(theta),y+42*Math.sin(theta));ctx.lineTo(cx,cy);ctx.stroke();
    ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle='#182332';ctx.fill();
    ctx.save();ctx.clip();ctx.shadowBlur=0;
    ctx.drawImage(media,x-53,y-53,106,106,cx-r,cy-r,r*2,r*2);
    ctx.restore();ctx.lineWidth=4;ctx.stroke();ctx.shadowBlur=0;
    ctx.restore();
  }
  function setTime(t) {
    read.value=t;
    read.style.setProperty('--done',(100*t/duration)+'%');
    read.setAttribute('aria-valuetext',px(t)+' 秒');
    $('#time').textContent=clock(t);
    const active=clips.findIndex(([a,b])=>t>=a&&t<=b);
    papers.forEach((draw,i)=>{
      draw(!started||(selected!==-1&&selected!==i)?Infinity:t);
      words[i].classList.toggle('active',started&&active===i);
    });
    magnify(started?t:4.15);
    liveTrace(t);
  }
  function showVideo(){started=true;poster.hidden=true}
  function ui(){
    const playing=!video.paused&&!video.ended;
    const all=$('#all'), toggle=$('#toggle');
    icon(toggle,playing?'pause':'play');
    toggle.setAttribute('aria-label',playing?'暂停':'播放');
    icon(all,playing&&selected===-1?'pause':video.ended?'repeat':'play');
    all.querySelector('span').textContent=selected!==-1?'播放全过程':playing?'暂停回放':video.ended?'重新播放':started&&video.currentTime>.05?'继续播放':'播放全过程';
    $('#slowAll').setAttribute('aria-pressed',video.playbackRate===.5);
    $('#slowAll span').textContent=video.playbackRate===.5?'恢复原速':'半速慢放';
    $('#rate').textContent=video.playbackRate+'×';
    words.forEach((word,i)=>{
      const on=selected===i&&playing;
      icon(word,on?'pause':'play');
      word.setAttribute('aria-pressed',on);
      word.setAttribute('aria-label',(on?'暂停':'半速回放')+names[i]+'字');
    });
  }
  function problem(err){
    if(err?.name==='AbortError')return;
    $('#error').hidden=false;
  }
  function start(){
    example.pause();showVideo();
    $('#error').hidden=true;
    video.play().catch(problem);
    ui();
  }
  function playFull(){
    if(selected!==-1){selected=-1;video.currentTime=0;video.playbackRate=chosenRate;start()}
    else toggle();
  }
  function toggle(){
    if(!video.paused)video.pause();
    else{
      if(selected!==-1 && video.currentTime>=clips[selected][1]-.02)video.currentTime=clips[selected][0];
      else if(video.ended||video.currentTime>=duration-.01)video.currentTime=0;
      start();
    }
  }
  function checkClip(){
    if(selected!==-1&&video.currentTime>=clips[selected][1]&&!video.paused){
      video.pause();
      $('#status').textContent=names[selected]+'字回放结束';
    }
  }
  function tick(){
    checkClip();setTime(video.currentTime);
    if(!video.paused)currentFrame=requestAnimationFrame(tick);
  }
  video.addEventListener('loadedmetadata',()=>{
    duration=video.duration;read.max=duration;
    $('#total').textContent=clock(duration);
  });
  video.addEventListener('play',()=>{ui();cancelAnimationFrame(currentFrame);tick()});
  video.addEventListener('pause',()=>{cancelAnimationFrame(currentFrame);ui();setTime(video.currentTime)});
  video.addEventListener('ended',()=>{ui();setTime(duration)});
  video.addEventListener('ratechange',ui);
  video.addEventListener('timeupdate',()=>{checkClip();if(video.paused)setTime(video.currentTime)});
  video.addEventListener('seeked',()=>setTime(video.currentTime));
  video.addEventListener('error',problem);
  poster.addEventListener('load',()=>setTime(video.currentTime));
  read.addEventListener('input',()=>whenReady(()=>{
    showVideo();
    if(selected!==-1){selected=-1;video.playbackRate=chosenRate}
    if(!video.error)video.currentTime=read.valueAsNumber;
    setTime(read.valueAsNumber);ui();
  }));
  $('#all').onclick=()=>whenReady(playFull);
  $('#toggle').onclick=video.onclick=()=>whenReady(toggle);
  function rateChange(){
    chosenRate=video.playbackRate===.5?1:.5;
    video.playbackRate=chosenRate;ui();
  }
  $('#rate').onclick=rateChange;
  $('#slowAll').onclick=()=>whenReady(()=>{rateChange();if(video.paused)toggle()});
  $('#volume').onclick=()=>{
    muted=!muted;video.muted=muted;
    icon($('#volume'),muted?'mute':'sound');
    $('#volume').setAttribute('aria-label',muted?'开启原声':'静音');
  };
  lens.onclick=()=>{
    lensOn=!lensOn;
    lens.setAttribute('aria-pressed',lensOn);lens.querySelector('span').textContent=lensOn?'圆环特写':'显示特写';
    magnify(started?video.currentTime:4.15);
  };
  function expandFallback(){
    const max=view.classList.toggle('maximized');
    $('#full').setAttribute('aria-label',max?'退出全屏':'全屏');
  }
  $('#full').onclick=async()=>{
    if(view.classList.contains('maximized'))return expandFallback();
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else if(view.requestFullscreen)await view.requestFullscreen();
      else expandFallback();
    }catch{expandFallback()}
  };
  document.addEventListener('fullscreenchange',()=>$('#full').setAttribute('aria-label',document.fullscreenElement?'退出全屏':'全屏'));
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&view.classList.contains('maximized'))expandFallback();
    if(e.code==='Space'&&e.target===document.body&&view.getBoundingClientRect().bottom>90){e.preventDefault();whenReady(toggle)}
  });
  words.forEach((word,i)=>word.onclick=()=>whenReady(()=>{
    if(selected===i&&!video.paused){video.pause();return}
    if(selected!==i||video.currentTime>=clips[i][1]-.04||video.currentTime<clips[i][0]) {
      selected=i;video.currentTime=clips[i][0];video.playbackRate=.5;
    }
    $('#status').textContent='正在回放'+names[i]+'字';
    start();
    const top=view.getBoundingClientRect().top;
    const gap=$('header').offsetHeight+14;
    if(top<gap||view.getBoundingClientRect().bottom>innerHeight-10)jumpTo($('.player-wrapper'));
  }));
  setTime(0);ui();

  // Original audio amplitude, with the estimated contact intervals for 迁.
  const waveCanvas=$('#waveform');
  function waveDraw(){
    const width=waveCanvas.clientWidth,height=waveCanvas.clientHeight;
    const ratio=window.devicePixelRatio||1;
    waveCanvas.width=width*ratio; waveCanvas.height=height*ratio;
    const gc=waveCanvas.getContext('2d');gc.scale(ratio,ratio);
    const min=+sampleRange.min,max=+sampleRange.max;
    const seq=wave.map((v,i)=>[v,12.3733*(i+.5)/wave.length]).filter(([,t])=>t>=min&&t<=max);
    const high=Math.max(...seq.map(a=>a[0]));
    const step=width/seq.length;
    seq.forEach(([amp,t],i)=>{
      const on=strokes[1].some(line=>t>=line[0][0]&&t<=line.at(-1)[0]);
      const h=Math.max(3,amp/high*height*.92);
      gc.fillStyle=on?'#2055c7':'#a0adc1';
      gc.fillRect(i*step+(step*.15),(height-h)/2,step*.7,h);
    });
  }
  new ResizeObserver(waveDraw).observe(waveCanvas);
  function paintSample(t){
    const pct=100*(t-(+sampleRange.min))/(sampleRange.max-sampleRange.min);
    $('.needle').style.left=clamp(pct,0,100)+'%';
    sampleRange.value=t;sampleRange.setAttribute('aria-valuetext',px(t)+' 秒');
    $('#exampleTime').textContent=px(t)+' 秒';drawSample(t);
  }
  function sampleTick(){
    if(example.currentTime>=+sampleRange.max){
      example.pause();example.currentTime=+sampleRange.max;
      paintSample(+sampleRange.max);return;
    }
    paintSample(example.currentTime);
    if(!example.paused)sampleFrame=requestAnimationFrame(sampleTick);
  }
  sampleBtn.onclick=()=>whenReady(()=>{
    if(!example.paused)return example.pause();
    if(example.readyState===0&&example.error){sampleBtn.querySelector('span').textContent='原声无法播放';return}
    video.pause();
    if(example.currentTime<+sampleRange.min||example.currentTime>=+sampleRange.max-.02)example.currentTime=+sampleRange.min;
    example.play().catch(err=>{if(err.name!=='AbortError')sampleBtn.querySelector('span').textContent='原声无法播放'});
  });
  example.addEventListener('play',()=>{
    icon(sampleBtn,'pause');sampleBtn.querySelector('span').textContent='暂停原声';
    cancelAnimationFrame(sampleFrame);sampleTick();
  });
  example.addEventListener('timeupdate',()=>{if(!example.paused&&example.currentTime>=+sampleRange.max)sampleTick()});
  example.addEventListener('pause',()=>{
    cancelAnimationFrame(sampleFrame);icon(sampleBtn,'play');
    sampleBtn.querySelector('span').textContent='听「迁」的原声';
  });
  sampleRange.oninput=()=>whenReady(()=>{example.currentTime=sampleRange.valueAsNumber;paintSample(example.currentTime)});
  const size=$('#size');
  function setSize(enabled){
    document.documentElement.classList.toggle('large',enabled);
    size.setAttribute('aria-pressed',enabled);$('#sizeText').textContent=enabled?'标准字号':'大字模式';
    $('.aa span').textContent=enabled?'−':'+';
    size.setAttribute('aria-label',enabled?'恢复标准字号':'开启大字模式');
  }
  try{setSize(localStorage.getItem('ink-large')==='1')}catch{setSize(false)}
  size.onclick=()=>{
    const enabled=!document.documentElement.classList.contains('large');
    setSize(enabled);
    try{localStorage.setItem('ink-large',enabled?'1':'0')}catch{}
  };
  const links=nodes('nav a');
  function nav(){
    let index=0;
    links.forEach((link,j)=>{if($(link.hash).getBoundingClientRect().top<=$('header').offsetHeight+55)index=j});
    if(window.scrollY+innerHeight>=document.documentElement.scrollHeight-6)index=links.length-1;
    links.forEach((link,j)=>{
      if(index===j)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');
    });
  }
  window.addEventListener('scroll',nav,{passive:true});
  window.addEventListener('resize',nav);nav();

  // A planar lever example. The replay above uses the tracked footage, not this model.
  function setupLever(){
    const swing=$('#swing'),shift=$('#shift'),pen=$('#lever-pen');
    const buttons=nodes('.lever-presets button');
    const tail=$('#tail-offset'), grip=$('#grip-offset'), tip=$('#tip-offset');
    const places=[tail,grip,tip];
    const unit=18, tailLength=8, tipLength=4;
    let raf=0, pose=[swing.valueAsNumber,shift.valueAsNumber];
    function distance(n){
      const rounded=Math.round(n*10)/10;
      return rounded===0?'原位':(rounded<0?'左 ':'右 ')+Math.abs(rounded)+' cm';
    }
    function speak(n){
      const value=Math.round(n*10)/10;
      return value===0?'没有移动':(value<0?'向左':'向右')+Math.abs(value)+' 厘米';
    }
    function draw(a,h){
      pose=[a,h];
      const angle=Math.asin(a/tailLength);
      const x=250+unit*h, rise=Math.cos(angle);
      const tailY=174-tailLength*unit*rise, tipY=174+tipLength*unit*rise;
      const b=-a*tipLength/tailLength;
      pen.setAttribute('transform','translate('+x+' 174) rotate('+(angle*180/Math.PI)+')');
      const arc=(y,r,delta,endY)=>'M250 '+y+'H'+x+' A'+r+' '+r+' 0 0 '+(a>0?1:0)+' '+(x+delta*unit)+' '+endY;
      $('#tail-arc').setAttribute('d',arc(30,144,a,tailY));
      $('#tip-arc').setAttribute('d',arc(246,72,b,tipY));
      $('#hand-track').setAttribute('d','M250 174H'+x);
      const offsets=[h+a,h,h+b], ys=[tailY,174,tipY];
      places.forEach((el,i)=>{
        el.style.top=(ys[i]*100/276)+'%';
        el.querySelector('b').textContent=distance(offsets[i]);
      });
      $('#swing-value').textContent=Math.abs(a)<.05?'不摆动':distance(a);
      $('#shift-value').textContent=Math.abs(h)<.05?'不平移':distance(h);
      [swing,shift].forEach((input,i)=>{
        const size=Math.abs(pose[i]/Number(input.max))*50;
        input.style.setProperty('--from',(pose[i]<0?50-size:50)+'%');
        input.style.setProperty('--to',(pose[i]>0?50+size:50)+'%');
        input.setAttribute('aria-valuetext',speak(pose[i]));
      });
    }
    function describe(a,h){
      buttons.forEach(button=>button.setAttribute('aria-pressed',button.dataset.pose===[a,h].join(',')));
      $('#lever-status').textContent='相对起点，笔尾'+speak(h+a)+'，握笔处'+speak(h)+'，笔尖'+speak(h-a/2)+'。';
    }
    function manual(){
      cancelAnimationFrame(raf);
      const a=swing.valueAsNumber,h=shift.valueAsNumber;
      draw(a,h);describe(a,h);
    }
    swing.addEventListener('input',manual);
    shift.addEventListener('input',manual);
    buttons.forEach(button=>button.addEventListener('click',()=>{
      cancelAnimationFrame(raf);
      const [a,h]=button.dataset.pose.split(',').map(Number);
      const [a0,h0]=pose, start=performance.now();
      describe(a,h);
      function move(now){
        const t=reduced.matches?1:clamp((now-start)/480,0,1);
        const u=t*t*(3-2*t);
        const nextA=a0+(a-a0)*u,nextH=h0+(h-h0)*u;
        swing.value=nextA;shift.value=nextH;
        draw(nextA,nextH);
        if(t<1)raf=requestAnimationFrame(move);
      }
      move(start);
    }));
    manual();
  }
  setupLever();
})();
