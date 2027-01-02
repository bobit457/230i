'use strict';
// Native FES sport-display signals, not diagnostic reads or writes.
// Source: upstream M Vitals app 0a5f8bb... app.json + main.js, MIT.
// Scale is still unverified on this G42; reject unknown units and placeholders.
const PSI_PER_BAR=14.5038, HP_PER_KW=1.34102, FRESH_MS=3000;
const unitOf=v=>v===1||v==='BAR'?'BAR':v===2||v==='KPA'?'KPA':v===3||v==='PSI'?'PSI':null;
function boostPSI(raw,unit){
    if(!Number.isInteger(raw)||raw<0||raw===255||raw>=65535||['PSI','BAR','KPA'].indexOf(unit)<0)return null;
    const v=unit==='PSI'?raw*0.1:raw*0.01*PSI_PER_BAR;
    return v<=4*PSI_PER_BAR?v:null;
}
function rpmOf(raw){return Number.isInteger(raw)&&raw>=0&&raw<65535&&raw/4<=9000?raw/4:null;}
function torqueOf(raw){return Number.isInteger(raw)&&raw>=0&&raw<4095?raw*0.5-1023.5:null;}
function kwOf(raw){return Number.isInteger(raw)&&raw>0&&raw<4095&&raw-2047<=600?Math.max(0,raw-2047):null;}
function telemetry(now){
    now=now||Date.now;
    let unit=null,firstBoost=null,boostMoved=false,s={};
    const put=(k,v)=>{s[k]={v,at:now()};};
    const reset=()=>{s={};firstBoost=null;boostMoved=false;};
    const fresh=k=>s[k]&&s[k].v!==null&&s[k].at<=now()&&now()-s[k].at<=FRESH_MS;
    const handlers={
        units:v=>{const u=unitOf(v&&v.unitOfMeasurementAirPressure);if(u!==unit){unit=u;delete s.boost;firstBoost=null;boostMoved=false;}},
        boost:v=>{const b=boostPSI(v&&v.displayBoostPressure,unit);if(b===null){firstBoost=null;boostMoved=false;put('boost',null);return;}
            if(firstBoost===null)firstBoost=b;
            else if(Math.abs(b-firstBoost)>=0.4)boostMoved=true;
            put('boost',b);
        },
        rpm:v=>put('rpm',rpmOf(v&&v.actualValueRPMEngineCrankshaft)),
        torque:v=>put('torque',torqueOf(v&&v.actualValueTorqueCrankshaft)),
        power:v=>put('kw',kwOf(v&&v.displaySportPowerPowertrain)),
    };
    function snapshot(available){
        available=available||{};
        const b=available.fes===true&&available.vehicle===true&&fresh('boost')&&boostMoved?s.boost.v:null;
        const rpm=available.cds===true&&fresh('rpm')?s.rpm.v:null;
        let hp=null,source=null;
        if(available.fes===true&&fresh('kw')&&rpm!==null&&(rpm>0||s.kw.v===0)){
            hp=s.kw.v*HP_PER_KW;source='BMW DISPLAY';
        }else if(available.fes===true&&rpm!==null&&fresh('torque')&&Math.abs(s.rpm.at-s.torque.at)<=750){
            hp=Math.max(0,s.torque.v*rpm/9549)*HP_PER_KW;source='EST. CRANK';
        }
        if(!Number.isFinite(hp)||hp<0||hp>800){hp=null;source=null;}
        return {boost:b,hp,source,boostStatus:b!==null?'FES':!unit?'UNITS UNKNOWN':boostMoved?'NO FRESH DATA':'VERIFY SIGNAL'};
    }
    return {handlers,reset,snapshot};
}
module.exports={telemetry,boostPSI,rpmOf,torqueOf,kwOf,unitOf,FRESH_MS,HP_PER_KW};
