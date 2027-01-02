'use strict';
// Two OEM-inspired horizontal telemetry gauges only. Transparent background
// lets the factory cluster remain the frame; no branding, header, cards,
// decorative text, source captions, speedometer, or other content.
const ROOM={x:850,y:235,w:540,h:380};
const TILES=[{x:17,y:54,w:506,h:124},{x:17,y:201,w:506,h:124}];
const WHITE='#f3f4f7', MUTED='#9da6b1', TRACK='#202730', EDGE='#79818d';
function text(cv,s,x,y,size,c,opts){return cv.text(String(s),x,y,size,c,Object.assign({literal:true},opts||{}));}
function makeView(Canvas){
    function tile(index,value,source){
        const r=TILES[index],cv=new Canvas(r.w,r.h).clear([0,0,0,0]);
        const max=index===0?25:400, steps=index===0?5:4, tickN=index===0?10:8;
        const valid=typeof value==='number'&&Number.isFinite(value)&&value>=0;
        const frac=valid?Math.min(1,value/max):0;
        const x=9,y=55,w=488,h=26;
        // OEM readability: label, actual reading, and units. A tilde is the
        // only distinction on estimated horsepower; no source text overhead.
        text(cv,index===0?'BOOST':'POWER',x,35,25,WHITE,{font:'bold',spacing:1});
        const unit=index===0?'psi':'hp';
        const vstr=valid?(index===0?value.toFixed(1):(source==='EST. CRANK'?'~':'')+Math.round(value)):'--';
        text(cv,unit,x+w,35,20,MUTED,{align:'right'});
        const unitW=cv.textWidth(unit,20,{literal:true});
        text(cv,vstr,x+w-unitW-10,35,39,WHITE,{font:'num',align:'right'});
        // Compact framed rail, dark reserve, restrained BMW blue fill,
        // white tick marks, and a thin red current-value pointer.
        cv.roundRect(x,y,w,h,3,TRACK);
        if(valid&&frac>0)cv.gradientRect(x+2,y+2,(w-4)*frac,h-4,[[0,'#22496c'],[1,'#42a5e5']]);
        cv.strokeRoundRect(x,y,w,h,3,1.4,EDGE);
        for(let i=0;i<=tickN;i++){
            const px=x+2+(w-4)*i/tickN;
            cv.line(px,y+(i%2===0?6:12),px,y+h-2,i%2===0?1.5:1,'#9aa4b2');
        }
        if(valid){
            const px=x+2+frac*(w-4);
            cv.line(px,y+2,px,y+h-2,3,'#ef3954');
        }
        for(let i=0;i<=steps;i++){
            const px=x+w*i/steps;
            const align=i===0?'left':i===steps?'right':'center';
            text(cv,String(max*i/steps),px,y+h+22,17,MUTED,{align});
        }
        return Buffer.from(cv.d);
    }
    function tiles(d){
        d=d||{};
        return [tile(0,d.boost,d.boostStatus),tile(1,d.hp,d.source)];
    }
    function whole(d){
        const cv=new Canvas(ROOM.w,ROOM.h).clear([0,0,0,0]);
        tiles(d).forEach((b,i)=>{const r=TILES[i];for(let y=0;y<r.h;y++)cv.d.set(b.subarray(y*r.w*4,(y+1)*r.w*4),((r.y+y)*ROOM.w+r.x)*4);});
        return cv;
    }
    return {tiles,whole};
}
module.exports={ROOM,TILES,makeView};
