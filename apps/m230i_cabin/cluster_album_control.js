'use strict';
// Park-only candidate: reuse M Cabin's existing read-only SOME/IP proxies.
// No writes, no demo fallback, no automatic reactivation.
const {startClusterAlbum,stationary}=require('./cluster_album');
const SPEED='de.bmw.infotainment.vehicle.Vehicle2';
const GEAR='de.bmw.infrastructure.VehicleInformation';
const SOCKET='/dev/shm/cluster-render/render.sock';
function createAlbumControl(ctx,car,changed,opts) {
    opts=opts||{};
    const start=opts.start||startClusterAlbum, now=opts.now||Date.now;
    let generation=0,enabled=false,worker=null,timer=null,panic=false;
    let sample=null,status='Off';
    function foreground(){
        return !panic && ctx.ui && typeof ctx.ui.isVisible==='function' &&
            ctx.ui.isVisible('MAIN')===true &&
            (typeof ctx.ui.hasFocus!=='function'||ctx.ui.hasFocus('MAIN')===true);
    }
    function proxy(iface){
        const s=car.subs&&car.subs[iface]&&car.subs[iface].sub;
        return s&&s.available===true&&s.proxy&&typeof s.proxy.getValue==='function'?s.proxy:null;
    }
    function state(){
        const d=car.data();
        if(!enabled||!foreground()||!d||d.demo!==false||!proxy(SPEED)||!proxy(GEAR)||
            (typeof d.speed==='number'&&d.speed!==0)||(d.stage&&d.stage!=='P')) return null;
        return sample;
    }
    function stop(reason){
        generation++;enabled=false;sample=null;
        if(timer!==null){clearTimeout(timer);timer=null;}
        const w=worker;worker=null;status=reason||'Off';
        if(w)w.stop();
        changed();
    }
    async function poll(g) {
        if(g!==generation||!enabled)return;
        const p=proxy(SPEED),q=proxy(GEAR),d=car.data();
        if(!foreground()||!p||!q||!d||d.demo!==false){stop('Off — live Park data unavailable');return;}
        try{
            const t=now();
            const values=await Promise.all([p.getValue('statusCarSpeed2',500),q.getValue('statusGearboxDrive',500)]);
            if(g!==generation||!enabled)return;
            // Reject timeouts even if a native binding returns late; do not timestamp cached readings as fresh.
            if(now()-t>750){stop('Off — Park data expired');return;}
            const raw=values[0]&&values[0].speedVehicleCentreOfGravity;
            const stage=values[1]&&values[1].statusActualStageDrive;
            sample={available:!!proxy(SPEED)&&!!proxy(GEAR),demo:false,
                speed:raw===0?0:null,stage:stage==='P'||stage===1?'P':null,
                speedAt:t,stageAt:t};
            if(!stationary(state(),now())){stop('Off — select P while parked');return;}
            if(!worker){
                status='On — select 230i Photo Album in cluster';
                const next=start({socket:SOCKET,readStationaryState:state,onStopped:()=>{
                    if(g===generation)stop('Off — renderer or Park state lost');
                }});
                if(g!==generation||!enabled){next.stop();return;}
                worker=next;
                changed();
            }
            if(g!==generation||!enabled)return;
            timer=setTimeout(()=>poll(g),500);
        }catch(e){if(g===generation)stop('Off — Park read or renderer unavailable');}
    }
    function toggle(){
        if(enabled){stop();return;}
        if(!foreground()){stop('Off — open Home while parked');return;}
        enabled=true;status='Checking live Park data…';changed();poll(++generation);
    }
    if(ctx.ui&&ctx.ui.onVisible)ctx.ui.onVisible((n,v)=>{if(n==='MAIN'&&!v&&enabled)stop();});
    if(ctx.ui&&ctx.ui.onFocus)ctx.ui.onFocus((n,v)=>{if(n==='MAIN'&&!v&&enabled)stop();});
    if(ctx.onPanic)ctx.onPanic(on=>{panic=!!on;if(on&&enabled)stop();});
    if(car.onSample)car.onSample((d)=>{if(enabled&&(!d||d.demo!==false||d.speed!==0||(d.stage&&d.stage!=='P')))stop('Off — no longer parked');},()=>{if(enabled)stop();});
    return {toggle,stop,enabled:()=>enabled,status:()=>status};
}
module.exports={createAlbumControl};
