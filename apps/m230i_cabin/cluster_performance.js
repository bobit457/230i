'use strict';
const {ROOM,TILES,makeView}=require('./cluster_performance_view');
const {SPEED,GEAR,parse}=require('./cluster_park_signals');
const TARGET='m230iperf', SOCKET='/dev/shm/cluster-render/render.sock';
const CLIENT='/var/opt/cluster-render/current/cluster_render_client.js';
const BLANK={boost:null,hp:null,source:null,boostStatus:'NO DATA'};
function startWidget(o){
    const Canvas=o.Canvas||require('./kit/canvas').Canvas;
    const Client=require(o.client||CLIENT).ClusterRender;
    const view=makeView(Canvas),cr=new Client('m230i_performance_widget',o.socket||SOCKET);
    let ref=0,closed=false,shown=false,timer=null,first=null,keys=[];
    const end=reason=>{
        if(closed)return;closed=true;
        if(timer!==null)clearInterval(timer);
        if(first!==null)clearTimeout(first);
        if(ref)cr.drop(ref);
        ref=0;cr.close();o.onStopped(reason);
    };
    const active=()=>{try{return o.active()===true;}catch(e){return false;}};
    function update(blank){
        if(closed||!ref)return;
        if(!active()){end('Vehicle off, away or session ended');return;}
        if(!shown&&!blank)return;
        let d=BLANK;
        try{if(!blank)d=o.read()||BLANK;}catch(e){}
        // Only transmit changed, small rectangles; no animation or high-rate
        // whole frames. The renderer may throttle writes under its shared budget.
        const k=[JSON.stringify([Number.isFinite(d.boost)?Math.round(d.boost*10)/10:null,d.boostStatus]),
            JSON.stringify([Number.isFinite(d.hp)?Math.round(d.hp):null,d.source])];
        const indices=[0,1].filter(i=>k[i]!==keys[i]);
        if(!indices.length)return;
        try{
            const tiles=view.tiles(d);
            if(!cr.pixels(ref,indices.map(i=>TILES[i]),Buffer.concat(indices.map(i=>tiles[i])))){end('Image update refused');return;}
            keys=k;
        }catch(e){end('Image update failed');}
    }
    // Empty layer state while waiting: no auto focus or attempts to take a
    // stock / other app's target. Clear telemetry when hidden and refresh on show.
    cr.on('layer',(r,state)=>{
        if(r!==ref||closed)return;
        if(state==='error'){end('Renderer layer error');return;}
        const next=state==='shown';
        if(next!==shown){shown=next;update(!shown);}
    });
    cr.on('ready',()=>{
        if(closed)return;
        if(!active()){end('Vehicle session ended');return;}
        if(cr.backend!=='id8'||String(cr.targets).split(',').map(x=>x.trim()).indexOf(TARGET+':2240x896')<0){end('Dedicated performance target missing');return;}
        if(first!==null){clearTimeout(first);first=null;}
        ref=cr.image({target:TARGET,klass:'ambient',x:ROOM.x,y:ROOM.y,w:ROOM.w,h:ROOM.h,iw:ROOM.w,ih:ROOM.h,
            visible:true,exclusive:false,contend:false,prewarm:false,preload:false,remember:false,yield:true,z:0,fps:2});
        if(!ref||!cr.pixels(ref,null,Buffer.from(view.whole(BLANK).d))){end('Image layer refused');return;}
        keys=[JSON.stringify([null,BLANK.boostStatus]),JSON.stringify([null,null])];
        timer=setInterval(()=>{
            if(!active())end('Vehicle off or away');
            else if(shown)update(false);
        },500);
        if(timer.unref)timer.unref();
        o.onReady();
    });
    cr.on('disconnected',()=>end('Renderer disconnected'));
    cr.on('refused',()=>end('Renderer refused the layer'));
    cr.on('quarantine',reason=>{if(reason)end('Renderer quarantine');});
    first=setTimeout(()=>end('Renderer did not respond'),5000);
    cr.connect();
    return {stop:()=>end('Off')};
}
// Park required only to manually enable this sober telemetry widget; no
// slideshow/media, no automatic activation, no forced selection.
async function verifyPark(ctx,car,now){
    const fresh=e=>e&&Number.isFinite(e.at)&&e.at<=now()&&now()-e.at<=1500;
    async function read(iface,fields){
        const entry=car.subs&&car.subs[iface],sub=entry&&entry.sub;
        if(!sub||sub.available!==true||!sub.proxy)return null;
        const p=sub.proxy;
        const newest=()=>{
            let best=null;
            fields.forEach(f=>{const e=car.parkEvidence&&car.parkEvidence(f);if(fresh(e)&&(!best||e.at>=best.at))best=e;});
            return best;
        };
        for(const field of fields){
            try{
                const cfg=ctx.signals.loadConfig(iface);
                if(!cfg.fields||!cfg.fields[field]||!cfg.fields[field].getter||typeof p.getValue!=='function')continue;
                const at=now(),v=await p.getValue(field,500),n=newest();
                if(now()-at<=750&&entry===car.subs[iface]&&sub.available===true){
                    if(n&&n.at>=at&&n.value===null)return n;
                    return {at,value:parse(field,v)};
                }
            }catch(e){}
        }
        return newest();
    }
    const [sp,g]=await Promise.all([read(SPEED,['statusCarSpeed2']),read(GEAR,['DataPowerTrain2','statusGearboxDrive'])]);
    const d=car.data();
    return !!(fresh(sp)&&fresh(g)&&sp.value===0&&g.value==='P'&&d&&d.demo===false&&d.speed===0&&(!d.stage||d.stage==='P'));
}
function createPerformanceControl(ctx,car,opts){
    let state='Off',enabled=false,worker=null,generation=0,panic=false;
    // Deliberately independent of speed, selected gear and centre-screen focus.
    // Park is checked only on manual activation; the session owns this live data widget.
    const active=()=>{const d=car.data();return !panic&&opts.sessionActive()===true&&!!d&&d.demo===false&&ctx.settings.get('demo')!=='on';};
    const change=()=>{if(opts.changed)opts.changed();};
    const stop=reason=>{generation++;enabled=false;const w=worker;worker=null;state=reason||'Off';if(w)w.stop();change();};
    async function toggle(visible){
        if(enabled){stop();return;}
        if(visible!==true||!active()){state='Off - open settings while parked';change();return;}
        enabled=true;state='Checking Park...';const g=++generation;change();
        let parked=false;try{parked=await (opts.verifyPark||verifyPark)(ctx,car,Date.now);}catch(e){}
        if(g!==generation||!enabled)return;
        if(!parked||!active()){stop('Off - select P while parked');return;}
        state='Connecting to renderer...';change();
        try{
            const w=(opts.start||startWidget)({active,read:opts.snapshot,onReady:()=>{if(g===generation){state='On - select Performance in cluster';change();}},
                onStopped:reason=>{if(g===generation)stop('Off - '+reason);}});
            if(g!==generation||!enabled)w.stop();else worker=w;
        }catch(e){stop('Off - performance renderer failed');}
    }
    if(ctx.onPanic)ctx.onPanic(on=>{panic=!!on;if(on&&enabled)stop('Off - Stop all');});
    return {toggle,stop,enabled:()=>enabled,status:()=>state,snapshot:opts.snapshot};
}
module.exports={TARGET,startWidget,verifyPark,createPerformanceControl};
