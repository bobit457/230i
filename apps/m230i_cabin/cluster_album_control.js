'use strict';
// Park-only, using read-only getters where the generated on-car config
// exposes them, otherwise independent, recent raw signal notifications.
const {startClusterAlbum,stationary}=require('./cluster_album');
const {SPEED,GEAR,parse}=require('./cluster_park_signals');
const SOCKET='/dev/shm/cluster-render/render.sock';
const GEAR_FIELDS=['DataPowerTrain2','statusGearboxDrive'];
function createAlbumControl(ctx,car,changed,opts) {
    opts=opts||{};
    const start=opts.start||startClusterAlbum, now=opts.now||Date.now;
    let generation=0,enabled=false,worker=null,timer=null,panic=false;
    let sample=null,status='Off',deadline=0,rendererDeadline=0,rendererReady=false;
    const log=(msg)=>{if(ctx.log&&ctx.log.warn)ctx.log.warn('cluster album: '+msg);};
    function foreground(){
        return !panic&&ctx.ui&&typeof ctx.ui.isVisible==='function'&&
            ctx.ui.isVisible('MAIN')===true&&
            (typeof ctx.ui.hasFocus!=='function'||ctx.ui.hasFocus('MAIN')===true);
    }
    function proxy(iface){
        const s=car.subs&&car.subs[iface]&&car.subs[iface].sub;
        return s&&s.available===true&&s.proxy?s.proxy:null;
    }
    function getter(iface,field){
        const p=proxy(iface);
        try{
            const cfg=ctx.signals.loadConfig(iface);
            if(p&&typeof p.getValue==='function'&&cfg.fields&&cfg.fields[field]&&cfg.fields[field].getter)return p;
        }catch(_){}
        return null;
    }
    function latest(fields,after){
        let best=null;
        for(const field of fields){
            const e=car.parkEvidence&&car.parkEvidence(field);
            if(e&&Number.isFinite(e.at)&&e.at<=now()&&now()-e.at<=1500&&(!after||e.at>=after)){
                if(!best||e.at>best.at||(e.at===best.at&&e.value===null))best=e;
            }
        }
        return best;
    }
    async function read(iface,fields){
        for(const field of fields){
            const p=getter(iface,field);
            if(!p)continue;
            const t=now();
            try{
                const v=await p.getValue(field,500);
                if(now()-t<=750&&p===proxy(iface)){
                    const value=parse(field,v);
                    const newer=latest(fields,t);
                    if(newer&&newer.value===null)return newer;
                    return {field,value,at:t};
                }
            }catch(e){log(field+' getter: '+String(e.message||e).slice(0,100));}
        }
        return latest(fields);
    }
    function state(){
        const d=car.data();
        if(!enabled||!foreground()||!d||d.demo!==false||!proxy(SPEED)||!proxy(GEAR)||
            d.speed!==0||(d.stage&&d.stage!=='P')||!sample)return null;
        const speed=latest(['statusCarSpeed2'],sample.speedAt);
        const stage=latest(GEAR_FIELDS,sample.stageAt);
        if((speed&&speed.value!==0)||(stage&&stage.value!=='P'))return null;
        return sample;
    }
    function stop(reason){
        generation++;enabled=false;sample=null;rendererReady=false;
        if(timer!==null){clearTimeout(timer);timer=null;}
        const w=worker;worker=null;status=reason||'Off';
        if(reason)log(reason);
        if(w)w.stop();
        changed();
    }
    function schedule(g){timer=setTimeout(()=>poll(g),250);}
    async function poll(g){
        if(g!==generation||!enabled)return;
        const d=car.data();
        if(!foreground()||!proxy(SPEED)||!proxy(GEAR)||!d||d.demo!==false){stop('Off — live Park or speed provider unavailable');return;}
        try{
            const values=await Promise.all([read(SPEED,['statusCarSpeed2']),read(GEAR,GEAR_FIELDS)]);
            if(g!==generation||!enabled)return;
            const sp=values[0],gear=values[1];
            if(!sp||!gear){
                if(!worker&&now()<deadline){schedule(g);return;}
                stop(!sp?'Off — no fresh speed signal':'Off — no fresh Park signal');return;
            }
            if(sp.value!==0||gear.value!=='P'||d.speed!==0||(d.stage&&d.stage!=='P')){
                stop('Off — select P while parked');return;
            }
            sample={available:!!proxy(SPEED)&&!!proxy(GEAR),demo:false,speed:0,stage:'P',
                speedAt:sp.at,stageAt:gear.at};
            if(!stationary(state(),now())){stop('Off — Park data expired');return;}
            if(!worker){
                log('verified raw zero speed and Park from '+gear.field);
                status='Connecting to cluster renderer…';rendererReady=false;rendererDeadline=now()+5000;
                let next;
                try{next=start({socket:SOCKET,readStationaryState:state,onDiagnostic:log,onReady:()=>{
                    if(g===generation&&enabled){rendererReady=true;status='On — select 230i Photo Album in cluster';changed();}
                },onStopped:reason=>{
                    if(g===generation)stop('Off — '+(reason||'renderer or Park state lost'));
                }});}catch(e){
                    log('renderer startup: '+String(e.message||e).slice(0,150));
                    stop('Off — renderer startup failed');return;
                }
                if(g!==generation||!enabled){next.stop();return;}
                worker=next;changed();
            }
            if(worker&&!rendererReady&&now()>rendererDeadline){stop('Off — cluster renderer did not respond');return;}
            if(g===generation&&enabled)schedule(g);
        }catch(e){log('state check: '+String(e.message||e).slice(0,150));if(g===generation)stop('Off — live state check failed');}
    }
    function toggle(){
        if(enabled){stop();return;}
        if(!foreground()){stop('Off — open Home while parked');return;}
        log('Park capability: '+GEAR_FIELDS.map(field=>field+' getter '+(getter(GEAR,field)?'available':'unavailable')).join('; '));
        enabled=true;deadline=now()+3000;status='Checking live Park data…';changed();poll(++generation);
    }
    if(ctx.ui&&ctx.ui.onVisible)ctx.ui.onVisible((n,v)=>{if(n==='MAIN'&&!v&&enabled)stop();});
    if(ctx.ui&&ctx.ui.onFocus)ctx.ui.onFocus((n,v)=>{if(n==='MAIN'&&!v&&enabled)stop();});
    if(ctx.onPanic)ctx.onPanic(on=>{panic=!!on;if(on&&enabled)stop();});
    if(car.onSample)car.onSample(d=>{if(enabled&&(!d||d.demo!==false||d.speed!==0||(d.stage&&d.stage!=='P')))stop('Off — no longer parked');},()=>{if(enabled)stop();});
    if(car.onParkEvidence)car.onParkEvidence(e=>{
        if(enabled&&e.value!==(e.field==='statusCarSpeed2'?0:'P'))stop('Off — live Park or zero speed lost');
    });
    return {toggle,stop,enabled:()=>enabled,status:()=>status};
}
module.exports={createAlbumControl};
