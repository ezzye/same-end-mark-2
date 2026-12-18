/** An original, local illustration. The two cameras sample the same shot in metres and seconds.
 * y=0 is the BACK of the painted goal line. A goal needs the entire ball behind it. */
type Point = [number,number,number];
const width = 960, height = 540, radius = .11;
export const kick = 2.25, bar = kick + .51, bounce = bar + .125;
export const shotLength = 4.6, replayLength = 4.8;
const unit = (x:number)=>Math.max(0,Math.min(1,x));
const smooth = (x:number)=>unit(x)**2*(3-2*unit(x));
const mix = (x:number,y:number,f:number)=>x+(y-x)*f;
const arc = (t:number,duration:number,start:number,end:number)=>mix(start,end,t/duration)+4.905*t*(duration-t);
export function ballAt(time:number):Point {
 if(time<kick)return [0,11,radius];
 if(time<bar){
  const t=time-kick,d=bar-kick;
  return [1.96*t/d,mix(11,.169,t/d),arc(t,d,radius,2.31)];
 }
 if(time<bounce){
  const t=time-bar,d=bounce-bar;
  return [1.96+3.5*t,mix(.169,-.235,t/d),arc(t,d,2.31,radius)];
 }
 const t=time-bounce;
 return [1.96+3.5*(bounce-bar)+2.25*t,-.235+3.35*t,radius+Math.max(0,7*t-4.905*t*t)];
}
export const overLine=(t:number)=>ballAt(t)[1]+radius<0;
// Slow down around the ricochet, then hold the decisive frame.
export const replayTime=(t:number)=>t<1.25?bar-.4+t*.32:Math.min(bounce,bar+(t-1.25)*.072);

type Screen = {x:number;y:number;s:number};
export function drawMatch(ctx:CanvasRenderingContext2D,time:number,side:boolean){
 // Freeze at the rebound. Keep the ball in shot while the room makes its call.
 if(!side)time=Math.min(bounce+.22,time);
 const c=ctx;
 c.save();c.scale(c.canvas.width/width,c.canvas.height/height);
 const focus=smooth((time-2.21)/.91);
 const xCamera=side?7.5:mix(-5.5,-1.9,focus);
 const yCamera=side?0:mix(24.6,11.5,focus);
 const hCamera=side?1.05:mix(3.5,2.42,focus);
 const zoom=side?mix(815,1340,smooth((time-bar)/.125)):mix(945,1140,focus);
 const tilt=side?mix(.11,-.134,smooth((time-bar)/.125)):mix(-.177,-.112,focus);
 const turn=side?-Math.PI/2:Math.atan2((focus*1.3-xCamera),yCamera-2.7);
 const sn=Math.sin(turn),cs=Math.cos(turn),st=Math.sin(tilt),ct=Math.cos(tilt);
 const p=([x,y,z]:Point):Screen=>{
  const depth=(x-xCamera)*sn+(yCamera-y)*cs,vertical=z-hCamera;
  const s=zoom/Math.max(1,depth*ct+vertical*st);
  return {x:480+((x-xCamera)*cs-(yCamera-y)*sn)*s,y:270-(vertical*ct-depth*st)*s,s};
 };
 function poly(fill:string,...pts:Point[]){
  c.fillStyle=fill;c.beginPath();
  pts.forEach((pt,i)=>{const {x,y}=p(pt);if(!i)c.moveTo(x,y);else c.lineTo(x,y)});
  c.closePath();c.fill();
 }
 function line(a:Point,b:Point,w:number,colour:string){
  const u=p(a),v=p(b);
  c.lineWidth=Math.max(.75,w*(u.s+v.s)/2);
  c.strokeStyle=colour;c.beginPath();c.moveTo(u.x,u.y);c.lineTo(v.x,v.y);c.stroke();
 }
 function disk(a:Point,r:number,colour:string,flatten=1){
  const {x,y,s}=p(a);
  c.fillStyle=colour;c.beginPath();c.ellipse(x,y,s*r,s*r*flatten,0,0,Math.PI*2);c.fill();
 }
 // A terraced end, different scarves in each row, advertising boards and a striped pitch.

 const bank=c.createLinearGradient(0,0,0,height);bank.addColorStop(0,'#162233');bank.addColorStop(1,'#435262');
 c.fillStyle=bank;c.fillRect(0,0,width,height);
 const edge=side?p([-19,0,0]).y:p([0,-9,0]).y;
 const colours=['#463847','#ffd8ab','#9f4c42','#ffe8d1','#142334','#d45039','#ff7055','#373751','#23304b'];
 for(let row=0;row<22;row++){
  const y=edge-row*16-42;
  if(y< -18)break;
  for(let i=-1;i<82;i++){
   const n=((i+3)*9767+(row+1)*17333+(i+row+2)**3*313)%3217,x=i*12+row%2*6;
   const dy=y+Math.sin(time*4+n)*((time>bar)?4:1.6);
   c.fillStyle=colours[n%9];c.fillRect(x,dy,10,11);
   c.fillStyle=n%3?'#efb492':'#966047';c.fillRect(x+2,dy-6,6,6);
   if(n%12===1){c.fillStyle=n%2?'#ff7852':'#efdfda';c.fillRect(x-4,dy-9,17,3)}
  }
  if(row%7===5){c.fillStyle='#0b1422ba';c.fillRect(0,y-11,width,9)}
 }
 const shade=c.createLinearGradient(0,0,0,edge);
 shade.addColorStop(0,'#0e102278');shade.addColorStop(1,'#1f172355');
 c.fillStyle=shade;c.fillRect(0,0,width,edge);
 c.fillStyle='#1b1a27';c.fillRect(0,edge-38,width,39);
 c.textAlign='center';c.font='900 22px system-ui,sans-serif';
 for(let i=0;i<6;i++){c.fillStyle=i%2?'#fff5e7':'#ff775a';c.fillText(i%2?'same end':'◆ ◆ ◆',i*196-35+focus*40,edge-11)}
 const turf=c.createLinearGradient(0,Math.max(0,edge),0,height);turf.addColorStop(0,'#247451');turf.addColorStop(.65,'#55a664');turf.addColorStop(1,'#499453');
 c.fillStyle=turf;c.fillRect(0,edge,width,height);
 c.save();c.beginPath();c.rect(0,edge,width,height);c.clip();
 for(let i=-5;i<9;i+=2){
  if(side)poly('#173f3321',[i*3,-5,0],[i*3+3,-5,0],[i*3+3,6,0],[i*3,6,0]);
  else if(i*3<yCamera)poly('#153d3624',[-18,i*3,0],[18,i*3,0],[18,i*3+3,0],[-18,i*3+3,0]);
 }
 const chalk='#fffcde';
 poly(chalk,[-17,0,0],[side?6:17,0,0],[side?6:17,.12,0],[-17,.12,0]);
 if(!side){
  poly(chalk,[-9.16,5.5,0],[9.16,5.5,0],[9.16,5.61,0],[-9.16,5.61,0]);
  for(const x of [-9.16,9.16])line([x,0,0],[x,5.5,0],.10,chalk);
  disk([0,11,0],.12,chalk,.35);
 }
 c.restore();
 c.lineCap='round';
 const net='#effffb69';
 for(let i=0;i<=44;i++){
  const x=-3.72+i*7.44/44;
  line([x,-1.9,0],[x,-1.05,2.44],.012,net);
  line([x,-1.05,2.44],[x,.06,2.44],.012,net);
 }
 for(let i=0;i<=15;i++){
  const z=i/15*2.44,y=-1.9+i/15*.85;
  line([-3.72,y,z],[3.72,y,z],.012,net);
  for(const x of [-3.72,3.72])if(!side||x<0)line([x,y,z],[x,.06,z],.012,net);
 }
 for(const x of [-3.72,3.72])if(!side||x<0){
  line([x,.06,0],[x,.06,2.44],.12,'#ddede7');line([x-.014,.064,0],[x-.014,.064,2.44],.04,'white');
 }
 line([-3.72,.06,2.44],[3.72,.06,2.44],.12,'#fcffef');
 // Articulated figures. The keeper springs from the line as the kicker plants the standing foot.
 function player(base:Point,keeper:boolean){
  const dive=keeper?smooth((time-kick-.085)/.56):0;
  const landing=keeper?smooth((time-bar)/.49):0;
  const angle=-dive*1.49;
  const frame=(x:number,y:number,z:number):Point=>[
   base[0]+x*Math.cos(angle)-(z-.85)*Math.sin(angle),
   base[1]+y,base[2]+.85+x*Math.sin(angle)+(z-.85)*Math.cos(angle)];
  const kit=keeper?'#ffbf30':'#ed3f32',shorts=keeper?'#392d49':'#f9eedc',skin=keeper?'#f0b78c':'#924729';
  const running=unit((kick-time)/.2),swing=Math.sin((time-kick)*10)*running;
  const strike=Math.sin(Math.PI*unit((time-kick+.17)/.42));
  const lean=keeper?0:Math.sin(Math.PI*unit((time-kick+.33)/.82));
  const shadow=p([base[0],base[1],0]);
  c.fillStyle='#14243159';c.beginPath();c.ellipse(shadow.x,shadow.y,.46*shadow.s,.084*shadow.s,0,0,Math.PI*2);c.fill();
  for(const sign of [-1,1]){
   const leg=keeper?sign*.18*(1-dive):sign*.42*swing;
   const extend=(!keeper&&sign===1)?strike:0;
   const hip=frame(.106*sign,0,.92),knee=frame(.135*sign,leg*.52-.17*extend-.05,.53+.17*extend);
   const foot=frame(sign*(keeper?.27:.125),leg-.53*extend,.091+.11*Math.abs(leg)+extend*Math.max(0,time-kick)*1.65);
   line(hip,knee,.205,skin);line(hip,frame(.13*sign,leg*.27-.09*extend,.69+.08*extend),.25,shorts);
   line(knee,foot,.146,keeper?'#2c2735':kit);
   line(foot,[foot[0],foot[1]+(keeper?.15:-.15),foot[2]],.12,'#1a1a29');
   const shoulder=frame(.205*sign,-lean*.14,1.4);
   const elbow=frame(sign*(.37+.12*lean),-leg*.55,keeper?1.28+.34*dive:1.13+.19*lean);
   const glove=frame(sign*(.55+.2*lean),-leg,keeper?1.07+.75*dive-.09*landing:1.02+.27*lean);
   line(shoulder,elbow,.144,kit);line(elbow,glove,.118,keeper?kit:skin);disk(glove,keeper?.102:.068,keeper?'#edfffc':skin);
  }
  line(frame(0,0,1),frame(0,-lean*.14,1.37),.425,kit);
  line(frame(-.16,0,.916),frame(.16,0,.916),.19,shorts);
  const head=frame(0,-lean*.18,1.693);
  disk(head,.151,skin,1.13);disk(frame(0,-lean*.18,1.774),.153,'#271e24',keeper?.55:.84);
  if(!keeper){
   const badge=p(frame(0,.17-lean*.13,1.13));
   c.fillStyle=chalk;c.font='900 '+Math.round(.32*badge.s)+'px system-ui';c.fillText('9',badge.x,badge.y);
  }
 }
 const dive=smooth((time-kick-.09)/.67);
 if(!side)player([dive*1.24,.26+.52*dive,.67*Math.sin(dive*2.8)-.78*smooth((time-bar)/.47)],true);
 const ball=ballAt(time),[x,y,z]=ball;
 disk([x,y,0],.13+.02*z,'#22352677',.34);
 disk(ball,radius+.009,'#12131e');disk(ball,radius,'#fffef3');
 const projected=p(ball),r=radius*projected.s;
 c.save();c.translate(projected.x,projected.y);c.rotate((time>kick?time-kick:0)*13);
 for(let n=0;n<6;n++){
  c.rotate(Math.PI*2/5);c.beginPath();c.fillStyle='#242635';
  for(let j=0;j<5;j++)c.lineTo((Math.cos(j*2*Math.PI/5)*.295+(n===5?0:.83))*r,Math.sin(j*2*Math.PI/5)*.295*r);
  c.closePath();c.fill();
 }
 c.restore();
 if(!side){
  const run=unit((time-.4)/1.85),follow=smooth((time-kick)/.65);
  player([mix(-2.85,-.22,run)+.43*follow,mix(15.18,11.5,run)-1.43*follow,.035*Math.sin(time*20)*run],false);
 }
 c.restore();
}
